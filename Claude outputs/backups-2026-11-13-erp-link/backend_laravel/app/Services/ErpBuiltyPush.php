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
 * Uses the same server-to-server URL and token as the sales feed (config fmcg.erp_sales).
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
                $this->send((int) $sale->erp_sale_id, $side, (string) $path, $sha, (string) ($d[$col['mime']] ?? 'image/jpeg'));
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

    /**
     * ERP sales whose Builty photo the ERP does not have yet (new, replaced, or an earlier failure),
     * oldest first; a failed one is retried at most every RETRY_SECONDS (all of them with $all).
     *
     * @return list<int> fmcg_erp_sales.id
     */
    public function pending(int $limit = 20, bool $all = false): array
    {
        $q = DB::table('fmcg_erp_sale_deliveries as d')
            ->join('fmcg_erp_sales as s', 's.id', '=', 'd.erp_sale_id')
            ->whereNull('s.erp_removed_at')
            ->where(function ($w) {
                $w->where(fn ($x) => $x->whereNotNull('d.slip_path')->whereNotNull('d.slip_sha256')
                    ->where(fn ($y) => $y->whereNull('d.slip_erp_sha256')->orWhereColumn('d.slip_erp_sha256', '!=', 'd.slip_sha256')))
                  ->orWhere(fn ($x) => $x->whereNotNull('d.builty_back_path')->whereNotNull('d.builty_back_sha256')
                    ->where(fn ($y) => $y->whereNull('d.builty_back_erp_sha256')->orWhereColumn('d.builty_back_erp_sha256', '!=', 'd.builty_back_sha256')));
            });
        if (!$all) {
            $before = CarbonImmutable::now('UTC')->subSeconds(self::RETRY_SECONDS)->format('Y-m-d H:i:s');
            $q->where(fn ($w) => $w->whereNull('d.erp_link_attempted_at')->orWhere('d.erp_link_attempted_at', '<', $before)->orWhereNull('d.erp_link_error'));
        }

        return $q->orderBy('d.updated_at')->limit(max(1, $limit))->pluck('d.erp_sale_id')->map(fn ($v) => (int) $v)->all();
    }

    /** Send the pending ones (bounded). Never throws. */
    public function pushPending(int $limit = 10, bool $all = false): array
    {
        $done = [];
        if (!$this->enabled()) {
            return $done;
        }
        foreach ($this->pending($limit, $all) as $id) {
            $done[$id] = $this->push($id);
        }
        return $done;
    }

    private function send(int $erpSaleId, string $side, string $relative, string $sha, string $mime): void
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
            ->post($this->url() . '/api/integrations/england/sales/' . $erpSaleId . '/builty/' . $side, ['sha256' => $sha]);
        $json = $res->json();
        if (!$res->successful() || !is_array($json) || ($json['ok'] ?? null) !== true
            || strtolower((string) ($json['data']['sha256'] ?? '')) !== $sha) {
            throw new \RuntimeException('ERP answered HTTP ' . $res->status() . (is_array($json) && isset($json['error']) ? ' (' . mb_substr((string) $json['error'], 0, 120) . ')' : ''));
        }
    }
}
