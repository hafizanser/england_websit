<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Services\ErpSalesSync;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Invoice payment status of ERP sales (20 Nov 2026): copied from the ERP feed's `payment` object, refreshed from
 * GET /api/integrations/england/sales/payments (receipts and applied credit do not change the sale), and returned
 * on the staff app's ERP cards and details as `payment` (null = unknown). The fake ERP below answers with the exact
 * shapes of the ERP's EnglandSalesController. Throw-away SQLite database, clearly labelled TEST records only.
 */
class ErpPaymentSyncTest extends TestCase
{
    use RefreshDatabase;

    private const ERP = 'https://erp.test/accountrix_erp';
    private const TOKEN = 'erp-feed-test-token';

    /** @var array<int, array> ERP sales the fake feed serves */
    private array $erpSales = [];
    /** ERP id => payment object the ERP currently works out (or null) — what /sales/payments answers. */
    private array $erpPayments = [];
    /** false = an ERP that has not been updated yet: no /sales/payments endpoint (404) and no `payment` in sales. */
    private bool $erpHasPayments = true;
    private array $paymentCalls = [];
    /** Optional fn(array $data): array — a misbehaving payments answer. */
    private $tamper = null;

    protected function setUp(): void
    {
        parent::setUp();
        if (!Schema::hasTable('personal_access_tokens')) {
            Schema::create('personal_access_tokens', function (Blueprint $t) {
                $t->id();
                $t->morphs('tokenable');
                $t->text('name');
                $t->string('token', 64)->unique();
                $t->text('abilities')->nullable();
                $t->timestamp('last_used_at')->nullable();
                $t->timestamp('expires_at')->nullable()->index();
                $t->timestamps();
            });
        }
        config([
            'fmcg.business_timezone' => 'Asia/Karachi',
            'fmcg.erp_sales.url' => self::ERP, 'fmcg.erp_sales.token' => self::TOKEN,
            'fmcg.erp_sales.sync_seconds' => 60, 'fmcg.erp_sales.reconcile_days' => 0,
            'fmcg.erp_sales.payment_refresh_minutes' => 2, 'fmcg.erp_sales.payment_refresh_max' => 1000,
        ]);
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-20 07:00:00', 'UTC')); // 12:00 Karachi
        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);

        // The SAME customer (ERP account 77) with three invoices in three different payment states.
        $this->erpSales = [
            601 => $this->erpSale(601, 'TEST-INV-601', '2026-11-20 09:00:00'),
            602 => $this->erpSale(602, 'TEST-INV-602', '2026-11-20 09:10:00'),
            603 => $this->erpSale(603, 'TEST-INV-603', '2026-11-20 09:20:00'),
        ];
        $this->erpPayments = [
            601 => $this->pay('paid', 10000, 10000),
            602 => $this->pay('partial', 10000, 4000),
            603 => $this->pay('unpaid', 10000, 0),
        ];
        Http::fake(fn (HttpRequest $r) => $this->feed($r));
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    /** An ERP payment object exactly as EnglandSalesController sends it. */
    private function pay(string $status, float $amount, float $paid): array
    {
        return ['status' => $status, 'amount' => $amount, 'paid' => $paid, 'remaining' => round($amount - $paid, 2),
            'on_invoice' => 0.0, 'applied' => $paid, 'scope' => 'whole_invoice'];
    }

    private function erpSale(int $id, string $invoice, string $updatedLocal): array
    {
        $iso = CarbonImmutable::parse($updatedLocal, 'Asia/Karachi')->toIso8601String();
        return [
            'id' => $id, 'business_id' => 1, 'invoice_no' => $invoice, 'offline_no' => null, 'date' => '2026-11-20', 'status' => 'posted',
            'net_total' => 10000.0, 'gross_total' => 10000.0, 'totals_scope' => 'whole_invoice', 'lines_on_invoice' => 1, 'other_company_lines' => 0,
            'customer' => ['id' => 77, 'name' => 'TEST Same Customer', 'phone' => '03217654321', 'address' => 'Akbari Mandi'],
            'city' => 'Multan', 'pandi_name' => null, 'pandi_phone' => null, 'adda_name' => 'TEST Adda', 'vehicle' => null, 'remarks' => null,
            'created_at' => $iso, 'updated_at' => $iso, 'posted_at' => null,
            'items' => [['id' => $id * 10, 'item_id' => 9, 'code' => null, 'name' => 'England Today Razor', 'urdu_name' => null, 'company_id' => 173,
                'type' => 'sale', 'packing' => '48 pcs/box', 'pack_unit' => 'CTN', 'unit' => 'PCS', 'pack_to_unit' => 576,
                'pack_qty' => 10, 'unit_qty' => 0, 'bonus_qty' => 0, 'base_qty' => 5760]],
            '_cursor' => $updatedLocal,
        ];
    }

