<?php

declare(strict_types=1);

namespace App\Http\Controllers\MobileApp;

use App\Http\Controllers\Controller;
use App\Support\AppApi;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * Phones registered for push (Firebase Cloud Messaging) by signed-in England admins.
 *
 *   POST /app/devices             { device_token, platform?, device_id?, app_version? } → { id, registered }
 *   POST /app/devices/unregister  { device_token }                                       → { removed }
 *
 * Same param name as Accountrix/Masoom (`device_token`). Legacy `token` is still accepted.
 *
 * Behind app.admin like every /app route. A token is stored against the admin AND the exact app
 * sign-in that sent it; pushes go only to devices whose sign-in still exists (StaffPush), so a
 * sign-out, an expired session or a newer sign-in elsewhere stops them without any cleanup step.
 * The same token sent by another admin moves to that admin (one phone, one person at a time);
 * a new token from the same device_id (FCM token refresh) replaces that phone's old row.
 * Unregister removes only the caller's own row — another admin's token cannot be deleted.
 */
class DeviceAppController extends Controller
{
    private const MAX_TOKEN = 4096;

    public function store(Request $request)
    {
        $token = $this->fcmToken($request);
        $deviceId = trim((string) $request->input('device_id', ''));
        $platform = (string) $request->input('platform', 'android');
        $fields = [];
        if ($token === '' || strlen($token) > self::MAX_TOKEN || preg_match('/\s/', $token)) {
            $fields['device_token'] = 'A valid FCM registration token is required.';
        }
        // Android: 8–64 [A-Za-z0-9_-]. iOS: identifierForVendor UUID (36 chars with hyphens).
        if ($deviceId !== '' && !preg_match('/^[A-Za-z0-9_-]{8,64}$/', $deviceId)) {
            $fields['device_id'] = 'device_id must be 8-64 letters, digits, "-" or "_".';
        }
        if (!in_array($platform, ['android', 'ios'], true)) {
            $fields['platform'] = 'platform must be android or ios.';
        }
        if ($fields) {
            AppApi::invalid($fields);
        }

        $adminId = $this->adminId($request);
        $accessId = $this->accessTokenId($request);
        $hash = hash('sha256', $token);
        $now = now('UTC')->format('Y-m-d H:i:s');
        $values = [
            'admin_id' => $adminId,
            'access_token_id' => $accessId,
            'token' => $token,
            'platform' => $platform,
            'device_id' => $deviceId !== '' ? $deviceId : null,
            'app_version' => mb_substr((string) $request->input('app_version', ''), 0, 20) ?: null,
            'last_seen_at' => $now,
            'disabled_at' => null,
            'disabled_reason' => null,
            'updated_at' => $now,
        ];

        $id = DB::transaction(function () use ($hash, $values, $deviceId, $now) {
            // Token refresh: this phone's older token(s) are dead once FCM issues a new one.
            if ($deviceId !== '') {
                DB::table('fmcg_app_devices')->where('device_id', $deviceId)->where('token_hash', '!=', $hash)->delete();
            }
            $existing = DB::table('fmcg_app_devices')->where('token_hash', $hash)->value('id');
            if ($existing) {
                DB::table('fmcg_app_devices')->where('id', $existing)->update($values);
                return (int) $existing;
            }
            return (int) DB::table('fmcg_app_devices')->insertGetId($values + ['token_hash' => $hash, 'created_at' => $now]);
        });

        // data = { id, registered } — no nested "device".
        return AppApi::ok('Device registered.', ['id' => $id, 'registered' => true]);
    }

    public function destroy(Request $request)
    {
        $token = $this->fcmToken($request);
        if ($token === '') {
            AppApi::invalid(['device_token' => 'The FCM token to remove is required.']);
        }
        $removed = DB::table('fmcg_app_devices')
            ->where('token_hash', hash('sha256', $token))
            ->where('admin_id', $this->adminId($request))
            ->delete();
        return AppApi::ok($removed ? 'Device removed.' : 'Nothing to remove.', ['removed' => (int) $removed]);
    }

    /** Accountrix name first; legacy `token` still accepted. */
    private function fcmToken(Request $request): string
    {
        $primary = trim((string) $request->input('device_token', ''));
        if ($primary !== '') {
            return $primary;
        }
        return trim((string) $request->input('token', ''));
    }

    private function adminId(Request $request): int
    {
        return (int) $request->attributes->get('admin')->id;
    }

    private function accessTokenId(Request $request): ?int
    {
        $t = PersonalAccessToken::findToken((string) $request->bearerToken());
        return $t ? (int) $t->id : null;
    }
}
