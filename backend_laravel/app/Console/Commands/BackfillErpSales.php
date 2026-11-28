<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\ErpSalesSync;
use Illuminate\Console\Command;
use Throwable;

/**
 * php artisan erp:backfill-sales [--dry-run] [--pages=50] [--pause=1000] [--restart]
 *
 * Copy the Accountrix ERP's WHOLE sales history into fmcg_erp_sales, whatever the invoice date
 * (18 Nov 2026). Resumable: each run continues from the cursor the last page saved. Read-only
 * towards the ERP. Never announces anything in the staff inbox, and never hides or removes a copy (the
 * deletion check belongs to the regular sync only). Each page is checked whole before anything is written;
 * an error, a rate limit (HTTP 429), a malformed page or a cursor that does not move forward stops the run
 * with the saved cursor unchanged — run it again to continue. Only one backfill runs at a time. Existing copies are matched
 * by ERP sale id (never a second row); a copy the ERP has not changed is left untouched, and the
 * delivery details, Builty photos and notes staff recorded (other tables) are never touched.
 *
 *   --dry-run   only report how many ERP sales exist, how many are copied and how many are missing
 *               (reads the ERP id list and the local tables; writes nothing, not even progress)
 *   --pages=N   at most N pages of 200 sales this run (default 50); run again to continue
 *   --pause=MS  pause between pages (default 1000 ms) to stay inside the ERP's request limit
 *   --restart   start again from the ERP's first sale (only the progress cursor is reset; every row stays)
 */
class BackfillErpSales extends Command
{
    protected $signature = 'erp:backfill-sales
        {--dry-run : Report only; write nothing}
        {--pages=50 : Pages of 200 sales to copy in this run}
        {--pause=1000 : Milliseconds to wait between pages}
        {--restart : Start again from the first ERP sale}';

    protected $description = 'Copy the whole Accountrix ERP sales history for the England Staff app (resumable, silent)';

    public function handle(ErpSalesSync $sync): int
    {
        if (!$sync->enabled()) {
            $this->warn('ERP sales feed is not configured (ERP_SALES_URL / ERP_SALES_TOKEN). Nothing to do.');
            return self::SUCCESS;
        }
        try {
            if ($this->option('dry-run')) {
                $p = $sync->backfillPreview();
                $this->info(sprintf('ERP feeds %d sale(s); %d already copied, %d missing. Oldest copied invoice date: %s.',
                    $p['erp_total'], $p['copied'], $p['missing'], $p['oldest_copied'] ?? '-'));
                $b = $p['backfill'];
                $this->line('Backfill: ' . ($b['started_at'] ? "started {$b['started_at']} UTC, cursor " . ($b['cursor'] ?? 'start')
                    . ($b['finished_at'] ? ", finished {$b['finished_at']} UTC" : ', not finished') : 'never started')
                    . ($b['last_error'] ? " (last error: {$b['last_error']})" : '') . '.');
                $this->line('Dry run: nothing was written.');
                return self::SUCCESS;
            }
            $s = $sync->backfill(max(1, (int) $this->option('pages')), (bool) $this->option('restart'), max(0, (int) $this->option('pause')));
        } catch (Throwable $e) {
            $this->error('ERP backfill stopped: ' . $e->getMessage() . ' — run the command again to continue from the saved cursor.');
            return self::FAILURE;
        }
        $this->info(sprintf('ERP backfill: %d page(s), %d sale(s) read — %d new, %d updated, %d unchanged. %s',
            $s['pages'], $s['fetched'], $s['inserted'], $s['updated'], $s['unchanged'],
            $s['done'] ? 'History complete.' : 'More to copy — run the command again to continue.'));
        return self::SUCCESS;
    }
}