    private function feed(HttpRequest $r)
    {
        if (($r->header('Authorization')[0] ?? '') !== 'Bearer ' . self::TOKEN) {
            return Http::response(['ok' => false, 'error' => 'Invalid integration token'], 401);
        }
        $url = parse_url($r->url());
        parse_str($url['query'] ?? '', $q);
        $sales = collect($this->erpSales)->sortBy([['_cursor', 'asc'], ['id', 'asc']])->values();
        $withPayment = fn (array $s) => $this->erpHasPayments
            ? array_diff_key($s, ['_cursor' => 1]) + ['payment' => $this->erpPayments[$s['id']] ?? null]
            : array_diff_key($s, ['_cursor' => 1]);

        if (str_ends_with($url['path'], '/sales/payments')) {
            $this->paymentCalls[] = $q['ids'] ?? '';
            if (!$this->erpHasPayments) {
                return Http::response(['message' => 'Not Found'], 404);
            }
            $ids = array_values(array_filter(array_map('intval', explode(',', (string) ($q['ids'] ?? '')))));
            $fed = array_values(array_filter($ids, fn ($id) => isset($this->erpSales[$id])));
            $data = ['payments' => array_map(fn ($id) => ['id' => $id, 'payment' => $this->erpPayments[$id] ?? null], $fed),
                'missing' => array_values(array_diff($ids, $fed))];
            return Http::response(['ok' => true, 'data' => $this->tamper ? ($this->tamper)($data) : $data]);
        }
        if (preg_match('#/api/integrations/england/sales/(\d+)$#', $url['path'], $m)) {
            $one = $this->erpSales[(int) $m[1]] ?? null;
            return $one ? Http::response(['ok' => true, 'data' => ['sale' => $withPayment($one)]]) : Http::response(['ok' => false], 404);
        }
        if (str_ends_with($url['path'], '/sales/ids')) {
            $ids = $sales->filter(fn ($s) => $s['date'] >= $q['from'])->pluck('id')->sort()->values()->all();
            return Http::response(['ok' => true, 'data' => ['from' => $q['from'], 'ids' => $ids, 'count' => count($ids)]]);
        }
        $since = $q['since'] ?? '';
        $after = (int) ($q['after_id'] ?? 0);
        $page = $sales->filter(fn ($s) => $since === '' || $s['_cursor'] > $since || ($s['_cursor'] === $since && $s['id'] > $after))->values();
        $out = $page->take((int) ($q['limit'] ?? 100));
        $last = $out->last();
        return Http::response(['ok' => true, 'data' => [
            'sales' => $out->map($withPayment)->values()->all(),
            'has_more' => $page->count() > $out->count(),
            'next' => $last ? ['since' => $last['_cursor'], 'after_id' => $last['id']] : null,
            'server_time' => now()->toIso8601String(),
        ]]);
    }

    private function api(string $uri)
    {
        static $token = null;
        $token = $this->postJson('/app/auth/login', ['username' => 'teamlead', 'password' => 'secret-pass'])->assertOk()->json('data.token');
        return $this->withHeader('Authorization', 'Bearer ' . $token)->getJson($uri)->assertOk();
    }

