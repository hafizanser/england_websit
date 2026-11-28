<?php

namespace Tests\Feature;

use App\Models\Admin;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * England Orders mobile app API, against a throw-away SQLite database with
 * clearly labelled TEST orders (never the real order data).
 */
class OrderAppApiTest extends TestCase
{
    use RefreshDatabase;

    private string $slips;
    private array $ids = [];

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
        $this->slips = sys_get_temp_dir() . '/slips-' . uniqid();
        config(['fmcg.slips_path' => $this->slips, 'fmcg.business_timezone' => 'Asia/Karachi']);
        // 10:00 in Karachi on 4 Nov 2026 (= 05:00 UTC).
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-04 05:00:00', 'UTC'));

        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);
        $c1 = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST علی کریانہ', 'phone' => '03001234567', 'address' => 'Shop 4, Akbari Mandi', 'city' => 'Lahore']);
        $c2 = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST Bilal Store', 'phone' => '0321-7654321', 'address' => 'Main Bazaar', 'city' => 'Multan']);
        $mk = function (int $cust, string $placedUtc, string $status = 'pending') {
            $id = DB::table('fmcg_orders')->insertGetId(['code' => 'TMP' . uniqid(), 'customer_id' => $cust, 'status' => $status,
                'subtotal' => 5000, 'promo_discount' => 0, 'item_discount' => 200, 'delivery' => 0, 'total' => 4800,
                'source' => 'website', 'placed_at' => $placedUtc, 'created_at' => $placedUtc, 'updated_at' => $placedUtc]);
            DB::table('fmcg_orders')->where('id', $id)->update(['code' => 'ENG-' . (1000 + $id)]);
            DB::table('fmcg_order_items')->insert(['order_id' => $id, 'product_id' => '7', 'name' => 'England Classic Razer', 'unit' => 'Carton',
                'qty' => 2, 'unit_price' => 2500, 'line_total' => 5000, 'discount' => 200]);
            return $id;
        };
        $this->ids = [
            'today' => $mk($c1, '2026-11-04 03:00:00'),              // 08:00 PKT today
            'todayLate' => $mk($c2, '2026-11-03 20:30:00'),          // 01:30 PKT today (still "today" in Karachi)
            'yesterday' => $mk($c1, '2026-11-03 10:00:00', 'delivered'),
            'old' => $mk($c2, '2026-10-01 10:00:00', 'cancelled'),
        ];
        // A multi-product order.
        DB::table('fmcg_order_items')->insert(['order_id' => $this->ids['today'], 'product_id' => '9', 'name' => 'England 5G Razor', 'sub' => 'Pack of 10',
            'unit' => 'Carton', 'qty' => 5, 'unit_price' => 3000, 'line_total' => 15000, 'discount' => 0]);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->slips);
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function token(): string
    {
        return $this->postJson('/app/auth/login', ['username' => 'teamlead', 'password' => 'secret-pass'])->assertOk()->json('data.token');
    }

    private function api(string $method, string $uri, array $data = [])
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->token())->json($method, $uri, $data);
    }

    private function photo(int $w = 1200, int $h = 1600): UploadedFile
    {
        // Real image files (no GD needed to run the tests).
        return $this->fixture("{$w}x{$h}.jpg");
    }

    private function fixture(string $name): UploadedFile
    {
        $src = __DIR__ . '/../fixtures/slips/' . $name;
        $tmp = tempnam(sys_get_temp_dir(), 'slip');
        copy($src, $tmp);
        return new UploadedFile($tmp, $name, null, null, true);
    }

    private function code(string $key): string
    {
        return 'ENG-' . (1000 + $this->ids[$key]);
    }

    private function envelope($r, int $code, bool $error = false)
    {
        $r->assertStatus($code)->assertJsonPath('error', $error)->assertJsonPath('code', $code);
        $this->assertIsString($r->json('message'));
        $this->assertIsArray($r->json('data'));
        return $r;
    }

    public function test_auth_uses_the_app_envelope(): void
    {
        $r = $this->envelope($this->getJson('/app/orders'), 401, true);
        $this->assertSame('unauthenticated', $r->json('data.reason'));
        $this->assertSame('invalid_credentials', $this->envelope($this->postJson('/app/auth/login', ['username' => 'teamlead', 'password' => 'nope']), 401, true)->json('data.reason'));
        $r = $this->envelope($this->postJson('/app/auth/login', []), 422, true);
        $this->assertSame('validation_failed', $r->json('data.reason'));
        $this->assertArrayHasKey('username', $r->json('data.fields'));

        $t = $this->token();
        $this->envelope($this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/auth/me'), 200)->assertJsonPath('data.user.username', 'teamlead');
        // Signing in to the website dashboard does not sign the app out; the website keeps its own envelope.
        $this->postJson('/auth/admin/login', ['username' => 'teamlead', 'password' => 'secret-pass'])->assertOk()->assertJsonPath('ok', true);
        $this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/auth/me')->assertOk();
        // Unknown /app route → app envelope.
        $this->assertSame('not_found', $this->envelope($this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/nope'), 404, true)->json('data.reason'));
    }

    public function test_cards_carry_city_adda_and_every_product_with_quantities_but_no_prices(): void
    {
        $t = $this->token();
        $get = fn ($q) => $this->envelope($this->withHeader('Authorization', 'Bearer ' . $t)->getJson('/app/orders?' . $q), 200);

        $r = $get('tab=today');
        $this->assertSame(['today' => 2, 'yesterday' => 1, 'previous' => 0, 'all' => 4, 'tomorrow' => 0], $r->json('data.counts'));
        $this->assertEqualsCanonicalizing([$this->ids['today'], $this->ids['todayLate']], array_column($r->json('data.orders'), 'id'));
        $this->assertSame('2026-11-04', $r->json('data.meta.today'));
        $card = collect($r->json('data.orders'))->firstWhere('id', $this->ids['today']);
        $this->assertSame($this->code('today'), $card['code']);
        $this->assertSame(['name' => 'TEST علی کریانہ', 'phone' => '03001234567', 'city' => 'Lahore'], $card['customer']);
        $this->assertSame(2, $card['items_count']);
        $this->assertSame([['England Classic Razer', 'Carton', 2], ['England 5G Razor', 'Carton', 5]],
            array_map(fn ($i) => [$i['name'], $i['unit'], $i['qty']], $card['items']));
        $this->assertNull($card['adda_name']);
        $this->assertSame(['uploaded' => false, 'uploaded_at' => null], $card['builty']['front']);
        $this->assertSame(0, $card['builty']['uploaded_count']);
        $this->assertFalse($card['builty']['complete']);
        // No price, total or discount anywhere in the list.
        $json = json_encode($r->json('data.orders'));
        foreach (['total', 'price', 'discount', 'subtotal', 'line_total'] as $k) {
            $this->assertStringNotContainsString('"' . $k . '"', $json, "list must not expose $k");
        }

        // Adda + delivery date are shown on the card, but the order stays in the list of its ORDER date
        // (18 Nov 2026: the delivery date never moves an order between the date lists).
        $this->withHeader('Authorization', 'Bearer ' . $t)->patchJson("/app/orders/{$this->ids['yesterday']}/delivery", ['delivery_date' => '2026-11-05', 'pandi_name' => 'Akram Pandi', 'adda_name' => 'Badami Bagh Adda'])->assertOk();
        $r = $get('tab=tomorrow');
        $this->assertSame([], array_column($r->json('data.orders'), 'id'));
        $this->assertSame(['today' => 2, 'yesterday' => 1, 'previous' => 0, 'all' => 4, 'tomorrow' => 0], $r->json('data.counts'));
        // 19 Nov 2026: 3 Nov is Yesterday (business day 4 Nov); Previous is the previous calendar week (26 Oct – 1 Nov).
        $prev = collect($get('tab=yesterday')->json('data.orders'))->keyBy('id');
        $this->assertSame('Badami Bagh Adda', $prev[$this->ids['yesterday']]['adda_name']);
        $this->assertSame('2026-11-05', $prev[$this->ids['yesterday']]['delivery_date']);
        $this->assertSame('2026-11-03', $prev[$this->ids['yesterday']]['effective_date']);

        // Search and filters still work.
        $this->assertSame(2, $get('tab=all&q=' . urlencode('علی'))->json('data.meta.total'));
        $this->assertSame(2, $get('tab=all&q=' . urlencode('+92 321 7654321'))->json('data.meta.total'));
        $this->assertSame([$this->ids['old']], array_column($get('tab=all&q=' . $this->code('old'))->json('data.orders'), 'id'));
        $this->assertSame(1, $get('tab=all&status=cancelled')->json('data.meta.total'));
        $this->assertSame(3, $get('tab=all&from=2026-11-04')->json('data.meta.total'));
        $this->assertSame(1, $get('tab=all&to=2026-10-31')->json('data.meta.total'));
        $p = $get('tab=all&per_page=5&page=1');
        $this->assertSame(1, $p->json('data.meta.last_page'));
        $this->assertCount(4, $p->json('data.orders'));
    }

    public function test_order_detail_has_products_and_customer_without_prices(): void
    {
        $r = $this->envelope($this->api('GET', "/app/orders/{$this->ids['today']}"), 200);
        $o = $r->json('data.order');
        $this->assertSame(['name' => 'TEST علی کریانہ', 'phone' => '03001234567', 'address' => 'Shop 4, Akbari Mandi', 'city' => 'Lahore'], $o['customer']);
        $this->assertSame(['England Classic Razer', 'England 5G Razor'], array_column($o['items'], 'name'));
        $this->assertSame([2, 5], array_column($o['items'], 'qty'));
        $this->assertSame('2026-11-04', $o['order_date']);
        $this->assertFalse($o['builty']['front']['uploaded']);
        $this->assertFalse($o['builty']['back']['uploaded']);
        $this->assertArrayNotHasKey('totals', $o);
        $this->assertStringNotContainsString('price', json_encode($o));
        $this->assertSame('order_not_found', $this->envelope($this->api('GET', '/app/orders/999999'), 404, true)->json('data.reason'));
    }

    public function test_builty_front_and_back_upload_replace_view_and_isolation(): void
    {
        $id = $this->ids['today'];
        $code = $this->code('today');
        $before = (array) DB::table('fmcg_orders')->where('id', $id)->first();
        $items = DB::table('fmcg_order_items')->where('order_id', $id)->get()->toArray();
        $h = ['Authorization' => 'Bearer ' . $this->token(), 'Accept' => 'application/json'];
        $post = fn (string $side, array $data, ?int $oid = null) => $this->withHeaders($h)->post('/app/orders/' . ($oid ?? $id) . "/builty/{$side}", $data);

        // Wrong / missing order code → 409, nothing stored.
        $this->assertSame('order_mismatch', $this->envelope($post('front', ['order_code' => $this->code('todayLate'), 'image' => $this->photo()]), 409, true)->json('data.reason'));
        $this->envelope($post('front', ['image' => $this->photo()]), 409, true);
        // Validation.
        $this->assertSame('validation_failed', $this->envelope($post('front', ['order_code' => $code]), 422, true)->json('data.reason'));
        $this->assertSame('image_type_not_allowed', $this->envelope($post('front', ['order_code' => $code, 'image' => UploadedFile::fake()->create('x.pdf', 20, 'application/pdf')]), 422, true)->json('data.reason'));
        $this->assertSame('image_too_small', $this->envelope($post('back', ['order_code' => $code, 'image' => $this->photo(100, 80)]), 422, true)->json('data.reason'));
        $this->envelope($post('side', ['order_code' => $code, 'image' => $this->photo()]), 404, true);
        $this->assertNull(DB::table('fmcg_order_deliveries')->where('order_id', $id)->value('slip_path'));

        // Front only → complete (Back optional, 18 Nov 2026).
        $r = $this->envelope($post('front', ['order_code' => $code, 'image' => $this->photo()]), 201);
        $this->assertSame('front', $r->json('data.side'));
        $this->assertTrue($r->json('data.builty.front.uploaded'));
        $this->assertFalse($r->json('data.builty.back.uploaded'));
        $this->assertSame(1, $r->json('data.builty.uploaded_count'));
        $this->assertTrue($r->json('data.builty.complete'));
        $this->assertSame([$id], array_column($this->withHeaders($h)->getJson('/app/orders?tab=all&builty=uploaded')->json('data.orders'), 'id'));
        $this->assertSame([], array_column($this->withHeaders($h)->getJson('/app/orders?tab=all&builty=partial')->json('data.orders'), 'id'));
        $this->assertStringNotContainsString('pandi-slips', json_encode($r->json()), 'no private storage path in responses');
        $this->assertStringNotContainsString($this->slips, json_encode($r->json()));

        // Back added → still complete, both sides.
        $r = $this->envelope($post('back', ['order_code' => $code, 'image' => $this->fixture('900x1200.png')]), 201);
        $this->assertTrue($r->json('data.builty.complete'));
        $this->assertSame('image/png', $r->json('data.builty.back.mime'));
        $d = DB::table('fmcg_order_deliveries')->where('order_id', $id)->first();
        $this->assertStringStartsWith($id . '/' . $code . '-builty-front-', $d->slip_path);
        $this->assertStringStartsWith($id . '/' . $code . '-builty-back-', $d->builty_back_path);
        $this->assertCount(2, File::files($this->slips . '/' . $id));

        // Builty filter: complete vs missing.
        $this->assertSame([$id], array_column($this->withHeaders($h)->getJson('/app/orders?tab=all&builty=uploaded')->json('data.orders'), 'id'));
        $this->assertSame(3, $this->withHeaders($h)->getJson('/app/orders?tab=all&builty=pending')->json('data.meta.total'));

        // Cards: complete for this order only.
        $cards = collect($this->withHeaders($h)->getJson('/app/orders?tab=today')->json('data.orders'))->keyBy('id');
        $this->assertTrue($cards[$id]['builty']['complete']);
        $this->assertSame(0, $cards[$this->ids['todayLate']]['builty']['uploaded_count']);

        // Viewer: signed URLs stream the right bytes with no bearer token.
        $v = $this->envelope($this->withHeaders($h)->getJson("/app/orders/{$id}/builty"), 200);
        $this->assertSame($code, $v->json('data.order_code'));
        $front = $v->json('data.builty.front.url');
        $back = $v->json('data.builty.back.url');
        $this->assertStringContainsString("/app/orders/{$id}/builty/front/image", $front);
        $this->assertStringStartsWith("/app/orders/{$id}/builty/front/image?", $v->json('data.builty.front.path'));
        $this->flushHeaders();
        $this->get($v->json('data.builty.front.path'), ['X-Forwarded-Proto' => 'https'])->assertOk(); // scheme-independent
        $this->flushHeaders();
        $this->get($front)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->get($back)->assertOk()->assertHeader('Content-Type', 'image/png');
        // Tampered URL (another order / other side) → refused.
        $this->assertSame('link_expired', $this->envelope($this->getJson(str_replace("/orders/{$id}/", '/orders/' . $this->ids['todayLate'] . '/', $front)), 403, true)->json('data.reason'));
        $this->getJson(str_replace('/front/', '/back/', $front))->assertStatus(403);
        $this->getJson("/app/orders/{$id}/builty/front/image")->assertStatus(403);
        // Other order's viewer has nothing.
        $o = $this->withHeaders($h)->getJson('/app/orders/' . $this->ids['todayLate'] . '/builty')->json('data.builty');
        $this->assertSame(['front' => ['uploaded' => false], 'back' => ['uploaded' => false], 'uploaded_count' => 0, 'complete' => false], $o);

        // A new back photo becomes current; the earlier one is kept as Builty history
        // (approved 13 Nov 2026: never delete a Builty photo). The old URL no longer opens it.
        $oldBack = $d->builty_back_path;
        $this->envelope($post('back', ['order_code' => $code, 'image' => $this->photo(3000, 4000)]), 201);
        $newBack = DB::table('fmcg_order_deliveries')->where('order_id', $id)->value('builty_back_path');
        $this->assertNotSame($oldBack, $newBack);
        $this->assertFileExists($this->slips . '/' . $oldBack);
        $this->assertCount(3, File::files($this->slips . '/' . $id));
        $this->assertSame([$oldBack, $newBack], DB::table('fmcg_builty_photos')->where('kind', 'website')->where('record_id', $id)
            ->where('side', 'back')->orderBy('id')->pluck('path')->all());
        $this->flushHeaders();
        $this->assertSame('image_replaced', $this->envelope($this->getJson($back), 410, true)->json('data.reason'));
        // Front still intact.
        $this->assertSame($d->slip_path, DB::table('fmcg_order_deliveries')->where('order_id', $id)->value('slip_path'));

        // Expired link.
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addMinutes(31));
        $this->travel(31)->minutes();
        $this->getJson($front)->assertStatus(403);
        $this->travelBack();

        // The order, its items and its status are exactly as before.
        $this->assertSame($before, (array) DB::table('fmcg_orders')->where('id', $id)->first());
        $this->assertEquals($items, DB::table('fmcg_order_items')->where('order_id', $id)->get()->toArray());
        $this->assertSame(0, DB::table('fmcg_order_status_history')->count());
    }

    public function test_legacy_slip_endpoints_map_to_the_front_image(): void
    {
        $id = $this->ids['old'];
        $h = ['Authorization' => 'Bearer ' . $this->token(), 'Accept' => 'application/json'];
        $this->envelope($this->withHeaders($h)->post("/app/orders/{$id}/slip", ['order_code' => $this->code('old'), 'slip' => $this->photo()]), 201)
            ->assertJsonPath('data.builty.front.uploaded', true);
        $this->withHeaders($h)->get("/app/orders/{$id}/slip")->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $this->getJson("/app/orders/{$id}/slip")->assertStatus(401);
    }

    public function test_delivery_fields_validate_and_clear(): void
    {
        $id = $this->ids['old'];
        $r = $this->envelope($this->api('PATCH', "/app/orders/{$id}/delivery", ['delivery_date' => '2026-02-30']), 422, true);
        $this->assertArrayHasKey('delivery_date', $r->json('data.fields'));
        $this->api('PATCH', "/app/orders/{$id}/delivery", ['pandi_name' => str_repeat('x', 121)])->assertStatus(422);
        $this->api('PATCH', "/app/orders/{$id}/delivery", ['order_code' => 'ENG-1', 'pandi_name' => 'X'])->assertStatus(409);
        $this->api('PATCH', "/app/orders/{$id}/delivery", ['pandi_name' => '  Akram   Pandi ', 'adda_name' => 'لاری اڈہ'])->assertOk()
            ->assertJsonPath('data.order.pandi_name', 'Akram Pandi')->assertJsonPath('data.order.adda_name', 'لاری اڈہ');
        $this->api('PATCH', "/app/orders/{$id}/delivery", ['pandi_name' => '', 'delivery_date' => ''])->assertOk()
            ->assertJsonPath('data.order.pandi_name', null)->assertJsonPath('data.order.adda_name', 'لاری اڈہ');
        $this->assertSame('cancelled', DB::table('fmcg_orders')->where('id', $id)->value('status'));
    }

    /**
     * 19 Nov 2026 — the four date lists: Today / Yesterday / Previous (the previous calendar week, Monday–Sunday) / All,
     * by the ORDER date (ERP invoice date / website placement day in Asia/Karachi), never the delivery date; checked
     * at the Karachi midnight and week boundaries. 4 Nov 2026 is a Wednesday: Previous = Mon 26 Oct – Sun 1 Nov.
     */
    public function test_date_tabs_follow_the_order_date_in_karachi_not_the_delivery_date(): void
    {
        DB::table('fmcg_order_deliveries')->delete();
        $place = fn (string $utc) => DB::table('fmcg_orders')->insertGetId(['code' => 'B' . uniqid(), 'customer_id' => 1, 'status' => 'pending',
            'subtotal' => 1, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 1, 'source' => 'website',
            'placed_at' => $utc, 'created_at' => $utc, 'updated_at' => $utc]);
        $lastMinute = $place('2026-11-04 18:59:59');      // 23:59:59 PKT, 4 Nov
        $laterDelivery = $place('2026-11-04 10:00:00');   // placed 4 Nov, delivery date 5 Nov (conflicting)
        DB::table('fmcg_order_deliveries')->insert(['order_id' => $laterDelivery, 'delivery_date' => '2026-11-05', 'created_at' => now(), 'updated_at' => now()]);
        $earlierDelivery = $place('2026-11-04 11:00:00'); // placed 4 Nov, delivery date 3 Nov (conflicting)
        DB::table('fmcg_order_deliveries')->insert(['order_id' => $earlierDelivery, 'delivery_date' => '2026-11-03', 'created_at' => now(), 'updated_at' => now()]);
        $prevWeekFirst = $place('2026-10-25 19:00:00');   // Mon 26 Oct 00:00:00 PKT — first second of the previous week
        $prevWeekLast = $place('2026-11-01 18:59:59');    // Sun 1 Nov 23:59:59 PKT — last second of the previous week
        $beforePrevWeek = $place('2026-10-25 18:59:59');  // Sun 25 Oct 23:59:59 PKT — the week before: All only
        $thisMonday = $place('2026-11-01 19:00:00');      // Mon 2 Nov 00:00 PKT — this week: All only (on 4 Nov)
        $erp = fn (int $id, string $date) => DB::table('fmcg_erp_sales')->insertGetId(['erp_sale_id' => $id, 'invoice_no' => (string) $id, 'sale_date' => $date,
            'items' => '[]', 'erp_created_at' => '2026-11-04 06:00:00', 'created_at' => now(), 'updated_at' => now()]);
        $deliver = fn (int $id, string $date) => DB::table('fmcg_erp_sale_deliveries')->insert(['erp_sale_id' => $id, 'delivery_date' => $date, 'created_at' => now(), 'updated_at' => now()]);
        $erpToday = $erp(9001, '2026-11-04');
        $erpTomorrow = $erp(9002, '2026-11-05');            // invoice dated tomorrow: in no day list, only All
        $erpYesterday = $erp(9003, '2026-11-03');
        $deliver($erpYesterday, '2026-11-05');              // delivery date tomorrow: still Yesterday's
        $erpPrevMon = $erp(9004, '2026-10-26');
        $deliver($erpPrevMon, '2026-11-04');                // delivery date today: still in the previous week
        $erpPrevSun = $erp(9005, '2026-11-01');
        $erpBeforePrev = $erp(9006, '2026-10-25');          // Sunday before the previous week
        $erpThisMon = $erp(9007, '2026-11-02');             // this week's Monday
        $erpHistoric = $erp(9008, '2024-01-15');            // far in the past: All only, no cutoff
        $erpRemoved = $erp(9009, '2026-11-04');             // deleted in the ERP: in no list
        DB::table('fmcg_erp_sales')->where('id', $erpRemoved)->update(['erp_removed_at' => '2026-11-04 07:00:00']);

        $list = function (string $nowUtc, string $tab): array {
            $r = (new \App\Repositories\OrderDeliveryRepo(CarbonImmutable::parse($nowUtc, 'UTC')))->paginate($tab, [], 1, 50);
            $this->assertSame($tab, $r['meta']['tab']);
            $this->assertSame($r['meta']['total'], $r['counts'][$tab], "count of {$tab}");
            $this->assertCount($r['meta']['total'], $r['orders'], "{$tab}: every counted order is on the page");
            return $r;
        };
        $ids = fn (string $now, string $tab): array => array_map(fn ($o) => $o['key'], $list($now, $tab)['orders']);
        $w = fn ($id) => 'web-' . $id;
        $e = fn ($id) => 'erp-' . $id;
        $eligible = DB::table('fmcg_orders')->count() + DB::table('fmcg_erp_sales')->whereNull('erp_removed_at')->count();

        // One second before Karachi midnight: business day Wed 4 Nov.
        $before = '2026-11-04 18:59:59';
        $this->assertSame('2026-11-04', (new \App\Repositories\OrderDeliveryRepo(CarbonImmutable::parse($before, 'UTC')))->businessToday());
        $this->assertEqualsCanonicalizing([$w($lastMinute), $w($laterDelivery), $w($earlierDelivery), $w($this->ids['today']), $w($this->ids['todayLate']), $e($erpToday)], $ids($before, 'today'));
        $this->assertEqualsCanonicalizing([$w($this->ids['yesterday']), $e($erpYesterday)], $ids($before, 'yesterday'));
        $this->assertEqualsCanonicalizing([$w($prevWeekFirst), $w($prevWeekLast), $e($erpPrevMon), $e($erpPrevSun)], $ids($before, 'previous'));
        $all = $ids($before, 'all');
        $this->assertCount($eligible, $all, 'All: every eligible order, nothing left out');
        $this->assertNotContains($e($erpRemoved), $all);
        foreach ([$e($erpTomorrow), $e($erpHistoric), $w($beforePrevWeek), $w($thisMonday), $e($erpBeforePrev), $e($erpThisMon), $w($this->ids['old'])] as $k) {
            $this->assertContains($k, $all);
        }
        $this->assertSame([
            'today' => ['from' => '2026-11-04', 'to' => '2026-11-04'],
            'yesterday' => ['from' => '2026-11-03', 'to' => '2026-11-03'],
            'previous' => ['from' => '2026-10-26', 'to' => '2026-11-01'],
            'all' => null,
            'tomorrow' => ['from' => '2026-11-05', 'to' => '2026-11-05'],
        ], $list($before, 'today')['meta']['ranges']);

        // Karachi midnight exactly: Thu 5 Nov — everything dated 4 Nov is Yesterday's; the previous week is unchanged.
        $at = '2026-11-04 19:00:00';
        $this->assertEqualsCanonicalizing([$e($erpTomorrow)], $ids($at, 'today'));
        $this->assertEqualsCanonicalizing([$w($lastMinute), $w($laterDelivery), $w($earlierDelivery), $w($this->ids['today']), $w($this->ids['todayLate']), $e($erpToday)], $ids($at, 'yesterday'));
        $this->assertEqualsCanonicalizing($ids($before, 'previous'), $ids($at, 'previous'));

        // Week boundary: Sunday 8 Nov 23:59:59 PKT still has the old previous week; Monday 9 Nov 00:00 moves it to 2–8 Nov.
        $sun = '2026-11-08 18:59:59';
        $mon = '2026-11-08 19:00:00';
        $this->assertEqualsCanonicalizing($ids($before, 'previous'), $ids($sun, 'previous'));
        $this->assertEqualsCanonicalizing([$w($thisMonday), $e($erpThisMon), $w($this->ids['yesterday']), $e($erpYesterday),
            $w($lastMinute), $w($laterDelivery), $w($earlierDelivery), $w($this->ids['today']), $w($this->ids['todayLate']), $e($erpToday), $e($erpTomorrow)],
            $ids($mon, 'previous'));
        $this->assertSame(['from' => '2026-11-02', 'to' => '2026-11-08'], $list($mon, 'previous')['meta']['ranges']['previous']);
        $this->assertSame([], $ids($mon, 'yesterday'));       // Sunday 8 Nov: nothing dated then

        // Today / Yesterday / Previous never overlap; All holds all of them.
        foreach ([$before, $at, $sun, $mon] as $now) {
            $parts = array_merge($ids($now, 'today'), $ids($now, 'yesterday'), $ids($now, 'previous'));
            $this->assertSame(count($parts), count(array_unique($parts)));
            $this->assertSame([], array_diff($parts, $ids($now, 'all')));
            $this->assertCount($eligible, $ids($now, 'all'));
        }

        // Older app builds (≤ 1.7.0) still ask for "tomorrow" by name: they get tomorrow's invoices, never Today's.
        $this->assertEqualsCanonicalizing([$e($erpTomorrow)], $ids($before, 'tomorrow'));

        // Over the API: the same lists, the server's business day and ranges, and the card's list day = the order date.
        CarbonImmutable::setTestNow(CarbonImmutable::parse($before, 'UTC'));
        $r = $this->api('GET', '/app/orders?tab=previous')->assertOk();
        $this->assertSame('previous', $r->json('data.meta.tab'));
        $this->assertSame('2026-11-04', $r->json('data.meta.today'));
        $this->assertSame(['from' => '2026-10-26', 'to' => '2026-11-01'], $r->json('data.meta.ranges.previous'));
        $this->assertSame(4, $r->json('data.meta.total'));
        $this->assertSame(['today', 'yesterday', 'previous', 'all', 'tomorrow'], array_keys($r->json('data.counts')));
        $cards = collect($r->json('data.orders'))->keyBy('key');
        $this->assertSame('2026-11-04', $cards[$e($erpPrevMon)]['delivery_date']);
        $this->assertSame('2026-10-26', $cards[$e($erpPrevMon)]['effective_date']);
        $y = $this->api('GET', '/app/orders?tab=yesterday')->assertOk();
        $this->assertSame('yesterday', $y->json('data.meta.tab'));
        $this->assertSame(2, $y->json('data.counts.yesterday'));
        $this->assertSame('2026-11-04', $this->api('GET', '/app/orders/' . $laterDelivery)->json('data.order.effective_date'));
        $this->assertSame('2026-11-03', $this->api('GET', '/app/erp-sales/' . $erpYesterday)->json('data.order.effective_date'));
    }

    /**
     * 19 Nov 2026 — the business's own example, Thursday 19 Nov 2026 (Asia/Karachi): the tabs are independent filters.
     * آج = 19 Nov · گزشتہ کل = 18 Nov · پچھلے = Mon 9 – Sun 15 Nov · تمام = every eligible order (16–17 Nov and older too).
     * Yesterday's and last week's orders are ALSO in All; nothing is merged or excluded; delivery dates change nothing.
     */
    public function test_thursday_19_nov_tabs_are_independent_filters_and_all_holds_everything(): void
    {
        DB::table('fmcg_order_deliveries')->delete();
        $now = '2026-11-19 07:00:00'; // 12:00 PKT, Thu 19 Nov 2026
        $web = fn (string $utc) => DB::table('fmcg_orders')->insertGetId(['code' => 'W' . uniqid(), 'customer_id' => 1, 'status' => 'pending',
            'subtotal' => 1, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 1, 'source' => 'website',
            'placed_at' => $utc, 'created_at' => $utc, 'updated_at' => $utc]);
        $erp = fn (int $id, string $date) => DB::table('fmcg_erp_sales')->insertGetId(['erp_sale_id' => $id, 'invoice_no' => (string) $id, 'sale_date' => $date,
            'items' => '[]', 'erp_created_at' => $date . ' 06:00:00', 'created_at' => now(), 'updated_at' => now()]);
        $byDate = [];
        foreach (['2026-11-19', '2026-11-18', '2026-11-17', '2026-11-16', '2026-11-15', '2026-11-12', '2026-11-09', '2026-11-08', '2026-10-01', '2026-11-20'] as $i => $d) {
            $byDate[$d] = ['erp-' . $erp(7000 + $i, $d)];
        }
        $byDate['2026-11-18'][] = 'web-' . $web('2026-11-18 14:30:00');   // 19:30 PKT 18 Nov (website order)
        $byDate['2026-11-18'][] = 'web-' . $web('2026-11-17 19:00:00');   // 00:00 PKT 18 Nov — first second of yesterday
        $byDate['2026-11-17'][] = 'web-' . $web('2026-11-17 18:59:59');   // 23:59:59 PKT 17 Nov
        $byDate['2026-11-15'][] = 'web-' . $web('2026-11-15 18:59:59');   // 23:59:59 PKT Sun 15 Nov — last second of last week
        $byDate['2026-11-09'][] = 'web-' . $web('2026-11-08 19:00:00');   // 00:00 PKT Mon 9 Nov — first second of last week
        $byDate['2026-11-08'][] = 'web-' . $web('2026-11-08 18:59:59');   // 23:59:59 PKT Sun 8 Nov — the week before
        $yesterdayErp = $byDate['2026-11-18'][0];
        DB::table('fmcg_erp_sale_deliveries')->insert(['erp_sale_id' => (int) substr($yesterdayErp, 4), 'delivery_date' => '2026-11-19', 'created_at' => now(), 'updated_at' => now()]);
        $lastWeekErp = $byDate['2026-11-12'][0];
        DB::table('fmcg_erp_sale_deliveries')->insert(['erp_sale_id' => (int) substr($lastWeekErp, 4), 'delivery_date' => '2026-11-18', 'created_at' => now(), 'updated_at' => now()]);
        // setUp's own orders (3–4 Nov and 1 Oct) are older eligible orders: All must hold them too.
        $older = array_map(fn ($id) => 'web-' . $id, array_values($this->ids));

        $repo = new \App\Repositories\OrderDeliveryRepo(CarbonImmutable::parse($now, 'UTC'));
        $get = function (string $tab) use ($repo): array {
            $r = $repo->paginate($tab, [], 1, 50);
            $keys = array_map(fn ($o) => $o['key'], $r['orders']);
            // Counts match the actual records returned by each filter (computed, never hard-coded in the app).
            $this->assertSame(count($keys), $r['meta']['total'], "{$tab}: total = records returned");
            $this->assertSame(count($keys), $r['counts'][$tab], "{$tab}: tab count = records returned");
            return [$keys, $r];
        };
        [$today, $rt] = $get('today');
        [$yesterday] = $get('yesterday');
        [$previous] = $get('previous');
        [$all] = $get('all');

        $this->assertSame('2026-11-19', $rt['meta']['today']);
        $this->assertSame(['from' => '2026-11-19', 'to' => '2026-11-19'], $rt['meta']['ranges']['today']);
        $this->assertSame(['from' => '2026-11-18', 'to' => '2026-11-18'], $rt['meta']['ranges']['yesterday']);
        $this->assertSame(['from' => '2026-11-09', 'to' => '2026-11-15'], $rt['meta']['ranges']['previous']);
        $this->assertNull($rt['meta']['ranges']['all']);
        $this->assertSame(['today', 'yesterday', 'previous', 'all', 'tomorrow'], array_keys($rt['counts']));

        // Each date filter holds exactly its own dates.
        $this->assertEqualsCanonicalizing($byDate['2026-11-19'], $today);
        $this->assertEqualsCanonicalizing($byDate['2026-11-18'], $yesterday);
        $this->assertEqualsCanonicalizing(array_merge($byDate['2026-11-15'], $byDate['2026-11-12'], $byDate['2026-11-09']), $previous);

        // 1. The same 18 Nov orders appear in BOTH گزشتہ کل and تمام (the ERP one even with a delivery date of today).
        $this->assertContains($yesterdayErp, $yesterday);
        foreach ($byDate['2026-11-18'] as $k) {
            $this->assertContains($k, $all, "18 Nov order {$k} is in All too");
        }
        // 2. Last week's orders appear in BOTH پچھلے and تمام.
        foreach ($previous as $k) {
            $this->assertContains($k, $all, "previous-week order {$k} is in All too");
        }
        // 3. All also holds 16–17 Nov (in no date tab), the week before, older orders and a future-dated invoice.
        foreach (array_merge($byDate['2026-11-17'], $byDate['2026-11-16'], $byDate['2026-11-08'], $byDate['2026-10-01'], $byDate['2026-11-20'], $older) as $k) {
            $this->assertContains($k, $all, "{$k} is in All");
        }
        foreach (array_merge($byDate['2026-11-17'], $byDate['2026-11-16']) as $k) {
            $this->assertNotContains($k, array_merge($today, $yesterday, $previous), "16–17 Nov ({$k}) is in no date tab");
        }
        // Yesterday is not merged into Previous, and Today is in neither.
        $this->assertSame([], array_intersect($yesterday, $previous));
        $this->assertSame([], array_intersect($today, array_merge($yesterday, $previous)));
        // All = every eligible order, nothing more and nothing less.
        $this->assertCount(DB::table('fmcg_orders')->count() + DB::table('fmcg_erp_sales')->whereNull('erp_removed_at')->count(), $all);
        $this->assertSame([], array_diff(array_merge($today, $yesterday, $previous), $all));

        // 4. Over the API, page by page: All is never cut short by pagination and its count matches the records.
        CarbonImmutable::setTestNow(CarbonImmutable::parse($now, 'UTC'));
        $paged = [];
        for ($page = 1; $page <= 10; $page++) {
            $r = $this->api('GET', "/app/orders?tab=all&per_page=5&page={$page}")->assertOk();
            $paged = array_merge($paged, array_column($r->json('data.orders'), 'key'));
            if (!$r->json('data.meta.has_more')) {
                break;
            }
        }
        $this->assertSame(count($all), $r->json('data.counts.all'));
        $this->assertEqualsCanonicalizing($all, $paged);
        $this->assertSame(count($paged), count(array_unique($paged)), 'no order twice across pages');
        $y = $this->api('GET', '/app/orders?tab=yesterday')->assertOk();
        $this->assertEqualsCanonicalizing($byDate['2026-11-18'], array_column($y->json('data.orders'), 'key'));
        $this->assertSame(count($byDate['2026-11-18']), $y->json('data.counts.yesterday'));
    }
}
