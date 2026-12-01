<?php

declare(strict_types=1);

namespace App\Repositories;

use Illuminate\Support\Facades\DB;

/**
 * Accountrix ERP sales as the England Staff app sees them: the read-only copy in
 * fmcg_erp_sales (kept by App\Services\ErpSalesSync) joined with what the staff app
 * records against a sale in fmcg_erp_sale_deliveries — delivery date, Pandi Name, Adda
 * Name and the Builty front/back images. The ERP itself is never written.
 *
 * Pandi Name / Adda Name: the value saved in the app wins; until one is saved, the
 * value typed on the ERP invoice is shown (and reported as such).
 */
class ErpSaleRepo extends BaseRepo
{
    /** Same column names as fmcg_order_deliveries, so the Builty code is shared. */
    public const SIDES = OrderDeliveryRepo::SIDES;

    public function saleRow(int $id): ?array
    {
        return $this->first('SELECT id, erp_sale_id, invoice_no AS code, erp_status AS status FROM fmcg_erp_sales WHERE id = ? AND erp_removed_at IS NULL LIMIT 1', [$id]);
    }

    public function deliveryRow(int $id): ?array
    {
        return $this->first('SELECT * FROM fmcg_erp_sale_deliveries WHERE erp_sale_id = ? LIMIT 1', [$id]);
    }

    /**
     * Lines of several ERP sales (names and quantities, no prices).
     *
     * @param list<int> $ids
     * @return array<int, list<array>>
     */
    public function linesFor(array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $out = [];
        foreach ($this->select("SELECT id, items FROM fmcg_erp_sales WHERE id IN ({$marks})", $ids) as $r) {
            $out[(int) $r['id']] = $this->lines((string) $r['items']);
        }
        return $out;
    }

    private function lines(string $json): array
    {
        $rows = json_decode($json, true);
        if (!is_array($rows)) {
            return [];
        }
        // Strip legacy nulls from stored ERP line JSON (urdu_name / bonus used to be null).
        return array_values(array_map(function (array $it): array {
            foreach (['name', 'urdu_name', 'sub', 'unit', 'qty_text', 'bonus', 'type'] as $k) {
                if (!array_key_exists($k, $it) || $it[$k] === null) {
                    $it[$k] = '';
                } else {
                    $it[$k] = (string) $it[$k];
                }
            }
            $it['id'] = (int) ($it['id'] ?? 0);
            $it['qty'] = is_numeric($it['qty'] ?? null) ? $it['qty'] + 0 : 0;
            $it['unit'] = OrderDeliveryRepo::normalizeUnit((string) $it['unit']);
            return $it;
        }, array_values(array_filter($rows, 'is_array'))));
    }

    /**
     * Empty payment object (unknown / stale / website orders). No nulls in /app JSON —
     * the app treats status "" as "no payment colour".
     */
    public static function emptyPayment(): array
    {
        return [
            'status' => '',
            'amount' => 0,
            'paid' => 0,
            'remaining' => 0,
            'scope' => '',
            'source' => '',
            'checked_at' => '',
        ];
    }

    /**
     * The invoice's payment status for the app (20 Nov 2026), exactly as the Accountrix ERP reported it for THIS
     * invoice (cash/bank received on it plus receipt amounts applied to it — never the customer's overall balance).
     * Empty object (status "") = not reported yet. When a valid paid/partial/unpaid was stored, it is always shown
     * (last confirmed figure) so cards keep their colour while the rotating payment refresh catches up — blanking
     * every invoice after payment_max_age_hours made every ERP card look "unknown" on live (iOS report 1 Dec 2026).
     * Amounts are whole-invoice figures, like `total`.
     */
    public static function payment(array $e): array
    {
        $status = (string) ($e['payment_status'] ?? '');
        if (!in_array($status, ['paid', 'partial', 'unpaid'], true) || empty($e['payment_checked_at'])) {
            return self::emptyPayment();
        }
        return [
            'status' => $status,
            'amount' => round((float) ($e['payment_amount'] ?? 0), 2),
            'paid' => round((float) ($e['payment_paid'] ?? 0), 2),
            'remaining' => round((float) ($e['payment_remaining'] ?? 0), 2),
            'scope' => 'whole_invoice',
            'source' => 'erp',
            'checked_at' => (new OrderDeliveryRepo())->iso($e['payment_checked_at'] ?? null),
        ];
    }