    private function row(int $erpId): object
    {
        return DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpId)->first();
    }

    private function localId(int $erpId): int
    {
        return (int) $this->row($erpId)->id;
    }

    /** A sync run as the scheduler would do it, some minutes later (so the payment refresh is due). */
    private function runLater(int $minutes = 3): array
    {
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addMinutes($minutes));
        return (new ErpSalesSync())->run();
    }

    // ------------------------------------------------------------------------------------------------------

    public function test_paid_partial_and_unpaid_invoices_of_the_same_customer_are_copied_and_returned_per_invoice(): void
    {
        (new ErpSalesSync())->run();
        $this->assertSame(['paid', 'partial', 'unpaid'], [$this->row(601)->payment_status, $this->row(602)->payment_status, $this->row(603)->payment_status]);
        $this->assertEquals([10000, 4000, 6000], [(float) $this->row(602)->payment_amount, (float) $this->row(602)->payment_paid, (float) $this->row(602)->payment_remaining]);

        $cards = collect($this->api('/app/orders?tab=today')->json('data'))->keyBy('code');
        $this->assertSame('paid', $cards['TEST-INV-601']['payment']['status']);
        $this->assertSame('partial', $cards['TEST-INV-602']['payment']['status']);
        $this->assertSame('unpaid', $cards['TEST-INV-603']['payment']['status']);
        $this->assertSame(['status' => 'partial', 'amount' => 10000, 'paid' => 4000, 'remaining' => 6000, 'scope' => 'whole_invoice', 'source' => 'erp'],
            array_diff_key(array_map(fn ($v) => is_float($v) && fmod($v, 1.0) === 0.0 ? (int) $v : $v, $cards['TEST-INV-602']['payment']), ['checked_at' => 1]));
        $this->assertNotNull($cards['TEST-INV-602']['payment']['checked_at']);

        $detail = $this->api('/app/erp-sales/' . $this->localId(602))->json('data');
        $this->assertSame('partial', $detail['payment']['status']);
        $this->assertEquals(6000, $detail['payment']['remaining']);
    }

    public function test_cards_keep_every_existing_field_and_website_orders_get_no_payment_field(): void
    {
        $c = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST Website Customer', 'phone' => '03001234567', 'address' => 'Shop 1', 'city' => 'Lahore']);
        DB::table('fmcg_orders')->insert(['code' => 'ENG-TEST-1', 'customer_id' => $c, 'status' => 'pending', 'subtotal' => 500, 'promo_discount' => 0,
            'item_discount' => 0, 'delivery' => 0, 'total' => 500, 'source' => 'website', 'placed_at' => '2026-11-20 06:00:00',
            'created_at' => '2026-11-20 06:00:00', 'updated_at' => '2026-11-20 06:00:00']);
        $cards = collect($this->api('/app/orders?tab=today')->json('data'));
        $web = $cards->firstWhere('origin', 'website');
        $erp = $cards->firstWhere('origin', 'erp');
        $this->assertArrayNotHasKey('payment', $web, 'website orders are unchanged');
        $before = ['id', 'key', 'origin', 'code', 'status', 'source', 'placed_at', 'order_date', 'delivery_date', 'effective_date',
            'customer', 'pandi_name', 'adda_name', 'items', 'items_count', 'front_url', 'back_url'];
        $this->assertSame(array_merge($before, ['payment']), array_keys($erp), 'only `payment` is added, at the end');
    }

    public function test_a_receipt_applied_later_reaches_the_app_without_the_sale_changing(): void
    {
        // No re-read window: proves the payment refresh alone carries the change (the feed does not re-send the sale).
        config(['fmcg.erp_sales.lookback_seconds' => 0]);
        (new ErpSalesSync())->run();
        $updatedBefore = (string) $this->row(602)->erp_updated_at;
        // In the ERP: a receipt of 6,000 is applied to invoice 602. The sale row (updated_at) does not change.
        $this->erpPayments[602] = $this->pay('paid', 10000, 10000);
        $s = $this->runLater();
        $this->assertSame(1, $s['payments']['changed']);
        $this->assertSame('paid', $this->row(602)->payment_status);
        $this->assertEquals(0, (float) $this->row(602)->payment_remaining);
        $this->assertSame($updatedBefore, (string) $this->row(602)->erp_updated_at, 'the copy of the sale itself is untouched');
        $this->assertSame('paid', collect($this->api('/app/orders?tab=today')->json('data'))->firstWhere('code', 'TEST-INV-602')['payment']['status']);
        // The other invoices of the same customer keep their own statuses.
        $this->assertSame(['paid', 'unpaid'], [$this->row(601)->payment_status, $this->row(603)->payment_status]);
    }

    public function test_an_application_undone_or_a_receipt_deleted_turns_the_invoice_back(): void
    {
        (new ErpSalesSync())->run();
        $this->erpPayments[601] = $this->pay('partial', 10000, 2500);   // application adjusted down
        $this->runLater();
        $this->assertSame('partial', $this->row(601)->payment_status);
        $this->erpPayments[601] = $this->pay('unpaid', 10000, 0);       // receipt deleted
        $this->runLater();
        $this->assertSame('unpaid', $this->row(601)->payment_status);
        $this->assertEquals(10000, (float) $this->row(601)->payment_remaining);
    }

    public function test_an_invoice_edit_that_the_feed_sends_again_also_carries_its_new_payment(): void
    {
        (new ErpSalesSync())->run();
        $this->erpSales[603]['net_total'] = 12000.0;
        $this->erpSales[603]['_cursor'] = '2026-11-20 11:00:00';
        $this->erpPayments[603] = $this->pay('partial', 12000, 2000);   // cash received on the edited invoice
        config(['fmcg.erp_sales.payment_refresh_max' => 0]);            // proves the sale payload alone carries it
        (new ErpSalesSync())->run();
        $this->assertSame(['partial', 10000.0], [$this->row(603)->payment_status, (float) $this->row(603)->payment_remaining]);
    }

    public function test_missing_or_unusable_payment_is_unknown_never_guessed(): void
    {
        $this->erpPayments[601] = null;                                                           // ERP: no figure for this invoice
        $this->erpPayments[602] = ['status' => 'unposted', 'amount' => 1, 'paid' => 0, 'remaining' => 1]; // not a card status
        $this->erpPayments[603] = ['status' => 'paid', 'amount' => 'x', 'paid' => 0, 'remaining' => 0];  // broken figures
        (new ErpSalesSync())->run();
        foreach ([601, 602, 603] as $id) {
            $r = $this->row($id);
            $this->assertNull($r->payment_status, "invoice {$id}");
            $this->assertNull($r->payment_paid);
        }
        foreach ($this->api('/app/orders?tab=today')->json('data') as $card) {
            $this->assertArrayHasKey('payment', $card);
            $this->assertSame('', $card['payment']['status'] ?? null, $card['code'] . ' shows no colour');
        }
        $this->assertSame('', $this->api('/app/erp-sales/' . $this->localId(601))->json('data.payment.status'));
    }

    public function test_an_erp_that_is_not_updated_yet_keeps_sync_working_and_payment_unknown(): void
    {
        $this->erpHasPayments = false;
        $s = (new ErpSalesSync())->run();
        $this->assertSame(3, $s['fetched'], 'sales still arrive');
        $this->assertArrayHasKey('error', $s['payments']);
        $this->assertNull($this->row(601)->payment_status);
        $this->assertNull(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::STATE)->value('last_error'), 'the sales sync itself is healthy');
        $this->assertNotNull(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::PAYMENT_STATE)->value('last_error'));
        $this->assertSame('', $this->api('/app/orders?tab=today')->json('data.0.payment.status'));
    }

    public function test_a_sale_resent_without_the_payment_field_keeps_the_last_known_payment(): void
    {
        (new ErpSalesSync())->run();
        $this->assertSame('partial', $this->row(602)->payment_status);
        // The ERP is rolled back to the old feed: no `payment` key, no endpoint. The sale is edited and re-sent.
        $this->erpHasPayments = false;
        $this->erpSales[602]['customer']['name'] = 'TEST Same Customer (edited)';
        $this->erpSales[602]['_cursor'] = '2026-11-20 11:30:00';
        $this->runLater();
        $this->assertSame('TEST Same Customer (edited)', $this->row(602)->customer_name);
        $this->assertSame('partial', $this->row(602)->payment_status, 'not blanked, not invented');
    }

    public function test_refresh_rotates_through_all_invoices_never_checked_first(): void
    {
        $this->erpHasPayments = false;
        (new ErpSalesSync())->run();                       // copied without payment (old ERP)
        $this->erpHasPayments = true;
        config(['fmcg.erp_sales.payment_refresh_max' => 2, 'fmcg.erp_sales.lookback_seconds' => 0]);
        $this->paymentCalls = [];
        $this->runLater();
        $this->assertCount(1, $this->paymentCalls);
        // 603 (at the cursor) was just re-sent by the feed with its payment; the refresh takes the two never checked.
        $this->assertEqualsCanonicalizing(['601', '602'], explode(',', $this->paymentCalls[0]));
        $this->assertSame(3, DB::table('fmcg_erp_sales')->whereNotNull('payment_status')->count());
        // Next run: the two checked longest ago come first (rotation), so no invoice is left behind.
        $this->paymentCalls = [];
        $this->runLater();
        $this->assertCount(2, explode(',', $this->paymentCalls[0]));
        $this->assertNotContains('603', explode(',', $this->paymentCalls[0]), '603 was confirmed most recently');
    }

    public function test_refresh_is_throttled_and_skips_invoices_hidden_after_deletion_in_the_erp(): void
    {
        (new ErpSalesSync())->run();
        $this->paymentCalls = [];
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addSeconds(61));
        (new ErpSalesSync())->run();
        $this->assertSame([], $this->paymentCalls, 'not again within payment_refresh_minutes');

        unset($this->erpSales[603]);
        (new ErpSalesSync())->run(true);                  // deletion check hides 603
        $this->assertNotNull($this->row(603)->erp_removed_at);
        $this->runLater();
        $this->assertNotContains('603', explode(',', end($this->paymentCalls)));
    }

    public function test_a_status_stale_for_a_day_is_still_shown_as_last_confirmed(): void
    {
        (new ErpSalesSync())->run();
        $this->assertSame('partial', collect($this->api('/app/orders?tab=all')->json('data'))->firstWhere('code', 'TEST-INV-602')['payment']['status']);
        // The ERP becomes unreachable / is rolled back: payments can no longer be re-confirmed.
        // Cards keep the last confirmed colour so every ERP order does not look "unknown" (iOS report 1 Dec 2026).
        $this->erpHasPayments = false;
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addHours(25));
        (new ErpSalesSync())->run();
        $this->assertSame('partial', $this->row(602)->payment_status, 'the last confirmed figure is kept in the copy');
        $this->assertSame('partial', collect($this->api('/app/orders?tab=all')->json('data'))->firstWhere('code', 'TEST-INV-602')['payment']['status']);
        $this->assertSame('partial', $this->api('/app/erp-sales/' . $this->localId(602))->json('data.payment.status'));
        // Confirmed again → still shown.
        $this->erpHasPayments = true;
        $this->runLater();
        $this->assertSame('partial', collect($this->api('/app/orders?tab=all')->json('data'))->firstWhere('code', 'TEST-INV-602')['payment']['status']);
    }

    public function test_an_answer_with_ids_that_were_not_asked_for_writes_nothing(): void
    {
        (new ErpSalesSync())->run();
        $this->erpPayments[601] = $this->pay('unpaid', 10000, 0);
        $this->tamper = fn ($d) => ['payments' => array_merge($d['payments'], [['id' => 999, 'payment' => $this->pay('paid', 1, 1)]]), 'missing' => []];
        $s = $this->runLater();
        $this->assertArrayHasKey('error', $s['payments']);
        $this->assertSame('paid', $this->row(601)->payment_status, 'nothing from that answer was stored');
        $this->assertSame(0, DB::table('fmcg_erp_sales')->where('erp_sale_id', 999)->count());
    }

    public function test_migration_rolls_back_and_forward_without_touching_existing_data(): void
    {
        (new ErpSalesSync())->run();
        DB::table('fmcg_erp_sale_deliveries')->insert(['erp_sale_id' => $this->localId(601), 'adda_name' => 'TEST kept', 'created_at' => now(), 'updated_at' => now()]);
        $before = DB::table('fmcg_erp_sales')->orderBy('id')->get(['id', 'erp_sale_id', 'invoice_no', 'net_total', 'items', 'customer_name'])->map(fn ($r) => (array) $r)->all();
        $migration = require base_path('database/migrations/2026_11_20_000001_add_payment_to_fmcg_erp_sales.php');

        $migration->down();
        foreach (['payment_status', 'payment_amount', 'payment_paid', 'payment_remaining', 'payment_checked_at'] as $col) {
            $this->assertFalse(Schema::hasColumn('fmcg_erp_sales', $col));
        }
        $this->assertSame($before, DB::table('fmcg_erp_sales')->orderBy('id')->get(['id', 'erp_sale_id', 'invoice_no', 'net_total', 'items', 'customer_name'])->map(fn ($r) => (array) $r)->all());
        $this->assertSame('TEST kept', DB::table('fmcg_erp_sale_deliveries')->value('adda_name'));

        $migration->up();
        $this->assertNull($this->row(601)->payment_status, 'new columns start empty = unknown');
        $this->assertSame($before, DB::table('fmcg_erp_sales')->orderBy('id')->get(['id', 'erp_sale_id', 'invoice_no', 'net_total', 'items', 'customer_name'])->map(fn ($r) => (array) $r)->all());
        $this->runLater();
        $this->assertSame('paid', $this->row(601)->payment_status, 'filled again by the next sync');
    }
}
