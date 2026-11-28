<?php

declare(strict_types=1);

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * Keeps fmcg_erp_sales — the staff app's read-only copy of posted Accountrix ERP sales —
 * in step with the ERP's feed (GET {ERP}/api/integrations/england/sales*).
 *
 *  - Incremental: the ERP lists sales changed after a cursor (updated_at + id); every
 *    sale is upserted by its ERP id, so a sale is never copied twice and an edit in the
 *    ERP (lines, customer, total) replaces the copy.
 *  - History (erp:backfill-sales): pages through EVERY sale the ERP feeds, oldest change first, with its own
 *    resumable cursor (state row `erp_sales_backfill`), in batches, under the same lock as the sync. Rows are
 *    upserted by ERP sale id like any other run (never a second copy); a row whose ERP updated_at is unchanged
 *    is left as it is. A backfill never marks anything removed and never announces anything (18 Nov 2026).
 *  - Staff inbox: a newly copied sale is announced only when the ERP created it after (or at most
 *    `announce_window_hours` before) the previous successful sync — so history that becomes visible later
 *    (an ERP cutoff removed, a backfill, a healed old invoice) is never announced, by any path.
 *  - Safety: an incomplete sale is never written (the run stops instead); an id list that is empty or would
 *    hide many copies at once is not applied (the deletion check pauses and the error is recorded).
 *  - Deletions: the ERP's id list (whole history by default; `reconcile_days` > 0 narrows it) is compared with the copy;
 *    a sale the ERP no longer lists is marked erp_removed_at (hidden from the app). The
 *    delivery details and Builty images recorded against it are kept, and it reappears
 *    if the ERP lists it again.
 *  - Read-only towards the ERP's sales; writes only fmcg_erp_sales and fmcg_sync_state here. After a
 *    good run it also sends any Builty photo the ERP does not have yet (App\Services\ErpBuiltyPush),
 *    which only adds the photo to that sale's Attachments in the ERP.
 *  - Invoice payment (20 Nov 2026): the ERP's own payment status of each invoice (payment_* columns), from the
 *    sale payload and a rotating refresh (refreshPayments) — receipts and applications do not touch the sale.
 *  - Never throws to a caller that only wants a refresh (maybeRun): an unreachable ERP
 *    leaves the last good copy in place and records the error.
 */
class ErpSalesSync
{
    public const STATE = 'erp_sales';
    public const BACKFILL_STATE = 'erp_sales_backfill';
    /** State row of the invoice payment refresh (20 Nov 2026). */
    public const PAYMENT_STATE = 'erp_payments';
    /** Invoice payment statuses the ERP reports (App\Services\CustomerAccounts in the ERP). */
    public const PAYMENT_STATUSES = ['paid', 'partial', 'unpaid'];
    /** Sale ids per request to the ERP's payments endpoint (its limit). */
    private const PAYMENT_CHUNK = 200;
    private const PAGE = 100;
    private const BACKFILL_PAGE = 200; // the ERP feed's max_limit
    /** "Every date" for the ERP's ids endpoint, which needs a Y-m-d. */
    private const BEGINNING = '1900-01-01';

    /** True while a history backfill writes: nothing is announced, unchanged rows are not rewritten. */
    private bool $historical = false;
    /** What the last upserts did: inserted / updated / unchanged. */
    private array $tally = ['inserted' => 0, 'updated' => 0, 'unchanged' => 0];
    /** UTC: sales created in the ERP before this are history, never announced (set per run). */
    private ?string $announceFrom = null;

    public function enabled(): bool
    {
        return $this->url() !== '' && (string) config('fmcg.erp_sales.token') !== '';
    }

    private function url(): string
    {
        return rtrim((string) config('fmcg.erp_sales.url'), '/');
    }

    /** What the app is told about the ERP source (shown when it is off or failing). */
    public function status(): array
    {
        $s = $this->state();
        return [
            'enabled' => $this->enabled(),
            'last_success_at' => $this->iso($s['last_success_at'] ?? null),
            'last_attempt_at' => $this->iso($s['last_attempt_at'] ?? null),
            'ok' => $this->enabled() && empty($s['last_error']),
            'error' => $this->enabled() && !empty($s['last_error']) ? 'erp_unreachable' : null,
        ];
    }

    /** Refresh if the last attempt is older than sync_seconds. Never throws. */
    public function maybeRun(): void
    {
        if (!$this->enabled()) {
            return;
        }
        $s = $this->state();
        $every = max(10, (int) config('fmcg.erp_sales.sync_seconds', 60));
        if (!empty($s['last_attempt_at']) && CarbonImmutable::parse($s['last_attempt_at'], 'UTC')->addSeconds($every)->isFuture()) {
            return;
        }
        try {
            $this->run();
        } catch (Throwable $e) {
            report($e);
        }
    }

