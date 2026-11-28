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
 * 13 Nov 2026 — SAFE FIRST SYNC. Photos taken before the Builty sender is deployed ("historical") must not
 * go to the ERP in an uncontrolled bulk run right after deployment: only an operator sends them — one chosen
 * ERP sale first, then the rest after approval (--backfill --confirm=<count>). New uploads and staff-linked
 * England orders keep syncing automatically. Same fake ERP as OrderErpLinkTest.
 *
 * (from OrderErpLinkTest:) an England order (website / admin, e.g. ENG-1024) and the ERP invoice it was billed as
 * (e.g. Invoice 29) are two separate records. Their Builty photos reach the ERP invoice only after a staff
 * member links them explicitly; never by customer / phone / date / total / invoice number.
 *
 * The ERP is faked with the exact contract of its EnglandBuiltyController (sha256 checked, one attachment
 * per sale and side). The ids used for the ENG-1024 / Invoice 29 case are the shape of the real records
 * (fmcg_orders.id 24 → ENG-1024; ERP invoice "29"); the live ERP sales.id of Invoice 29 is not known here,
 * so 529 stands in for it. Throw-away SQLite database, TEST records only.
 */
class ErpBuiltyFirstSyncTest extends TestCase
{
    use RefreshDatabase;

    private const ERP = 'https://erp.test/accountrix_erp';
    private const TOKEN = 'erp-feed-test-token';

    private string $slips;
    private array $erpSales = [];
    private bool $erpDown = false;
    /** When set, a Builty POST fails (503) and the ERP-sale delivery row as it was at that moment is kept. */
    private bool $cutOff = false;
    private ?array $rowAtSend = null;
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
        $this->slips = sys_get_temp_dir() . '/slips-first-' . uniqid();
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
        if ($this->cutOff && $r->method() === 'POST' && str_contains($url['path'], '/builty/')) {
            $this->rowAtSend = (array) (DB::table('fmcg_erp_sale_deliveries')->orderByDesc('updated_at')->first() ?? []);
            return Http::response('Gateway Timeout', 504);
        }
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


    private function erpUpload(array $h, int $local, string $invoice, string $side, string $f = '1200x1600.jpg')
    {
        return $this->withHeaders($h)->post("/app/erp-sales/{$local}/builty/{$side}", ['order_code' => $invoice, 'image' => $this->photo($f)]);
    }

    /** Photos taken before deployment: the sender did not exist (here: not configured), so nothing was tried. */
    private function historicalPhotos(array $h): void
    {
        config(['fmcg.erp_sales.token' => '']);
        $this->erpUpload($h, $this->local(529), '29', 'front')->assertStatus(201);
        $this->erpUpload($h, $this->local(529), '29', 'back', '900x1200.png')->assertStatus(201);
        $this->erpUpload($h, $this->local(530), '30', 'front', '900x1200.png')->assertStatus(201);
        config(['fmcg.erp_sales.token' => self::TOKEN]);
        // Those requests ended long before deployment: drop their after-response callbacks, which the test
        // application (one app for every request of a test) would otherwise run again on later requests.
        (fn () => $this->terminatingCallbacks = [])->call($this->app);
        $this->assertSame(0, DB::table('fmcg_erp_sale_deliveries')->whereNotNull('erp_link_attempted_at')->count());
    }

    private function deliveries(): array
    {
        return DB::table('fmcg_erp_sale_deliveries')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all();
    }

    public function test_historical_photos_are_never_sent_by_the_schedule_or_the_sync(): void
    {
        $h = $this->h();
        $this->historicalPhotos($h);

        $this->artisan('erp:push-builty')->assertExitCode(0);
        $this->artisan('erp:push-builty --all --limit=500')->assertExitCode(0);
        app(ErpSalesSync::class)->run(true);
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addHour());
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        app(ErpSalesSync::class)->run(true);

