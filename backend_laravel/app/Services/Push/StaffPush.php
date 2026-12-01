<?php

declare(strict_types=1);

namespace App\Services\Push;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Push for one inbox row (fmcg_app_notifications) to every phone that should get it.
 *
 * Called only after StaffNotifications actually wrote a NEW row — a duplicate event writes
 * nothing and so pushes nothing. Recipients: enabled devices whose registering app sign-in
 * (personal_access_tokens row) still exists and belongs to an admin with role "admin". The inbox
 * is the England team's shared feed (same rows for every admin), so every signed-in England
 * admin's phones get it; nobody outside the England admins can register a device at all.
 *
 * The payload is a doorbell only: the row's title (an order or invoice number and a status, never a
 * price, customer or address), a neutral body, and data { notification_id, route, type }. The app
 * reads the full row from the authenticated API. Android `tag` = the row id, so the same row can
 * never stand twice in the tray. iOS needs the `notification` + `apns.payload.aps` blocks (badge =
 * that admin's unread count) or the banner never appears when the app is backgrounded / killed.
 *
 * Never throws: a Firebase failure is logged (without the token) and the event that caused it has
 * already been saved.
 */
class StaffPush
{
    public const CHANNEL = 'orders';
    public const BODY = 'تفصیل دیکھنے کے لیے کھولیں';

    public function __construct(private FcmClient $fcm)
    {
    }

    /** @return array{sent:int, failed:int, disabled:int, skipped?:string} */
    public function forNotification(int $notificationId): array
    {
        $out = ['sent' => 0, 'failed' => 0, 'disabled' => 0];
        try {
            if (!$this->fcm->enabled()) {
                return $out + ['skipped' => 'not_configured'];
            }
            $n = DB::table('fmcg_app_notifications')->where('id', $notificationId)->first();
            if (!$n) {
                return $out + ['skipped' => 'no_row'];
            }
            $badges = [];
            foreach ($this->recipients() as $d) {
                $adminId = (int) $d->admin_id;
                if (!array_key_exists($adminId, $badges)) {
                    $badges[$adminId] = $this->unreadFor($adminId);
                }
                $message = $this->message($n, (string) ($d->platform ?: 'android'), $badges[$adminId]);
                $r = $this->fcm->send((string) $d->token, $message);
                if ($r['ok']) {
                    $out['sent']++;
                    DB::table('fmcg_app_devices')->where('id', $d->id)->update(['last_push_at' => now('UTC')]);
                } elseif ($r['invalid_token']) {
                    $out['disabled']++;
                    DB::table('fmcg_app_devices')->where('id', $d->id)
                        ->update(['disabled_at' => now('UTC'), 'disabled_reason' => mb_substr((string) $r['error'], 0, 64), 'updated_at' => now('UTC')]);
                } else {
                    $out['failed']++;
                    Log::warning("FCM push for notification {$notificationId} to device {$d->id} failed: {$r['error']}");
                }
            }
        } catch (\Throwable $e) {
            Log::warning("FCM push for notification {$notificationId} not sent: " . $e->getMessage());
        }
        return $out;
    }

    /**
     * The FCM v1 message (without the token).
     * Always includes `notification` + `data` + platform blocks so Android and iOS both show a banner.
     */
    public function message(object $n, string $platform = 'android', int $badge = 0): array
    {
        $id = (string) (int) $n->id;
        $msg = [
            'notification' => ['title' => (string) $n->title, 'body' => self::BODY],
            'data' => [
                'notification_id' => $id,
                'route' => (string) $n->route,
                'type' => (string) $n->type,
            ],
            'android' => [
                'priority' => 'high',
                'notification' => ['channel_id' => self::CHANNEL, 'tag' => 'n' . $id],
            ],
            // iOS (and harmless on Android): banner when backgrounded + home-screen badge.
            'apns' => [
                'payload' => [
                    'aps' => [
                        'sound' => 'default',
                        'badge' => max(0, $badge),
                    ],
                ],
            ],
        ];
        return $msg;
    }

    private function unreadFor(int $adminId): int
    {
        return (int) DB::table('fmcg_app_notifications as n')
            ->whereNotExists(fn ($q) => $q->select(DB::raw(1))->from('fmcg_app_notification_reads as r')
                ->whereColumn('r.notification_id', 'n.id')->where('r.admin_id', $adminId))
            ->count();
    }

    private function recipients()
    {
        return DB::table('fmcg_app_devices as d')
            ->join('personal_access_tokens as t', 't.id', '=', 'd.access_token_id')
            ->join('fmcg_admins as a', 'a.id', '=', 'd.admin_id')
            ->whereNull('d.disabled_at')
            ->where('t.tokenable_type', \App\Models\Admin::class)
            ->whereColumn('t.tokenable_id', 'd.admin_id')
            ->where(fn ($q) => $q->whereNull('t.expires_at')->orWhere('t.expires_at', '>', now('UTC')))
            ->where('a.role', 'admin')
            ->select('d.id', 'd.token', 'd.platform', 'd.admin_id')
            ->orderBy('d.id')
            ->get();
    }
}