    /** Set per run: only a run that continues from an earlier cursor announces new invoices. */
    private bool $announceNew = false;

    /**
     * One sync run. Returns a summary; throws only when the ERP is unreachable or answers
     * something that is not the feed (after recording the error).
     *
     * @return array{fetched:int, upserted:int, removed:int, restored:int, healed:int, pages:int, reconciled:bool}
     */
    public function run(bool $forceReconcile = false): array
    {
        if (!$this->enabled()) {
            throw new RuntimeException('ERP sales feed is not configured (ERP_SALES_URL / ERP_SALES_TOKEN).');
        }
        $lock = Cache::lock('fmcg-erp-sales-sync', 120);
        if (!$lock->get()) {
            return ['fetched' => 0, 'upserted' => 0, 'removed' => 0, 'restored' => 0, 'pages' => 0, 'reconciled' => false, 'skipped' => 'running'];
        }
        $summary = ['fetched' => 0, 'upserted' => 0, 'removed' => 0, 'restored' => 0, 'healed' => 0, 'pages' => 0, 'reconciled' => false];
        try {
            $this->saveState(['last_attempt_at' => $this->now()]);
            $state = $this->state();
            $since = (string) ($state['cursor_since'] ?? '');
            // Staff inbox: announce only invoices that are new since an earlier sync. The very first
            // run copies the ERP's history and must not flood the inbox with old invoices.
            $this->announceNew = $since !== '';
            // Only sales the ERP created after the previous successful sync (less a safety window for late
            // commits and short outages) are news; anything older that appears now is history.
            $prev = (string) ($state['last_success_at'] ?? '');
            $this->announceFrom = $prev !== ''
                ? CarbonImmutable::parse($prev, 'UTC')->subHours(max(1, (int) config('fmcg.erp_sales.announce_window_hours', 24)))->format('Y-m-d H:i:s')
                : null;
            $afterId = (int) ($state['cursor_after_id'] ?? 0);
            $maxPages = max(1, (int) config('fmcg.erp_sales.max_pages', 20));
            // The saved cursor only ever moves forward.
            $cursor = [$since, $afterId];
            // A sale saved in the ERP just before another one can reach the feed after it: its database
            // transaction commits later, with an updated_at earlier than the cursor the other sale moved on to.
            // Each run therefore reads again from a little before the cursor (lookback). Sales already copied
            // are only refreshed — every sale is upserted by its ERP sale id, never by customer — so nothing is
            // copied or announced twice. The reconcile below also fetches any listed sale that is still missing.
            if ($since !== '') {
                $lookback = max(0, (int) config('fmcg.erp_sales.lookback_seconds', 900));
                $since = CarbonImmutable::parse($since)->subSeconds($lookback)->format('Y-m-d H:i:s');
                $afterId = 0;
            }

            do {
                $query = ['limit' => self::PAGE] + ($since !== '' ? ['since' => $since, 'after_id' => $afterId] : []);
                $data = $this->get('/api/integrations/england/sales', $query);
                $this->checkBackfillPage($data, $since, $afterId);
                foreach ($data['sales'] as $sale) {
                    $summary['upserted'] += $this->upsert($sale);
                }
                $summary['fetched'] += count($data['sales']);
                $summary['pages']++;
                if (!empty($data['next']['since'])) {
                    $since = (string) $data['next']['since'];
                    $afterId = (int) ($data['next']['after_id'] ?? 0);
                    if ($cursor[0] === '' || strcmp($since, $cursor[0]) > 0 || ($since === $cursor[0] && $afterId > $cursor[1])) {
                        $cursor = [$since, $afterId];
                        $this->saveState(['cursor_since' => $since, 'cursor_after_id' => $afterId]);
                    }
                }
            } while (!empty($data['has_more']) && $summary['pages'] < $maxPages);

            $last = $state['last_reconciled_at'] ?? null;
            $every = max(1, (int) config('fmcg.erp_sales.reconcile_minutes', 2));
            if ($forceReconcile || !$last || CarbonImmutable::parse($last, 'UTC')->addMinutes($every)->isPast()) {
                [$summary['removed'], $summary['restored'], $summary['healed'], $blocked] = $this->reconcile();
                $summary['reconciled'] = true;
                $summary['removal_blocked'] = $blocked;
                $this->saveState(['last_reconciled_at' => $this->now()]);
            }
            // Invoice payment status (20 Nov 2026). A receipt or an "apply credit" in the ERP does not change the
            // sale itself, so the incremental feed above never re-sends it; the payment refresh re-reads every
            // copied invoice's payment, a batch per run. It never fails the sales sync.
            $summary['payments'] = $this->refreshPayments();
            $this->saveState(['last_success_at' => $this->now(), 'last_error' => null]);
            if (!empty($summary['removal_blocked'])) {
                // New invoices still arrive; only the deletion check is paused, visibly.
                $this->saveState(['last_error' => 'Deletion check paused: the ERP id list would hide ' . $summary['removal_blocked']
                    . ' invoice(s) at once. Nothing was hidden. Check the ERP feed (tenant, company, ENGLAND_SYNC_FROM).']);
            }
            // Builty photos the ERP does not have yet (an upload while the ERP was unreachable) — a few per run.
            try {
                $summary['builty_linked'] = count(app(ErpBuiltyPush::class)->pushPending(10));
            } catch (Throwable $e) {
                report($e);
            }
            return $summary;
        } catch (Throwable $e) {
            $this->saveState(['last_error' => mb_substr($e->getMessage(), 0, 500)]);
            Log::warning('ERP sales sync failed (the last good copy is kept; the next run retries): ' . mb_substr($e->getMessage(), 0, 300));
            throw $e;
        } finally {
            $this->announceNew = false;
            $this->announceFrom = null;
            $lock->release();
        }
    }