    /**
     * Payment of several ERP sales (fmcg_erp_sales ids) in one query.
     *
     * @param list<int> $ids
     * @return array<int, array>
     */
    public function paymentsFor(array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $out = [];
        foreach ($this->select("SELECT id, payment_status, payment_amount, payment_paid, payment_remaining, payment_checked_at FROM fmcg_erp_sales WHERE id IN ({$marks})", $ids) as $r) {
            $out[(int) $r['id']] = self::payment($r);
        }
        return $out;
    }

    /** The full sale for the details screen. */
    public function detail(int $id): ?array
    {
        $e = $this->first('SELECT * FROM fmcg_erp_sales WHERE id = ? AND erp_removed_at IS NULL LIMIT 1', [$id]);
        if (!$e) {
            return null;
        }
        $orders = new OrderDeliveryRepo();
        $d = $this->deliveryRow($id) ?? [];
        $items = $this->lines((string) $e['items']);
        $orderDate = (string) $e['sale_date'];
        $appPandi = trim((string) ($d['pandi_name'] ?? ''));
        $appAdda = trim((string) ($d['adda_name'] ?? ''));
        $erpPandi = (string) ($e['erp_pandi_name'] ?? '');
        $erpAdda = (string) ($e['erp_adda_name'] ?? '');
        return [
            'id' => (int) $e['id'],
            'key' => 'erp-' . (int) $e['id'],
            'origin' => 'erp',
            'code' => (string) $e['invoice_no'],
            'status' => (string) $e['erp_status'],
            'source' => 'erp',
            'erp' => [
                'sale_id' => (int) $e['erp_sale_id'],
                'invoice_no' => (string) $e['invoice_no'],
                'offline_no' => (string) ($e['offline_no'] ?? ''),
                'vehicle' => (string) ($e['vehicle'] ?? ''),
                'remarks' => (string) ($e['remarks'] ?? ''),
                'pandi_name' => $erpPandi,
                'pandi_phone' => (string) ($e['erp_pandi_phone'] ?? ''),
                'adda_name' => $erpAdda,
                'synced_at' => $orders->iso($e['synced_at'] ?? null),
                // >0: the invoice also has other companies' lines, which this app does not show.
                'other_company_lines' => (int) ($e['other_company_lines'] ?? 0),
            ],
            'placed_at' => $orders->iso($e['erp_created_at'] ?? null),
            'order_date' => $orderDate,
            'delivery_date' => (string) ($d['delivery_date'] ?? ''),
            'effective_date' => $orderDate, // the list's day: the invoice date, never the delivery date
            'today' => $orders->businessToday(),
            // The ERP invoice's own net total for the WHOLE invoice (every line, every company).
            // There is no England-only amount: line prices are not copied from the ERP.
            'total' => round((float) $e['net_total'], 2),
            'total_scope' => 'whole_invoice',
            // This invoice's own payment status from the ERP (status "" = unknown).
            'payment' => self::payment($e),
            'note' => (string) ($e['remarks'] ?? ''),
            'customer' => [
                'name' => (string) ($e['customer_name'] ?? ''),
                'phone' => OrderDeliveryRepo::normalizePhone((string) ($e['customer_phone'] ?? '')),
                'address' => (string) ($e['customer_address'] ?? ''),
                'city' => (string) ($e['city'] ?? ''),
            ],
            'items' => array_map(function (array $it): array {
                if (isset($it['unit'])) {
                    $it['unit'] = OrderDeliveryRepo::normalizeUnit((string) $it['unit']);
                }
                return $it;
            }, $items),
            'items_count' => count($items),
            'pandi_name' => $appPandi !== '' ? $appPandi : $erpPandi,
            'adda_name' => $appAdda !== '' ? $appAdda : $erpAdda,
            'pandi_from_erp' => $appPandi === '' && $erpPandi !== '',
            'adda_from_erp' => $appAdda === '' && $erpAdda !== '',
        ] + $this->builtyInfo($id, $d) + [
            'history' => [],
        ];
    }

    /** Builty URLs only: front_url / back_url (absolute signed URL or ""). */
    public function builtyInfo(int $id, ?array $d): array
    {
        return (new OrderDeliveryRepo())->builtyUrls($id, $d, 'app.erp.builty.image');
    }

    public function upsert(int $id, array $values): void
    {
        $now = gmdate('Y-m-d H:i:s');
        DB::transaction(function () use ($id, $values, $now) {
            if ($this->scalar('SELECT 1 FROM fmcg_erp_sale_deliveries WHERE erp_sale_id = ? LIMIT 1', [$id])) {
                DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->update($values + ['updated_at' => $now]);
            } else {
                DB::table('fmcg_erp_sale_deliveries')->insert($values + ['erp_sale_id' => $id, 'created_at' => $now, 'updated_at' => $now]);
            }
        });
    }
}
