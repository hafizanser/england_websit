<?php

declare(strict_types=1);

namespace App\Repositories;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Orders as the England Orders mobile app sees them: the storefront/admin orders
 * (fmcg_orders + fmcg_customers, read-only here) joined with their delivery row
 * (fmcg_order_deliveries: delivery date, Pandi Name, Adda Name, Builty front/back images).
 * Prices are never part of what the staff app receives.
 *
 * The four date lists follow the ORDER date only (18 Nov 2026) — 19 Nov 2026: Today / Yesterday / Previous (the
 * previous calendar week, Monday–Sunday) / All; there is no Tomorrow tab (Urdu "کل" means both days):
 * an ERP sale's invoice date (ERP sales.date → fmcg_erp_sales.sale_date, already a Pakistan business
 * day), a website order's placement day in the business timezone. The delivery date the staff set
 * never decides the list. placed_at is stored in UTC, so a business day becomes a UTC range here;
 * the same SQL then works on MySQL and on SQLite (tests).
 */
class OrderDeliveryRepo extends BaseRepo
{
    public const TABS = ['today', 'yesterday', 'previous', 'all'];
    /**
     * Still answered (and counted) for staff app builds up to 1.7.0, which ask for it by name: without it an older
     * app would get Today's orders under its "کل" tab. Not one of the app's tabs any more.
     */
    public const LEGACY_TABS = ['tomorrow'];

    private CarbonImmutable $today; // business-day midnight, in the business timezone

    public function __construct(?CarbonImmutable $now = null)
    {
        $tz = (string) config('fmcg.business_timezone', 'Asia/Karachi');
        $this->today = ($now ?? CarbonImmutable::now())->setTimezone($tz)->startOfDay();
    }

    public function businessToday(): string
    {
        return $this->today->toDateString();
    }

    /**
     * The business-day range of a date list as [firstDate, dayAfterLastDate) in the business timezone, or null
     * for All. Previous = the previous calendar week, Monday 00:00 to Sunday 24:00 in Pakistan time.
     */
    public function range(string $tab): ?array
    {
        $monday = $this->today->startOfWeek(CarbonImmutable::MONDAY);
        return match ($tab) {
            'today' => [$this->today, $this->today->addDay()],
            'yesterday' => [$this->today->subDay(), $this->today],
            'previous' => [$monday->subWeek(), $monday],
            'tomorrow' => [$this->today->addDay(), $this->today->addDays(2)],
            default => null,
        };
    }

    /** Each tab's date range for the app (inclusive first and last business day), so it never uses the phone's clock. */
    public function ranges(): array
    {
        $out = [];
        foreach (array_merge(self::TABS, self::LEGACY_TABS) as $t) {
            $r = $this->range($t);
            // No nulls in /app JSON: tabs without a date window use empty from/to.
            $out[$t] = $r
                ? ['from' => $r[0]->toDateString(), 'to' => $r[1]->subDay()->toDateString()]
                : ['from' => '', 'to' => ''];
        }
        return $out;
    }

    /**
     * SQL + bindings for "the order date is in this tab", over the combined list `x`.
     * ERP sales: their invoice date (base_date = fmcg_erp_sales.sale_date, a Pakistan business day).
     * Website orders: the Pakistan business day they were placed (placed_at is UTC → a UTC range).
     * Delivery date is deliberately not used (18 Nov 2026). Today, Yesterday and Previous never overlap (Previous
     * ends the Sunday before this week); All has no date condition at all.
     */
    private function tabWhere(string $tab): array
    {
        $r = $this->range($tab);
        if (!$r) {
            return ['1=1', []];
        }
        [$start, $end] = $r;
        return ["((x.kind = 'website' AND x.placed_at >= ? AND x.placed_at < ?) OR (x.kind = 'erp' AND x.base_date >= ? AND x.base_date < ?))",
            [$start->utc()->format('Y-m-d H:i:s'), $end->utc()->format('Y-m-d H:i:s'), $start->toDateString(), $end->toDateString()]];
    }