    /**
     * Compare the copy with the ERP's id list for the window: mark copies the ERP no longer lists as removed,
     * restore ones it lists again, and fetch (one by one, a few per run) any listed sale that is not in the
     * copy at all — so a sale the incremental feed skipped for any reason still arrives.
     *
     * @return array{0:int, 1:int, 2:int, 3:int} removed, restored, healed, hides refused by the guard
     */
    private function reconcile(): array
    {
        // Whole history by default (reconcile_days = 0): no date before which deletions or missing sales
        // go unnoticed. A positive reconcile_days narrows the check to that many recent days.
        $days = (int) config('fmcg.erp_sales.reconcile_days', 0);
        $from = $days > 0
            ? CarbonImmutable::now((string) config('fmcg.business_timezone', 'Asia/Karachi'))->subDays($days)->toDateString()
            : self::BEGINNING;
        $data = $this->get('/api/integrations/england/sales/ids', ['from' => $from]);
        if (!isset($data['ids']) || !is_array($data['ids'])) {
            throw new RuntimeException('The ERP answered without an id list.');
        }
        // The answer must be the list that was asked for, complete.
        if (isset($data['from']) && (string) $data['from'] !== $from) {
            throw new RuntimeException('The ERP id list is for another period (' . mb_substr((string) $data['from'], 0, 20) . ').');
        }
        if (isset($data['count']) && (int) $data['count'] !== count($data['ids'])) {
            throw new RuntimeException('The ERP id list is incomplete (' . count($data['ids']) . ' of ' . (int) $data['count'] . ').');
        }
        foreach ($data['ids'] as $v) {
            if (!is_int($v) && !(is_string($v) && ctype_digit($v))) {
                throw new RuntimeException('The ERP id list contains something that is not a sale id.');
            }
        }
        $live = array_flip(array_map('intval', $data['ids']));
        $removed = 0;
        $restored = 0;
        $now = $this->now();
        $rows = DB::table('fmcg_erp_sales')->where('sale_date', '>=', $from)->get(['id', 'erp_sale_id', 'erp_removed_at']);
        $active = $rows->whereNull('erp_removed_at');
        $toHide = $active->filter(fn ($r) => !isset($live[(int) $r->erp_sale_id]));
        // Guard: an empty list, or one that would hide many copies at once (a misconfigured or half-answering
        // ERP, an ENGLAND_SYNC_FROM added later), is never applied. Real deletions are a few at a time.
        $blocked = 0;
        $maxCount = max(0, (int) config('fmcg.erp_sales.hide_guard_count', 3));
        $maxShare = (float) config('fmcg.erp_sales.hide_guard_share', 0.2);
        if ($toHide->isNotEmpty() && (!$live || ($toHide->count() > $maxCount && $toHide->count() > $active->count() * $maxShare))) {
            $blocked = $toHide->count();
            Log::warning("ERP sales sync: the id list would hide {$blocked} of {$active->count()} invoices at once — not applied.");
            $toHide = collect();
        }
        foreach ($toHide as $row) {
            DB::table('fmcg_erp_sales')->where('id', $row->id)->update(['erp_removed_at' => $now, 'updated_at' => $now]);
            $removed++;
        }
        foreach ($rows as $row) {
            if ($row->erp_removed_at !== null && isset($live[(int) $row->erp_sale_id])) {
                DB::table('fmcg_erp_sales')->where('id', $row->id)->update(['erp_removed_at' => null, 'updated_at' => $now]);
                $restored++;
            }
        }
        $known = DB::table('fmcg_erp_sales')->whereIn('erp_sale_id', array_keys($live))->pluck('erp_sale_id')
            ->map(fn ($v) => (int) $v)->all();
        $missing = array_values(array_diff(array_keys($live), $known));
        $healed = 0;
        foreach (array_slice($missing, 0, max(0, (int) config('fmcg.erp_sales.heal_per_run', 20))) as $erpId) {
            try {
                $sale = $this->get('/api/integrations/england/sales/' . (int) $erpId, [])['sale'] ?? null;
                if (is_array($sale) && (int) ($sale['id'] ?? 0) === (int) $erpId) {
                    $healed += $this->upsert($sale);
                }
            } catch (Throwable $e) {
                // Left for the next run; logged without the token.
                Log::warning("ERP sale {$erpId} is listed by the ERP but could not be fetched yet: " . mb_substr($e->getMessage(), 0, 200));
            }
        }
        if ($missing) {
            Log::info('ERP sales sync: ' . count($missing) . ' listed sale(s) were missing from the copy; fetched ' . $healed . '.');
        }
        return [$removed, $restored, $healed, $blocked];
    }

