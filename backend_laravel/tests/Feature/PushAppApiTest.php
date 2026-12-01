<?php

namespace Tests\Feature;

use App\Models\Admin;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Push (FCM HTTP v1) for the England staff app: device registration, recipients, payload,
 * invalid tokens and failures. Firebase is faked; the service-account key is a throw-away RSA
 * key generated here — no real credential is used or needed.
 */
class PushAppApiTest extends TestCase
{
    use RefreshDatabase;

    private const PROJECT = 'test-england-orders';
    private const TOKEN_URI = 'https://oauth2.test/token';

    private int $orderId;
    private string $keyFile;
    private string $publicKey;
    /** FCM token → HTTP status the fake Firebase answers with. */
    private array $fcmAnswer = [];
    private int $fcm401Once = 0;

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
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-11-11 05:00:00', 'UTC'));
        if (DB::connection()->getDriverName() === 'sqlite') {
            DB::connection()->getPdo()->sqliteCreateFunction('NOW', fn () => CarbonImmutable::now('UTC')->format('Y-m-d H:i:s'), 0);
        }
        Cache::flush();

        // Throw-away service-account key (never a real one).
        $pk = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($pk, $pem);
        $this->publicKey = openssl_pkey_get_details($pk)['key'];
        $this->keyFile = tempnam(sys_get_temp_dir(), 'sa');
        file_put_contents($this->keyFile, json_encode(['type' => 'service_account', 'project_id' => self::PROJECT,
            'client_email' => 'push@test-england-orders.iam.gserviceaccount.com', 'private_key' => $pem, 'token_uri' => self::TOKEN_URI]));
        config([
            'fmcg.push.service_account_path' => $this->keyFile,
            'fmcg.push.credentials' => $this->keyFile,
            'fmcg.push.project_id' => self::PROJECT,
            'fmcg.business_timezone' => 'Asia/Karachi',
        ]);

        Admin::create(['username' => 'teamlead', 'password' => password_hash('secret-pass', PASSWORD_DEFAULT), 'role' => 'admin']);
        Admin::create(['username' => 'dispatch', 'password' => password_hash('secret-pass-2', PASSWORD_DEFAULT), 'role' => 'admin']);

        $c = DB::table('fmcg_customers')->insertGetId(['name' => 'TEST علی کریانہ', 'phone' => '03001234567', 'address' => 'Shop 4 Akbari Mandi', 'city' => 'Lahore']);
        $this->orderId = DB::table('fmcg_orders')->insertGetId(['code' => 'TMP', 'customer_id' => $c, 'status' => 'pending',
            'subtotal' => 98765, 'promo_discount' => 0, 'item_discount' => 0, 'delivery' => 0, 'total' => 98765,
            'source' => 'website', 'placed_at' => '2026-11-11 03:00:00', 'created_at' => '2026-11-11 03:00:00', 'updated_at' => '2026-11-11 03:00:00']);
        DB::table('fmcg_orders')->where('id', $this->orderId)->update(['code' => 'ENG-' . (1000 + $this->orderId)]);

