<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Services\ErpBuiltyPush;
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
 * 13 Nov 2026 — an England order (website / admin, e.g. ENG-1024) and the ERP invoice it was billed as
 * (e.g. Invoice 29) are two separate records. Their Builty photos reach the ERP invoice only after a staff
 * member links them explicitly; never by customer / phone / date / total / invoice number.
 *
 * The ERP is faked with the exact contract of its EnglandBuiltyController (sha256 checked, one attachment
 * per sale and side). The ids used for the ENG-1024 / Invoice 29 case are the shape of the real records
 * (fmcg_orders.id 24 → ENG-1024; ERP invoice "29"); the live ERP sales.id of Invoice 29 is not known here,
 * so 529 stands in for it. Throw-away SQLite database, TEST records only.
 */
class OrderErpLinkTest extends TestCase
{
    use RefreshDatabase;

    private const ERP = 'https://erp.test/accountrix_erp';
    private const TOKEN = 'erp-feed-test-token';

    private string $slips;
    private array $erpSales = [];
    private bool $erpDown = false;
    /** [erp sale id][side] => ['sha' => …, 'ref' => …] the fake ERP holds, and every POST it got */
    private array $erpBuilty = [];
    private array $posts = [];
    private int $eng1024;
    private int $engOther;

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
        $this->slips = sys_get_temp_dir() . '/slips-link-' . uniqid();
        config([
            'fmcg.slips_path' => $this->slips, 'fmcg.business_timezone' => 'Asia/Karachi',
            'fmcg.erp_sales.url' => self::ERP, 'fmcg.erp_sales.token' => self::TOKEN,
            'fmcg.erp_sales.sync_seconds' => 60, 'fmcg.erp_sales.reconcile_days' => 120,
        ]);
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-13 07:00:00', 'UTC'));
        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);

        $c = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST Abdullah', 'phone' => '03309811234', 'address' => 'Kohat Road', 'city' => 'Peshawar']);
        // fmcg_orders.id 24 → ENG-1024 (ShopOrderRepo::codeFor), and another order to prove isolation.
        foreach ([24 => 'ENG-1024', 25 => 'ENG-1025'] as $id => $code) {
            DB::table('fmcg_orders')->insert(['id' => $id, 'code' => $code, 'customer_id' => $c, 'status' => 'pending',
                'subtotal' => 50000, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 50000,
                'source' => 'admin', 'placed_at' => '2026-11-12 12:21:00', 'created_at' => '2026-11-12 12:21:00', 'updated_at' => '2026-11-12 12:21:00']);
        }
        [$this->eng1024, $this->engOther] = [24, 25];

        // ERP sales 529 (Invoice 29) and 530 (Invoice 30) in the ERP feed — same customer, same total, same day:
        // exactly the case where matching by customer / total / date would be wrong.
        $this->erpSales = [529 => $this->erpSale(529, '29'), 530 => $this->erpSale(530, '30')];
        Http::fake(fn (HttpRequest $r) => $this->fake($r));
        app(ErpSalesSync::class)->run(true);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->slips);
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function erpSale(int $id, string $invoice): array
    {
        $t = CarbonImmutable::parse('2026-11-12 17:21:00', 'Asia/Karachi')->addSeconds($id)->toIso8601String();
        return [
            'id' => $id, 'business_id' => 1, 'invoice_no' => $invoice, 'offline_no' => null, 'date' => '2026-11-12', 'status' => 'posted',
            'net_total' => 50000, 'gross_total' => 50000, 'totals_scope' => 'whole_invoice', 'lines_on_invoice' => 1, 'other_company_lines' => 0,
            'customer' => ['id' => 29, 'name' => 'TEST Abdullah', 'phone' => '03309811234', 'address' => 'Kohat Road'],
            'city' => 'Peshawar', 'pandi_name' => 'Rashid', 'pandi_phone' => null, 'adda_name' => 'The New Peshawar Afridi',
            'vehicle' => null, 'remarks' => null, 'created_at' => $t, 'updated_at' => $t, 'posted_at' => null,
            'items' => [['id' => $id * 10, 'item_id' => 9, 'code' => null, 'name' => 'England Today Razor', 'urdu_name' => null, 'company_id' => 173,
                'type' => 'sale', 'packing' => null, 'pack_unit' => 'Carton', 'unit' => 'Box', 'pack_to_unit' => 12,
                'pack_qty' => 2, 'unit_qty' => 0, 'bonus_qty' => 0, 'base_qty' => 24]],
            '_cursor' => $t,
        ];
    }

    /** The ERP: its sales feed and its Builty endpoint (EnglandBuiltyController contract). */
    private function fake(HttpRequest $r)
    {
        if ($this->erpDown) {
            return Http::response('Service Unavailable', 503);
        }
        if (($r->header('Authorization')[0] ?? '') !== 'Bearer ' . self::TOKEN) {
            return Http::response(['ok' => false, 'error' => 'Invalid integration token'], 401);
        }
        $url = parse_url($r->url());
        if ($r->method() === 'POST' && preg_match('#/api/integrations/england/sales/(\d+)/builty/(front|back)$#', $url['path'], $m)) {
            $parts = collect($r->data())->keyBy('name');
            $sha = hash('sha256', (string) ($parts['image']['contents'] ?? ''));
            $this->posts[] = ['erp_sale_id' => (int) $m[1], 'side' => $m[2], 'sha256' => $sha, 'ref' => (string) ($parts['source_ref']['contents'] ?? '')];
            if (!isset($this->erpSales[(int) $m[1]])) {
                return Http::response(['ok' => false, 'error' => 'Sale not found'], 404);
            }
            if (!hash_equals($sha, (string) ($parts['sha256']['contents'] ?? ''))) {
                return Http::response(['ok' => false, 'error' => 'The image does not match its sha256'], 422);
            }
            $changed = ($this->erpBuilty[(int) $m[1]][$m[2]]['sha'] ?? null) !== $sha;
            $this->erpBuilty[(int) $m[1]][$m[2]] = ['sha' => $sha, 'ref' => (string) ($parts['source_ref']['contents'] ?? '')];
            return Http::response(['ok' => true, 'data' => ['sale_id' => (int) $m[1], 'side' => $m[2], 'sha256' => $sha, 'changed' => $changed]], $changed ? 201 : 200);
        }
        if ($r->method() === 'GET' && preg_match('#/api/integrations/england/sales/(\d+)$#', $url['path'], $m)) {
            $one = $this->erpSales[(int) $m[1]] ?? null;
            return $one ? Http::response(['ok' => true, 'data' => ['sale' => array_diff_key($one, ['_cursor' => 1])]]) : Http::response(['ok' => false], 404);
        }
        parse_str($url['query'] ?? '', $q);
        $sales = collect($this->erpSales)->sortBy([['_cursor', 'asc'], ['id', 'asc']])->values();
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
            'sales' => $out->map(fn ($s) => array_diff_key($s, ['_cursor' => 1]))->all(),
            'has_more' => $page->count() > $out->count(),
            'next' => $last ? ['since' => $last['_cursor'], 'after_id' => $last['id']] : null,
            'server_time' => now()->toIso8601String(),
        ]]);
    }

    private function h(): array
    {
        $t = $this->postJson('/app/auth/login', ['username' => 'teamlead', 'password' => 'secret-pass'])->assertOk()->json('data.token');
        return ['Authorization' => 'Bearer ' . $t, 'Accept' => 'application/json'];
    }

    private function photo(string $f = '1200x1600.jpg'): UploadedFile
    {
        $tmp = tempnam(sys_get_temp_dir(), 'slip');
        copy(__DIR__ . '/../fixtures/slips/' . $f, $tmp);
        return new UploadedFile($tmp, 'builty.' . pathinfo($f, PATHINFO_EXTENSION), null, null, true);
    }

    /** England's local id of an ERP sale (fmcg_erp_sales.id) by the ERP's sale id. */
    private function local(int $erpSaleId): int
    {
        return (int) DB::table('fmcg_erp_sales')->where('erp_sale_id', $erpSaleId)->value('id');
    }

    private function upload(array $h, int $order, string $code, string $side, string $f = '1200x1600.jpg')
    {
        return $this->withHeaders($h)->post("/app/orders/{$order}/builty/{$side}", ['order_code' => $code, 'image' => $this->photo($f)]);
    }

    private function link(array $h, int $order, string $code, int $erpLocal, string $invoice)
    {
        return $this->withHeaders($h)->postJson("/app/orders/{$order}/erp-link", ['order_code' => $code, 'erp_sale' => $erpLocal, 'invoice_no' => $invoice]);
    }

    private function sha(int $order, string $side): string
    {
        return (string) DB::table('fmcg_order_deliveries')->where('order_id', $order)->value($side === 'front' ? 'slip_sha256' : 'builty_back_sha256');
    }

    // ------------------------------------------------------------------------------------------------

    public function test_eng_1024_photos_stay_on_the_order_and_are_never_sent_without_a_link(): void
    {
        $h = $this->h();
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);
        $this->upload($h, 24, 'ENG-1024', 'back', '900x1200.png')->assertStatus(201);
        $this->artisan('erp:push-builty --all')->assertExitCode(0);

        $this->assertSame([], $this->posts, 'nothing goes to any ERP invoice without an explicit link');
        $this->assertNull($this->withHeaders($h)->getJson('/app/orders/24')->assertOk()->json('data.order.erp_link'));
        // The order keeps both photos.
        $b = $this->withHeaders($h)->getJson('/app/orders/24/builty')->assertOk();
        $this->assertTrue($b->json('data.builty.front.uploaded'));
        $this->assertTrue($b->json('data.builty.back.uploaded'));
    }

    public function test_linking_eng_1024_to_invoice_29_sends_both_existing_photos_to_that_sale_only(): void
    {
        $h = $this->h();
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);
        $this->upload($h, 24, 'ENG-1024', 'back', '900x1200.png')->assertStatus(201);

        // The picker lists both invoices (same customer, same total, same day) — the staff member chooses.
        $c = $this->withHeaders($h)->getJson('/app/orders/24/erp-link?q=29')->assertOk();
        $this->assertSame(['29'], array_column($c->json('data.candidates'), 'invoice_no'));

        $r = $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertCreated();
        $this->assertSame('29', $r->json('data.erp_link.invoice_no'));

        // Uploaded before the link → sent when the link is made, to ERP sale 529 only, byte for byte.
        $this->assertEqualsCanonicalizing([[529, 'front'], [529, 'back']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], $this->posts));
        $this->assertSame($this->sha(24, 'front'), $this->erpBuilty[529]['front']['sha']);
        $this->assertSame($this->sha(24, 'back'), $this->erpBuilty[529]['back']['sha']);
        $this->assertSame('ENG-1024', $this->erpBuilty[529]['front']['ref']);
        $this->assertArrayNotHasKey(530, $this->erpBuilty, 'Invoice 30 (same customer, total and day) gets nothing');

        $st = $this->withHeaders($h)->getJson('/app/orders/24')->assertOk()->json('data.order.erp_link');
        $this->assertSame(['front' => 'sent', 'back' => 'sent'], $st['sync']);
        $this->assertNull($st['sync_error']);
    }

    public function test_photos_uploaded_after_linking_are_sent_and_a_retry_never_duplicates(): void
    {
        $h = $this->h();
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertCreated();
        $this->assertSame([], $this->posts, 'no photo yet, nothing sent');

        $this->upload($h, 24, 'ENG-1024', 'back')->assertStatus(201);
        $this->assertSame([[529, 'back']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], $this->posts));

        // Retries (command, sync run, second upload response) send nothing again.
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        app(ErpSalesSync::class)->run(true);
        $this->assertCount(1, $this->posts);

        // Missing Front is independent: Back is "sent", Front "none".
        $st = $this->withHeaders($h)->getJson('/app/orders/24')->json('data.order.erp_link.sync');
        $this->assertSame(['front' => 'none', 'back' => 'sent'], $st);

        // A replaced Back is sent once more (new sha), still only to 529.
        $this->upload($h, 24, 'ENG-1024', 'back', '900x1200.png')->assertStatus(201);
        $this->assertCount(2, $this->posts);
        $this->assertSame($this->sha(24, 'back'), $this->erpBuilty[529]['back']['sha']);
    }

    public function test_an_erp_outage_keeps_the_photo_pending_and_it_is_sent_later_once(): void
    {
        $h = $this->h();
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);
        $this->erpDown = true;
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertCreated(); // the link is saved anyway
        $st = $this->withHeaders($h)->getJson('/app/orders/24')->json('data.order.erp_link');
        $this->assertSame('failed', $st['sync']['front']);
        $this->assertStringContainsString('HTTP 503', (string) $st['sync_error']);

        $this->erpDown = false;
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addSeconds(ErpBuiltyPush::RETRY_SECONDS + 1));
        $this->artisan('erp:push-builty')->assertExitCode(0);
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        $this->assertSame($this->sha(24, 'front'), $this->erpBuilty[529]['front']['sha']);
        $this->assertCount(1, array_filter($this->posts, fn ($p) => $p['erp_sale_id'] === 529));
        $this->assertSame('sent', $this->withHeaders($h)->getJson('/app/orders/24')->json('data.order.erp_link.sync.front'));
    }

    public function test_a_wrong_or_conflicting_link_is_refused_and_nothing_is_sent(): void
    {
        $h = $this->h();
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);
        $this->upload($h, 25, 'ENG-1025', 'front', '900x1200.png')->assertStatus(201);

        // Invoice number typed does not match the chosen ERP invoice.
        $this->link($h, 24, 'ENG-1024', $this->local(529), '30')->assertStatus(409)->assertJsonPath('data.reason', 'invoice_mismatch');
        // Order code does not match the order.
        $this->link($h, 24, 'ENG-1025', $this->local(529), '29')->assertStatus(409)->assertJsonPath('data.reason', 'order_mismatch');
        // An ERP sale that does not exist.
        $this->link($h, 24, 'ENG-1024', 99999, '29')->assertStatus(404)->assertJsonPath('data.reason', 'sale_not_found');
        $this->assertSame([], $this->posts);

        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertCreated();
        // The same link again: idempotent.
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertOk();
        // Another order cannot take Invoice 29; ENG-1024 cannot also take Invoice 30.
        $this->link($h, 25, 'ENG-1025', $this->local(529), '29')->assertStatus(409)->assertJsonPath('data.reason', 'sale_linked');
        $this->link($h, 24, 'ENG-1024', $this->local(530), '30')->assertStatus(409)->assertJsonPath('data.reason', 'order_linked');
        // Invoice 29 is no longer offered to ENG-1025.
        $this->assertNotContains('29', array_column($this->withHeaders($h)->getJson('/app/orders/25/erp-link')->json('data.candidates'), 'invoice_no'));

        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        $this->assertSame([529], array_values(array_unique(array_column($this->posts, 'erp_sale_id'))));
        $this->assertSame($this->sha(24, 'front'), $this->erpBuilty[529]['front']['sha'], "ENG-1025's photo never reaches Invoice 29");
    }

    public function test_the_erp_invoices_own_photo_wins_and_the_linked_side_is_not_sent(): void
    {
        $h = $this->h();
        // Invoice 29 already has its own Front from its own card in the app.
        $this->withHeaders($h)->post('/app/erp-sales/' . $this->local(529) . '/builty/front', ['order_code' => '29', 'image' => $this->photo('900x1200.png')])->assertStatus(201);
        $ownSha = $this->erpBuilty[529]['front']['sha'];

        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);
        $this->upload($h, 24, 'ENG-1024', 'back', '3000x4000.jpg')->assertStatus(201); // its own photo, not the front's
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertCreated();
        $this->artisan('erp:push-builty --all')->assertExitCode(0);

        $this->assertSame($ownSha, $this->erpBuilty[529]['front']['sha'], 'the ERP invoice keeps its own front');
        $this->assertSame($this->sha(24, 'back'), $this->erpBuilty[529]['back']['sha'], 'the back it lacked comes from ENG-1024');
        $this->assertSame(['front' => 'erp_own', 'back' => 'sent'], $this->withHeaders($h)->getJson('/app/orders/24')->json('data.order.erp_link.sync'));
    }

    public function test_unlinking_stops_sending_and_a_removed_erp_sale_gets_nothing(): void
    {
        $h = $this->h();
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertCreated();
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);
        $r = $this->withHeaders($h)->deleteJson('/app/orders/24/erp-link', ['order_code' => 'ENG-1024'])->assertOk();
        $this->assertSame(['front'], $r->json('data.sent_to_erp'), 'the app is told which photos the ERP already has');
        $this->upload($h, 24, 'ENG-1024', 'back', '3000x4000.jpg')->assertStatus(201); // its own photo, not the front's
        $this->assertCount(1, $this->posts, 'after unlinking nothing more is sent');

        // Linked to Invoice 30: its existing front + back go there (while the ERP still lists it).
        $before = count($this->posts);
        $this->link($h, 24, 'ENG-1024', $this->local(530), '30')->assertCreated();
        $this->assertSame([[530, 'front'], [530, 'back']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], array_slice($this->posts, $before)));
        // The ERP then stops listing Invoice 30 → a new photo is NOT sent, and the app says why.
        $after = count($this->posts);
        unset($this->erpSales[530]);
        app(ErpSalesSync::class)->run(true);
        $this->upload($h, 24, 'ENG-1024', 'back', '900x1200.png')->assertStatus(201);
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        $this->assertCount($after, $this->posts);
        $st = $this->withHeaders($h)->getJson('/app/orders/24')->json('data.order.erp_link');
        $this->assertTrue($st['erp_unavailable']);
    }

    public function test_link_endpoints_need_a_signed_in_staff_member(): void
    {
        $this->getJson('/app/orders/24/erp-link')->assertStatus(401);
        $this->postJson('/app/orders/24/erp-link', ['order_code' => 'ENG-1024', 'erp_sale' => 1, 'invoice_no' => '29'])->assertStatus(401);
        $this->assertSame(0, DB::table('fmcg_order_erp_links')->count());
    }
}
