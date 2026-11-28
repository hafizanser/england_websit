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
 * 13 Nov 2026, on top of the explicit order ↔ ERP invoice link:
 *  - a replaced Builty photo is kept (file + fmcg_builty_photos row), never deleted;
 *  - every photo that was current reaches its own linked ERP sale once, with the time it was taken;
 *  - per-side status (state, photos kept, last error) and a manual retry that never sends a photo twice.
 * Throw-away SQLite database, TEST records only. The ERP is faked with EnglandBuiltyController's contract.
 */
class BuiltyHistoryRetryStatusTest extends TestCase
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
            $this->posts[] = ['erp_sale_id' => (int) $m[1], 'side' => $m[2], 'sha256' => $sha, 'ref' => (string) ($parts['source_ref']['contents'] ?? ''), 'taken' => (string) ($parts['uploaded_at']['contents'] ?? '')];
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

    private function syncStatus(array $h, int $order): array
    {
        return $this->withHeaders($h)->getJson("/app/orders/{$order}/erp-sync")->assertOk()->json('data');
    }

    public function test_two_linked_orders_keep_every_photo_and_each_reaches_only_its_own_erp_sale(): void
    {
        $h = $this->h();
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);           // before the link: England only
        $this->assertSame('not_linked', $this->syncStatus($h, 24)['state']);
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertStatus(201);
        $this->link($h, 25, 'ENG-1025', $this->local(530), '30')->assertStatus(201);
        $first = $this->sha(24, 'front');

        // A replaced photo: the old file and its row stay; the new one is sent too.
        $oldPath = DB::table('fmcg_order_deliveries')->where('order_id', 24)->value('slip_path');
        $this->upload($h, 24, 'ENG-1024', 'front', '3000x4000.jpg')->assertStatus(201);
        $second = $this->sha(24, 'front');
        $this->assertNotSame($first, $second);
        $this->assertFileExists($this->slips . '/' . $oldPath);
        $this->assertSame(2, DB::table('fmcg_builty_photos')->where('kind', 'website')->where('record_id', 24)->where('side', 'front')->count());

        $this->upload($h, 25, 'ENG-1025', 'back', '900x1200.png')->assertStatus(201);

        $to = fn (int $sale) => collect($this->posts)->where('erp_sale_id', $sale);
        $this->assertEqualsCanonicalizing([$first, $second], $to(529)->where('side', 'front')->pluck('sha256')->unique()->values()->all());
        $this->assertSame([$this->sha(25, 'back')], $to(530)->pluck('sha256')->unique()->values()->all());
        $this->assertSame(['ENG-1024'], $to(529)->pluck('ref')->unique()->values()->all());
        $this->assertSame(['ENG-1025'], $to(530)->pluck('ref')->unique()->values()->all());
        foreach ($this->posts as $p) {
            $this->assertMatchesRegularExpression('/^2026-\d\d-\d\dT\d\d:\d\d:\d\d/', $p['taken'], 'the capture time travels with the photo');
        }

        $s = $this->syncStatus($h, 24);
        $this->assertSame(['synced', 'sent', 2, 'none'], [$s['state'], $s['sides']['front']['state'], $s['sides']['front']['photos_kept'], $s['sides']['back']['state']]);
        $this->assertArrayNotHasKey('total', $s);                                   // no prices in the status
    }

    public function test_a_failed_send_shows_its_error_and_a_manual_retry_sends_it_once(): void
    {
        $h = $this->h();
        $this->link($h, 24, 'ENG-1024', $this->local(529), '29')->assertStatus(201);
        $this->erpDown = true;
        $this->upload($h, 24, 'ENG-1024', 'front')->assertStatus(201);           // the upload itself is never blocked
        $s = $this->syncStatus($h, 24);
        $this->assertSame(['error', 'failed'], [$s['state'], $s['sides']['front']['state']]);
        $this->assertStringContainsString('503', (string) $s['last_error']);

        $this->erpDown = false;
        $this->withHeaders($h)->postJson('/app/orders/24/erp-sync/retry', ['order_code' => 'ENG-1025'])->assertStatus(409);
        $r = $this->withHeaders($h)->postJson('/app/orders/24/erp-sync/retry', ['order_code' => 'ENG-1024'])->assertOk()->json('data');
        // (In a test the app instance is reused, so the upload's after-response send may already have run again.)
        $this->assertSame('synced', $r['state']);
        $this->assertContains($r['result']['front'], ['sent', 'unchanged']);
        $before = count($this->posts);
        $r = $this->withHeaders($h)->postJson('/app/orders/24/erp-sync/retry', ['order_code' => 'ENG-1024'])->assertOk()->json('data');
        $this->assertSame('unchanged', $r['result']['front']);
        $this->assertCount($before, $this->posts, 'a repeated retry sends nothing');
        $this->assertCount(1, collect($this->posts)->where('erp_sale_id', 529)->where('side', 'front')->where('sha256', $this->sha(24, 'front')));
    }

    public function test_retry_needs_a_link_and_unlinking_keeps_every_photo(): void
    {
        $h = $this->h();
        $this->upload($h, 25, 'ENG-1025', 'front')->assertStatus(201);
        $this->withHeaders($h)->postJson('/app/orders/25/erp-sync/retry', ['order_code' => 'ENG-1025'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'not_linked');
        $this->assertSame([], $this->posts);

        $this->link($h, 25, 'ENG-1025', $this->local(530), '30')->assertStatus(201);
        $this->withHeaders($h)->deleteJson('/app/orders/25/erp-link', ['order_code' => 'ENG-1025'])->assertOk();
        $this->upload($h, 25, 'ENG-1025', 'front', '3000x4000.jpg')->assertStatus(201);
        $this->assertSame(1, collect($this->posts)->where('erp_sale_id', 530)->count(), 'nothing new after unlink');
        $this->assertSame(2, DB::table('fmcg_builty_photos')->where('record_id', 25)->count());
        foreach (DB::table('fmcg_builty_photos')->pluck('path') as $p) {
            $this->assertFileExists($this->slips . '/' . $p);
        }
        $this->assertSame('not_linked', $this->syncStatus($h, 25)['state']);
    }

    public function test_an_erp_sale_shows_its_own_sync_status_and_can_be_retried(): void
    {
        $h = $this->h();
        $local = $this->local(530);
        $this->erpDown = true;
        $this->withHeaders($h)->post("/app/erp-sales/{$local}/builty/back", ['order_code' => '30', 'image' => $this->photo('900x1200.png')])->assertStatus(201);
        $s = $this->withHeaders($h)->getJson("/app/erp-sales/{$local}/erp-sync")->assertOk()->json('data');
        $this->assertSame(['error', true, '30'], [$s['state'], $s['linked'], $s['invoice_no']]);
        $this->erpDown = false;
        $r = $this->withHeaders($h)->postJson("/app/erp-sales/{$local}/erp-sync/retry", ['order_code' => '30'])->assertOk()->json('data');
        $this->assertSame(['synced', 'sent'], [$r['state'], $r['sides']['back']['state']]);
        $this->assertSame([530], collect($this->posts)->pluck('erp_sale_id')->unique()->values()->all());
        // Signed out: refused.
        $this->flushHeaders();
        $this->getJson("/app/erp-sales/{$local}/erp-sync")->assertStatus(401);
    }
    // ---- 16 Nov 2026: Front and Back are two separate photos ----------------------------------------

    private function fixtureSha(string $f): string
    {
        return hash_file('sha256', __DIR__ . '/../fixtures/slips/' . $f);
    }

    private function erpUpload(array $h, int $local, string $invoice, string $side, string $f)
    {
        return $this->withHeaders($h)->post("/app/erp-sales/{$local}/builty/{$side}", ['order_code' => $invoice, 'image' => $this->photo($f)]);
    }

    public function test_independent_front_and_back_stay_distinct_through_upload_erp_send_and_retry(): void
    {
        $h = $this->h();
        $local = $this->local(529);
        $front = $this->erpUpload($h, $local, '29', 'front', '1200x1600.jpg')->assertStatus(201);
        $back = $this->erpUpload($h, $local, '29', 'back', '900x1200.png')->assertStatus(201);

        // Stored: each side is exactly the photo sent for it, and the two differ.
        $row = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $local)->first();
        $this->assertSame($this->fixtureSha('1200x1600.jpg'), $row->slip_sha256);
        $this->assertSame($this->fixtureSha('900x1200.png'), $row->builty_back_sha256);
        $this->assertNotSame($row->slip_sha256, $row->builty_back_sha256);
        $this->assertNotSame($row->slip_path, $row->builty_back_path);
        $this->assertSame($this->fixtureSha('1200x1600.jpg'), hash_file('sha256', $this->slips . '/' . $row->slip_path));
        $this->assertSame($this->fixtureSha('900x1200.png'), hash_file('sha256', $this->slips . '/' . $row->builty_back_path));
        // The app gets absolute signed URLs for each side (no sha/mime nested object).
        $this->assertStringContainsString('/builty/front/image', (string) $front->json('data.front_url'));
        $this->assertStringContainsString('/builty/back/image', (string) $back->json('data.back_url'));

        // Sent to the ERP: each side carries its own photo (bytes hashed by the fake ERP), to ERP sale 529 only.
        $sent = collect($this->posts)->where('erp_sale_id', 529);
        $this->assertSame([$row->slip_sha256], $sent->where('side', 'front')->pluck('sha256')->unique()->values()->all());
        $this->assertSame([$row->builty_back_sha256], $sent->where('side', 'back')->pluck('sha256')->unique()->values()->all());
        $this->assertSame([529], collect($this->posts)->pluck('erp_sale_id')->unique()->values()->all());

        // Retry (app button and the command): nothing is sent twice and the ERP still holds two different photos.
        $before = count($this->posts);
        $this->withHeaders($h)->postJson("/app/erp-sales/{$local}/erp-sync/retry", ['order_code' => '29'])->assertOk();
        $this->artisan('erp:push-builty', ['--sale' => 529])->assertExitCode(0);
        $this->assertCount($before, $this->posts, 'a retry re-sends nothing the ERP already has');
        $this->assertSame($row->slip_sha256, $this->erpBuilty[529]['front']['sha']);
        $this->assertSame($row->builty_back_sha256, $this->erpBuilty[529]['back']['sha']);
    }

    /** 18 Nov 2026: no duplicate check — the same image may be used for both sides and uploaded again. */
    public function test_the_same_photo_is_accepted_for_both_sides_and_again_and_reaches_the_erp(): void
    {
        $h = $this->h();
        $local = $this->local(530);
        $files = fn () => count(glob($this->slips . '/erp-' . $local . '/*'));
        $f = $this->erpUpload($h, $local, '30', 'front', '1200x1600.jpg')->assertStatus(201);
        $this->assertNotSame('', $f->json('data.front_url'));

        // The same picture as the Back: saved, its own file, linked to the ERP sale like any photo.
        $bk = $this->erpUpload($h, $local, '30', 'back', '1200x1600.jpg')->assertStatus(201);
        $this->assertNotSame('', $bk->json('data.back_url'));
        $this->assertNotSame('', $bk->json('data.front_url'));
        $row = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $local)->first();
        $this->assertNotNull($row->builty_back_path);
        $this->assertNotSame($row->slip_path, $row->builty_back_path);
        $this->assertSame($row->slip_sha256, $row->builty_back_sha256);
        $this->assertSame(2, $files());
        $this->assertSame($row->slip_sha256, $this->erpBuilty[530]['front']['sha']);
        $this->assertSame($row->builty_back_sha256, $this->erpBuilty[530]['back']['sha']);
        $this->assertSame($row->slip_sha256, $row->slip_erp_sha256, 'ERP confirmed the front');
        $this->assertSame($row->builty_back_sha256, $row->builty_back_erp_sha256, 'ERP confirmed the back');

        // The identical image again on the same side: accepted, kept as a new file; the ERP already has it.
        $posts = count($this->posts);
        $this->erpUpload($h, $local, '30', 'front', '1200x1600.jpg')->assertStatus(201);
        $this->assertSame(3, $files());
        $this->assertCount($posts, $this->posts, 'the ERP already holds this exact photo for the front');
        $this->assertSame($row->slip_sha256, $this->erpBuilty[530]['front']['sha']);

        // England (website) orders follow the same rule.
        $this->upload($h, 25, 'ENG-1025', 'front')->assertStatus(201);
        $this->upload($h, 25, 'ENG-1025', 'back')->assertStatus(201);
        $this->upload($h, 25, 'ENG-1025', 'back')->assertStatus(201);
        $this->assertSame($this->sha(25, 'front'), $this->sha(25, 'back'));
    }

    /** Front is required, Back optional: a front-only Builty is complete, listed as uploaded and sent to the ERP. */
    public function test_front_only_is_complete_and_reaches_the_erp(): void
    {
        $h = $this->h();
        $local = $this->local(529);
        $r = $this->erpUpload($h, $local, '29', 'front', '1200x1600.jpg')->assertStatus(201);
        $this->assertNotSame('', $r->json('data.front_url'));
        $this->assertSame('', $r->json('data.back_url'));
        $row = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $local)->first();
        $this->assertSame($row->slip_sha256, $this->erpBuilty[529]['front']['sha']);
        $this->assertArrayNotHasKey('back', $this->erpBuilty[529]);
        $ids = array_column($this->withHeaders($h)->getJson('/app/orders?tab=all&builty=uploaded&origin=erp')->json('data'), 'id');
        $this->assertContains($local, $ids);
        $pending = array_column($this->withHeaders($h)->getJson('/app/orders?tab=all&builty=pending&origin=erp')->json('data'), 'id');
        $this->assertNotContains($local, $pending);
    }
}