    /**
     * Copy the ERP's whole sales history (erp:backfill-sales). Pages through the feed from its very first sale,
     * BACKFILL_PAGE at a time, and saves its own cursor after every page, so a stopped run continues where it
     * ended. Each page holds the sync lock only while it is written. Nothing is announced.
     *
     * @return array{pages:int, fetched:int, inserted:int, updated:int, unchanged:int, done:bool, cursor:?string}
     */
    public function backfill(int $maxPages = 50, bool $restart = false, int $pauseMs = 0): array
    {
        if (!$this->enabled()) {
            throw new RuntimeException('ERP sales feed is not configured (ERP_SALES_URL / ERP_SALES_TOKEN).');
        }
        // One backfill at a time: a second run (or a --restart) never interleaves with one in progress.
        $runLock = Cache::lock('fmcg-erp-sales-backfill', 3600);
        if (!$runLock->get()) {
            throw new RuntimeException('Another ERP backfill is running. Nothing was changed.');
        }
        try {
            return $this->backfillPages($maxPages, $restart, $pauseMs);
        } finally {
            $runLock->release();
        }
    }

    private function backfillPages(int $maxPages, bool $restart, int $pauseMs): array
    {
        if ($restart) {
            $this->saveState(['cursor_since' => null, 'cursor_after_id' => 0, 'last_success_at' => null], self::BACKFILL_STATE);
        }
        $this->tally = ['inserted' => 0, 'updated' => 0, 'unchanged' => 0];
        $summary = ['pages' => 0, 'fetched' => 0, 'done' => false];
        $state = $this->state(self::BACKFILL_STATE);
        $since = (string) ($state['cursor_since'] ?? '');
        $afterId = (int) ($state['cursor_after_id'] ?? 0);
        $this->saveState(['last_attempt_at' => $this->now()], self::BACKFILL_STATE);
        try {
            while ($summary['pages'] < max(1, $maxPages)) {
                $query = ['limit' => self::BACKFILL_PAGE] + ($since !== '' ? ['since' => $since, 'after_id' => $afterId] : []);
                $data = $this->get('/api/integrations/england/sales', $query);
                $this->checkBackfillPage($data, $since, $afterId);
                $lock = Cache::lock('fmcg-erp-sales-sync', 120);
                $lock->block(60); // the regular sync never runs at the same time
                try {
                    $this->historical = true;
                    DB::transaction(function () use ($data) {
                        foreach ($data['sales'] as $sale) {
                            $this->upsert((array) $sale);
                        }
                    });
                } finally {
                    $this->historical = false;
                    $lock->release();
                }
                $summary['pages']++;
                $summary['fetched'] += count($data['sales']);
                if (!empty($data['next']['since'])) {
                    $since = (string) $data['next']['since'];
                    $afterId = (int) ($data['next']['after_id'] ?? 0);
                    $this->saveState(['cursor_since' => $since, 'cursor_after_id' => $afterId], self::BACKFILL_STATE);
                }
                if (empty($data['has_more'])) {
                    $summary['done'] = true;
                    $this->saveState(['last_success_at' => $this->now(), 'last_error' => null], self::BACKFILL_STATE);
                    break;
                }
                if ($pauseMs > 0) {
                    usleep($pauseMs * 1000); // stay well inside the ERP's 60 requests a minute
                }
            }
        } catch (Throwable $e) {
            $this->saveState(['last_error' => mb_substr($e->getMessage(), 0, 500)], self::BACKFILL_STATE);
            throw $e;
        }
        return $summary + $this->tally + ['cursor' => $since !== '' ? $since . '#' . $afterId : null];
    }