        $this->assertSame([], $this->posts, 'no historical photo leaves without an operator');
        $this->assertSame(2, app(ErpBuiltyPush::class)->historicalCount());
        $this->assertSame([], app(ErpBuiltyPush::class)->pending(50, true));
    }

    public function test_the_dry_run_lists_each_photo_and_its_target_erp_sale_and_changes_nothing(): void
    {
        $h = $this->h();
        $this->historicalPhotos($h);
        $before = $this->deliveries();

        $plan = app(ErpBuiltyPush::class)->plan();
        $this->assertSame([['historical', 529, 'front'], ['historical', 529, 'back'], ['historical', 530, 'front']],
            array_map(fn ($r) => [$r['group'], $r['target_erp_sale_id'], $r['side']], $plan));
        $this->assertSame((string) DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $this->local(529))->value('slip_sha256'), $plan[0]['sha256']);
        $this->assertStringStartsWith('ok ', $plan[0]['file']);

        $this->artisan('erp:push-builty --dry-run')
            ->expectsOutputToContain('DRY RUN')
            ->expectsOutputToContain('Historical, NOT sent automatically: 2 ERP sale(s), 3 photo(s). After approval: erp:push-builty --backfill --confirm=2')
            ->assertExitCode(0);
        $this->artisan('erp:push-builty --dry-run --invoice=29')->expectsOutputToContain('ERP sale 529 · Invoice 29')->assertExitCode(0);

        $this->assertSame([], $this->posts);
        $this->assertSame($before, $this->deliveries(), 'a dry run writes nothing');
    }

    public function test_one_chosen_erp_sale_is_sent_first_and_only_to_its_own_erp_sale(): void
    {
        $h = $this->h();
        $this->historicalPhotos($h);

        $this->artisan('erp:push-builty --sale=529')->assertExitCode(0);
        $this->assertSame([[529, 'front'], [529, 'back']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], $this->posts));
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $this->local(529))->first();
        $this->assertSame([529 => ['front' => $d->slip_sha256, 'back' => $d->builty_back_sha256]], array_map(fn ($s) => array_map(fn ($x) => $x['sha'], $s), $this->erpBuilty));

        // Again, by invoice, and by the schedule: nothing more (checksum / idempotency).
        $this->artisan('erp:push-builty --invoice=29')->assertExitCode(0);
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addHour());
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        $this->assertCount(2, $this->posts);
        // Invoice 30 is still historical and untouched.
        $this->assertSame([$this->local(530)], app(ErpBuiltyPush::class)->historical());

        $this->artisan('erp:push-builty --sale=999')->assertExitCode(1);
        $this->artisan('erp:push-builty --sale=529 --backfill --confirm=1')->assertExitCode(2);
        $this->assertCount(2, $this->posts);
    }

    public function test_the_backfill_needs_the_exact_confirmed_count_and_sends_each_photo_once(): void
    {
        $h = $this->h();
        $this->historicalPhotos($h);

        $this->artisan('erp:push-builty --backfill')->assertExitCode(1);
        $this->artisan('erp:push-builty --backfill --confirm=5')->assertExitCode(1);
        $this->assertSame([], $this->posts);

        $this->artisan('erp:push-builty --backfill --confirm=2 --limit=1')->expectsOutputToContain('1 ERP sale(s) with historical photos remain.')->assertExitCode(0);
        $this->assertSame([529], array_values(array_unique(array_column($this->posts, 'erp_sale_id'))));
        $this->artisan('erp:push-builty --backfill --confirm=1')->assertExitCode(0);
        $this->assertSame([[529, 'front'], [529, 'back'], [530, 'front']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], $this->posts));

        $this->artisan('erp:push-builty --backfill --confirm=0')->assertExitCode(0);
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addHour());
        $this->artisan('erp:push-builty --all')->assertExitCode(0);
        app(ErpSalesSync::class)->run(true);
        $this->assertCount(3, $this->posts, 'never sent twice');
        $this->assertSame(0, app(ErpBuiltyPush::class)->historicalCount());
    }

    public function test_new_uploads_and_linked_orders_still_sync_automatically(): void
    {
        $h = $this->h();
        $this->historicalPhotos($h);

        // A new photo on Invoice 30's card after deployment: sent right away to ERP sale 530 (with its older
        // front photo of the same sale, since the ERP does not have it yet), nothing to 529.
        $this->erpUpload($h, $this->local(530), '30', 'back')->assertStatus(201);
        $this->assertSame([[530, 'front'], [530, 'back']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], $this->posts));

        // An England order's photo: not sent while unlinked; sent at once when staff link it to its invoice
        // (Invoice 31, a sale with no photos of its own), named after the order.
        $this->erpSales[531] = $this->erpSale(531, '31');
        app(ErpSalesSync::class)->run(true);
        $this->upload($h, 25, 'ENG-1025', 'front')->assertStatus(201);
        $this->assertCount(2, $this->posts, 'unlinked: not sent');
        $this->link($h, 25, 'ENG-1025', $this->local(531), '31')->assertStatus(201);
        $this->assertSame([531, 'front', 'ENG-1025'], [end($this->posts)['erp_sale_id'], end($this->posts)['side'], end($this->posts)['ref']]);

        // A linked order's upload whose send failed is retried by the schedule, once.
        $n = count($this->posts);
        $this->cutOff = true;
        $this->upload($h, 25, 'ENG-1025', 'back', '900x1200.png')->assertStatus(201);
        $this->cutOff = false;
        $this->assertCount($n, $this->posts);
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addMinutes(5));
        $this->artisan('erp:push-builty')->assertExitCode(0);
        $this->artisan('erp:push-builty')->assertExitCode(0);
        $this->assertSame([531, 'back', 'ENG-1025'], [end($this->posts)['erp_sale_id'], end($this->posts)['side'], end($this->posts)['ref']]);
        $this->assertCount($n + 1, $this->posts);

        // Invoice 29's historical photos are still waiting for the operator.
        $this->assertSame([$this->local(529)], app(ErpBuiltyPush::class)->historical());
        $this->artisan('erp:push-builty --dry-run --order=ENG-1025')->expectsOutputToContain('unchanged (ERP has it)')->assertExitCode(0);
    }

    public function test_a_cut_off_erp_sale_send_stays_in_the_retry_queue(): void
    {
        $h = $this->h();
        $this->cutOff = true;
        $this->erpUpload($h, $this->local(529), '29', 'front')->assertStatus(201);
        $this->cutOff = false;
        // The attempt was claimed BEFORE the photo left: a process cut off mid-send still leaves it queued.
        $this->assertNotNull($this->rowAtSend['erp_link_attempted_at'] ?? null);
        $this->assertSame('sending (not confirmed yet)', $this->rowAtSend['erp_link_error']);
        $d = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $this->local(529))->first();
        $this->assertStringContainsString('504', (string) $d->erp_link_error);
        $this->assertSame(0, app(ErpBuiltyPush::class)->historicalCount(), 'a post-deployment upload is never "historical"');
        CarbonImmutable::setTestNow(CarbonImmutable::now()->addMinutes(5));
        $this->artisan('erp:push-builty')->assertExitCode(0);
        $this->assertSame([[529, 'front']], array_map(fn ($p) => [$p['erp_sale_id'], $p['side']], $this->posts));
    }
}