        Http::fake(function (HttpRequest $r) {
            if ($r->url() === self::TOKEN_URI) {
                return Http::response(['access_token' => 'ya29.test-access', 'expires_in' => 3599, 'token_type' => 'Bearer']);
            }
            if (str_contains($r->url(), 'fcm.googleapis.com')) {
                if ($this->fcm401Once > 0) {
                    $this->fcm401Once--;
                    return Http::response(['error' => ['code' => 401, 'status' => 'UNAUTHENTICATED']], 401);
                }
                $token = $r->data()['message']['token'] ?? '';
                $status = $this->fcmAnswer[$token] ?? 200;
                if ($status === 404) {
                    return Http::response(['error' => ['code' => 404, 'status' => 'NOT_FOUND', 'details' => [['errorCode' => 'UNREGISTERED']]]], 404);
                }
                if ($status !== 200) {
                    return Http::response(['error' => ['code' => $status, 'status' => 'INTERNAL']], $status);
                }
                return Http::response(['name' => 'projects/' . self::PROJECT . '/messages/1']);
            }
            return Http::response('unexpected', 500);
        });
    }

    protected function tearDown(): void
    {
        @unlink($this->keyFile);
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function login(string $user = 'teamlead', string $pass = 'secret-pass'): string
    {
        return $this->postJson('/app/auth/login', ['username' => $user, 'password' => $pass])->assertOk()->json('data.token');
    }

    private function register(string $auth, string $fcm, string $device): void
    {
        $this->withToken($auth)->postJson('/app/devices', ['device_token' => $fcm, 'platform' => 'android', 'device_id' => $device, 'app_version' => '1.5.0'])
            ->assertOk()->assertJsonPath('data.registered', true);
    }

    private function fcmCalls(): array
    {
        return collect(Http::recorded())->map(fn ($p) => $p[0])->filter(fn ($r) => str_contains($r->url(), 'fcm.googleapis.com'))->values()->all();
    }

    private function changeStatus(string $auth, string $status)
    {
        return $this->withToken($auth)->patchJson("/admin/orders/{$this->orderId}/status", ['status' => $status]);
    }

    public function test_device_endpoints_need_an_england_admin_app_sign_in_and_valid_input(): void
    {
        $this->postJson('/app/devices', ['token' => 'abc'])->assertStatus(401);
        $this->postJson('/app/devices/unregister', ['token' => 'abc'])->assertStatus(401);
        $t = $this->login();
        $this->withToken($t)->postJson('/app/devices', [])->assertStatus(422)->assertJsonPath('data.reason', 'validation_failed');
        $this->withToken($t)->postJson('/app/devices', ['device_token' => 'has space', 'device_id' => 'x'])->assertStatus(422)
            ->assertJsonStructure(['data' => ['fields' => ['device_token', 'device_id']]]);
        $this->withToken($t)->postJson('/app/devices', ['device_token' => 'ok-token', 'platform' => 'web'])->assertStatus(422)
            ->assertJsonPath('data.fields.platform', 'platform must be android or ios.');
        $this->withToken($t)->postJson('/app/devices', [
            'device_token' => 'ok-ios-token',
            'platform' => 'ios',
            'device_id' => 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
        ])->assertOk()->assertJsonPath('data.registered', true);
        $this->assertSame('ios', DB::table('fmcg_app_devices')->where('token', 'ok-ios-token')->value('platform'));
        // Legacy `token` still works (Android builds).
        $this->withToken($t)->postJson('/app/devices', [
            'token' => 'legacy-android-token',
            'platform' => 'android',
            'device_id' => 'device-legacy01',
        ])->assertOk()->assertJsonPath('data.registered', true);
    }

    public function test_registration_refresh_reassignment_and_own_only_unregister(): void
    {
        $lead = $this->login();
        $this->register($lead, 'fcm-A1', 'device-aaaaaaaa');
        $this->register($lead, 'fcm-A1', 'device-aaaaaaaa'); // same token again → same row
        $this->assertSame(1, DB::table('fmcg_app_devices')->count());

        $this->register($lead, 'fcm-A2', 'device-aaaaaaaa'); // FCM refreshed the token on that phone
        $this->assertSame(['fcm-A2'], DB::table('fmcg_app_devices')->pluck('token')->all());
        $this->assertSame(64, strlen((string) DB::table('fmcg_app_devices')->value('token_hash')));

        $this->register($lead, 'fcm-B1', 'device-bbbbbbbb'); // a second phone for the same admin
        $this->assertSame(2, DB::table('fmcg_app_devices')->where('admin_id', 1)->count());

        $dispatch = $this->login('dispatch', 'secret-pass-2');
        $this->register($dispatch, 'fcm-B1', 'device-bbbbbbbb'); // phone B handed to another admin
        $this->assertSame(2, (int) DB::table('fmcg_app_devices')->where('token_hash', hash('sha256', 'fcm-B1'))->value('admin_id'));

        // Unregister only ever removes the caller's own row.
        $this->withToken($lead)->postJson('/app/devices/unregister', ['token' => 'fcm-B1'])->assertOk()->assertJsonPath('data.removed', 0);
        $this->assertSame(2, DB::table('fmcg_app_devices')->count());
        $this->withToken($dispatch)->postJson('/app/devices/unregister', ['token' => 'fcm-B1'])->assertOk()->assertJsonPath('data.removed', 1);
        $this->assertSame(['fcm-A2'], DB::table('fmcg_app_devices')->pluck('token')->all());
    }

    public function test_an_event_is_pushed_once_to_every_signed_in_admins_phones_with_a_safe_payload(): void
    {
        $lead = $this->login();
        $dispatch = $this->login('dispatch', 'secret-pass-2');
        $this->register($lead, 'fcm-lead-1', 'device-lead0001');
        $this->register($lead, 'fcm-lead-2', 'device-lead0002');
        $this->register($dispatch, 'fcm-disp-1', 'device-disp0001');

        $this->changeStatus($lead, 'shipped')->assertOk();
        $this->changeStatus($lead, 'shipped')->assertOk(); // no change → no event → no push

        $calls = $this->fcmCalls();
        $this->assertCount(3, $calls);
        $this->assertSame(['fcm-disp-1', 'fcm-lead-1', 'fcm-lead-2'], collect($calls)->map(fn ($r) => $r->data()['message']['token'])->sort()->values()->all());
        $c = $calls[0];
        $this->assertSame('https://fcm.googleapis.com/v1/projects/' . self::PROJECT . '/messages:send', $c->url());
        $this->assertSame('Bearer ya29.test-access', $c->header('Authorization')[0]);
        $m = $c->data()['message'];
        $nid = (int) DB::table('fmcg_app_notifications')->value('id');
        $route = '/orders/' . $this->orderId;
        $this->assertSame((string) $nid, $m['data']['notification_id']);
        $this->assertSame((string) $nid, $m['data']['id']);
        $this->assertSame('order_status', $m['data']['type']);
        $this->assertSame('order_status', $m['data']['inbox_type']);
        $this->assertSame('activity', $m['data']['channel']);
        $this->assertSame('bookings', $m['data']['notify_type']);
        $this->assertSame('bookings', $m['data']['category']);
        $this->assertSame('orders', $m['data']['section']);
        $this->assertSame($route, $m['data']['route']);
        $this->assertSame($route, $m['data']['path']);
        $this->assertSame('1', $m['data']['badge']);
        $this->assertSame('1', $m['data']['unread_count']);
        $this->assertSame('FLUTTER_NOTIFICATION_CLICK', $m['data']['click_action']);
        $this->assertSame('orders', $m['android']['notification']['channel_id']);
        $this->assertSame('n' . $nid, $m['android']['notification']['tag']);
        $this->assertSame('high', $m['android']['priority']);
        $this->assertSame('default', $m['apns']['payload']['aps']['sound']);
        $this->assertSame(1, $m['apns']['payload']['aps']['badge']); // int on APNS; string in data
        $this->assertStringContainsString('ENG-' . (1000 + $this->orderId), $m['notification']['title']);
        $this->assertSame('تفصیل دیکھنے کے لیے کھولیں', $m['notification']['body']);
        $flat = json_encode($m, JSON_UNESCAPED_UNICODE);
        foreach (['98765', '98,765', 'علی کریانہ', '03001234567', 'Akbari'] as $secret) {
            $this->assertStringNotContainsString($secret, $flat, "push payload must not carry {$secret}");
        }
        // One OAuth token for all three sends (cached).
        $this->assertCount(1, collect(Http::recorded())->filter(fn ($p) => $p[0]->url() === self::TOKEN_URI));
    }

    public function test_the_service_account_jwt_is_signed_rs256_for_the_fcm_scope(): void
    {
        $lead = $this->login();
        $this->register($lead, 'fcm-lead-1', 'device-lead0001');
        $this->changeStatus($lead, 'confirmed')->assertOk();
        $req = collect(Http::recorded())->first(fn ($p) => $p[0]->url() === self::TOKEN_URI)[0];
        $this->assertSame('urn:ietf:params:oauth:grant-type:jwt-bearer', $req->data()['grant_type']);
        [$h, $c, $s] = explode('.', $req->data()['assertion']);
        $dec = fn ($x) => base64_decode(strtr($x, '-_', '+/') . str_repeat('=', (4 - strlen($x) % 4) % 4));
        $this->assertSame(['alg' => 'RS256', 'typ' => 'JWT'], json_decode($dec($h), true));
        $claims = json_decode($dec($c), true);
        $this->assertSame('https://www.googleapis.com/auth/firebase.messaging', $claims['scope']);
        $this->assertSame(self::TOKEN_URI, $claims['aud']);
        $this->assertSame(1, openssl_verify("{$h}.{$c}", $dec($s), $this->publicKey, OPENSSL_ALGO_SHA256));
    }

    public function test_signed_out_expired_or_replaced_sessions_get_no_push(): void
    {
        $lead = $this->login();
        $this->register($lead, 'fcm-old-phone', 'device-oldphone');
        $lead2 = $this->login(); // the same admin signs in on another phone: the old sign-in is replaced
        $this->register($lead2, 'fcm-new-phone', 'device-newphone');

        $dispatch = $this->login('dispatch', 'secret-pass-2');
        $this->register($dispatch, 'fcm-disp-1', 'device-disp0001');
        $this->withToken($dispatch)->postJson('/app/auth/logout', [])->assertOk(); // signed out → row removed
        $this->assertSame(0, DB::table('fmcg_app_devices')->where('token', 'fcm-disp-1')->count());

        $this->changeStatus($lead2, 'packed')->assertOk();
        $this->assertSame(['fcm-new-phone'], collect($this->fcmCalls())->map(fn ($r) => $r->data()['message']['token'])->all());

        // Expired sign-in: nothing either.
        DB::table('personal_access_tokens')->update(['expires_at' => '2026-11-10 00:00:00']);
        $before = count($this->fcmCalls());
        app(\App\Services\StaffNotifications::class)->orderStatusChanged($this->orderId, 'ENG-X', 'packed', 'shipped', 777);
        $this->assertSame($before, count($this->fcmCalls()));
    }

    public function test_invalid_tokens_are_disabled_and_firebase_failures_never_break_the_status_change(): void
    {
        $lead = $this->login();
        $this->register($lead, 'fcm-dead', 'device-dead0001');
        $this->register($lead, 'fcm-flaky', 'device-flaky001');
        $this->register($lead, 'fcm-good', 'device-good0001');
        $this->fcmAnswer = ['fcm-dead' => 404, 'fcm-flaky' => 500];

        $this->changeStatus($lead, 'shipped')->assertOk()->assertJsonPath('order.status', 'shipped');
        $this->assertSame('shipped', DB::table('fmcg_orders')->where('id', $this->orderId)->value('status'));
        $dead = DB::table('fmcg_app_devices')->where('token', 'fcm-dead')->first();
        $this->assertNotNull($dead->disabled_at);
        $this->assertSame('UNREGISTERED', $dead->disabled_reason);
        $this->assertNull(DB::table('fmcg_app_devices')->where('token', 'fcm-flaky')->value('disabled_at')); // a 500 is not the token's fault
        $this->assertNotNull(DB::table('fmcg_app_devices')->where('token', 'fcm-good')->value('last_push_at'));

        // The next event skips the disabled token; re-registering it (app reinstalled) enables it again.
        $this->changeStatus($lead, 'delivered')->assertOk();
        $this->assertSame(1, collect($this->fcmCalls())->filter(fn ($r) => $r->data()['message']['token'] === 'fcm-dead')->count());
        $this->register($lead, 'fcm-dead', 'device-dead0001');
        $this->assertNull(DB::table('fmcg_app_devices')->where('token', 'fcm-dead')->value('disabled_at'));
    }

    public function test_an_expired_fcm_access_token_is_refreshed_once(): void
    {
        $lead = $this->login();
        $this->register($lead, 'fcm-lead-1', 'device-lead0001');
        $this->fcm401Once = 1;
        $this->changeStatus($lead, 'confirmed')->assertOk();
        $this->assertCount(2, collect(Http::recorded())->filter(fn ($p) => $p[0]->url() === self::TOKEN_URI));
        $this->assertNotNull(DB::table('fmcg_app_devices')->value('last_push_at'));
    }

    public function test_without_firebase_credentials_nothing_is_sent_and_the_inbox_still_works(): void
    {
        config(['fmcg.push.service_account_path' => '', 'fmcg.push.credentials' => '', 'fmcg.push.project_id' => '']);
        $lead = $this->login();
        $this->register($lead, 'fcm-lead-1', 'device-lead0001');
        $this->changeStatus($lead, 'shipped')->assertOk();
        $this->assertCount(0, Http::recorded());
        $this->withToken($lead)->getJson('/app/notifications')->assertOk()->assertJsonPath('unread', 1);

        config([
            'fmcg.push.service_account_path' => '/nonexistent/firebase.json',
            'fmcg.push.credentials' => '/nonexistent/firebase.json',
            'fmcg.push.project_id' => self::PROJECT,
        ]);
        $this->changeStatus($lead, 'delivered')->assertOk();
        $this->assertCount(0, Http::recorded());
    }
}