    /**
     * A backfill page is written only when it is a whole, consistent answer: a list of sale objects, each with
     * the fields a copy needs; when more pages follow, a cursor that moves forward. Anything else stops the
     * run before a single row is written, with the saved cursor unchanged.
     */
    private function checkBackfillPage(array $data, string $since, int $afterId): void
    {
        if (!isset($data['sales']) || !is_array($data['sales']) || !array_is_list($data['sales'])) {
            throw new RuntimeException('The ERP answered without a sales list.');
        }
        foreach ($data['sales'] as $sale) {
            if (!is_array($sale)) {
                throw new RuntimeException('The ERP sales list contains something that is not a sale.');
            }
            $this->assertCompleteSale($sale);
        }
        if (count($data['sales']) > self::BACKFILL_PAGE) {
            throw new RuntimeException('The ERP sent a longer page than asked for.');
        }
        $more = !empty($data['has_more']);
        if (!$data['sales']) {
            if ($more) {
                throw new RuntimeException('The ERP said more sales follow but sent an empty page.');
            }
            return;
        }
        $next = $data['next'] ?? null;
        $nextSince = is_array($next) ? (string) ($next['since'] ?? '') : '';
        if ($nextSince === '') {
            throw new RuntimeException('The ERP sent sales without a cursor to continue from.');
        }
        $nextAfter = (int) ($next['after_id'] ?? 0);
        if ($since !== '' && (strcmp($nextSince, $since) < 0 || ($nextSince === $since && $nextAfter <= $afterId))) {
            throw new RuntimeException('The ERP cursor did not move forward (' . mb_substr($nextSince, 0, 32) . '#' . $nextAfter . ').');
        }
    }