    /** Search, status, slip and date-range filters shared by the list and its counts. */
    private function filterWhere(array $f): array
    {
        $sql = [];
        $b = [];
        $q = trim((string) ($f['q'] ?? ''));
        if ($q !== '') {
            $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $q) . '%';
            $parts = ['x.customer_name LIKE ?', 'x.code LIKE ?', 'x.customer_phone LIKE ?'];
            array_push($b, $like, $like, $like);
            $digits = preg_replace('/\D/', '', $q) ?? '';
            if (strlen($digits) >= 4) {
                // 0300-1234567, +92 300 1234567 and 3001234567 all find the same customer.
                $tail = strlen($digits) > 10 ? substr($digits, -10) : $digits;
                $parts[] = "REPLACE(REPLACE(REPLACE(x.customer_phone, ' ', ''), '-', ''), '+', '') LIKE ?";
                $b[] = '%' . $tail . '%';
            }
            $sql[] = '(' . implode(' OR ', $parts) . ')';
        }
        // Where the record comes from: the England website (orders) or the Accountrix ERP (sales).
        $origin = (string) ($f['origin'] ?? '');
        if ($origin === 'website' || $origin === 'erp') {
            $sql[] = 'x.kind = ?';
            $b[] = $origin;
        }
        $status = (string) ($f['status'] ?? '');
        if ($status !== '' && $status !== 'all') {
            $sql[] = 'x.status = ?';
            $b[] = $status;
        }
        // Builty filter (Front required, Back optional — 18 Nov 2026): "uploaded" = the front is saved (back or not);
        // "pending" = no front yet; "partial" = only a back saved, the required front still missing.
        $slip = (string) ($f['builty'] ?? $f['slip'] ?? '');
        if ($slip === 'uploaded' || $slip === 'complete') {
            $sql[] = '(x.slip_path IS NOT NULL)';
        } elseif ($slip === 'pending') {
            $sql[] = '(x.slip_path IS NULL)';
        } elseif ($slip === 'partial') {
            $sql[] = '(x.slip_path IS NULL AND x.builty_back_path IS NOT NULL)';
        }
        // ERP invoice payment (website orders have no payment → never match paid/partial/unpaid).
        $payment = (string) ($f['payment'] ?? '');
        if (in_array($payment, ['paid', 'partial', 'unpaid'], true)) {
            $sql[] = '(x.kind = \'erp\' AND x.payment_status = ?)';
            $b[] = $payment;
        }
        $city = trim((string) ($f['city'] ?? ''));
        if ($city !== '') {
            $sql[] = 'x.customer_city = ?';
            $b[] = $city;
        }
        foreach (['from' => '>=', 'to' => '<='] as $key => $op) {
            $v = (string) ($f[$key] ?? '');
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
                continue;
            }
            $tz = (string) config('fmcg.business_timezone', 'Asia/Karachi');
            $day = CarbonImmutable::createFromFormat('Y-m-d', $v, $tz)->startOfDay();
            $edge = ($key === 'from' ? $day : $day->addDay())->utc()->format('Y-m-d H:i:s');
            $placedOp = $key === 'from' ? '>=' : '<';
            $sql[] = "(x.delivery_date {$op} ? OR (x.delivery_date IS NULL AND ((x.kind = 'website' AND x.placed_at {$placedOp} ?) OR (x.kind = 'erp' AND x.base_date {$op} ?))))";
            array_push($b, $v, $edge, $v);
        }
        return [$sql ? implode(' AND ', $sql) : '1=1', $b];
    }

    /**
     * Website orders and ERP sales as one list `x` with the same columns. ERP sales are the
     * staff app's read-only copy (fmcg_erp_sales); ones the ERP no longer lists are left out.
     */
    private const COLS = 'kind, id, code, status, source, placed_at, base_date, total, customer_name, customer_phone, customer_address, customer_city,
        payment_status, delivery_date, pandi_name, adda_name, slip_path, slip_uploaded_at, builty_back_path, builty_back_uploaded_at';

    private const FROM = " FROM (
        SELECT 'website' AS kind, o.id, o.code, o.status, o.source, COALESCE(o.placed_at, o.created_at) AS placed_at, NULL AS base_date, o.total,
               c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address, c.city AS customer_city,
               NULL AS payment_status,
               d.delivery_date, d.pandi_name, d.adda_name, d.slip_path, d.slip_uploaded_at, d.builty_back_path, d.builty_back_uploaded_at
          FROM fmcg_orders o
          LEFT JOIN fmcg_customers c ON c.id = o.customer_id
          LEFT JOIN fmcg_order_deliveries d ON d.order_id = o.id
        UNION ALL
        SELECT 'erp' AS kind, e.id, e.invoice_no AS code, e.erp_status AS status, 'erp' AS source, e.erp_created_at AS placed_at, e.sale_date AS base_date, e.net_total AS total,
               e.customer_name, e.customer_phone, e.customer_address, e.city AS customer_city,
               e.payment_status,
               ed.delivery_date, COALESCE(ed.pandi_name, e.erp_pandi_name) AS pandi_name, COALESCE(ed.adda_name, e.erp_adda_name) AS adda_name,
               ed.slip_path, ed.slip_uploaded_at, ed.builty_back_path, ed.builty_back_uploaded_at
          FROM fmcg_erp_sales e
          LEFT JOIN fmcg_erp_sale_deliveries ed ON ed.erp_sale_id = e.id
         WHERE e.erp_removed_at IS NULL
    ) x ";

    /** Paginated list for one tab, plus the count of every tab under the same filters. */
    public function paginate(string $tab, array $filters, int $page, int $perPage): array
    {
        $tab = in_array($tab, array_merge(self::TABS, self::LEGACY_TABS), true) ? $tab : 'today';
        $perPage = max(5, min(50, $perPage));
        $page = max(1, $page);
        [$fSql, $fB] = $this->filterWhere($filters);

        $counts = [];
        foreach (array_merge(self::TABS, self::LEGACY_TABS) as $t) {
            [$tSql, $tB] = $this->tabWhere($t);
            $counts[$t] = (int) $this->scalar('SELECT COUNT(*)' . self::FROM . "WHERE {$tSql} AND {$fSql}", array_merge($tB, $fB));
        }

        [$tSql, $tB] = $this->tabWhere($tab);
        // Previous: most recent order day first; the other tabs: newest first. ERP sales use their
        // invoice date as the day; website orders the UTC day they were placed (as before).
        $order = $tab === 'previous'
            ? "COALESCE(x.base_date, DATE(x.placed_at)) DESC, x.placed_at DESC, x.id DESC"
            : "COALESCE(x.placed_at, x.base_date) DESC, x.id DESC";
        $rows = $this->select(
            'SELECT ' . self::COLS . self::FROM . "WHERE {$tSql} AND {$fSql} ORDER BY {$order} LIMIT {$perPage} OFFSET " . (($page - 1) * $perPage),
            array_merge($tB, $fB)
        );

        $total = $counts[$tab];
        $webIds = $erpIds = [];
        foreach ($rows as $r) {
            $r['kind'] === 'erp' ? $erpIds[] = (int) $r['id'] : $webIds[] = (int) $r['id'];
        }
        $lines = $this->linesFor($webIds);
        $erpLines = (new ErpSaleRepo())->linesFor($erpIds);
        // Distinct cities for the filter sheet (current filters except city itself).
        $cityFilters = $filters;
        unset($cityFilters['city']);
        [$cSql, $cB] = $this->filterWhere($cityFilters);
        $cities = $this->select(
            'SELECT DISTINCT x.customer_city AS city' . self::FROM . "WHERE {$cSql} AND x.customer_city IS NOT NULL AND x.customer_city <> '' ORDER BY x.customer_city ASC LIMIT 200",
            $cB
        );
        return [
            'orders' => array_map(fn ($r) => $this->card($r, $r['kind'] === 'erp' ? ($erpLines[(int) $r['id']] ?? []) : ($lines[(int) $r['id']] ?? [])), $rows),
            'meta' => [
                'tab' => $tab, 'page' => $page, 'per_page' => $perPage, 'total' => $total,
                'last_page' => max(1, (int) ceil($total / $perPage)),
                'has_more' => $page * $perPage < $total,
                'today' => $this->businessToday(),
                'timezone' => (string) config('fmcg.business_timezone'),
                'ranges' => $this->ranges(),
                'cities' => array_values(array_map(fn ($r) => (string) $r['city'], $cities)),
            ],
            'counts' => $counts,
        ];
    }

    public function placedDate(?string $placedAt): ?string
    {
        if (!$placedAt) {
            return null;
        }
        $tz = (string) config('fmcg.business_timezone', 'Asia/Karachi');
        return CarbonImmutable::parse($placedAt, 'UTC')->setTimezone($tz)->toDateString();
    }

    public function iso(?string $utc): string
    {
        return $utc ? CarbonImmutable::parse($utc, 'UTC')->toIso8601String() : '';
    }

    /**
     * The ordered products of several orders in one query: name, pack, unit and
     * quantity only. Prices are never sent to the staff app.
     *
     * @param list<int> $orderIds
     * @return array<int, list<array{id:int,name:string,sub:string,unit:string,qty:int}>>
     */
    private function linesFor(array $orderIds): array
    {
        if (!$orderIds) {
            return [];
        }
        $marks = implode(',', array_fill(0, count($orderIds), '?'));
        $out = [];
        foreach ($this->select("SELECT id, order_id, name, sub, unit, qty FROM fmcg_order_items WHERE order_id IN ({$marks}) ORDER BY order_id, id", $orderIds) as $it) {
            $out[(int) $it['order_id']][] = $this->line($it);
        }
        return $out;
    }

    public function line(array $it): array
    {
        return [
            'id' => (int) $it['id'],
            'name' => (string) $it['name'],
            'sub' => (string) ($it['sub'] ?? ''),
            'unit' => self::normalizeUnit((string) ($it['unit'] ?? '')),
            'qty' => (int) $it['qty'],
        ];
    }

    /** Canonical unit labels for the staff app (lowercase). Unknown values pass through trimmed. */
    public static function normalizeUnit(string $unit): string
    {
        $u = mb_strtolower(trim($unit));
        $map = [
            'carton' => 'carton', 'ctn' => 'carton', 'catoon' => 'carton',
            'box' => 'box', 'bx' => 'box',
            'bundle' => 'bundle', 'bndl' => 'bundle',
            'pcs' => 'pcs', 'pc' => 'pcs', 'piece' => 'pcs', 'pieces' => 'pcs',
            'dozen' => 'dozen', 'doz' => 'dozen',
        ];
        return $map[$u] ?? $u;
    }

    /** Pakistan mobile → +92########## ; empty → "". */
    public static function normalizePhone(string $phone): string
    {
        $digits = preg_replace('/\D+/', '', $phone) ?? '';
        if ($digits === '') {
            return '';
        }
        if (str_starts_with($digits, '92') && strlen($digits) >= 12) {
            return '+' . $digits;
        }
        if (str_starts_with($digits, '0') && strlen($digits) === 11) {
            return '+92' . substr($digits, 1);
        }
        if (strlen($digits) === 10 && str_starts_with($digits, '3')) {
            return '+92' . $digits;
        }
        return $phone !== '' && str_starts_with(trim($phone), '+') ? '+' . $digits : $digits;
    }

    private function card(array $r, array $items): array
    {
        $erp = ($r['kind'] ?? 'website') === 'erp';
        $placed = $r['placed_at'] ?? $r['created_at'] ?? null;
        $orderDate = $erp ? ($r['base_date'] ?: $this->placedDate($placed)) : $this->placedDate($placed);
        return [
            'id' => (int) $r['id'],
            // Unique across both sources; the app routes on origin + id.
            'key' => ($erp ? 'erp-' : 'web-') . (int) $r['id'],
            'origin' => $erp ? 'erp' : 'website',
            'code' => (string) $r['code'],
            'status' => (string) ($r['status'] ?? ''),
            'source' => (string) ($r['source'] ?? ''),
            'placed_at' => $this->iso($placed),
            'order_date' => $orderDate,
            'delivery_date' => (string) ($r['delivery_date'] ?? ''),
            // The day that decides the list (Today / Tomorrow / Previous): the order / invoice date.
            'effective_date' => $orderDate,
            'customer' => [
                'name' => (string) ($r['customer_name'] ?? ''),
                'phone' => self::normalizePhone((string) ($r['customer_phone'] ?? '')),
                'address' => (string) ($r['customer_address'] ?? ''),
                'city' => (string) ($r['customer_city'] ?? ''),
            ],
            'pandi_name' => (string) ($r['pandi_name'] ?? ''),
            'adda_name' => (string) ($r['adda_name'] ?? ''),
            'items' => $items,
            'items_count' => count($items),
        ] + $this->builtyUrls((int) $r['id'], $r, $erp ? 'app.erp.builty.image' : 'app.builty.image');
    }

    public function orderRow(int $id): ?array
    {
        return $this->first('SELECT id, code, status FROM fmcg_orders WHERE id = ? LIMIT 1', [$id]);
    }

    public function deliveryRow(int $orderId): ?array
    {
        return $this->first('SELECT * FROM fmcg_order_deliveries WHERE order_id = ? LIMIT 1', [$orderId]);
    }

    /** Full order for the details screen: customer, address, products (no prices), delivery, Builty images, history. */
    public function detail(int $id): ?array
    {
        $o = $this->first(
            'SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address, c.city AS customer_city'
            . ' FROM fmcg_orders o LEFT JOIN fmcg_customers c ON c.id = o.customer_id WHERE o.id = ? LIMIT 1',
            [$id]
        );
        if (!$o) {
            return null;
        }
        $d = $this->deliveryRow($id) ?? [];
        $items = (new ShopOrderItemRepo())->byOrder($id);
        $placed = $o['placed_at'] ?? $o['created_at'] ?? null;
        $orderDate = $this->placedDate($placed);
        return [
            'id' => (int) $o['id'],
            'key' => 'web-' . (int) $o['id'],
            'origin' => 'website',
            'code' => (string) $o['code'],
            'status' => (string) $o['status'],
            'source' => (string) ($o['source'] ?? ''),
            'placed_at' => $this->iso($placed),
            'order_date' => $orderDate,
            'delivery_date' => (string) ($d['delivery_date'] ?? ''),
            'effective_date' => $orderDate, // the list's day: the order date, never the delivery date
            'today' => $this->businessToday(),
            'total' => round((float) ($o['total'] ?? 0), 2),
            'total_scope' => 'order',
            'note' => (string) ($o['note'] ?? ''),
            'customer' => [
                'name' => (string) ($o['customer_name'] ?? ''),
                'phone' => self::normalizePhone((string) ($o['customer_phone'] ?? '')),
                'address' => (string) ($o['customer_address'] ?? ''),
                'city' => (string) ($o['customer_city'] ?? ''),
            ],
            'items' => array_map(fn ($it) => $this->line($it), $items),
            'items_count' => count($items),
            'pandi_name' => (string) ($d['pandi_name'] ?? ''),
            'adda_name' => (string) ($d['adda_name'] ?? ''),
        ] + $this->builtyUrls($id, $d, 'app.builty.image') + [
            // Linked ERP invoice (empty invoice_no = not linked; photos stay here only).
            'erp_link' => (new OrderErpLinkRepo())->status($id),
            'history' => array_map(fn ($h) => [
                'status' => (string) ($h['status'] ?? ''),
                'note' => (string) ($h['note'] ?? ''),
                'at' => $this->iso($h['created_at'] ?? null),
            ], $this->select(
                'SELECT status, note, created_at FROM fmcg_order_status_history WHERE order_id = ? ORDER BY id ASC', [$id]
            )),
        ];
    }

    /** DB columns of each Builty side: the front is the original slip_* image. */
    public const SIDES = [
        'front' => ['path' => 'slip_path', 'mime' => 'slip_mime', 'size' => 'slip_size', 'width' => 'slip_width',
            'height' => 'slip_height', 'sha256' => 'slip_sha256', 'uploaded_at' => 'slip_uploaded_at', 'uploaded_by' => 'slip_uploaded_by'],
        'back' => ['path' => 'builty_back_path', 'mime' => 'builty_back_mime', 'size' => 'builty_back_size', 'width' => 'builty_back_width',
            'height' => 'builty_back_height', 'sha256' => 'builty_back_sha256', 'uploaded_at' => 'builty_back_uploaded_at', 'uploaded_by' => 'builty_back_uploaded_by'],
    ];

    /**
     * Builty image URLs only — one absolute signed URL per side, or "".
     * No mime/size/path/sha nested objects in /app JSON.
     *
     * @return array{front_url: string, back_url: string}
     */
    public function builtyUrls(int $id, ?array $d, string $routeName = 'app.builty.image'): array
    {
        $out = ['front_url' => '', 'back_url' => ''];
        $d = $d ?? [];
        $ttl = (int) config('fmcg.builty_url_minutes', 30);
        foreach (self::SIDES as $side => $col) {
            if (empty($d[$col['path']])) {
                continue;
            }
            // Signed over the PATH only (route middleware signed:relative).
            $path = \Illuminate\Support\Facades\URL::temporarySignedRoute($routeName, now()->addMinutes($ttl), [
                'id' => $id,
                'side' => $side,
                'v' => substr((string) ($d[$col['sha256']] ?? ''), 0, 12),
            ], false);
            $out[$side . '_url'] = url($path);
        }
        return $out;
    }

    /** @deprecated use builtyUrls — kept as alias for call sites still naming "info". */
    public function builtyInfo(int $orderId, ?array $d): array
    {
        return $this->builtyUrls($orderId, $d, 'app.builty.image');
    }

    /** Create or update the order's delivery row with only the given columns. */
    public function upsert(int $orderId, array $values): void
    {
        $now = gmdate('Y-m-d H:i:s');
        DB::transaction(function () use ($orderId, $values, $now) {
            $exists = $this->scalar('SELECT 1 FROM fmcg_order_deliveries WHERE order_id = ? LIMIT 1', [$orderId]);
            if ($exists) {
                DB::table('fmcg_order_deliveries')->where('order_id', $orderId)->update($values + ['updated_at' => $now]);
            } else {
                DB::table('fmcg_order_deliveries')->insert($values + ['order_id' => $orderId, 'created_at' => $now, 'updated_at' => $now]);
            }
        });
    }
}
