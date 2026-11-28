<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\ErpBuiltyPush;
use Illuminate\Console\Command;

/**
 * php artisan erp:push-builty [--all] [--limit=50]
 *
 * Link the Builty photos of ERP sales (taken in the England Orders app) to the ERP sale's
 * Attachments where the ERP does not have them yet: photos uploaded before this link existed,
 * or while the ERP was unreachable — and the photos of England orders a staff member has linked to an ERP
 * invoice. Each side is sent once; already-linked photos are skipped.
 * --all also retries ones that failed in the last few minutes.
 */
class PushErpBuilty extends Command
{
    protected $signature = 'erp:push-builty {--all : Also retry photos that failed a moment ago} {--limit=50 : At most this many sales}';
    protected $description = 'Link England Orders Builty photos of ERP sales to the ERP sale Attachments';

    public function handle(ErpBuiltyPush $push): int
    {
        if (!$push->enabled()) {
            $this->warn('ERP link is not configured (ERP_SALES_URL / ERP_SALES_TOKEN). Nothing to do.');
            return self::SUCCESS;
        }
        $done = $push->pushPending(max(1, (int) $this->option('limit')), (bool) $this->option('all'));
        $failed = 0;
        foreach ($done as $key => $r) {
            [$kind, $id] = explode(':', (string) $key, 2) + [1 => ''];
            $this->line(($kind === 'order' ? "England order #{$id} (linked)" : "ERP sale #{$id}") . ': ' . json_encode($r));
            foreach ($r as $v) {
                if (is_string($v) && str_starts_with($v, 'failed')) $failed++;
            }
        }
        $this->info(count($done) . ' sale(s) checked, ' . $failed . ' side(s) failed.');
        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