    /** Every field a copy is built from must be present: a partial sale would blank a good copy. */
    private function assertCompleteSale(array $s): void
    {
        $id = (int) ($s['id'] ?? 0);
        foreach (['id', 'invoice_no', 'date', 'status', 'net_total', 'customer', 'items', 'updated_at'] as $k) {
            if (!array_key_exists($k, $s)) {
                throw new RuntimeException("ERP sale {$id} is incomplete (no {$k}); nothing was written.");
            }
        }
        if (!is_array($s['customer']) || !is_array($s['items']) || !is_numeric($s['net_total'])
            || !preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $s['date']) || $id <= 0 || trim((string) $s['invoice_no']) === '') {
            throw new RuntimeException("ERP sale {$id} has an invalid field; nothing was written.");
        }
    }

    /**
     * Read-only preview for erp:backfill-sales --dry-run: how many sales the ERP feeds in total, how many of
     * those this copy already has, and how many it is missing. Writes nothing.
     *
     * @return array{erp_total:int, copied:int, missing:int, oldest_copied:?string, backfill:array}
     */
    public function backfillPreview(): array
    {
        if (!$this->enabled()) {
            throw new RuntimeException('ERP sales feed is not configured (ERP_SALES_URL / ERP_SALES_TOKEN).');
        }
        $data = $this->get('/api/integrations/england/sales/ids', ['from' => self::BEGINNING]);
        $ids = array_map('intval', (array) ($data['ids'] ?? []));
        $known = DB::table('fmcg_erp_sales')->whereIn('erp_sale_id', $ids ?: [0])->count();
        $state = $this->state(self::BACKFILL_STATE);
        return [
            'erp_total' => count($ids),
            'copied' => $known,
            'missing' => count($ids) - $known,
            'oldest_copied' => DB::table('fmcg_erp_sales')->min('sale_date'),
            'backfill' => [
                'started_at' => $state['created_at'] ?? null,
                'cursor' => $state['cursor_since'] ?? null,
                'finished_at' => $state['last_success_at'] ?? null,
                'last_error' => $state['last_error'] ?? null,
            ],
        ];
    }

    /**
     * Whether a sale just copied is news for the staff inbox: created in the ERP after the previous successful
     * sync (less announce_window_hours for late commits / short outages). History that only becomes visible now —
     * an ERP cutoff removed, a backfill, an old invoice healed or edited — was created long before and is not
     * announced, whichever path copies it. A sale with no ERP creation time falls back to its invoice date.
     */
    private function isNews(?string $erpCreatedUtc, string $saleDate): bool
    {
        if ($this->announceFrom === null) {
            return true;
        }
        if ($erpCreatedUtc) {
            return strcmp($erpCreatedUtc, $this->announceFrom) >= 0;
        }
        $day = CarbonImmutable::parse($this->announceFrom, 'UTC')->setTimezone((string) config('fmcg.business_timezone', 'Asia/Karachi'))->toDateString();
        return strcmp($saleDate, $day) >= 0;
    }

    /** Insert or refresh one ERP sale. Returns 1 when a row was written. */
    public function upsert(array $s): int
    {
        $erpId = (int) ($s['id'] ?? 0);
        $invoice = trim((string) ($s['invoice_no'] ?? ''));
        $date = (string) ($s['date'] ?? '');
        if ($erpId <= 0 || $invoice === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return 0; // not a sale this app can show; never guess
        }
        $this->assertCompleteSale($s); // a partial answer must never blank a good copy
        $items = array_values(array_map(fn ($l) => $this->line((array) $l), (array) ($s['items'] ?? [])));
        $now = $this->now();
        $values = [
            'erp_business_id' => isset($s['business_id']) ? (int) $s['business_id'] : null,
            'invoice_no' => mb_substr($invoice, 0, 64),
            'offline_no' => isset($s['offline_no']) && $s['offline_no'] !== '' ? mb_substr((string) $s['offline_no'], 0, 64) : null,
            'sale_date' => $date,
            'erp_status' => mb_substr((string) ($s['status'] ?? 'posted'), 0, 20),
            'net_total' => round((float) ($s['net_total'] ?? 0), 2),
            'erp_customer_id' => isset($s['customer']['id']) ? (int) $s['customer']['id'] : null,
            'customer_name' => $this->str($s['customer']['name'] ?? null, 255),
            'customer_phone' => $this->str($s['customer']['phone'] ?? null, 40),
            'customer_address' => $this->str($s['customer']['address'] ?? null, 255),
            'city' => $this->str($s['city'] ?? null, 120),
            'erp_pandi_name' => $this->str($s['pandi_name'] ?? null, 120),
            'erp_pandi_phone' => $this->str($s['pandi_phone'] ?? null, 40),
            'erp_adda_name' => $this->str($s['adda_name'] ?? null, 120),
            'vehicle' => $this->str($s['vehicle'] ?? null, 120),
            'remarks' => isset($s['remarks']) && $s['remarks'] !== '' ? (string) $s['remarks'] : null,
            'items' => json_encode($items, JSON_UNESCAPED_UNICODE),
            'items_count' => count($items),
            // Lines of other companies on a mixed invoice: not sent, only counted by the ERP.
            'other_company_lines' => max(0, (int) ($s['other_company_lines'] ?? 0)),
            'erp_created_at' => $this->utc($s['created_at'] ?? null),
            'erp_updated_at' => $this->utc($s['updated_at'] ?? null),
            'erp_removed_at' => null,
            'synced_at' => $now,
            'updated_at' => $now,
        ];
        // Invoice payment (20 Nov 2026): only when the ERP sends the field. An older ERP that does not send it
        // leaves whatever payment the copy already has (NULL = unknown); `payment: null` from the ERP = unknown.
        if (array_key_exists('payment', $s)) {
            $values += $this->paymentValues($s['payment'], $erpId) + ['payment_checked_at' => $now];
        }
        $existing = DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpId)->first(['id', 'erp_updated_at', 'erp_removed_at']);
        if ($existing) {
            // History backfill: a copy the ERP has not changed since is left exactly as it is.
            if ($this->historical && $existing->erp_removed_at === null && $values['erp_updated_at'] !== null
                && (string) $existing->erp_updated_at === $values['erp_updated_at']) {
                $this->tally['unchanged']++;
                return 0;
            }
            DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpId)->update($values);
            $this->tally['updated']++;
        } else {
            $localId = (int) DB::table('fmcg_erp_sales')->insertGetId($values + ['erp_sale_id' => $erpId, 'created_at' => $now]);
            $this->tally['inserted']++;
            if ($this->announceNew && !$this->historical && $this->isNews($values['erp_created_at'], $date)) {
                app(StaffNotifications::class)->erpSaleCreated($localId, $erpId, $values['invoice_no'], $values['customer_name'], $values['city'], $date);
            }
        }
        return 1;
    }

    /**
     * Re-read the payment status of copied ERP invoices (GET {ERP}/api/integrations/england/sales/payments?ids=).
     *
     * Payments change without the sale changing: a receipt applied to the invoice, "Apply credit", an application
     * undone or adjusted, a receipt deleted. None of these moves the sale's updated_at, so the incremental feed
     * never sends them again. This refresh asks the ERP for the CURRENT payment of up to payment_refresh_max
     * invoices per run, the ones checked longest ago first (never checked first), so every copied invoice is
     * re-checked in rotation however old it is, and a reverted payment (receipt deleted) is noticed too.
     *
     * Writes ONLY the payment_* columns of fmcg_erp_sales. Never throws: an ERP without the endpoint (not updated
     * yet) or unreachable leaves the last known payment in place and records the reason in the erp_payments state.
     *
     * @return array{checked:int, changed:int, requests:int, skipped?:string, error?:string}
     */
    public function refreshPayments(bool $force = false): array
    {
        $out = ['checked' => 0, 'changed' => 0, 'requests' => 0];
        $max = (int) config('fmcg.erp_sales.payment_refresh_max', 1000);
        if (!$this->enabled() || $max <= 0) {
            return $out + ['skipped' => 'off'];
        }
        $state = $this->state(self::PAYMENT_STATE);
        $every = max(1, (int) config('fmcg.erp_sales.payment_refresh_minutes', 2));
        if (!$force && !empty($state['last_attempt_at']) && CarbonImmutable::parse($state['last_attempt_at'], 'UTC')->addMinutes($every)->isFuture()) {
            return $out + ['skipped' => 'not_due'];
        }
        $this->saveState(['last_attempt_at' => $this->now()], self::PAYMENT_STATE);
        try {
            $ids = DB::table('fmcg_erp_sales')->whereNull('erp_removed_at')
                ->orderByRaw('CASE WHEN payment_checked_at IS NULL THEN 0 ELSE 1 END')
                ->orderBy('payment_checked_at')->orderByDesc('sale_date')->orderByDesc('erp_sale_id')
                ->limit($max)->pluck('erp_sale_id')->map(fn ($v) => (int) $v)->all();
            foreach (array_chunk($ids, self::PAYMENT_CHUNK) as $chunk) {
                $data = $this->get('/api/integrations/england/sales/payments', ['ids' => implode(',', $chunk)]);
                $out['requests']++;
                [$checked, $changed] = $this->applyPayments($data, $chunk);
                $out['checked'] += $checked;
                $out['changed'] += $changed;
            }
            $this->saveState(['last_success_at' => $this->now(), 'last_error' => null], self::PAYMENT_STATE);
        } catch (Throwable $e) {
            // The copy keeps the last payment the ERP confirmed; nothing is guessed. Retried next run.
            $this->saveState(['last_error' => mb_substr($e->getMessage(), 0, 500)], self::PAYMENT_STATE);
            Log::warning('ERP payment refresh failed (last known payments kept): ' . mb_substr($e->getMessage(), 0, 300));
            $out['error'] = mb_substr($e->getMessage(), 0, 200);
        }
        return $out;
    }

    /**
     * Store one answer of the payments endpoint. The whole answer is checked before anything is written: a list of
     * {id, payment} for ids that were asked for only. Ids the ERP no longer feeds (`missing`) are left as they are —
     * the deletion check of the sales sync decides about those.
     *
     * @param list<int> $asked
     * @return array{0:int, 1:int} checked, changed
     */
    private function applyPayments(array $data, array $asked): array
    {
        if (!isset($data['payments']) || !is_array($data['payments']) || !array_is_list($data['payments'])) {
            throw new RuntimeException('The ERP answered without a payments list.');
        }
        $askedSet = array_flip($asked);
        $rows = [];
        foreach ($data['payments'] as $p) {
            $id = is_array($p) ? (int) ($p['id'] ?? 0) : 0;
            if ($id <= 0 || !isset($askedSet[$id]) || !array_key_exists('payment', $p)) {
                throw new RuntimeException('The ERP payments list contains an entry that was not asked for.');
            }
            $rows[$id] = $p['payment'];
        }
        $now = $this->now();
        $current = DB::table('fmcg_erp_sales')->whereIn('erp_sale_id', array_keys($rows) ?: [0])
            ->get(['erp_sale_id', 'payment_status', 'payment_amount', 'payment_paid', 'payment_remaining'])->keyBy('erp_sale_id');
        $checked = $changed = 0;
        foreach ($rows as $id => $payment) {
            $values = $this->paymentValues($payment, $id);
            $was = $current[$id] ?? null;
            if (!$was) {
                continue;
            }
            $differs = $was->payment_status !== $values['payment_status']
                || !$this->sameMoney($was->payment_amount, $values['payment_amount'])
                || !$this->sameMoney($was->payment_paid, $values['payment_paid'])
                || !$this->sameMoney($was->payment_remaining, $values['payment_remaining']);
            DB::table('fmcg_erp_sales')->where('erp_sale_id', $id)
                ->update($values + ['payment_checked_at' => $now] + ($differs ? ['updated_at' => $now] : []));
            $checked++;
            $changed += (int) $differs;
        }
        return [$checked, $changed];
    }

    /**
     * The payment_* columns for one ERP payment object, exactly as the ERP reported it. Anything that is not a
     * whole, valid answer (no object, an unknown status, a missing or non-numeric amount) is stored as NULL =
     * "payment unknown" — the app then shows no payment colour. A status is never derived or guessed here.
     */
    private function paymentValues(mixed $p, int $erpId): array
    {
        $none = ['payment_status' => null, 'payment_amount' => null, 'payment_paid' => null, 'payment_remaining' => null];
        if ($p === null) {
            return $none;
        }
        $status = is_array($p) ? (string) ($p['status'] ?? '') : '';
        $nums = is_array($p) ? [$p['amount'] ?? null, $p['paid'] ?? null, $p['remaining'] ?? null] : [];
        if (!in_array($status, self::PAYMENT_STATUSES, true) || count(array_filter($nums, 'is_numeric')) !== 3) {
            Log::warning("ERP sale {$erpId}: payment data not usable (stored as unknown).");
            return $none;
        }
        return [
            'payment_status' => $status,
            'payment_amount' => round((float) $nums[0], 2),
            'payment_paid' => round((float) $nums[1], 2),
            'payment_remaining' => round((float) $nums[2], 2),
        ];
    }

    private function sameMoney(mixed $a, mixed $b): bool
    {
        if ($a === null || $b === null) {
            return $a === $b;
        }
        return abs((float) $a - (float) $b) < 0.005;
    }

    /**
     * One ERP line as the app shows it: name, packing and the quantity in the units it was
     * sold in (e.g. "2 CTN + 5 PCS", bonus apart). Prices are not copied.
     */
    private function line(array $l): array
    {
        $packQty = (float) ($l['pack_qty'] ?? 0);
        $unitQty = (float) ($l['unit_qty'] ?? 0);
        $bonus = (float) ($l['bonus_qty'] ?? 0);
        $packUnit = (string) ($l['pack_unit'] ?? '') ?: 'CTN';
        $unit = (string) ($l['unit'] ?? '') ?: 'PCS';
        $parts = [];
        if ($packQty > 0) {
            $parts[] = $this->num($packQty) . ' ' . $packUnit;
        }
        if ($unitQty > 0) {
            $parts[] = $this->num($unitQty) . ' ' . $unit;
        }
        // The main quantity/unit pair keeps the shape of a website order line.
        [$qty, $mainUnit] = $packQty > 0 ? [$packQty, $packUnit] : [$unitQty, $unit];
        // Sold in one of the product's own units (Piece / Box / Carton): show that unit and count,
        // e.g. "2 Carton", not the piece total the ERP keeps for stock.
        $saleUnit = trim((string) ($l['sale_unit'] ?? ''));
        if ($saleUnit !== '' && isset($l['sale_unit_qty'])) {
            $qty = (float) $l['sale_unit_qty'];
            $mainUnit = mb_substr($saleUnit, 0, 30);
            $parts = $qty > 0 ? [$this->num($qty) . ' ' . $mainUnit] : [];
            $unit = 'pcs'; // bonus is always counted in pieces
        }
        return [
            'id' => (int) ($l['id'] ?? 0),
            'name' => (string) ($l['name'] ?? ''),
            'urdu_name' => isset($l['urdu_name']) && $l['urdu_name'] !== '' ? (string) $l['urdu_name'] : null,
            'sub' => (string) ($l['packing'] ?? ''),
            'unit' => $mainUnit,
            'qty' => $this->num($qty),
            'qty_text' => $parts ? implode(' + ', $parts) : '0 ' . $unit,
            'bonus' => $bonus > 0 ? $this->num($bonus) . ' ' . $unit : null,
            'type' => (string) ($l['type'] ?? 'sale'),
        ];
    }

    private function num(float $v): int|float
    {
        return fmod($v, 1.0) === 0.0 ? (int) $v : round($v, 3);
    }

    /** GET a feed endpoint; returns its `data`. */
    private function get(string $path, array $query): array
    {
        $res = Http::withToken((string) config('fmcg.erp_sales.token'))
            ->acceptJson()
            ->timeout(max(2, (int) config('fmcg.erp_sales.timeout', 8)))
            ->get($this->url() . $path, $query);
        if (!$res->successful()) {
            throw new RuntimeException('ERP sales feed answered HTTP ' . $res->status() . '.');
        }
        $json = $res->json();
        if (!is_array($json) || ($json['ok'] ?? null) !== true || !is_array($json['data'] ?? null)) {
            throw new RuntimeException('ERP sales feed answered something that is not the feed.');
        }
        return $json['data'];
    }

    private function state(string $name = self::STATE): array
    {
        $row = DB::table('fmcg_sync_state')->where('name', $name)->first();
        return $row ? (array) $row : [];
    }

    private function saveState(array $values, string $name = self::STATE): void
    {
        $now = $this->now();
        if (DB::table('fmcg_sync_state')->where('name', $name)->exists()) {
            DB::table('fmcg_sync_state')->where('name', $name)->update($values + ['updated_at' => $now]);
        } else {
            DB::table('fmcg_sync_state')->insert($values + ['name' => $name, 'created_at' => $now, 'updated_at' => $now]);
        }
    }

    private function now(): string
    {
        return CarbonImmutable::now('UTC')->format('Y-m-d H:i:s');
    }

    private function utc(mixed $v): ?string
    {
        if (!is_string($v) || $v === '') {
            return null;
        }
        try {
            return CarbonImmutable::parse($v)->utc()->format('Y-m-d H:i:s');
        } catch (Throwable) {
            return null;
        }
    }

    private function iso(?string $utc): ?string
    {
        return $utc ? CarbonImmutable::parse($utc, 'UTC')->toIso8601String() : null;
    }

    private function str(mixed $v, int $max): ?string
    {
        $v = trim((string) ($v ?? ''));
        return $v === '' ? null : mb_substr($v, 0, $max);
    }
}
