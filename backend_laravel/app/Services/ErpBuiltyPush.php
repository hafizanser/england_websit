<?php

declare(strict_types=1);

namespace App\Services;

use App\Repositories\ErpSaleRepo;
use App\Support\SlipStorage;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Sends the Builty photo of an ERP sale (taken in the England Orders app) to that sale in the
 * Accountrix ERP, where it appears in the sale record's Attachments.
 *
 *  - The real file: the stored image is sent byte for byte with its sha256; the ERP checks the hash
 *    and keeps the file unchanged. No second, different copy and no substitute image is made.
 *  - The right sale: the ERP sale id comes from the ERP's own feed (fmcg_erp_sales.erp_sale_id), and the
 *    ERP accepts it only for a sale its feed lists (same tenant / business / companies).
 *  - Exactly once: per side the hash the ERP confirmed is kept (slip_erp_sha256, builty_back_erp_sha256);
 *    a side is sent only while its photo's hash differs, so a retry or a re-sync never duplicates it, and
 *    the ERP itself keeps one attachment per sale and side.
 *  - Never in the way: the photo is saved in the app first; sending runs after the app has its answer, and
 *    a failure is only recorded (erp_link_error) and retried later by pending() (on the next ERP sync and by
 *    `php artisan erp:push-builty`). Off while ERP_SALES_URL / ERP_SALES_TOKEN are not set.
 *
 *  - England orders (website / admin, e.g. ENG-1024) reach an ERP sale ONLY through an explicit link made by
 *    staff in the app (fmcg_order_erp_links, App\Repositories\OrderErpLinkRepo). Never by matching customer,
 *    phone, date, total or invoice number. Unlinked orders' photos are simply not sent (they stay on the order).
 *    A linked order's side is not sent while the ERP sale has its own photo of that side (taken on the ERP
 *    invoice's own card), which always wins — so the two can never keep replacing each other in the ERP.
 *
 * Uses the same server-to-server URL and token as the sales feed (config fmcg.erp_sales).
 *
 * First sync is explicit (13 Nov 2026). Photos an ERP sale already had before this sender was deployed
 * ("historical": erp_link_attempted_at is still NULL) are NEVER sent by the schedule or by the ERP sync.
 * Automatically sent are only:
 *  - a photo right after it is uploaded on an ERP sale's card (push() from the upload), and its retries;
 *  - photos of an England order right after staff link it to its ERP invoice, or upload on a linked order,
 *    and their retries (links exist only after deployment, each made explicitly).
 * Historical photos go only by an operator's command: one chosen sale first
 * (`erp:push-builty --sale=<ERP sale id>` / `--invoice=<no>`), then, after approval, the rest
 * (`erp:push-builty --backfill --confirm=<count from --dry-run>`). `--dry-run` lists every photo that would
 * be sent and its target ERP sale id, and sends and writes nothing.
 */
class ErpBuiltyPush
{
    public const RETRY_SECONDS = 120;

    public function enabled(): bool
    {
        return $this->url() !== '' && (string) config('fmcg.erp_sales.token') !== '';
    }

    private function url(): string
    {
        return rtrim((string) config('fmcg.erp_sales.url'), '/');
    }

