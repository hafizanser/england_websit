<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Services\ErpSalesSync;
use App\Services\StaffNotifications;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * England Orders staff inbox (/app/notifications) against a throw-away SQLite database with
 * clearly labelled TEST rows. Rows come only from the real event hooks (status change, ERP
 * sync) or from StaffNotifications itself — never inserted by hand as "proof".
 */
class NotificationAppApiTest extends TestCase
{
    use RefreshDatabase;

    private const ERP = 'https://erp.test/accountrix_erp';
    private const TOKEN = 'test-sync-token';

    private int $orderId;
    private array $erpSales = [];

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
            'fmcg.erp_sales.sync_seconds' => 60, 'fmcg.erp_sales.reconcile_days' => 120,
        ]);
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-11 05:00:00', 'UTC'));
        // ShopOrderRepo::updateStatus uses MySQL's NOW(); give the throw-away SQLite database one.
        if (DB::connection()->getDriverName() === 'sqlite') {
            DB::connection()->getPdo()->sqliteCreateFunction('NOW', fn () => CarbonImmutable::now('UTC')->format('Y-m-d H:i:s'), 0);
        }
        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);
        Admin::create(['username' => 'dispatch', 'password' => password_hash('secret-pass-2', PASSWORD_DEFAULT), 'role' => 'admin']);

        $c = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST علی کریانہ', 'phone' => '03001234567', 'address' => 'Shop 4', 'city' => 'Lahore']);
        $this->orderId = DB::table('fmcg_orders')->insertGetId(['code' => 'TMP', 'customer_id' => $c, 'status' => 'pending',
            'subtotal' => 5000, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 5000,
            'source' => 'website', 'placed_at' => '2026-11-11 03:00:00', 'created_at' => '2026-11-11 03:00:00', 'updated_at' => '2026-11-11 03:00:00']);
        DB::table('fmcg_orders')->where('id', $this->orderId)->update(['code' => 'ENG-' . (1000 + $this->orderId)]);
        DB::table('fmcg_order_items')->insert(['order_id' => $this->orderId, 'product_id' => '7', 'name' => 'England Classic Razer', 'unit' => 'Carton',
            'qty' => 2, 'unit_price' => 2500, 'line_total' => 5000, 'discount' => 0]);
        DB::table('fmcg_order_status_history')->insert(['order_id' => $this->orderId, 'status' => 'pending', 'note' => 'Order place hua website se', 'created_at' => '2026-11-11 03:00:00']);

        Http::fake(fn (HttpRequest $r) => $this->feed($r));
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function token(string $user = 'teamlead', string $pass = 'secret-pass'): string
    {
        return $this->postJson('/app/auth/login', ['username' => $user, 'password' => $pass])->assertOk()->json('data.token');
    }

    private function inbox(string $token)
    {
        return $this->withToken($token)->getJson('/app/notifications')->assertOk();
    }

    private function sale(int $id, string $invoice, string $updatedLocal): array
    {
        return [
            'id' => $id, 'business_id' => 1, 'invoice_no' => $invoice, 'offline_no' => null, 'date' => '2026-11-11', 'status' => 'posted',
            'net_total' => 1000, 'other_company_lines' => 0,
            'customer' => ['id' => 77, 'name' => 'TEST ERP Kiryana ' . $id, 'phone' => '03217654321', 'address' => 'Akbari Mandi'],
            'city' => 'Multan', 'pandi_name' => null, 'pandi_phone' => null, 'adda_name' => null, 'vehicle' => null, 'remarks' => null,
            'created_at' => CarbonImmutable::parse($updatedLocal, 'Asia/Karachi')->toIso8601String(),
            'updated_at' => CarbonImmutable::parse($updatedLocal, 'Asia/Karachi')->toIso8601String(),
            'items' => [['id' => $id * 10, 'item_id' => 9, 'name' => 'England Today Razor', 'company_id' => 173, 'type' => 'sale',
                'pack_unit' => 'CTN', 'unit' => 'PCS', 'pack_to_unit' => 576, 'pack_qty' => 1, 'unit_qty' => 0, 'bonus_qty' => 0, 'base_qty' => 576]],
            '_cursor' => $updatedLocal,
        ];
    }

    private function feed(HttpRequest $r)
    {
        $url = parse_url($r->url());
        parse_str($url['query'] ?? '', $q);
        $sales = collect($this->erpSales)->sortBy([['_cursor', 'asc'], ['id', 'asc']])->values();
        if (str_ends_with($url['path'], '/sales/ids')) {
            return Http::response(['ok' => true, 'data' => ['ids' => $sales->pluck('id')->all()]]);
        }
        $since = $q['since'] ?? '';
        $after = (int) ($q['after_id'] ?? 0);
        $page = $sales->filter(fn ($s) => $since === '' || $s['_cursor'] > $since || ($s['_cursor'] === $since && $s['id'] > $after))->values();
        $last = $page->last();
        return Http::response(['ok' => true, 'data' => [
            'sales' => $page->map(fn ($s) => array_diff_key($s, ['_cursor' => 1]))->all(),
            'has_more' => false,
            'next' => $last ? ['since' => $last['_cursor'], 'after_id' => $last['id']] : null,
        ]]);
    }

    public function test_every_endpoint_needs_an_england_admin_app_token(): void
    {
        $this->getJson('/app/notifications')->assertStatus(401)->assertJsonPath('data.reason', 'unauthenticated');
        $this->postJson('/app/notifications/1/read', [])->assertStatus(401);
        $this->postJson('/app/notifications/read-all', [])->assertStatus(401);
        $this->withToken('not-a-real-token')->getJson('/app/notifications')->assertStatus(401);
    }

    public function test_empty_inbox_has_the_contract_shape(): void
    {
        $r = $this->inbox($this->token());
        $r->assertJsonPath('error', false)->assertJsonPath('data', [])->assertJsonPath('unread', 0);
    }

    public function test_a_status_change_by_an_admin_writes_one_row_that_opens_the_order(): void
    {
        $t = $this->token();
        $this->withToken($t)->patchJson("/admin/orders/{$this->orderId}/status", ['status' => 'shipped'])->assertOk();
        // Same status again: no change, no row.
        $this->withToken($t)->patchJson("/admin/orders/{$this->orderId}/status", ['status' => 'shipped'])->assertOk();

        $r = $this->inbox($t)->assertJsonPath('unread', 1);
        $n = $r->json('data.0');
        $this->assertSame('order_status', $n['type']);
        $this->assertSame('/orders/' . $this->orderId, $n['route']);
        $this->assertStringContainsString('ENG-' . (1000 + $this->orderId), $n['title']);
        $this->assertStringContainsString('روانہ ہو گیا', $n['title']);
        $this->assertStringContainsString('نیا آرڈر', $n['body']);
        $this->assertFalse($n['read']);
        $this->assertSame('2026-11-11T05:00:00+00:00', $n['createdAt']);
        $this->assertSame(['id', 'type', 'title', 'body', 'route', 'read', 'createdAt'], array_keys($n));

        // A further real move (shipped → delivered) is a separate event.
        $this->withToken($t)->patchJson("/admin/orders/{$this->orderId}/status", ['status' => 'delivered'])->assertOk();
        $this->inbox($t)->assertJsonPath('unread', 2)->assertJsonCount(2, 'data');
    }

    public function test_new_order_event_is_written_once_and_never_shows_prices(): void
    {
        $repo = new \App\Repositories\ShopOrderRepo();
        $detail = $repo->detail($this->orderId);
        $svc = app(StaffNotifications::class);
        $svc->orderCreated($detail);
        $svc->orderCreated($detail); // retried hook → still one row

        $rows = $this->inbox($this->token())->assertJsonPath('unread', 1)->json('data');
        $this->assertCount(1, $rows);
        $this->assertSame('order_created', $rows[0]['type']);
        $this->assertSame('نیا آرڈر — ENG-' . (1000 + $this->orderId), $rows[0]['title']);
        $this->assertStringContainsString('TEST علی کریانہ (Lahore)', $rows[0]['body']);
        $this->assertStringContainsString('انگلینڈ ویب سائٹ', $rows[0]['body']);
        $this->assertStringNotContainsString('5000', $rows[0]['body']);
        $this->assertStringNotContainsString('5,000', $rows[0]['body']);
    }

    public function test_read_state_is_per_admin_and_mark_read_is_idempotent(): void
    {
        $lead = $this->token();
        $this->withToken($lead)->patchJson("/admin/orders/{$this->orderId}/status", ['status' => 'confirmed'])->assertOk();
        $this->withToken($lead)->patchJson("/admin/orders/{$this->orderId}/status", ['status' => 'packed'])->assertOk();
        $ids = collect($this->inbox($lead)->json('data'))->pluck('id')->all();
        $this->assertCount(2, $ids);

        $one = $this->withToken($lead)->postJson("/app/notifications/{$ids[0]}/read", [])->assertOk();
        $this->assertTrue($one->json('data.read'));
        $this->withToken($lead)->postJson("/app/notifications/{$ids[0]}/read", [])->assertOk(); // again: fine
        $this->inbox($lead)->assertJsonPath('unread', 1);

        // The other admin still has both unread.
        $dispatch = $this->token('dispatch', 'secret-pass-2');
        $this->inbox($dispatch)->assertJsonPath('unread', 2);

        $this->withToken($dispatch)->postJson('/app/notifications/read-all', [])->assertOk()->assertJsonPath('data.marked', 2);
        $this->withToken($dispatch)->postJson('/app/notifications/read-all', [])->assertOk()->assertJsonPath('data.marked', 0);
        $this->inbox($dispatch)->assertJsonPath('unread', 0);
        $this->inbox($lead)->assertJsonPath('unread', 1);

        $this->withToken($lead)->postJson('/app/notifications/999999/read', [])->assertStatus(404)->assertJsonPath('data.reason', 'not_found');
    }

    public function test_erp_invoices_are_announced_only_after_the_first_backfill_and_only_once(): void
    {
        $this->erpSales = [601 => $this->sale(601, 'TEST-INV-601', '2026-11-10 09:00:00')];
        $sync = new ErpSalesSync();
        $sync->run(); // first run = history backfill → silent
        $t = $this->token();
        $this->inbox($t)->assertJsonPath('unread', 0);

        $this->erpSales[602] = $this->sale(602, 'TEST-INV-602', '2026-11-11 09:00:00');
        $sync->run();
        $sync->run(); // nothing new → nothing written
        $this->erpSales[602]['updated_at'] = CarbonImmutable::parse('2026-11-11 09:30:00', 'Asia/Karachi')->toIso8601String();
        $this->erpSales[602]['_cursor'] = '2026-11-11 09:30:00';
        $sync->run(); // an edit of 602 is not a new invoice

        $rows = $this->inbox($t)->assertJsonPath('unread', 1)->json('data');
        $local = (int) DB::table('fmcg_erp_sales')->where('erp_sale_id', 602)->value('id');
        $this->assertSame('erp_sale_created', $rows[0]['type']);
        $this->assertSame('/erp-sales/' . $local, $rows[0]['route']);
        $this->assertStringContainsString('TEST-INV-602', $rows[0]['title']);
        $this->assertStringContainsString('TEST ERP Kiryana 602 (Multan)', $rows[0]['body']);
    }

    public function test_a_notification_failure_never_breaks_the_status_change(): void
    {
        Schema::drop('fmcg_app_notification_reads');
        Schema::drop('fmcg_app_notifications');
        $this->withToken($this->token())->patchJson("/admin/orders/{$this->orderId}/status", ['status' => 'shipped'])
            ->assertOk()->assertJsonPath('order.status', 'shipped');
        $this->assertSame('shipped', DB::table('fmcg_orders')->where('id', $this->orderId)->value('status'));
    }

    public function test_the_list_is_newest_first_paginated_with_a_full_unread_count(): void
    {
        $svc = app(StaffNotifications::class);
        for ($i = 1; $i <= 55; $i++) {
            $svc->orderStatusChanged($this->orderId, 'ENG-TEST', 'pending', 'confirmed', 10000 + $i);
        }
        $t = $this->token();
        $r = $this->withToken($t)->getJson('/app/notifications?page=1&per_page=20')->assertOk()
            ->assertJsonPath('unread', 55)
            ->assertJsonPath('meta.page', 1)
            ->assertJsonPath('meta.per_page', 20)
            ->assertJsonPath('meta.total', 55)
            ->assertJsonPath('meta.last_page', 3)
            ->assertJsonPath('meta.has_more', true)
            ->assertJsonCount(20, 'data');
        $ids = collect($r->json('data'))->pluck('id')->all();
        $this->assertSame($ids, collect($ids)->sortDesc()->values()->all());
        $this->withToken($t)->getJson('/app/notifications?page=3&per_page=20')->assertOk()
            ->assertJsonCount(15, 'data')
            ->assertJsonPath('meta.has_more', false);
    }
}
