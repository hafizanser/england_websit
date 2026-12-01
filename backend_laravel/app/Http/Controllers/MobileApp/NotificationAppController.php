<?php

declare(strict_types=1);

namespace App\Http\Controllers\MobileApp;

use App\Http\Controllers\Controller;
use App\Support\AppApi;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * England Orders staff inbox — list, unread count, mark read, mark all read.
 *
 * The same contract as the ERP's shopkeeper inbox (Api\V1\CustomerNotificationController),
 * so the app code mirrors Masoom's — but on the England backend, for England admins:
 *
 *   GET  /app/notifications            → data: [...], unread + meta (siblings)
 *   POST /app/notifications/{id}/read  → data: { id, type, … }   (404 not_found)
 *   POST /app/notifications/read-all   → data: { marked }
 *
 * Each row: { id, type, title, body, route, read, createdAt }, newest first.
 * `unread` counts every row this admin has not read, not only the ones returned.
 * Behind app.admin (an England admin's app token) like every other /app route. The rows are
 * England events only (StaffNotifications) — this database holds no Masoom or other-company data.
 */
class NotificationAppController extends Controller
{
    public const DEFAULT_PER_PAGE = 20;
    public const MAX_PER_PAGE = 50;

    public function index(Request $request)
    {
        $adminId = $this->adminId($request);
        $page = max(1, (int) $request->query('page', 1));
        $perPage = max(5, min(self::MAX_PER_PAGE, (int) $request->query('per_page', self::DEFAULT_PER_PAGE)));

        $total = (int) DB::table('fmcg_app_notifications')->count();
        $rows = $this->query($adminId)
            ->orderByDesc('n.id')
            ->offset(($page - 1) * $perPage)
            ->limit($perPage)
            ->get();
        $unread = DB::table('fmcg_app_notifications as n')
            ->whereNotExists(fn ($q) => $q->select(DB::raw(1))->from('fmcg_app_notification_reads as r')
                ->whereColumn('r.notification_id', 'n.id')->where('r.admin_id', $adminId))
            ->count();

        $lastPage = max(1, (int) ceil($total / $perPage));
        // data = array of rows (empty → []); unread + meta sit beside data.
        return AppApi::ok(
            'Notifications retrieved.',
            $rows->map(fn ($r) => $this->row($r))->values()->all(),
            200,
            [
                'unread' => $unread,
                'meta' => (object) [
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'last_page' => $lastPage,
                    'has_more' => $page < $lastPage,
                ],
            ]
        );
    }

    public function read(Request $request, int $id)
    {
        $adminId = $this->adminId($request);
        if (!DB::table('fmcg_app_notifications')->where('id', $id)->exists()) {
            AppApi::halt('No such notification.', 404, 'not_found');
        }
        DB::table('fmcg_app_notification_reads')->insertOrIgnore([
            'notification_id' => $id, 'admin_id' => $adminId, 'read_at' => now('UTC')->format('Y-m-d H:i:s'),
        ]);
        $row = $this->query($adminId)->where('n.id', $id)->first();
        // data = the notification object (no nested "notification").
        return AppApi::ok('Marked as read.', $this->row($row));
    }

    public function readAll(Request $request)
    {
        $adminId = $this->adminId($request);
        $now = now('UTC')->format('Y-m-d H:i:s');
        $marked = DB::affectingStatement(
            'INSERT INTO fmcg_app_notification_reads (notification_id, admin_id, read_at)
             SELECT n.id, ?, ? FROM fmcg_app_notifications n
             WHERE NOT EXISTS (SELECT 1 FROM fmcg_app_notification_reads r WHERE r.notification_id = n.id AND r.admin_id = ?)',
            [$adminId, $now, $adminId],
        );
        return AppApi::ok($marked === 1 ? '1 notification marked as read.' : "{$marked} notifications marked as read.", ['marked' => (int) $marked]);
    }

    private function query(int $adminId)
    {
        return DB::table('fmcg_app_notifications as n')
            ->leftJoin('fmcg_app_notification_reads as r', function ($j) use ($adminId) {
                $j->on('r.notification_id', '=', 'n.id')->where('r.admin_id', '=', $adminId);
            })
            ->select('n.id', 'n.type', 'n.title', 'n.body', 'n.route', 'n.created_at', 'r.read_at');
    }

    /** The shape the app draws — no nulls. created_at is stored in UTC. */
    private function row(object $r): array
    {
        return [
            'id' => (int) $r->id,
            'type' => (string) $r->type,
            'title' => (string) ($r->title ?? ''),
            'body' => (string) ($r->body ?? ''),
            'route' => (string) ($r->route ?? ''),
            'read' => $r->read_at !== null,
            'createdAt' => $r->created_at ? \Carbon\CarbonImmutable::parse((string) $r->created_at, 'UTC')->toIso8601String() : '',
        ];
    }

    private function adminId(Request $request): int
    {
        return (int) $request->attributes->get('admin')->id;
    }
}
