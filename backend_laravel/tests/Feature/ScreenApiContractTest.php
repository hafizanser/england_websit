<?php

namespace Tests\Feature;

use App\Models\Admin;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Screen-by-screen API contract of the England Orders app (27 Nov 2026, iOS handoff).
 *
 * Walks every API call each app screen makes (docs/ios-developer-handoff/SCREEN-TO-API-MAPPING.md, screen ids
 * EO-01 … EO-16), in the order a user would, and checks the envelope and the fields the screen reads.
 * Throw-away SQLite database with clearly labelled TEST records only (never real ERP or customer data); the ERP
 * feed is faked with its real response shape.
 *
 * With SCREEN_API_CAPTURE=<dir> each request/response pair is also written to <dir>/<name>.json, which the
 * Swagger / Postman generator uses as its examples, so every documented example is an actual response.
 */
class ScreenApiContractTest extends TestCase
{
    use RefreshDatabase;

    private const ERP = 'https://erp.test/accountrix_erp';
    private const TOKEN = 'erp-feed-test-token';

    private string $slips;
    private array $sales = [];
    private array $web = [];
    private ?string $capture = null;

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
        $this->capture = getenv('SCREEN_API_CAPTURE') ?: null;
        $this->slips = sys_get_temp_dir() . '/slips-contract-' . uniqid();
        config([
            'fmcg.slips_path' => $this->slips, 'fmcg.business_timezone' => 'Asia/Karachi',
            'fmcg.erp_sales.url' => self::ERP, 'fmcg.erp_sales.token' => self::TOKEN,
            'fmcg.erp_sales.sync_seconds' => 60, 'fmcg.erp_sales.reconcile_days' => 120,
        ]);
        // Wednesday 4 Nov 2026, 10:00 in Karachi: yesterday = 3 Nov, previous week = Mon 26 Oct – Sun 1 Nov.
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-04 05:00:00', 'UTC'));
        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);

        $c1 = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST Ali Kiryana', 'phone' => '03001234567', 'address' => 'Shop 4, Test Market', 'city' => 'Lahore']);
        $c2 = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST Bilal Store', 'phone' => '03217654321', 'address' => 'Test Bazaar', 'city' => 'Multan']);
        $mk = function (int $cust, string $placedUtc, string $status = 'pending') {
            $id = DB::table('fmcg_orders')->insertGetId(['code' => 'TMP' . uniqid(), 'customer_id' => $cust, 'status' => $status,
                'subtotal' => 5000, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 5000,
                'source' => 'website', 'placed_at' => $placedUtc, 'created_at' => $placedUtc, 'updated_at' => $placedUtc]);
            DB::table('fmcg_orders')->where('id', $id)->update(['code' => 'ENG-' . (1000 + $id)]);
            DB::table('fmcg_order_items')->insert(['order_id' => $id, 'product_id' => '7', 'name' => 'England Classic Razer', 'unit' => 'Carton',
                'qty' => 2, 'unit_price' => 2500, 'line_total' => 5000, 'discount' => 0]);
            return $id;
        };
        $this->web = [
            'today' => $mk($c1, '2026-11-04 03:00:00'),
            'yesterday' => $mk($c2, '2026-11-03 10:00:00', 'delivered'),
            'lastWeek' => $mk($c1, '2026-10-28 07:00:00', 'shipped'),
            'old' => $mk($c2, '2026-10-01 10:00:00', 'cancelled'),
        ];
        $this->sales = [
            501 => $this->sale(501, 'TEST-INV-501', '2026-11-04', '2026-11-04 09:10:00', 0),
            502 => $this->sale(502, 'TEST-INV-502', '2026-11-03', '2026-11-03 16:00:00', 2), // mixed invoice
            503 => $this->sale(503, 'TEST-INV-503', '2026-10-27', '2026-10-27 15:00:00', 0),
        ];
        Http::fake(fn (HttpRequest $r) => $this->feed($r));
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->slips);
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function sale(int $id, string $invoice, string $date, string $local, int $otherLines): array
    {
        return [
            'id' => $id, 'business_id' => 1, 'invoice_no' => $invoice, 'offline_no' => null, 'date' => $date, 'status' => 'posted',
            'net_total' => 12345.5, 'gross_total' => 12345.5, 'totals_scope' => 'whole_invoice',
            'lines_on_invoice' => 1 + $otherLines, 'other_company_lines' => $otherLines,
            'customer' => ['id' => 77, 'name' => 'TEST ERP Kiryana ' . $id, 'phone' => '03211112233', 'address' => 'Test Mandi'],
            'city' => 'Multan', 'pandi_name' => 'TEST Pandi', 'pandi_phone' => '03001112233', 'adda_name' => 'TEST Adda',
            'vehicle' => null, 'remarks' => null,
            'created_at' => CarbonImmutable::parse($local, 'Asia/Karachi')->toIso8601String(),
            'updated_at' => CarbonImmutable::parse($local, 'Asia/Karachi')->toIso8601String(),
            'posted_at' => null,
            'items' => [
                ['id' => $id * 10 + 1, 'item_id' => 9, 'code' => null, 'name' => 'England Today Razor', 'urdu_name' => 'ٹوڈے ریزر', 'company_id' => 173,
                    'type' => 'sale', 'packing' => '48 pcs/box', 'pack_unit' => 'CTN', 'unit' => 'PCS', 'pack_to_unit' => 576,
                    'pack_qty' => 2, 'unit_qty' => 5, 'bonus_qty' => 3, 'base_qty' => 1160],
            ],
            '_cursor' => $local,
        ];
    }

    /** The ERP feed (EnglandSalesController), faked with its real response shape. */
    private function feed(HttpRequest $r)
    {
        if (($r->header('Authorization')[0] ?? '') !== 'Bearer ' . self::TOKEN) {
            return Http::response(['ok' => false, 'error' => 'Invalid integration token'], 401);
        }
        $url = parse_url($r->url());
        if ($r->method() === 'POST' && preg_match('#/sales/(\d+)/builty/(front|back)$#', $url['path'], $m)) {
            $sha = hash('sha256', (string) (collect($r->data())->keyBy('name')['image']['contents'] ?? ''));
            return Http::response(['ok' => true, 'data' => ['sale_id' => (int) $m[1], 'side' => $m[2], 'sha256' => $sha, 'changed' => true]], 201);
        }
        if ($r->method() === 'GET' && preg_match('#/sales/(\d+)$#', $url['path'], $m)) {
            $one = $this->sales[(int) $m[1]] ?? null;
            return $one ? Http::response(['ok' => true, 'data' => ['sale' => array_diff_key($one, ['_cursor' => 1])]])
                : Http::response(['ok' => false, 'error' => 'Sale not found'], 404);
        }
        parse_str($url['query'] ?? '', $q);
        $all = collect($this->sales)->sortBy([['_cursor', 'asc'], ['id', 'asc']])->values();
        if (str_ends_with($url['path'], '/sales/ids')) {
            $ids = $all->filter(fn ($s) => $s['date'] >= $q['from'])->pluck('id')->sort()->values()->all();
            return Http::response(['ok' => true, 'data' => ['from' => $q['from'], 'ids' => $ids, 'count' => count($ids)]]);
        }
        $since = $q['since'] ?? '';
        $after = (int) ($q['after_id'] ?? 0);
        $page = $all->filter(fn ($s) => $since === '' || $s['_cursor'] > $since || ($s['_cursor'] === $since && $s['id'] > $after))->values();
        $out = $page->take((int) ($q['limit'] ?? 100));
        $last = $out->last();
        return Http::response(['ok' => true, 'data' => [
            'sales' => $out->map(fn ($s) => array_diff_key($s, ['_cursor' => 1]))->values()->all(),
            'has_more' => $page->count() > $out->count(),
            'next' => $last ? ['since' => $last['_cursor'], 'after_id' => $last['id']] : null,
            'server_time' => now()->toIso8601String(),
        ]]);
    }

    private function photo(string $name = 'builty-front.jpg'): UploadedFile
    {
        $tmp = tempnam(sys_get_temp_dir(), 'slip');
        copy(__DIR__ . '/../fixtures/slips/1200x1600.jpg', $tmp);
        return new UploadedFile($tmp, $name, 'image/jpeg', null, true);
    }

    /** Records one call for the docs (SCREEN_API_CAPTURE) and checks the app envelope. */
    private function api(string $name, string $method, string $path, array $body = [], array $headers = [], int $status = 200, bool $multipart = false): TestResponse
    {
        $this->flushHeaders();
        $res = $multipart
            ? $this->withHeaders($headers + ['Accept' => 'application/json'])->{strtolower($method)}($path, $body)
            : $this->withHeaders($headers)->json($method, $path, $body);
        $res->assertStatus($status);
        $json = $res->json();
        $this->assertIsArray($json, "$name: JSON body");
        $this->assertSame(['error', 'message', 'code', 'data'], array_keys($json), "$name: envelope keys");
        $this->assertSame($status >= 400, $json['error'], "$name: error flag");
        $this->assertSame($status, $json['code'], "$name: code = HTTP status");
        if ($status >= 400) {
            $this->assertIsString($json['data']['reason'] ?? null, "$name: data.reason");
        }
        if ($this->capture) {
            File::ensureDirectoryExists($this->capture);
            $req = array_map(fn ($v) => $v instanceof UploadedFile ? '<binary image/jpeg>' : $v, $body);
            File::put("{$this->capture}/{$name}.json", json_encode(
                ['request' => ['method' => $method, 'path' => $path, 'body' => $req ?: null, 'multipart' => $multipart], 'status' => $status, 'response' => $json],
                JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
            ));
        }
        return $res;
    }

    public function test_every_screen_gets_what_it_shows_from_its_own_api_calls(): void
    {
        // EO-02 Login: wrong password, missing fields, then a real sign-in.
        $this->api('EO-02_login_invalid', 'POST', '/app/auth/login', ['username' => 'teamlead', 'password' => 'wrong'], [], 401);
        $this->api('EO-02_login_validation', 'POST', '/app/auth/login', [], [], 422)->assertJsonStructure(['data' => ['reason', 'fields']]);
        $token = $this->api('EO-02_login', 'POST', '/app/auth/login', ['username' => 'teamlead', 'password' => 'secret-pass'])
            ->assertJsonStructure(['data' => ['token', 'id', 'username', 'role']])->json('data.token');
        $h = ['Authorization' => 'Bearer ' . $token];

        // EO-01 Splash / session restore and every protected call without a token.
        $this->api('EO-01_me', 'GET', '/app/auth/me', [], $h)->assertJsonPath('data.username', 'teamlead');
        $this->api('EO-01_me_unauthenticated', 'GET', '/app/auth/me', [], [], 401)->assertJsonPath('data.reason', 'unauthenticated');

        // EO-03 Orders home: data is the orders array; meta/counts/sources sit beside it.
        $todayBody = $this->api('EO-03_orders_today', 'GET', '/app/orders?tab=today&page=1&per_page=20', [], $h)
            ->assertJsonStructure([
                'data' => [['key', 'id', 'origin', 'code', 'status', 'order_date', 'customer' => ['name', 'phone', 'city'], 'front_url', 'back_url']],
                'counts' => ['today', 'yesterday', 'previous', 'all'],
                'meta' => ['tab', 'today', 'page', 'per_page', 'total', 'last_page', 'ranges', 'cities'],
                'sources' => ['website', 'erp'],
            ])->json();
        $today = $todayBody['data'];
        $this->assertSame('today', $todayBody['meta']['tab']);
        $this->assertSame(['from' => '2026-11-04', 'to' => '2026-11-04'], $todayBody['meta']['ranges']['today']);
        $this->assertSame(['from' => '2026-11-03', 'to' => '2026-11-03'], $todayBody['meta']['ranges']['yesterday']);
        $this->assertSame(['from' => '2026-10-26', 'to' => '2026-11-01'], $todayBody['meta']['ranges']['previous']);
        $this->assertSame(['from' => '', 'to' => ''], $todayBody['meta']['ranges']['all']);
        $this->assertEqualsCanonicalizing(['web-' . $this->web['today'], 'erp-' . $this->erp(501)], array_column($today, 'key'));
        $this->assertSame(['today' => 2, 'yesterday' => 2, 'previous' => 2, 'all' => 7], array_intersect_key($todayBody['counts'], array_flip(['today', 'yesterday', 'previous', 'all'])));

        // The ERP's own payment status of invoice 502 (ErpSalesSync payment check), shown as a badge only — never amounts.
        DB::table('fmcg_erp_sales')->where('erp_sale_id', 502)->update(['payment_status' => 'partial', 'payment_amount' => 12345.5,
            'payment_paid' => 5000, 'payment_remaining' => 7345.5, 'payment_checked_at' => '2026-11-04 04:30:00']);
        $y = $this->api('EO-03_orders_yesterday', 'GET', '/app/orders?tab=yesterday&page=1&per_page=20', [], $h)->json('data');
        $this->assertEqualsCanonicalizing(['web-' . $this->web['yesterday'], 'erp-' . $this->erp(502)], array_column($y, 'key'));
        $p = $this->api('EO-03_orders_previous', 'GET', '/app/orders?tab=previous&page=1&per_page=20', [], $h)->json('data');
        $this->assertEqualsCanonicalizing(['web-' . $this->web['lastWeek'], 'erp-' . $this->erp(503)], array_column($p, 'key'));
        $allBody = $this->api('EO-03_orders_all', 'GET', '/app/orders?tab=all&page=1&per_page=5', [], $h)->json();
        $this->assertSame([7, 2, 5], [$allBody['meta']['total'], $allBody['meta']['last_page'], count($allBody['data'])]);
        $this->api('EO-03_orders_all_page2', 'GET', '/app/orders?tab=all&page=2&per_page=5', [], $h)->assertJsonPath('meta.page', 2);

        // EO-03 search / EO-04 filter sheet: every filter is applied by the server; an empty answer is a 200.
        $s = $this->api('EO-03_orders_search', 'GET', '/app/orders?tab=all&q=TEST-INV-502', [], $h)->json('data');
        $this->assertSame(['erp-' . $this->erp(502)], array_column($s, 'key'));
        $this->api('EO-04_orders_filtered', 'GET', '/app/orders?tab=all&origin=website&status=delivered&builty=pending&from=2026-11-01&to=2026-11-04', [], $h)
            ->assertJsonPath('meta.total', 1);
        $this->api('EO-03_orders_empty', 'GET', '/app/orders?tab=today&q=no-such-order-zz', [], $h)
            ->assertJsonPath('data', [])->assertJsonPath('meta.total', 0);

        // EO-05 Order detail (website) and EO-06 ERP sale detail — data is the order object (no nested "order").
        $wid = $this->web['today'];
        $wcode = 'ENG-' . (1000 + $wid);
        $this->api('EO-05_order_detail', 'GET', "/app/orders/{$wid}", [], $h)
            ->assertJsonStructure(['data' => ['id', 'origin', 'code', 'status', 'source', 'order_date', 'customer', 'items', 'front_url', 'back_url', 'history', 'erp_link']]);
        $this->api('EO-05_order_not_found', 'GET', '/app/orders/999999', [], $h, 404)->assertJsonPath('data.reason', 'order_not_found');
        $eid = $this->erp(502);
        $erp = $this->api('EO-06_erp_sale_detail', 'GET', "/app/erp-sales/{$eid}", [], $h)->json('data');
        $this->assertSame('erp', $erp['origin']);
        $this->assertSame(2, $erp['erp']['other_company_lines']);
        $this->assertArrayNotHasKey('unit_price', $erp['items'][0]);
        $this->assertSame(['partial', 'whole_invoice', 'erp'], [$erp['payment']['status'], $erp['payment']['scope'], $erp['payment']['source']]);
        $this->assertSame('partial', collect($y)->firstWhere('origin', 'erp')['payment']['status']);

        // EO-07 Delivery edit sheet (PATCH, website and ERP): saved, cleared, validation, wrong order code.
        $this->api('EO-07_delivery_save', 'PATCH', "/app/orders/{$wid}/delivery",
            ['order_code' => $wcode, 'delivery_date' => '2026-11-05', 'pandi_name' => 'TEST Pandi', 'adda_name' => 'TEST Adda'], $h)
            ->assertJsonPath('data.delivery_date', '2026-11-05')->assertJsonPath('data.adda_name', 'TEST Adda');
        $this->api('EO-07_delivery_validation', 'PATCH', "/app/orders/{$wid}/delivery", ['order_code' => $wcode, 'delivery_date' => '2026-02-30'], $h, 422)
            ->assertJsonStructure(['data' => ['fields' => ['delivery_date']]]);
        $this->api('EO-07_delivery_mismatch', 'PATCH', "/app/orders/{$wid}/delivery", ['order_code' => 'ENG-1', 'adda_name' => 'x'], $h, 409)
            ->assertJsonPath('data.reason', 'order_mismatch');
        $this->api('EO-07_erp_delivery_save', 'PATCH', "/app/erp-sales/{$eid}/delivery", ['order_code' => 'TEST-INV-502', 'delivery_date' => '2026-11-06'], $h)
            ->assertJsonPath('data.delivery_date', '2026-11-06');

        // EO-09 Builty upload (front first, then back), EO-08 Builty viewer + signed image URL.
        $this->api('EO-09_builty_upload_missing', 'POST', "/app/orders/{$wid}/builty/front", ['order_code' => $wcode], $h, 422, true);
        $upFront = $this->api('EO-09_builty_upload_front', 'POST', "/app/orders/{$wid}/builty/front", ['order_code' => $wcode, 'image' => $this->photo()], $h, 201, true)
            ->assertJsonPath('data.side', 'front');
        $this->assertNotSame('', $upFront->json('data.front_url'));
        $upBack = $this->api('EO-09_builty_upload_back', 'POST', "/app/orders/{$wid}/builty/back", ['order_code' => $wcode, 'image' => $this->photo('builty-back.jpg')], $h, 201, true);
        $this->assertNotSame('', $upBack->json('data.back_url'));
        $b = $this->api('EO-08_builty', 'GET', "/app/orders/{$wid}/builty", [], $h)
            ->assertJsonStructure(['data' => ['origin', 'order_id', 'order_code', 'front_url', 'back_url']])->json('data');
        $img = $this->get(parse_url($b['front_url'], PHP_URL_PATH) . '?' . parse_url($b['front_url'], PHP_URL_QUERY));
        $img->assertOk();
        $this->assertStringStartsWith('image/', (string) $img->headers->get('Content-Type'));
        $this->get(parse_url($b['front_url'], PHP_URL_PATH))->assertStatus(403); // unsigned
        $this->api('EO-09_erp_builty_upload_front', 'POST', "/app/erp-sales/{$eid}/builty/front", ['order_code' => 'TEST-INV-502', 'image' => $this->photo()], $h, 201, true);
        $erpB = $this->api('EO-08_erp_builty', 'GET', "/app/erp-sales/{$eid}/builty", [], $h);
        $this->assertNotSame('', $erpB->json('data.front_url'));

        // EO-10 Link a website order to its ERP invoice: candidates, wrong invoice number, link, status, unlink.
        $link = $this->api('EO-10_erp_link', 'GET', "/app/orders/{$wid}/erp-link?q=TEST-INV-501", [], $h)
            ->assertJsonStructure(['data' => ['order_id', 'order_code', 'erp_link', 'candidates']])->json('data');
        $this->assertSame('', $link['erp_link']['invoice_no'] ?? null);
        $cand = collect($link['candidates'])->firstWhere('invoice_no', 'TEST-INV-501');
        $this->assertNotNull($cand);
        $this->api('EO-10_erp_link_mismatch', 'POST', "/app/orders/{$wid}/erp-link", ['order_code' => $wcode, 'erp_sale' => $cand['id'], 'invoice_no' => 'TEST-INV-999'], $h, 409)
            ->assertJsonPath('data.reason', 'invoice_mismatch');
        $this->api('EO-10_erp_link_create', 'POST', "/app/orders/{$wid}/erp-link", ['order_code' => $wcode, 'erp_sale' => $cand['id'], 'invoice_no' => 'TEST-INV-501'], $h, 201)
            ->assertJsonPath('data.erp_link.invoice_no', 'TEST-INV-501');
        $this->api('EO-10_erp_sync_status', 'GET', "/app/orders/{$wid}/erp-sync", [], $h);
        $this->api('EO-10_erp_sync_retry', 'POST', "/app/orders/{$wid}/erp-sync/retry", ['order_code' => $wcode], $h);
        $this->api('EO-10_erp_link_delete', 'DELETE', "/app/orders/{$wid}/erp-link", ['order_code' => $wcode], $h)->assertJsonPath('data.erp_link.invoice_no', '');
        $this->api('EO-06_erp_sale_sync_status', 'GET', "/app/erp-sales/{$eid}/erp-sync", [], $h);

        // ERP pull-to-refresh (manual sync).
        $this->api('EO-03_erp_sync', 'POST', '/app/erp-sales/sync', [], $h)->assertJsonStructure(['data' => ['summary', 'erp']]);

        // EO-13 Notifications (and the unread dot on EO-03 / EO-11): list, open one, mark all.
        DB::table('fmcg_app_notifications')->insert(['type' => 'order.new', 'title' => 'TEST New order ' . $wcode, 'body' => 'TEST Ali Kiryana · Lahore',
            'route' => "/orders/{$wid}", 'dedupe_key' => 'test-contract-1', 'created_at' => '2026-11-04 04:00:00']);
        $nBody = $this->api('EO-13_notifications', 'GET', '/app/notifications', [], $h)
            ->assertJsonStructure([
                'data' => [['id', 'type', 'title', 'body', 'route', 'read', 'createdAt']],
                'unread',
            ])->json();
        $this->assertGreaterThanOrEqual(1, $nBody['unread']);
        $this->api('EO-13_notification_read', 'POST', '/app/notifications/' . $nBody['data'][0]['id'] . '/read', [], $h)->assertJsonPath('data.read', true);
        $this->api('EO-13_notification_not_found', 'POST', '/app/notifications/999999/read', [], $h, 404);
        $this->api('EO-13_notifications_read_all', 'POST', '/app/notifications/read-all', [], $h)->assertJsonStructure(['data' => ['marked']]);

        // Push device registration (FCM; iOS uses the same endpoint once Firebase is set up for iOS).
        $this->api('EO-16_device_register_validation', 'POST', '/app/devices', [], $h, 422);
        $this->api('EO-16_device_register', 'POST', '/app/devices', ['token' => 'test-fcm-token-0001', 'platform' => 'android', 'device_id' => 'test-device-1', 'app_version' => '1.8.3'], $h);
        $this->api('EO-16_device_unregister', 'POST', '/app/devices/unregister', ['token' => 'test-fcm-token-0001'], $h);

        // EO-11 / EO-12 Sign out: the token stops working.
        $this->api('EO-12_logout', 'POST', '/app/auth/logout', [], $h)->assertJsonPath('data.logged_out', true);
        $this->app['auth']->forgetGuards();
        $this->api('EO-01_after_logout', 'GET', '/app/orders', [], $h, 401);
    }

    private function erp(int $erpId): int
    {
        return (int) DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpId)->value('id');
    }
}
