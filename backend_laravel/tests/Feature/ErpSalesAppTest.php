<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Services\ErpSalesSync;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Accountrix ERP sales in the England Staff app: the sync from the ERP feed (faked here
 * with the feed's exact response shape), the combined website + ERP lists and tabs, the
 * ERP sale details, delivery/Pandi/Adda saving and Builty images for ERP sales.
 * Throw-away SQLite database with clearly labelled TEST records only.
 */
class ErpSalesAppTest extends TestCase
{
    use RefreshDatabase;

    private const ERP = 'https://erp.test/accountrix_erp';
    private const TOKEN = 'erp-feed-test-token';

    private string $slips;
    /** @var array<int, array> ERP sales the fake feed serves, by ERP id */
    private array $erpSales = [];
    private int $webToday;
    private bool $erpDown = false;
    /** The ERP's ENGLAND_SYNC_FROM: sales dated before it are not fed at all ('' = no cutoff). */
    private string $erpFrom = '';
    /** Every GET the fake ERP served (path + query), to check paging. */
    private array $erpGets = [];
    /** Optional fn(string $kind 'ids'|'sales', array $data, array $query): array — a misbehaving ERP. */
    private $erpTamper = null;
    /** Optional HTTP status the fake ERP answers list/id requests with (e.g. 429). */
    private ?int $erpStatus = null;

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
        $this->slips = sys_get_temp_dir() . '/slips-erp-' . uniqid();
        config([
            'fmcg.slips_path' => $this->slips, 'fmcg.business_timezone' => 'Asia/Karachi',
            'fmcg.erp_sales.url' => self::ERP, 'fmcg.erp_sales.token' => self::TOKEN,
            'fmcg.erp_sales.sync_seconds' => 60, 'fmcg.erp_sales.reconcile_days' => 120,
        ]);
        // 10:00 in Karachi on 4 Nov 2026.
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-04 05:00:00', 'UTC'));
        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);

        // One TEST website order placed today.
        $c = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST Website Customer', 'phone' => '03001234567', 'address' => 'Shop 1', 'city' => 'Lahore']);
        $this->webToday = DB::table('fmcg_orders')->insertGetId(['code' => 'TMP', 'customer_id' => $c, 'status' => 'pending',
            'subtotal' => 5000, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 5000,
            'source' => 'website', 'placed_at' => '2026-11-04 03:00:00', 'created_at' => '2026-11-04 03:00:00', 'updated_at' => '2026-11-04 03:00:00']);
        DB::table('fmcg_orders')->where('id', $this->webToday)->update(['code' => 'ENG-' . (1000 + $this->webToday)]);
        DB::table('fmcg_order_items')->insert(['order_id' => $this->webToday, 'product_id' => '7', 'name' => 'England Classic Razer', 'unit' => 'Carton',
            'qty' => 2, 'unit_price' => 2500, 'line_total' => 5000, 'discount' => 0]);

        // TEST ERP sales: today, tomorrow-dated, last week.
        $this->erpSales = [
            501 => $this->erpSale(501, 'TEST-INV-501', '2026-11-04', '2026-11-04 09:10:00'),
            502 => $this->erpSale(502, 'TEST-INV-502', '2026-11-05', '2026-11-04 09:20:00'),
            503 => $this->erpSale(503, 'TEST-INV-503', '2026-10-28', '2026-10-28 15:00:00'),
        ];
        Http::fake(fn (HttpRequest $r) => $this->feed($r));
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->slips);
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    /** One sale exactly as the ERP feed sends it (EnglandSalesController::load). */
    private function erpSale(int $id, string $invoice, string $date, string $updatedLocal): array
    {
        return [
            'id' => $id, 'business_id' => 1, 'invoice_no' => $invoice, 'offline_no' => null, 'date' => $date, 'status' => 'posted',
            'net_total' => 12345.5, 'gross_total' => 12345.5, 'totals_scope' => 'whole_invoice', 'lines_on_invoice' => 1, 'other_company_lines' => 0,
            'customer' => ['id' => 77, 'name' => 'TEST ERP Kiryana ' . $id, 'phone' => '03217654321', 'address' => 'Akbari Mandi'],
            'city' => 'Multan', 'pandi_name' => 'TEST ERP Pandi', 'pandi_phone' => '03001112233', 'adda_name' => 'TEST ERP Adda',
            'vehicle' => null, 'remarks' => null,
            'created_at' => CarbonImmutable::parse($updatedLocal, 'Asia/Karachi')->toIso8601String(),
            'updated_at' => CarbonImmutable::parse($updatedLocal, 'Asia/Karachi')->toIso8601String(),
            'posted_at' => null,
            'items' => [
                ['id' => $id * 10 + 1, 'item_id' => 9, 'code' => null, 'name' => 'England Today Razor', 'urdu_name' => 'ٹوڈے ریزر', 'company_id' => 173,
                    'type' => 'sale', 'packing' => '48 pcs/box', 'pack_unit' => 'CTN', 'unit' => 'PCS', 'pack_to_unit' => 576,
                    'pack_qty' => 2, 'unit_qty' => 5, 'bonus_qty' => 3, 'base_qty' => 1160],
            ],
            '_cursor' => $updatedLocal,
        ];
    }

    /** Builty photos the fake ERP holds: [erp sale id][side] => sha256, and every POST it received. */
    private array $erpBuilty = [];
    private array $erpBuiltyPosts = [];
    private array $erpShowCalls = [];

    /** The fake ERP feed, honouring the token, the cursor and the id list. */
    private function feed(HttpRequest $r)
    {
        if ($this->erpDown) {
            return Http::response('Service Unavailable', 503);
        }
        if (($r->header('Authorization')[0] ?? '') !== 'Bearer ' . self::TOKEN) {
            return Http::response(['ok' => false, 'error' => 'Invalid integration token'], 401);
        }
        $url = parse_url($r->url());
        // POST …/sales/{id}/builty/{side}: the ERP's EnglandBuiltyController contract (sha256 checked, one per side).
        if ($r->method() === 'POST' && preg_match('#/api/integrations/england/sales/(\d+)/builty/(front|back)$#', $url['path'], $m)) {
            $parts = collect($r->data())->keyBy('name');
            $bytes = (string) ($parts['image']['contents'] ?? '');
            $sha = hash('sha256', $bytes);
            $this->erpBuiltyPosts[] = ['erp_sale_id' => (int) $m[1], 'side' => $m[2], 'sha256' => $sha, 'claimed' => (string) ($parts['sha256']['contents'] ?? '')];
            if (!isset($this->erpSales[(int) $m[1]])) {
                return Http::response(['ok' => false, 'error' => 'Sale not found'], 404);
            }
            if (!hash_equals($sha, (string) ($parts['sha256']['contents'] ?? ''))) {
                return Http::response(['ok' => false, 'error' => 'The image does not match its sha256'], 422);
            }
            $changed = ($this->erpBuilty[(int) $m[1]][$m[2]] ?? null) !== $sha;
            $this->erpBuilty[(int) $m[1]][$m[2]] = $sha;
            return Http::response(['ok' => true, 'data' => ['sale_id' => (int) $m[1], 'side' => $m[2], 'sha256' => $sha, 'changed' => $changed]], $changed ? 201 : 200);
        }
        // GET …/sales/{id}: one sale (EnglandSalesController::show), 404 when the feed would not list it.
        if ($r->method() === 'GET' && preg_match('#/api/integrations/england/sales/(\d+)$#', $url['path'], $m)) {
            $this->erpShowCalls[] = (int) $m[1];
            $one = $this->erpSales[(int) $m[1]] ?? null;
            if ($one && $this->erpFrom !== '' && $one['date'] < $this->erpFrom) {
                $one = null;
            }
            return $one ? Http::response(['ok' => true, 'data' => ['sale' => array_diff_key($one, ['_cursor' => 1])]])
                : Http::response(['ok' => false, 'error' => 'Sale not found'], 404);
        }
        parse_str($url['query'] ?? '', $q);
        $this->erpGets[] = ['path' => $url['path'], 'query' => $q];
        if ($this->erpStatus !== null) {
            return Http::response(['ok' => false, 'error' => 'Too Many Attempts.'], $this->erpStatus);
        }
        $tamper = $this->erpTamper ?? fn ($kind, $data) => $data;
        // EnglandSalesController::scope(): ENGLAND_SYNC_FROM hides older sales from the feed, the id list and show.
        $sales = collect($this->erpSales)->filter(fn ($s) => $this->erpFrom === '' || $s['date'] >= $this->erpFrom)
            ->sortBy([['_cursor', 'asc'], ['id', 'asc']])->values();
        if (str_ends_with($url['path'], '/sales/ids')) {
            $ids = $sales->filter(fn ($s) => $s['date'] >= $q['from'])->pluck('id')->sort()->values()->all();
            return Http::response(['ok' => true, 'data' => $tamper('ids', ['from' => $q['from'], 'ids' => $ids, 'count' => count($ids)], $q)]);
        }
        $since = $q['since'] ?? '';
        $after = (int) ($q['after_id'] ?? 0);
        $page = $sales->filter(fn ($s) => $since === '' || $s['_cursor'] > $since || ($s['_cursor'] === $since && $s['id'] > $after))->values();
        $limit = (int) ($q['limit'] ?? 100);
        $out = $page->take($limit);
        $last = $out->last();
        return Http::response(['ok' => true, 'data' => $tamper('sales', [
            'sales' => $out->map(fn ($s) => array_diff_key($s, ['_cursor' => 1]))->values()->all(),
            'has_more' => $page->count() > $limit,
            'next' => $last ? ['since' => $last['_cursor'], 'after_id' => $last['id']] : null,
            'server_time' => now()->toIso8601String(),
        ], $q)]);
    }

    private function token(): string
    {
        return $this->postJson('/app/auth/login', ['username' => 'teamlead', 'password' => 'secret-pass'])->assertOk()->json('data.token');
    }

    private function photo(): UploadedFile
    {
        $tmp = tempnam(sys_get_temp_dir(), 'slip');
        copy(__DIR__ . '/../fixtures/slips/1200x1600.jpg', $tmp);
        return new UploadedFile($tmp, 'builty.jpg', null, null, true);
    }

    private function localId(int $erpId): int
    {
        return (int) DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpId)->value('id');
    }

    public function test_sync_copies_erp_sales_once_and_follows_edits_and_deletions(): void
    {
        $sync = new ErpSalesSync();
        $s = $sync->run();
        $this->assertSame(3, $s['fetched']);
        $this->assertSame(3, DB::table('fmcg_erp_sales')->count());
        $row = DB::table('fmcg_erp_sales')->where('erp_sale_id', 501)->first();
        $this->assertSame('TEST-INV-501', $row->invoice_no);
        $this->assertSame('2026-11-04', substr((string) $row->sale_date, 0, 10));
        $this->assertSame('2026-11-04 04:10:00', (string) $row->erp_created_at); // 09:10 PKT stored as UTC
        $this->assertEquals(12345.5, (float) $row->net_total);
        $this->assertSame('TEST ERP Kiryana 501', $row->customer_name);
        $line = json_decode($row->items, true)[0];
        $this->assertSame(['England Today Razor', '2 CTN + 5 PCS', '3 PCS', 'CTN', 2], [$line['name'], $line['qty_text'], $line['bonus'], $line['unit'], $line['qty']]);

        // Run again: nothing new, nothing duplicated, never a website order. (The run re-reads the last few
        // minutes before the cursor — sales committed late — but only refreshes those rows.)
        $sync->run();
        $this->assertSame(3, DB::table('fmcg_erp_sales')->count());
        $this->assertSame(1, DB::table('fmcg_orders')->count());

        // Edited in the ERP → the copy follows (same row).
        $this->erpSales[502]['net_total'] = 999.0;
        $this->erpSales[502]['customer']['name'] = 'TEST ERP Kiryana renamed';
        $this->erpSales[502]['_cursor'] = '2026-11-04 09:40:00';
        $this->assertGreaterThanOrEqual(1, $sync->run()['fetched']);
        $this->assertSame(3, DB::table('fmcg_erp_sales')->count());
        $this->assertSame('TEST ERP Kiryana renamed', DB::table('fmcg_erp_sales')->where('erp_sale_id', 502)->value('customer_name'));

        // Deleted in the ERP → hidden (copy kept), then back if the ERP lists it again.
        $deleted = $this->erpSales[503];
        unset($this->erpSales[503]);
        $s = $sync->run(true);
        $this->assertSame(1, $s['removed']);
        $this->assertNotNull(DB::table('fmcg_erp_sales')->where('erp_sale_id', 503)->value('erp_removed_at'));
        $this->erpSales[503] = $deleted;
        $this->assertSame(1, $sync->run(true)['restored']);
        $this->assertNull(DB::table('fmcg_erp_sales')->where('erp_sale_id', 503)->value('erp_removed_at'));
    }

    public function test_lists_combine_website_orders_and_erp_sales_by_order_date(): void
    {
        $t = $this->token();
        $get = fn ($q) => $this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/orders?' . $q)->assertOk();

        // Opening a list pulls the ERP sales in — nobody has to add them.
        $r = $get('tab=today');
        $this->assertSame(['today' => 2, 'yesterday' => 0, 'previous' => 1, 'all' => 4, 'tomorrow' => 1], $r->json('data.counts'));
        $this->assertTrue($r->json('data.sources.erp.enabled'));
        $this->assertTrue($r->json('data.sources.erp.ok'));
        $keys = array_column($r->json('data.orders'), 'key');
        $this->assertEqualsCanonicalizing(['web-' . $this->webToday, 'erp-' . $this->localId(501)], $keys);
        $erp = collect($r->json('data.orders'))->firstWhere('origin', 'erp');
        $this->assertSame('TEST-INV-501', $erp['code']);
        $this->assertSame('2026-11-04', $erp['order_date']);
        $this->assertNull($erp['delivery_date']);
        $this->assertSame('TEST ERP Pandi', $erp['pandi_name']);
        $this->assertSame(['name' => 'TEST ERP Kiryana 501', 'phone' => '03217654321', 'city' => 'Multan'], $erp['customer']);
        $this->assertSame('2 CTN + 5 PCS', $erp['items'][0]['qty_text']);
        $web = collect($r->json('data.orders'))->firstWhere('origin', 'website');
        $this->assertSame('ENG-' . (1000 + $this->webToday), $web['code']);

        $this->assertSame(['TEST-INV-502'], array_column($get('tab=tomorrow')->json('data.orders'), 'code'));
        $this->assertSame(['TEST-INV-503'], array_column($get('tab=previous')->json('data.orders'), 'code'));

        // Source filter and pagination.
        $this->assertSame(3, $get('tab=all&origin=erp')->json('data.meta.total'));
        $this->assertSame(1, $get('tab=all&origin=website')->json('data.meta.total'));
        $p1 = $get('tab=all&per_page=5&page=1');
        $this->assertSame(4, $p1->json('data.meta.total'));
        $this->assertFalse($p1->json('data.meta.has_more'));
        $this->assertSame(['TEST-INV-501'], array_column($get('tab=all&q=INV-501')->json('data.orders'), 'code'));

        // A delivery date set in the app never moves an ERP sale between tabs (18 Nov 2026): the lists follow
        // the ERP invoice date, which is kept as it is.
        $id = $this->localId(503);
        $this->withHeader('Authorization', 'Bearer ' . $t)->patchJson("/app/erp-sales/{$id}/delivery", ['delivery_date' => '2026-11-04', 'order_code' => 'TEST-INV-503'])->assertOk();
        $this->assertNotContains('TEST-INV-503', array_column($get('tab=today')->json('data.orders'), 'code'));
        $this->assertSame(['TEST-INV-503'], array_column($get('tab=previous')->json('data.orders'), 'code'));
        $this->assertSame(['today' => 2, 'yesterday' => 0, 'previous' => 1, 'all' => 4, 'tomorrow' => 1], $get('tab=all')->json('data.counts'));
        $this->assertSame('2026-10-28', substr((string) DB::table('fmcg_erp_sales')->where('id', $id)->value('sale_date'), 0, 10));
    }

    public function test_erp_sale_details_and_delivery_fields_are_saved_in_the_app_only(): void
    {
        (new ErpSalesSync())->run();
        $t = $this->token();
        $h = ['Authorization' => 'Bearer ' . $t];
        $id = $this->localId(501);

        $o = $this->withHeaders($h)->getJson("/app/erp-sales/{$id}")->assertOk()->json('data.order');
        $this->assertSame('erp', $o['origin']);
        $this->assertSame('TEST-INV-501', $o['code']);
        $this->assertSame(501, $o['erp']['sale_id']);
        $this->assertEquals(12345.5, $o['total']);
        $this->assertSame('Akbari Mandi', $o['customer']['address']);
        $this->assertSame('TEST ERP Pandi', $o['pandi_name']);
        $this->assertTrue($o['pandi_from_erp']);

        // Wrong invoice number → refused, nothing saved.
        $this->withHeaders($h)->patchJson("/app/erp-sales/{$id}/delivery", ['pandi_name' => 'X', 'order_code' => 'TEST-INV-502'])->assertStatus(409);
        $this->assertSame(0, DB::table('fmcg_erp_sale_deliveries')->count());

        $o = $this->withHeaders($h)->patchJson("/app/erp-sales/{$id}/delivery", ['delivery_date' => '2026-11-06', 'pandi_name' => 'TEST App Pandi', 'adda_name' => 'TEST App Adda', 'order_code' => 'TEST-INV-501'])
            ->assertOk()->json('data.order');
        $this->assertSame(['2026-11-06', 'TEST App Pandi', 'TEST App Adda', false], [$o['delivery_date'], $o['pandi_name'], $o['adda_name'], $o['pandi_from_erp']]);
        $this->assertSame('TEST ERP Pandi', $o['erp']['pandi_name']); // ERP's own value still shown as the ERP's
        // A later sync never overwrites what the app saved.
        $this->erpSales[501]['_cursor'] = '2026-11-04 09:50:00';
        $this->erpSales[501]['pandi_name'] = 'TEST ERP Pandi 2';
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-04 05:10:00', 'UTC'));
        (new ErpSalesSync())->run();
        $o = $this->withHeaders($h)->getJson("/app/erp-sales/{$id}")->assertOk()->json('data.order');
        $this->assertSame(['TEST App Pandi', '2026-11-06'], [$o['pandi_name'], $o['delivery_date']]);
        // Website orders untouched; id spaces kept apart.
        $this->assertSame(0, DB::table('fmcg_order_deliveries')->count());
        $this->withHeaders($h)->getJson('/app/erp-sales/999999')->assertNotFound();
    }

    public function test_a_mixed_invoice_shows_only_england_lines_and_marks_the_total_as_the_whole_invoice(): void
    {
        // The ERP feed sends only England lines of a mixed invoice and counts the rest.
        $mixed = $this->erpSale(504, 'TEST-INV-504', '2026-11-04', '2026-11-04 09:30:00');
        $mixed['lines_on_invoice'] = 3;
        $mixed['other_company_lines'] = 2;
        $mixed['net_total'] = 40100.0;
        $this->erpSales[504] = $mixed;
        (new ErpSalesSync())->run();
        $h = ['Authorization' => 'Bearer ' . $this->token()];
        $id = $this->localId(504);

        $o = $this->withHeaders($h)->getJson("/app/erp-sales/{$id}")->assertOk()->json('data.order');
        $this->assertSame(['England Today Razor'], array_column($o['items'], 'name'));
        $this->assertSame(2, $o['erp']['other_company_lines']);
        $this->assertSame('whole_invoice', $o['total_scope']);
        $this->assertEquals(40100.0, $o['total']);   // the ERP invoice's own figure, not an England-only guess
        $card = collect($this->withHeaders($h)->getJson('/app/orders?tab=all&origin=erp')->assertOk()->json('data.orders'))->firstWhere('id', $id);
        $this->assertSame(1, $card['items_count']);
        $this->assertArrayNotHasKey('total', $card);

        // A plain England invoice: nothing left out.
        $plain = $this->withHeaders($h)->getJson('/app/erp-sales/' . $this->localId(501))->assertOk()->json('data.order');
        $this->assertSame(0, $plain['erp']['other_company_lines']);
        // Website orders keep their own order total.
        $this->assertSame('order', $this->withHeaders($h)->getJson('/app/orders/' . $this->webToday)->assertOk()->json('data.order.total_scope'));
    }

    public function test_builty_images_attach_to_the_exact_erp_sale(): void
    {
        (new ErpSalesSync())->run();
        $t = $this->token();
        $h = ['Authorization' => 'Bearer ' . $t];
        $id = $this->localId(502);

        $this->withHeaders($h)->post("/app/erp-sales/{$id}/builty/front", ['order_code' => 'TEST-INV-501', 'image' => $this->photo()])->assertStatus(409);
        $r = $this->withHeaders($h)->post("/app/erp-sales/{$id}/builty/front", ['order_code' => 'TEST-INV-502', 'image' => $this->photo()])->assertStatus(201);
        $this->assertSame('erp', $r->json('data.origin'));
        $this->assertTrue($r->json('data.builty.front.uploaded'));
        $path = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->value('slip_path');
        $this->assertStringStartsWith('erp-' . $id . '/TEST-INV-502-builty-front-', $path);

        // The signed link opens this sale's image only; tampering is refused.
        $url = $r->json('data.builty.front.path');
        $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->get(str_replace("/erp-sales/{$id}/", '/erp-sales/' . $this->localId(501) . '/', $url))->assertForbidden();
        $this->get(str_replace('/erp-sales/', '/orders/', $url))->assertForbidden();

        $b = $this->withHeaders($h)->getJson("/app/erp-sales/{$id}/builty")->assertOk();
        $this->assertSame(1, $b->json('data.builty.uploaded_count'));
        $card = collect($this->withHeaders($h)->getJson('/app/orders?tab=tomorrow')->json('data.orders'))->firstWhere('code', 'TEST-INV-502');
        $this->assertTrue($card['builty']['front']['uploaded']);
        // The website order with the same numeric id has no image.
        $this->assertSame(0, DB::table('fmcg_order_deliveries')->count());
    }

    public function test_erp_down_or_not_configured_still_shows_website_orders(): void
    {
        $t = $this->token();
        $h = ['Authorization' => 'Bearer ' . $t];
        $this->erpDown = true;
        $r = $this->withHeaders($h)->getJson('/app/orders?tab=today')->assertOk();
        $this->assertSame(1, $r->json('data.meta.total'));
        $this->assertFalse($r->json('data.sources.erp.ok'));
        $this->assertSame('erp_unreachable', $r->json('data.sources.erp.error'));
        $this->withHeaders($h)->postJson('/app/erp-sales/sync')->assertStatus(502)->assertJsonPath('data.reason', 'erp_unreachable');

        $this->erpDown = false;
        $this->withHeaders($h)->postJson('/app/erp-sales/sync')->assertOk()->assertJsonPath('data.summary.fetched', 3);
        $this->assertSame(2, $this->withHeaders($h)->getJson('/app/orders?tab=today')->json('data.meta.total'));

        config(['fmcg.erp_sales.url' => '']);
        $r = $this->withHeaders($h)->getJson('/app/orders?tab=today')->assertOk();
        $this->assertFalse($r->json('data.sources.erp.enabled'));
        $this->withHeaders($h)->postJson('/app/erp-sales/sync')->assertStatus(503)->assertJsonPath('data.reason', 'erp_not_configured');
    }

    public function test_the_feed_is_called_with_the_token_and_the_cursor(): void
    {
        (new ErpSalesSync())->run();
        Http::assertSent(fn (HttpRequest $r) => str_starts_with($r->url(), self::ERP . '/api/integrations/england/sales?')
            && $r->hasHeader('Authorization', 'Bearer ' . self::TOKEN));
        $state = DB::table('fmcg_sync_state')->where('name', 'erp_sales')->first();
        $this->assertSame('2026-11-04 09:20:00', $state->cursor_since);
        $this->assertSame(502, (int) $state->cursor_after_id);
        $this->assertNull($state->last_error);
    }

    /**
     * An ERP sale sold in the product's own unit (1 Carton of England Today Razer, as the ERP
     * Sales Create now posts it) reaches the Orders app on its own: listed once in the Today tab
     * with the ERP origin, its unit shown as sold ("1 Carton", not 576 pieces), and a later
     * refresh never duplicates it.
     */
    public function test_a_sale_created_in_the_erp_in_a_product_unit_appears_once_in_today_with_its_unit(): void
    {
        $this->erpSales[601] = $this->erpSale(601, 'TEST-INV-601', '2026-11-04', '2026-11-04 09:50:00');
        $this->erpSales[601]['items'] = [[
            'id' => 6011, 'item_id' => 9, 'code' => null, 'name' => 'England Today Razor', 'urdu_name' => null, 'company_id' => 173,
            'type' => 'sale', 'packing' => 'CTN = 576 PCS', 'pack_unit' => 'CTN', 'unit' => 'PCS', 'pack_to_unit' => 576,
            'pack_qty' => 1, 'unit_qty' => 0, 'bonus_qty' => 0, 'base_qty' => 576,
            'sale_unit' => 'Carton', 'sale_unit_qty' => 1, 'sale_unit_pieces' => 576,
        ], [
            'id' => 6012, 'item_id' => 10, 'code' => null, 'name' => 'England 5G', 'urdu_name' => null, 'company_id' => 173,
            'type' => 'sale', 'packing' => 'CTN = 576 PCS', 'pack_unit' => 'CTN', 'unit' => 'PCS', 'pack_to_unit' => 576,
            'pack_qty' => 0, 'unit_qty' => 96, 'bonus_qty' => 2, 'base_qty' => 98,
            'sale_unit' => 'Box', 'sale_unit_qty' => 2, 'sale_unit_pieces' => 48,
        ]];
        $t = $this->token();
        $get = fn ($q) => $this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/orders?' . $q)->assertOk();

        $today = collect($get('tab=today')->json('data.orders'))->where('code', 'TEST-INV-601');
        $this->assertCount(1, $today);
        $o = $today->first();
        $this->assertSame('erp', $o['origin']);
        $this->assertSame(['1 Carton', 'Carton', 1], [$o['items'][0]['qty_text'], $o['items'][0]['unit'], $o['items'][0]['qty']]);
        $this->assertSame(['2 Box', '2 pcs'], [$o['items'][1]['qty_text'], $o['items'][1]['bonus']]);

        // Pull-to-refresh and another list load: still one copy, still in Today, nowhere else wrongly.
        $this->withHeader('Authorization', 'Bearer ' . $t)->postJson('/app/erp-sales/sync')->assertOk();
        $this->assertSame(1, DB::table('fmcg_erp_sales')->where('erp_sale_id', 601)->count());
        $this->assertCount(1, collect($get('tab=today')->json('data.orders'))->where('code', 'TEST-INV-601'));
        $this->assertCount(0, collect($get('tab=tomorrow')->json('data.orders'))->where('code', 'TEST-INV-601'));
        $this->assertCount(1, collect($get('tab=all&origin=erp')->json('data.orders'))->where('code', 'TEST-INV-601'));
        $this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/erp-sales/' . $this->localId(601))->assertOk()
            ->assertJsonPath('data.order.items.0.qty_text', '1 Carton');
    }

    // ---- Builty photo of an ERP sale → the ERP sale's Attachments (App\Services\ErpBuiltyPush) ----

    private function thirdPhoto(): UploadedFile
    {
        $tmp = tempnam(sys_get_temp_dir(), 'slip');
        copy(__DIR__ . '/../fixtures/slips/3000x4000.jpg', $tmp);
        return new UploadedFile($tmp, 'builty.jpg', null, null, true);
    }

    private function otherPhoto(): UploadedFile
    {
        $tmp = tempnam(sys_get_temp_dir(), 'slip');
        copy(__DIR__ . '/../fixtures/slips/900x1200.png', $tmp);
        return new UploadedFile($tmp, 'builty.png', null, null, true);
    }

    public function test_an_uploaded_erp_builty_photo_is_sent_once_to_the_same_erp_sale_byte_for_byte(): void
    {
        (new ErpSalesSync())->run();
        $h = ['Authorization' => 'Bearer ' . $this->token()];
        $id = $this->localId(502);

        $this->withHeaders($h)->post("/app/erp-sales/{$id}/builty/front", ['order_code' => 'TEST-INV-502', 'image' => $this->photo()])->assertStatus(201);
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->first();
        $stored = (string) file_get_contents($this->slips . '/' . $d->slip_path);

        // Exactly one POST, to ERP sale 502 (the id the ERP feed gave), carrying the stored file itself.
        $this->assertCount(1, $this->erpBuiltyPosts);
        $this->assertSame(['erp_sale_id' => 502, 'side' => 'front'], array_intersect_key($this->erpBuiltyPosts[0], ['erp_sale_id' => 1, 'side' => 1]));
        $this->assertSame(hash('sha256', $stored), $this->erpBuiltyPosts[0]['sha256']);
        $this->assertSame($d->slip_sha256, $this->erpBuiltyPosts[0]['sha256']);
        $this->assertSame($d->slip_sha256, $d->slip_erp_sha256);
        $this->assertNull($d->erp_link_error);

        // Retries and re-syncs never send it again.
        $this->assertSame(['front' => 'unchanged', 'back' => 'none'], app(\App\Services\ErpBuiltyPush::class)->push($id));
        (new ErpSalesSync())->run();
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        $this->assertCount(1, $this->erpBuiltyPosts);

        // The back photo is its own side; a new front photo replaces the front only.
        $this->withHeaders($h)->post("/app/erp-sales/{$id}/builty/back", ['order_code' => 'TEST-INV-502', 'image' => $this->otherPhoto()])->assertStatus(201);
        $this->assertSame(['back'], array_column(array_slice($this->erpBuiltyPosts, 1), 'side'));
        // (A third, different photo: the Back's own picture is refused as the Front since 16 Nov 2026.)
        $this->withHeaders($h)->post("/app/erp-sales/{$id}/builty/front", ['order_code' => 'TEST-INV-502', 'image' => $this->thirdPhoto()])->assertStatus(201);
        $this->assertSame(['back', 'front'], array_column(array_slice($this->erpBuiltyPosts, 1), 'side'));
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->first();
        $this->assertSame([502 => ['front' => $d->slip_sha256, 'back' => $d->builty_back_sha256]], $this->erpBuilty);
        // Nothing else was sent anywhere, and no other ERP sale got an image.
        $this->assertSame([502], array_values(array_unique(array_column($this->erpBuiltyPosts, 'erp_sale_id'))));
    }

    public function test_an_erp_outage_never_fails_the_upload_and_the_photo_is_sent_later_exactly_once(): void
    {
        (new ErpSalesSync())->run();
        $h = ['Authorization' => 'Bearer ' . $this->token()];
        $id = $this->localId(501);

        $this->erpDown = true;
        $this->withHeaders($h)->post("/app/erp-sales/{$id}/builty/front", ['order_code' => 'TEST-INV-501', 'image' => $this->photo()])
            ->assertStatus(201)->assertJsonPath('data.builty.front.uploaded', true);
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->first();
        $this->assertNull($d->slip_erp_sha256);
        $this->assertStringContainsString('front: ERP answered HTTP 503', (string) $d->erp_link_error);
        $this->assertSame([], app(\App\Services\ErpBuiltyPush::class)->pending()); // paced: just tried
        $this->assertSame([$id], app(\App\Services\ErpBuiltyPush::class)->pending(20, true));

        // ERP back; a few minutes later the next sync (or the scheduled command) sends it once.
        $this->erpDown = false;
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addMinutes(5));
        $this->assertSame([$id], app(\App\Services\ErpBuiltyPush::class)->pending());
        $this->artisan('erp:push-builty')->assertExitCode(0);
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->first();
        $this->assertSame($d->slip_sha256, $d->slip_erp_sha256);
        $this->assertNull($d->erp_link_error);
        $this->assertSame([501 => ['front' => $d->slip_sha256]], $this->erpBuilty);
        $this->assertSame([], app(\App\Services\ErpBuiltyPush::class)->pending(20, true));
    }

    public function test_website_order_photos_and_an_unconfigured_link_send_nothing(): void
    {
        (new ErpSalesSync())->run();
        $h = ['Authorization' => 'Bearer ' . $this->token()];
        $code = DB::table('fmcg_orders')->where('id', $this->webToday)->value('code');
        $this->withHeaders($h)->post("/app/orders/{$this->webToday}/builty/front", ['order_code' => $code, 'image' => $this->photo()])->assertStatus(201);
        $this->assertSame([], $this->erpBuiltyPosts);

        config(['fmcg.erp_sales.token' => '']);
        $id = $this->localId(503);
        $this->withHeaders(['Authorization' => 'Bearer ' . $this->token()])
            ->post("/app/erp-sales/{$id}/builty/front", ['order_code' => 'TEST-INV-503', 'image' => $this->photo()])->assertStatus(201);
        $this->assertSame([], $this->erpBuiltyPosts);
        $this->assertSame(['skipped' => 'not_configured'], app(\App\Services\ErpBuiltyPush::class)->push($id));
    }

    // ---- Reliable arrival of ERP invoices (lookback, self-healing reconcile, idempotency) ----------------

    private function announced(int $erpId): int
    {
        return DB::table('fmcg_app_notifications')->where('dedupe_key', "erp.sale:{$erpId}")->count();
    }

    private function copies(int $erpId): int
    {
        return DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpId)->count();
    }

    /**
     * Sale 504 was saved in the ERP before 502 but its transaction committed after the feed had already moved
     * the cursor past it (updated_at 09:15 < cursor 09:20). The next run reads again from before the cursor,
     * copies 504 once and announces it once; the cursor never moves backwards.
     */
    public function test_a_sale_committed_late_with_an_earlier_time_still_arrives_once(): void
    {
        $sync = new ErpSalesSync();
        $sync->run();
        $this->erpSales[504] = $this->erpSale(504, 'TEST-INV-504', '2026-11-04', '2026-11-04 09:15:00');
        $sync->run();
        $this->assertSame(1, $this->copies(504));
        $this->assertSame(1, $this->announced(504));
        $state = DB::table('fmcg_sync_state')->where('name', 'erp_sales')->first();
        $this->assertSame(['2026-11-04 09:20:00', 502], [$state->cursor_since, (int) $state->cursor_after_id]);

        $sync->run();
        $sync->run(true);
        $this->assertSame(1, $this->copies(504));
        $this->assertSame(1, $this->announced(504), 'a re-read sale is never announced twice');
        $this->assertSame(['2026-11-04 09:20:00', 502], [$state->cursor_since, (int) $state->cursor_after_id]);
    }

    /** A sale the incremental feed skipped long ago (older than the lookback) is fetched by the id reconcile. */
    public function test_a_sale_the_feed_missed_is_fetched_by_the_reconcile_by_its_erp_id(): void
    {
        $sync = new ErpSalesSync();
        $sync->run();
        $this->erpSales[505] = $this->erpSale(505, 'TEST-INV-505', '2026-11-04', '2026-11-04 06:00:00');
        $summary = $sync->run(true);
        $this->assertSame(1, $summary['healed']);
        $this->assertSame([505], $this->erpShowCalls);
        $this->assertSame(1, $this->copies(505));
        $this->assertSame(1, $this->announced(505));
        $sync->run(true);
        $this->assertSame([505], $this->erpShowCalls, 'only missing sales are fetched one by one');
        $this->assertSame(1, $this->copies(505));
    }

    /**
     * Several invoices for one customer, and invoices of many customers saved in the same second, all arrive as
     * separate sales: identity is the ERP sale id, never the customer.
     */
    public function test_many_invoices_of_one_customer_and_of_simultaneous_customers_all_arrive(): void
    {
        $sync = new ErpSalesSync();
        $sync->run();
        foreach (range(610, 621) as $i => $id) {
            $s = $this->erpSale($id, 'TEST-INV-' . $id, '2026-11-04', '2026-11-04 09:40:00');
            if ($id > 615) {
                $s['customer']['id'] = 900 + $id;   // other customers, same second
                $s['customer']['name'] = 'TEST Other ' . $id;
            }
            $this->erpSales[$id] = $s;
        }
        config(['fmcg.erp_sales.max_pages' => 20]);
        $sync->run();
        foreach (range(610, 621) as $id) {
            $this->assertSame(1, $this->copies($id), "invoice {$id}");
            $this->assertSame(1, $this->announced($id), "invoice {$id} announced");
        }
        $this->assertSame(6, DB::table('fmcg_erp_sales')->whereBetween('erp_sale_id', [610, 615])->where('erp_customer_id', 77)->count());
        $token = $this->token();
        $list = $this->withHeader('Authorization', 'Bearer ' . $token)->getJson('/app/orders?tab=all&origin=erp&per_page=100')->assertOk()->json('data.orders');
        $codes = collect($list)->pluck('code')->filter(fn ($c) => str_starts_with((string) $c, 'TEST-INV-6'))->values();
        $this->assertCount(12, $codes);
        $this->assertSame($codes->unique()->count(), $codes->count());
    }

    /** ERP unreachable: the error is recorded, nothing is lost, and the next good run delivers everything once. */
    public function test_an_erp_outage_loses_no_invoice_and_the_next_run_delivers_each_once(): void
    {
        $sync = new ErpSalesSync();
        $sync->run();
        $this->erpSales[506] = $this->erpSale(506, 'TEST-INV-506', '2026-11-04', '2026-11-04 09:45:00');
        $this->erpSales[507] = $this->erpSale(507, 'TEST-INV-507', '2026-11-04', '2026-11-04 09:45:00');
        $this->erpDown = true;
        try {
            $sync->run();
            $this->fail('expected the outage to be reported');
        } catch (\Throwable $e) {
            $this->assertStringContainsString('503', $e->getMessage());
        }
        $this->assertNotNull(DB::table('fmcg_sync_state')->where('name', 'erp_sales')->value('last_error'));
        $this->assertSame(0, $this->copies(506));
        $this->erpDown = false;
        $sync->run();
        $sync->run();
        foreach ([506, 507] as $id) {
            $this->assertSame(1, $this->copies($id));
            $this->assertSame(1, $this->announced($id));
        }
        $this->assertNull(DB::table('fmcg_sync_state')->where('name', 'erp_sales')->value('last_error'));
    }

    // ---- Whole ERP history (18 Nov 2026): backfill without a date cutoff, no duplicates, silent ----------

    /** @return array<int, array> $n historical TEST sales spread over 2024, 2025 and Jan–Oct 2026 */
    private function history(int $n, int $firstId = 10001): array
    {
        $out = [];
        for ($i = 0; $i < $n; $i++) {
            $id = $firstId + $i;
            $day = CarbonImmutable::parse('2024-01-03', 'Asia/Karachi')->addDays((int) floor($i * 1000 / $n)); // Jan 2024 → Sep/Oct 2026
            $at = $day->setTime(11, 0)->addMinutes($i % 50)->format('Y-m-d H:i:s');
            $out[$id] = $this->erpSale($id, 'TEST-HIST-' . $id, $day->toDateString(), $at);
        }
        return $out;
    }

    public function test_the_whole_erp_history_is_backfilled_once_silently_and_resumably(): void
    {
        $this->erpFrom = '2026-11-01';            // the ERP's ENGLAND_SYNC_FROM, as live (there 2026-11-10)
        $sync = new ErpSalesSync();
        $sync->run();
        $sync->run();                              // the regular sync is running: new invoices are announced
        $this->assertSame([501, 502], DB::table('fmcg_erp_sales')->orderBy('erp_sale_id')->pluck('erp_sale_id')->map(fn ($v) => (int) $v)->all(),
            'the cutoff hides 503 (28 Oct) completely');
        // Staff work on an existing invoice must survive the backfill untouched.
        $id501 = $this->localId(501);
        DB::table('fmcg_erp_sale_deliveries')->insert(['erp_sale_id' => $id501, 'delivery_date' => '2026-11-06', 'pandi_name' => 'TEST staff Pandi',
            'adda_name' => 'TEST staff Adda', 'slip_path' => 'erp-' . $id501 . '/front.jpg', 'slip_sha256' => str_repeat('a', 64),
            'created_at' => now(), 'updated_at' => now()]);
        $staff = (array) DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id501)->first();
        $row501 = (array) DB::table('fmcg_erp_sales')->where('id', $id501)->first();
        $this->assertSame(0, DB::table('fmcg_app_notifications')->count());

        // History in the ERP: 450 invoices from Jan 2024 to Oct 2026 (+ 503), created long ago.
        $this->erpSales += $this->history(450);
        $sync->backfill(1, false, 0);                // a first backfill page while the cutoff is still on: nothing new
        $this->erpFrom = '';                         // ENGLAND_SYNC_FROM cleared in the ERP

        // In the meantime the regular sync's reconcile already finds missing old invoices: copied, never announced.
        config(['fmcg.erp_sales.reconcile_days' => 0]);
        $sync->run(true);
        $this->assertGreaterThan(2, DB::table('fmcg_erp_sales')->count());
        $this->assertSame(0, DB::table('fmcg_app_notifications')->count(), 'healed history is not announced');

        // Backfill in batches: one page of 200, then an ERP outage, then the rest from the saved cursor.
        $b1 = $sync->backfill(1, true, 0);
        $this->assertSame([1, 200, false], [$b1['pages'], $b1['fetched'], $b1['done']]);
        $this->erpDown = true;
        try {
            $sync->backfill(5, false, 0);
            $this->fail('an unreachable ERP stops the backfill');
        } catch (\RuntimeException) {
            // expected: the saved cursor is kept
        }
        $this->assertNotNull(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->value('last_error'));
        $this->erpDown = false;
        $b2 = $sync->backfill(10, false, 0);
        $this->assertTrue($b2['done']);
        $this->assertSame(453, $b1['fetched'] + $b2['fetched'], 'every ERP sale read exactly once across the batches');
        $pages = collect($this->erpGets)->filter(fn ($g) => str_ends_with($g['path'], '/sales') && (int) ($g['query']['limit'] ?? 0) === 200);
        $this->assertGreaterThanOrEqual(3, $pages->count(), 'read in pages of 200');

        // Every ERP invoice exactly once, whatever its date; nothing announced; staff data untouched.
        $this->assertSame(453, DB::table('fmcg_erp_sales')->count());
        $this->assertSame(453, DB::table('fmcg_erp_sales')->distinct()->count('erp_sale_id'));
        $this->assertSame('2024-01-03', substr((string) DB::table('fmcg_erp_sales')->min('sale_date'), 0, 10));
        $years = DB::table('fmcg_erp_sales')->pluck('sale_date')->map(fn ($d) => substr((string) $d, 0, 4))->unique()->sort()->values()->all();
        $this->assertSame(['2024', '2025', '2026'], $years);
        $this->assertSame(0, DB::table('fmcg_app_notifications')->count());
        $this->assertSame($staff, (array) DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id501)->first());
        $this->assertSame($row501['net_total'], DB::table('fmcg_erp_sales')->where('id', $id501)->value('net_total'));
        $this->assertSame($id501, $this->localId(501), 'invoice identity mapping unchanged');

        // Running it again changes nothing.
        $b3 = $sync->backfill(10, true, 0);
        $this->assertSame([0, 0, 453, true], [$b3['inserted'], $b3['updated'], $b3['unchanged'], $b3['done']]);
        $this->assertSame(453, DB::table('fmcg_erp_sales')->count());

        // An invoice the ERP changed is updated in place (one row), still silent.
        $this->erpSales[10007]['net_total'] = 777.0;
        $this->erpSales[10007]['updated_at'] = CarbonImmutable::parse('2026-11-04 09:55:00', 'Asia/Karachi')->toIso8601String();
        $this->erpSales[10007]['_cursor'] = '2026-11-04 09:55:00';
        $sync->run();                                   // the regular sync sees the edit of an old invoice
        $this->assertSame(1, $this->copies(10007));
        $this->assertEquals(777.0, (float) DB::table('fmcg_erp_sales')->where('erp_sale_id', 10007)->value('net_total'));
        $this->assertSame(0, $this->announced(10007), 'an edit of a historical invoice is not a new invoice');

        // A genuinely new invoice (created in the ERP after the backfill started) is still announced, once —
        // even when it is back-dated to an old invoice date.
        $this->erpSales[601] = $this->erpSale(601, 'TEST-INV-601', '2026-11-04', '2026-11-04 10:30:00');
        $this->erpSales[602] = $this->erpSale(602, 'TEST-INV-602', '2026-09-30', '2026-11-04 10:31:00');
        $sync->run();
        $sync->run();
        $this->assertSame([1, 1], [$this->announced(601), $this->announced(602)]);
        $this->assertSame(2, DB::table('fmcg_app_notifications')->where('dedupe_key', 'like', 'erp.sale:%')->count(), 'only the two new invoices');

        // Lists: All carries the whole history; Today / Yesterday by invoice date; Previous = the previous calendar
        // week (Mon 26 Oct – Sun 1 Nov for business day 4 Nov) — only TEST-INV-503 (28 Oct), not the older history.
        $t = $this->token();
        $get = fn ($q) => $this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/orders?' . $q)->assertOk();
        $this->assertSame(456, $get('tab=all')->json('data.meta.total'), '455 ERP sales + 1 website order');
        $this->assertSame(455, $get('tab=all&origin=erp')->json('data.meta.total'));
        $this->assertSame(['TEST-INV-503'], array_column($get('tab=previous&origin=erp')->json('data.orders'), 'code'), 'Previous: the previous calendar week only');
        $this->assertSame(['TEST-INV-501', 'TEST-INV-601'], collect($get('tab=today&origin=erp')->json('data.orders'))->pluck('code')->sort()->values()->all());
        $this->assertSame(['TEST-INV-502'], array_column($get('tab=tomorrow&origin=erp')->json('data.orders'), 'code'));
        $last = $get('tab=all&origin=erp&per_page=50&page=' . (int) ceil(455 / 50))->json('data.orders');
        $this->assertSame('2024-01-03', end($last)['order_date'], 'the oldest invoice is reachable at the end of All');
    }

    public function test_deletions_are_noticed_across_the_whole_history_by_default(): void
    {
        config(['fmcg.erp_sales.reconcile_days' => 0]);
        $this->erpSales += $this->history(5);
        $sync = new ErpSalesSync();
        $sync->backfill(5, false, 0);
        $sync->run(true);
        $this->assertSame(8, DB::table('fmcg_erp_sales')->whereNull('erp_removed_at')->count());
        $gone = $this->erpSales[10001];
        unset($this->erpSales[10001]);              // a 2024 invoice deleted in the ERP
        $this->assertSame(1, $sync->run(true)['removed']);
        $this->assertNotNull(DB::table('fmcg_erp_sales')->where('erp_sale_id', 10001)->value('erp_removed_at'));
        $this->assertSame(1, $this->copies(10001), 'hidden, never deleted');
        $this->erpSales[10001] = $gone;
        $this->assertSame(1, $sync->run(true)['restored']);
        $ids = collect($this->erpGets)->filter(fn ($g) => str_ends_with($g['path'], '/sales/ids'))->pluck('query.from')->unique()->values()->all();
        $this->assertSame(['1900-01-01'], $ids, 'the id list is asked for the whole history');
    }

    public function test_the_backfill_command_reports_and_runs(): void
    {
        $this->erpSales += $this->history(3);
        $this->artisan('erp:backfill-sales --dry-run')
            ->expectsOutputToContain('ERP feeds 6 sale(s); 0 already copied, 6 missing')
            ->expectsOutputToContain('nothing was written')
            ->assertExitCode(0);
        $this->assertSame(0, DB::table('fmcg_erp_sales')->count());
        $this->artisan('erp:backfill-sales --pause=0')
            ->expectsOutputToContain('6 new, 0 updated, 0 unchanged. History complete.')
            ->assertExitCode(0);
        $this->assertSame(6, DB::table('fmcg_erp_sales')->count());
        $this->assertSame(0, DB::table('fmcg_app_notifications')->count());
        // Again: it continues from its saved cursor, where nothing is left.
        $this->artisan('erp:backfill-sales --pause=0')->expectsOutputToContain('0 sale(s) read — 0 new, 0 updated, 0 unchanged. History complete.')->assertExitCode(0);
        // --restart re-reads everything from the first sale and still writes nothing new.
        $this->artisan('erp:backfill-sales --restart --pause=0')->expectsOutputToContain('6 sale(s) read — 0 new, 0 updated, 6 unchanged. History complete.')->assertExitCode(0);
        $this->assertSame(6, DB::table('fmcg_erp_sales')->count());
    }

    // ---- Safety audit (18 Nov 2026): bad ERP answers never damage or hide good copies -------------------

    /** Everything a run could touch, to prove that nothing changed. */
    private function snapshot(): array
    {
        return [
            'sales' => DB::table('fmcg_erp_sales')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all(),
            'deliveries' => DB::table('fmcg_erp_sale_deliveries')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all(),
            'notifications' => DB::table('fmcg_app_notifications')->count(),
        ];
    }

    private function seedCopies(): ErpSalesSync
    {
        config(['fmcg.erp_sales.reconcile_days' => 0]);
        $this->erpSales += $this->history(12);
        $sync = new ErpSalesSync();
        $sync->backfill(5, false, 0);
        $sync->run(true);
        $id = $this->localId(10003);
        DB::table('fmcg_erp_sale_deliveries')->insert(['erp_sale_id' => $id, 'delivery_date' => '2024-02-01', 'pandi_name' => 'TEST staff Pandi',
            'slip_path' => 'erp-' . $id . '/front.jpg', 'slip_sha256' => str_repeat('b', 64), 'created_at' => now(), 'updated_at' => now()]);
        $this->assertSame(15, DB::table('fmcg_erp_sales')->whereNull('erp_removed_at')->count());
        return $sync;
    }

    public function test_an_empty_or_cut_short_erp_id_list_never_hides_invoices(): void
    {
        $sync = $this->seedCopies();
        $before = $this->snapshot();

        // Empty list (misconfigured ERP): nothing hidden, the pause is recorded and visible.
        $this->erpTamper = fn ($kind, $d) => $kind === 'ids' ? ['from' => $d['from'], 'ids' => [], 'count' => 0] : $d;
        $s = $sync->run(true);
        $this->assertSame([0, 15], [$s['removed'], $s['removal_blocked']]);
        $this->assertSame($before, $this->snapshot());
        $this->assertStringContainsString('Deletion check paused', (string) DB::table('fmcg_sync_state')->where('name', ErpSalesSync::STATE)->value('last_error'));
        $this->assertFalse($sync->status()['ok']);

        // Cut short: only the newest 3 listed (as if ENGLAND_SYNC_FROM were set again) — 12 would go: refused.
        $this->erpTamper = fn ($kind, $d) => $kind === 'ids' ? ['from' => $d['from'], 'ids' => array_slice($d['ids'], -3), 'count' => 3] : $d;
        $this->assertSame(12, $sync->run(true)['removal_blocked']);
        $this->assertSame($before, $this->snapshot());

        // A list that says it is incomplete, or is for another period, or holds rubbish: the run stops, nothing changes.
        foreach ([
            fn ($kind, $d) => $kind === 'ids' ? ['from' => $d['from'], 'ids' => array_slice($d['ids'], 2), 'count' => count($d['ids'])] : $d,
            fn ($kind, $d) => $kind === 'ids' ? ['from' => '2026-11-10', 'ids' => array_slice($d['ids'], -3), 'count' => 3] : $d,
            fn ($kind, $d) => $kind === 'ids' ? ['from' => $d['from'], 'ids' => ['x', 'y'], 'count' => 2] : $d,
            fn ($kind, $d) => $kind === 'ids' ? ['from' => $d['from']] : $d,
        ] as $bad) {
            $this->erpTamper = $bad;
            try {
                $sync->run(true);
                $this->fail('a bad id list stops the run');
            } catch (\RuntimeException) {
                // expected
            }
            $this->assertSame($before, $this->snapshot());
        }

        // A real single deletion still goes through, and the error clears once the ERP answers normally.
        $this->erpTamper = null;
        unset($this->erpSales[10005]);
        $s = $sync->run(true);
        $this->assertSame([1, 0], [$s['removed'], $s['removal_blocked']]);
        $this->assertNull(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::STATE)->value('last_error'));
        $this->assertSame(1, $this->copies(10005), 'hidden, never deleted');
    }

    public function test_a_partial_sale_never_blanks_a_good_copy(): void
    {
        $sync = $this->seedCopies();
        $before = $this->snapshot();
        foreach (['items', 'net_total', 'customer', 'updated_at'] as $missing) {
            // Regular sync: the ERP sends an edit of 10003 without one field.
            $this->erpTamper = function ($kind, $d) use ($missing) {
                if ($kind !== 'sales') {
                    return $d;
                }
                foreach ($d['sales'] as &$sale) {
                    if ($sale['id'] === 10003) {
                        unset($sale[$missing]);
                    }
                }
                return $d;
            };
            $this->erpSales[10003]['_cursor'] = '2026-11-04 09:58:00';
            try {
                $sync->run();
                $this->fail("a sale without {$missing} stops the run");
            } catch (\RuntimeException $e) {
                $this->assertStringContainsString('incomplete', $e->getMessage());
            }
            $this->assertSame($before, $this->snapshot());
            // Backfill: the same page is refused whole; the cursor stays where it was.
            $cursor = DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->value('cursor_since');
            try {
                $sync->backfill(5, true, 0);
                $this->fail("a backfill page with a sale without {$missing} stops the backfill");
            } catch (\RuntimeException) {
                // expected
            }
            $this->assertSame($before, $this->snapshot());
        }
        $this->erpTamper = null;
        $sync->run();
        $this->assertSame('TEST-HIST-10003', DB::table('fmcg_erp_sales')->where('erp_sale_id', 10003)->value('invoice_no'));
    }

    public function test_the_backfill_stops_safely_on_errors_rate_limits_and_bad_paging(): void
    {
        $this->erpSales += $this->history(450);
        $sync = new ErpSalesSync();
        $state = fn () => (array) DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->first(['cursor_since', 'cursor_after_id']);
        $sync->backfill(1, false, 0);
        $this->assertSame(200, DB::table('fmcg_erp_sales')->count());
        $saved = $state();

        $cases = [
            'rate limit' => fn () => $this->erpStatus = 429,
            'more promised, empty page' => fn () => $this->erpTamper = fn ($k, $d) => $k === 'sales' ? ['sales' => [], 'has_more' => true, 'next' => null] : $d,
            'sales without a cursor' => fn () => $this->erpTamper = fn ($k, $d) => $k === 'sales' ? ['next' => null] + $d : $d,
            'cursor going back' => fn () => $this->erpTamper = fn ($k, $d) => $k === 'sales' ? ['next' => ['since' => '2020-01-01 00:00:00', 'after_id' => 1]] + $d : $d,
            'not a list' => fn () => $this->erpTamper = fn ($k, $d) => $k === 'sales' ? ['sales' => ['a' => 'b'], 'has_more' => false] : $d,
            'not a sale' => fn () => $this->erpTamper = fn ($k, $d) => $k === 'sales' ? ['sales' => ['oops'], 'has_more' => false, 'next' => null] : $d,
        ];
        foreach ($cases as $name => $arrange) {
            $this->erpStatus = null;
            $this->erpTamper = null;
            $arrange();
            $count = DB::table('fmcg_erp_sales')->count();
            try {
                $sync->backfill(5, false, 0);
                $this->fail("{$name}: the backfill stops");
            } catch (\RuntimeException) {
                // expected
            }
            $this->assertSame($count, DB::table('fmcg_erp_sales')->count(), "{$name}: nothing written");
            $this->assertSame($saved, $state(), "{$name}: the saved cursor is unchanged");
            $this->assertNull(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->value('last_success_at'), "{$name}: not marked complete");
            $this->assertNotNull(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->value('last_error'));
        }
        // Healthy again: continues from the saved cursor, every sale exactly once.
        $this->erpStatus = null;
        $this->erpTamper = null;
        $this->assertTrue($sync->backfill(10, false, 0)['done']);
        $this->assertSame(453, DB::table('fmcg_erp_sales')->count());
        $this->assertSame(453, DB::table('fmcg_erp_sales')->distinct()->count('erp_sale_id'));
    }

    public function test_restart_and_concurrent_runs_never_duplicate_reset_or_interleave(): void
    {
        $sync = $this->seedCopies();
        $before = $this->snapshot();
        // Another backfill holds the run lock: this one refuses and changes nothing, not even progress.
        $other = \Illuminate\Support\Facades\Cache::lock('fmcg-erp-sales-backfill', 60);
        $this->assertTrue($other->get());
        $progress = (array) DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->first();
        try {
            $sync->backfill(5, true, 0);
            $this->fail('a second backfill must not run');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('Another ERP backfill is running', $e->getMessage());
        }
        $this->assertSame($progress, (array) DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->first());
        $other->release();
        // --restart twice: same rows, same staff data, same ids.
        $sync->backfill(5, true, 0);
        $r = $sync->backfill(5, true, 0);
        $this->assertSame([0, 0, 15, true], [$r['inserted'], $r['updated'], $r['unchanged'], $r['done']]);
        $this->assertSame($before, $this->snapshot());
    }

    public function test_dry_run_is_read_only(): void
    {
        $sync = $this->seedCopies();
        $this->erpSales += $this->history(4, 20001);
        $before = $this->snapshot() + ['state' => DB::table('fmcg_sync_state')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all()];
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addMinutes(10));
        $this->artisan('erp:backfill-sales --dry-run')->expectsOutputToContain('4 missing')->assertExitCode(0);
        $this->assertSame($before, $this->snapshot() + ['state' => DB::table('fmcg_sync_state')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all()]);
        // Also before any backfill ever ran: no progress row is created.
        DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->delete();
        $this->artisan('erp:backfill-sales --dry-run')->expectsOutputToContain('never started')->assertExitCode(0);
        $this->assertFalse(DB::table('fmcg_sync_state')->where('name', ErpSalesSync::BACKFILL_STATE)->exists());
    }

    public function test_history_appearing_without_any_backfill_is_silent_but_new_invoices_are_announced(): void
    {
        // Rollout-order independence: the ERP cutoff is removed while no backfill was ever run.
        config(['fmcg.erp_sales.reconcile_days' => 0]);
        $this->erpFrom = '2026-11-01';
        $sync = new ErpSalesSync();
        $sync->run();
        $sync->run();
        $this->erpSales += $this->history(30);
        $this->erpFrom = '';
        $sync->run(true);                           // the deletion check heals 20 missing old invoices
        $sync->run(true);                           // and the rest
        $this->assertSame(33, DB::table('fmcg_erp_sales')->count());
        $this->assertSame(0, DB::table('fmcg_app_notifications')->count(), 'history is not news');
        // A new invoice created a few minutes after the last sync (or during a 2-hour outage) is announced.
        $this->erpSales[701] = $this->erpSale(701, 'TEST-INV-701', '2026-11-04', '2026-11-04 10:05:00');
        $this->erpDown = true;
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addHours(2));
        try { $sync->run(); } catch (\RuntimeException) { /* outage */ }
        $this->erpDown = false;
        $this->erpSales[702] = $this->erpSale(702, 'TEST-INV-702', '2026-10-01', '2026-11-04 11:50:00'); // back-dated, created now
        $sync->run();
        $this->assertSame([1, 1], [$this->announced(701), $this->announced(702)]);
        // An invoice created 3 days before the last successful sync that only now appears is history: silent.
        $this->erpSales[703] = $this->erpSale(703, 'TEST-INV-703', '2026-11-01', '2026-11-01 10:00:00');
        $sync->run(true);
        $this->assertSame(1, $this->copies(703));
        $this->assertSame(0, $this->announced(703));
    }
}
