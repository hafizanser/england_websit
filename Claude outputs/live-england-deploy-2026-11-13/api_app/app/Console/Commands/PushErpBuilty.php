<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\ErpBuiltyPush;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * php artisan erp:push-builty                         the automatic run (also scheduled): retries only —
 *                                                     photos tried after deployment, and linked orders
 * php artisan erp:push-builty --dry-run               list what would be sent and to which ERP sale; sends nothing
 * php artisan erp:push-builty --sale=<ERP sale id>    one ERP sale only (the ERP's own sales.id), incl. old photos
 * php artisan erp:push-builty --invoice=<no>          the same, by invoice number
 * php artisan erp:push-builty --order=<id|ENG-xxxx>   one linked England order only
 * php artisan erp:push-builty --backfill --confirm=N  historical photos (uploaded before this sender existed);
 *                                                     N must be the historical count the dry run printed
 *
 * Add --dry-run to any of them to see the plan only. Each side is sent with its sha256 and only while the ERP
 * does not have that exact photo, so nothing is ever duplicated (see App\Services\ErpBuiltyPush).
 */
class PushErpBuilty extends Command
{
    protected $signature = 'erp:push-builty
        {--dry-run : List every photo that would be sent and its target ERP sale id; send and write nothing}
        {--sale= : Only this ERP sale (the ERP\'s own sale id), including photos uploaded before deployment}
        {--invoice= : Only the ERP sale with this invoice number}
        {--order= : Only this linked England order (fmcg_orders.id or ENG-xxxx)}
        {--backfill : Send historical photos (needs --confirm)}
        {--confirm= : For --backfill: the historical sale count shown by --dry-run}
        {--all : Also retry ones that failed a moment ago}
        {--limit=50 : At most this many sales}';
    protected $description = 'Send England Orders Builty photos to the ERP sale Attachments (automatic retries; one sale or a backfill only on request)';

    public function handle(ErpBuiltyPush $push): int
    {
        $picked = array_filter(['sale' => $this->option('sale'), 'invoice' => $this->option('invoice'), 'order' => $this->option('order')],
            fn ($v) => $v !== null && $v !== '');
        if (count($picked) > 1 || ($picked && $this->option('backfill'))) {
            $this->error('Use only one of --sale, --invoice, --order, --backfill.');
            return self::INVALID;
        }
        $limit = max(1, (int) $this->option('limit'));

        // Resolve the chosen ERP sale / order to England's local id (nothing is guessed).
        $only = [];
        if (isset($picked['sale']) || isset($picked['invoice'])) {
            $q = DB::table('fmcg_erp_sales')->whereNull('erp_removed_at');
            isset($picked['sale']) ? $q->where('erp_sale_id', (int) $picked['sale']) : $q->where('invoice_no', trim((string) $picked['invoice']));
            $found = $q->get(['id', 'erp_sale_id', 'invoice_no']);
            if ($found->count() !== 1) {
                $this->error($found->isEmpty() ? 'No ERP sale in the app matches that (or it was removed in the ERP). Nothing was sent.'
                    : 'More than one ERP sale matches that invoice number (ERP sale ids ' . $found->pluck('erp_sale_id')->implode(', ') . '). Use --sale. Nothing was sent.');
                return self::FAILURE;
            }
            $only = ['sale' => (int) $found[0]->id];
            $this->line("ERP sale {$found[0]->erp_sale_id} · Invoice {$found[0]->invoice_no} (England local id {$found[0]->id})");
        } elseif (isset($picked['order'])) {
            $v = strtoupper(trim((string) $picked['order']));
            // ENG-xxxx is the order's code (ShopOrderRepo::codeFor = ENG-(1000 + id)).
            $orderId = preg_match('/^ENG-(\d+)$/', $v, $m) ? ((int) DB::table('fmcg_orders')->where('code', $v)->value('id') ?: (int) $m[1] - 1000) : (int) $v;
            if ($orderId <= 0 || !DB::table('fmcg_order_erp_links')->where('order_id', $orderId)->exists()) {
                $this->error('That England order is not linked to an ERP invoice. Nothing was sent.');
                return self::FAILURE;
            }
            $only = ['order' => $orderId];
        }

        if ($this->option('dry-run')) {
            return $this->dryRun($push, $only);
        }
        if (!$push->enabled()) {
            $this->warn('ERP link is not configured (ERP_SALES_URL / ERP_SALES_TOKEN). Nothing to do.');
            return self::SUCCESS;
        }

        if (isset($only['sale'])) {
            $done = ['sale:' . $only['sale'] => $push->push($only['sale'])];
        } elseif (isset($only['order'])) {
            $done = ['order:' . $only['order'] => $push->pushLinked($only['order'])];
        } elseif ($this->option('backfill')) {
            $count = $push->historicalCount();
            if ((string) $this->option('confirm') !== (string) $count) {
                $this->error("Backfill not started: there are {$count} ERP sale(s) with historical photos. Run --dry-run, check the list, then pass --confirm={$count}.");
                return self::FAILURE;
            }
            $done = $push->pushHistorical($limit);
        } else {
            $done = $push->pushPending($limit, (bool) $this->option('all'));
        }

        $failed = 0;
        foreach ($done as $key => $r) {
            [$kind, $id] = explode(':', (string) $key, 2) + [1 => ''];
            $this->line(($kind === 'order' ? "England order #{$id} (linked)" : "ERP sale (local #{$id})") . ': ' . json_encode($r));
            foreach ($r as $v) {
                if (is_string($v) && str_starts_with($v, 'failed')) $failed++;
            }
        }
        $this->info(count($done) . ' sale(s) checked, ' . $failed . ' side(s) failed.');
        if ($this->option('backfill')) {
            $this->line($push->historicalCount() . ' ERP sale(s) with historical photos remain.');
        }
        return $failed ? self::FAILURE : self::SUCCESS;
    }

    private function dryRun(ErpBuiltyPush $push, array $only): int
    {
        $rows = $push->plan($only);
        $this->line('DRY RUN — nothing is sent and nothing is written.' . ($push->enabled() ? '' : ' (ERP link not configured: a real run would send nothing.)'));
        if ($rows) {
            $this->table(['Group', 'Kind', 'England id', 'Order / invoice', 'Target ERP sale id', 'Side', 'Photo sha256', 'Stored file', 'State', 'Last error'],
                array_map(fn ($r) => [$r['group'], $r['kind'], $r['england_id'], $r['code'], $r['target_erp_sale_id'], $r['side'],
                    $r['sha256'] !== '' ? substr($r['sha256'], 0, 12) . '…' : '-', $r['file'], $r['state'], $r['last_error'] ? mb_substr($r['last_error'], 0, 60) : ''], $rows));
        } else {
            $this->line('Nothing would be sent.');
        }
        if (!$only) {
            $send = fn ($g) => array_filter($rows, fn ($r) => $r['group'] === $g && $r['state'] === 'would send');
            $sales = fn ($g) => count(array_unique(array_column($send($g), 'england_id')));
            $this->line(sprintf('Automatic retry queue (sent by the schedule): %d sale(s), %d photo(s).', $sales('retry'), count($send('retry'))));
            $this->line(sprintf('Linked England orders (sent automatically): %d order(s), %d photo(s).', $sales('linked'), count($send('linked'))));
            $this->line(sprintf('Historical, NOT sent automatically: %d ERP sale(s), %d photo(s). After approval: erp:push-builty --backfill --confirm=%d',
                $push->historicalCount(), count($send('historical')), $push->historicalCount()));
        }
        return self::SUCCESS;
    }
}