    /**
     * Send what is still missing in the ERP for one ERP sale (fmcg_erp_sales.id). Returns per side
     * 'sent' | 'unchanged' | 'none' | 'failed: …'. Never throws.
     */
    public function push(int $localSaleId): array
    {
        $out = [];
        if (!$this->enabled()) {
            return ['skipped' => 'not_configured'];
        }
        $sale = DB::table('fmcg_erp_sales')->where('id', $localSaleId)->first(['id', 'erp_sale_id', 'erp_removed_at']);
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $localSaleId)->first();
        if (!$sale || !$d) {
            return ['skipped' => 'no_builty'];
        }
        if ($sale->erp_removed_at) {
            return ['skipped' => 'sale_removed_in_erp'];
        }
        $d = (array) $d;
        $errors = [];
        // Claim the attempt first: if this process is cut off mid-send, the row is still in the (paced) retry
        // queue instead of looking like a photo that was never tried (which only an operator may send).
        DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $localSaleId)->update([
            'erp_link_attempted_at' => CarbonImmutable::now('UTC')->format('Y-m-d H:i:s'),
            'erp_link_error' => 'sending (not confirmed yet)',
        ]);
        foreach (ErpSaleRepo::SIDES as $side => $col) {
            $path = $d[$col['path']] ?? null;
            $sha = (string) ($d[$col['sha256']] ?? '');
            $confirmedCol = $side === 'front' ? 'slip_erp_sha256' : 'builty_back_erp_sha256';
            if (!$path || $sha === '') {
                $out[$side] = 'none';
                continue;
            }
            if (($d[$confirmedCol] ?? null) === $sha) {
                $out[$side] = 'unchanged';
                continue;
            }
            try {
                $this->send((int) $sale->erp_sale_id, $side, (string) $path, $sha, (string) ($d[$col['mime']] ?? 'image/jpeg'), null, $d[$col['uploaded_at']] ?? null);
                // Only the side just confirmed, and only if the photo was not replaced meanwhile.
                DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $localSaleId)->where($col['sha256'], $sha)
                    ->update([$confirmedCol => $sha]);
                $out[$side] = 'sent';
            } catch (Throwable $e) {
                $errors[] = $side . ': ' . $e->getMessage();
                $out[$side] = 'failed: ' . $e->getMessage();
            }
        }
        DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $localSaleId)->update([
            'erp_link_attempted_at' => CarbonImmutable::now('UTC')->format('Y-m-d H:i:s'),
            'erp_link_error' => $errors ? mb_substr(implode(' | ', $errors), 0, 500) : null,
        ]);

        return $out;
    }

    /** ERP sales (deliveries) with a photo side the ERP has not confirmed yet. */
    private function unsentSales()
    {
        return DB::table('fmcg_erp_sale_deliveries as d')
            ->join('fmcg_erp_sales as s', 's.id', '=', 'd.erp_sale_id')
            ->whereNull('s.erp_removed_at')
            ->where(function ($w) {
                $w->where(fn ($x) => $x->whereNotNull('d.slip_path')->whereNotNull('d.slip_sha256')
                    ->where(fn ($y) => $y->whereNull('d.slip_erp_sha256')->orWhereColumn('d.slip_erp_sha256', '!=', 'd.slip_sha256')))
                  ->orWhere(fn ($x) => $x->whereNotNull('d.builty_back_path')->whereNotNull('d.builty_back_sha256')
                    ->where(fn ($y) => $y->whereNull('d.builty_back_erp_sha256')->orWhereColumn('d.builty_back_erp_sha256', '!=', 'd.builty_back_sha256')));
            });
    }

    /**
     * The automatic queue: ERP sales whose photo was already tried after deployment (an upload's send that
     * failed, was cut off, or a photo replaced since) — oldest first; a failed one is retried at most every
     * RETRY_SECONDS (all of them with $all). HISTORICAL photos (never tried) are never in here: see historical().
     *
     * @return list<int> fmcg_erp_sales.id
     */
    public function pending(int $limit = 20, bool $all = false): array
    {
        $q = $this->unsentSales()->whereNotNull('d.erp_link_attempted_at');
        if (!$all) {
            $before = CarbonImmutable::now('UTC')->subSeconds(self::RETRY_SECONDS)->format('Y-m-d H:i:s');
            $q->where(fn ($w) => $w->where('d.erp_link_attempted_at', '<', $before)->orWhereNull('d.erp_link_error'));
        }

        return $q->orderBy('d.updated_at')->limit(max(1, $limit))->pluck('d.erp_sale_id')->map(fn ($v) => (int) $v)->all();
    }

    /**
     * Historical photos: ERP sales with a photo that was never tried (taken before this sender was deployed,
     * or while it was not configured). Sent only by an operator: pushHistorical() after explicit approval.
     *
     * @return list<int> fmcg_erp_sales.id, oldest first
     */
    public function historical(?int $limit = null): array
    {
        $q = $this->unsentSales()->whereNull('d.erp_link_attempted_at')->orderBy('d.updated_at')->orderBy('d.erp_sale_id');
        if ($limit !== null) {
            $q->limit(max(1, $limit));
        }
        return $q->pluck('d.erp_sale_id')->map(fn ($v) => (int) $v)->all();
    }

    public function historicalCount(): int
    {
        return $this->unsentSales()->whereNull('d.erp_link_attempted_at')->count();
    }

    /**
     * The automatic run (schedule and ERP sync), bounded: retries of ERP sales' photos tried after deployment
     * (keys "sale:<fmcg_erp_sales.id>") and linked England orders' photos (keys "order:<fmcg_orders.id>").
     * Never sends historical photos. Never throws.
     */
    public function pushPending(int $limit = 10, bool $all = false): array
    {
        $done = [];
        if (!$this->enabled()) {
            return $done;
        }
        foreach ($this->pending($limit, $all) as $id) {
            $done['sale:' . $id] = $this->push($id);
        }
        foreach ($this->pendingLinked($limit, $all) as $orderId) {
            $done['order:' . $orderId] = $this->pushLinked($orderId);
        }
        return $done;
    }

    /** Operator-approved backfill of historical photos, oldest first, at most $limit sales. Never throws. */
    public function pushHistorical(int $limit): array
    {
        $done = [];
        if (!$this->enabled()) {
            return $done;
        }
        foreach ($this->historical($limit) as $id) {
            $done['sale:' . $id] = $this->push($id);
        }
        return $done;
    }

    /**
     * Dry run: every photo side that would be sent, and where to. Reads only; sends and writes nothing.
     * Groups: "retry" (automatic queue), "historical" (needs --backfill approval), "linked" (linked England
     * orders, automatic), "selected" (one chosen sale / order, all sides with their state).
     *
     * @param array{sale?:int, order?:int} $only one local ERP sale (fmcg_erp_sales.id) or one England order
     * @return list<array{group:string, kind:string, england_id:int, code:string, invoice_no:string, target_erp_sale_id:int, side:string, sha256:string, file:string, state:string, last_error:?string}>
     */
    public function plan(array $only = []): array
    {
        $rows = [];
        $file = function (?string $path): string {
            $abs = $path ? SlipStorage::absolute($path) : null;
            return $abs && is_file($abs) ? 'ok ' . filesize($abs) . ' B' : 'MISSING';
        };
        $saleIds = isset($only['sale']) ? [(int) $only['sale']] : (isset($only['order']) ? [] : $this->unsentSales()->pluck('d.erp_sale_id')->all());
        foreach ($saleIds as $localId) {
            $s = DB::table('fmcg_erp_sales')->where('id', $localId)->first(['id', 'erp_sale_id', 'invoice_no', 'erp_removed_at']);
            $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $localId)->first();
            if (!$s) {
                continue;
            }
            $d = $d ? (array) $d : [];
            $group = isset($only['sale']) ? 'selected' : (($d['erp_link_attempted_at'] ?? null) === null ? 'historical' : 'retry');
            foreach (ErpSaleRepo::SIDES as $side => $col) {
                $path = $d[$col['path']] ?? null;
                $sha = (string) ($d[$col['sha256']] ?? '');
                $confirmed = $d[$side === 'front' ? 'slip_erp_sha256' : 'builty_back_erp_sha256'] ?? null;
                $state = $s->erp_removed_at ? 'skip: removed in ERP' : (!$path || $sha === '' ? 'none' : ($confirmed === $sha ? 'unchanged (ERP has it)' : 'would send'));
                if ($group !== 'selected' && $state !== 'would send') {
                    continue;
                }
                $rows[] = ['group' => $group, 'kind' => 'erp_sale', 'england_id' => (int) $s->id, 'code' => 'Invoice ' . $s->invoice_no,
                    'invoice_no' => (string) $s->invoice_no, 'target_erp_sale_id' => (int) $s->erp_sale_id, 'side' => $side,
                    'sha256' => $sha, 'file' => $path ? $file((string) $path) : '-', 'state' => $state, 'last_error' => $d['erp_link_error'] ?? null];
            }
        }
        $links = DB::table('fmcg_order_erp_links');
        if (isset($only['order'])) {
            $links->where('order_id', (int) $only['order']);
        } elseif (isset($only['sale'])) {
            $links->whereRaw('1 = 0');
        }
        foreach ($links->orderBy('id')->get() as $l) {
            $s = DB::table('fmcg_erp_sales')->where('id', $l->erp_local_id)->first(['erp_sale_id', 'erp_removed_at']);
            $d = (array) (DB::table('fmcg_order_deliveries')->where('order_id', $l->order_id)->first() ?? []);
            $own = (array) (DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $l->erp_local_id)->first() ?? []);
            $code = (string) DB::table('fmcg_orders')->where('id', $l->order_id)->value('code');
            $stale = !$s || $s->erp_removed_at || (int) $s->erp_sale_id !== (int) $l->erp_sale_id;
            foreach (ErpSaleRepo::SIDES as $side => $col) {
                $path = $d[$col['path']] ?? null;
                $sha = (string) ($d[$col['sha256']] ?? '');
                $state = $stale ? 'skip: linked ERP sale removed or changed' : (!$path || $sha === '' ? 'none'
                    : (!empty($own[$col['path']]) ? 'skip: ERP sale has its own photo' : (($l->{$side . '_erp_sha256'} ?? null) === $sha ? 'unchanged (ERP has it)' : 'would send')));
                if (!isset($only['order']) && $state !== 'would send') {
                    continue;
                }
                $rows[] = ['group' => isset($only['order']) ? 'selected' : 'linked', 'kind' => 'linked_order', 'england_id' => (int) $l->order_id,
                    'code' => $code, 'invoice_no' => (string) $l->invoice_no, 'target_erp_sale_id' => (int) $l->erp_sale_id, 'side' => $side,
                    'sha256' => $sha, 'file' => $path ? $file((string) $path) : '-', 'state' => $state, 'last_error' => $l->sync_error];
            }
        }
        return $rows;
    }

    /**
     * Send the Builty photos of one LINKED England order (fmcg_orders.id) to the ERP sale it is linked to.
     * Per side: 'sent' | 'unchanged' | 'none' | 'erp_own' (the ERP sale has its own photo) | 'failed: …'.
     * Skipped entirely (nothing sent) when there is no link, or the ERP sale is gone or no longer has the
     * ERP sale id the link was made with. Never throws.
     */
    public function pushLinked(int $orderId): array
    {
        if (!$this->enabled()) {
            return ['skipped' => 'not_configured'];
        }
        $link = DB::table('fmcg_order_erp_links')->where('order_id', $orderId)->first();
        if (!$link) {
            return ['skipped' => 'not_linked'];
        }
        $sale = DB::table('fmcg_erp_sales')->where('id', $link->erp_local_id)->first(['id', 'erp_sale_id', 'erp_removed_at']);
        $now = CarbonImmutable::now('UTC')->format('Y-m-d H:i:s');
        if (!$sale || $sale->erp_removed_at || (int) $sale->erp_sale_id !== (int) $link->erp_sale_id) {
            DB::table('fmcg_order_erp_links')->where('id', $link->id)->update([
                'sync_attempted_at' => $now,
                'sync_error' => 'The linked ERP invoice is no longer in the ERP feed (removed or changed). Nothing was sent.',
            ]);
            return ['skipped' => 'erp_sale_unavailable'];
        }
        $d = DB::table('fmcg_order_deliveries')->where('order_id', $orderId)->first();
        $own = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $link->erp_local_id)->first();
        $code = (string) DB::table('fmcg_orders')->where('id', $orderId)->value('code');
        $out = [];
        $errors = [];
        foreach (ErpSaleRepo::SIDES as $side => $col) {
            $d = $d ? (array) $d : null;
            $path = $d[$col['path']] ?? null;
            $sha = (string) ($d[$col['sha256']] ?? '');
            $confirmedCol = $side . '_erp_sha256';
            if (!$path || $sha === '') {
                $out[$side] = 'none';
                continue;
            }
            if ($own && !empty(((array) $own)[$col['path']] ?? null)) {
                $out[$side] = 'erp_own';
                continue;
            }
            if (($link->{$confirmedCol} ?? null) === $sha) {
                $out[$side] = 'unchanged';
                continue;
            }
            try {
                $this->send((int) $sale->erp_sale_id, $side, (string) $path, $sha, (string) ($d[$col['mime']] ?? 'image/jpeg'), $code, $d[$col['uploaded_at']] ?? null);
                DB::table('fmcg_order_erp_links')->where('id', $link->id)->where('erp_local_id', $link->erp_local_id)
                    ->update([$confirmedCol => $sha]);
                $out[$side] = 'sent';
            } catch (Throwable $e) {
                $errors[] = $side . ': ' . $e->getMessage();
                $out[$side] = 'failed: ' . $e->getMessage();
            }
        }
        DB::table('fmcg_order_erp_links')->where('id', $link->id)->update([
            'sync_attempted_at' => $now,
            'sync_error' => $errors ? mb_substr(implode(' | ', $errors), 0, 500) : null,
        ]);
        return $out;
    }

    /**
     * Linked England orders with a photo the ERP has not confirmed through the link yet (oldest first),
     * leaving out sides the ERP sale has its own photo of. A failed one is retried at most every
     * RETRY_SECONDS (all of them with $all).
     *
     * @return list<int> fmcg_orders.id
     */
    public function pendingLinked(int $limit = 20, bool $all = false): array
    {
        $q = DB::table('fmcg_order_erp_links as l')
            ->join('fmcg_erp_sales as s', 's.id', '=', 'l.erp_local_id')
            ->join('fmcg_order_deliveries as d', 'd.order_id', '=', 'l.order_id')
            ->leftJoin('fmcg_erp_sale_deliveries as own', 'own.erp_sale_id', '=', 'l.erp_local_id')
            ->whereNull('s.erp_removed_at')
            ->whereColumn('s.erp_sale_id', 'l.erp_sale_id')
            ->where(function ($w) {
                $w->where(fn ($x) => $x->whereNotNull('d.slip_path')->whereNotNull('d.slip_sha256')->whereNull('own.slip_path')
                    ->where(fn ($y) => $y->whereNull('l.front_erp_sha256')->orWhereColumn('l.front_erp_sha256', '!=', 'd.slip_sha256')))
                  ->orWhere(fn ($x) => $x->whereNotNull('d.builty_back_path')->whereNotNull('d.builty_back_sha256')->whereNull('own.builty_back_path')
                    ->where(fn ($y) => $y->whereNull('l.back_erp_sha256')->orWhereColumn('l.back_erp_sha256', '!=', 'd.builty_back_sha256')));
            });
        if (!$all) {
            $before = CarbonImmutable::now('UTC')->subSeconds(self::RETRY_SECONDS)->format('Y-m-d H:i:s');
            $q->where(fn ($w) => $w->whereNull('l.sync_attempted_at')->orWhere('l.sync_attempted_at', '<', $before)->orWhereNull('l.sync_error'));
        }

        return $q->orderBy('l.updated_at')->limit(max(1, $limit))->pluck('l.order_id')->map(fn ($v) => (int) $v)->all();
    }

    private function send(int $erpSaleId, string $side, string $relative, string $sha, string $mime, ?string $sourceRef = null, ?string $uploadedAt = null): void
    {
        $abs = SlipStorage::absolute($relative);
        if (!$abs || !is_file($abs)) {
            throw new \RuntimeException('the stored photo file is missing');
        }
        $bytes = (string) file_get_contents($abs);
        if (!hash_equals($sha, hash('sha256', $bytes))) {
            throw new \RuntimeException('the stored photo does not match its recorded sha256');
        }
        $ext = ['image/png' => 'png', 'image/webp' => 'webp'][$mime] ?? 'jpg';
        $res = Http::withToken((string) config('fmcg.erp_sales.token'))
            ->acceptJson()
            ->timeout(max(5, (int) config('fmcg.erp_sales.timeout', 8) * 2))
            ->attach('image', $bytes, 'builty-' . $side . '.' . $ext, ['Content-Type' => $mime])
            ->post($this->url() . '/api/integrations/england/sales/' . $erpSaleId . '/builty/' . $side,
                // source_ref: the England order number, so the ERP names the photo after the order it came from.
                ['sha256' => $sha] + ($sourceRef !== null && $sourceRef !== '' ? ['source_ref' => $sourceRef] : [])
                // uploaded_at: when the photo was taken in the app (UTC, ISO 8601) — the ERP orders Current / History by it.
                + ($uploadedAt ? ['uploaded_at' => CarbonImmutable::parse($uploadedAt, 'UTC')->toIso8601String()] : []));
        $json = $res->json();
        if (!$res->successful() || !is_array($json) || ($json['ok'] ?? null) !== true
            || strtolower((string) ($json['data']['sha256'] ?? '')) !== $sha) {
            throw new \RuntimeException('ERP answered HTTP ' . $res->status() . (is_array($json) && isset($json['error']) ? ' (' . mb_substr((string) $json['error'], 0, 120) . ')' : ''));
        }
    }
}
