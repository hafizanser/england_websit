<?php

declare(strict_types=1);

namespace App\Services;

use App\Services\Push\StaffPush;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Writes rows into the England Orders staff inbox (fmcg_app_notifications), read by the app
 * through GET /app/notifications (MobileApp\NotificationAppController).
 *
 * Same idea and row shape as the ERP's shopkeeper inbox (CustomerNotificationService), but for
 * England staff and England events only:
 *   - order_created     a website or dashboard order was placed       (OrderService::checkout)
 *   - order_status      an admin moved an order to another status      (Admin\OrderController::updateStatus)
 *   - erp_sale_created  a new England invoice arrived from the ERP     (ErpSalesSync::upsert, not on first backfill)
 *
 * Every row has a unique dedupe_key, so one event is written once however often the code runs.
 * Best-effort: a failure here is logged and swallowed — it can never block or roll back the
 * order, the status change or the sync that triggered it. A NEW row is then pushed to the team's
 * phones (StaffPush, Firebase Cloud Messaging) — a duplicate event writes nothing and pushes nothing.
 */
class StaffNotifications
{
    public const TYPE_ORDER_CREATED = 'order_created';
    public const TYPE_ORDER_STATUS = 'order_status';
    public const TYPE_ERP_SALE = 'erp_sale_created';

    /** Same Urdu words the app shows (mobile-app/src/config.js STATUS_LABEL). */
    public const STATUS_UR = [
        'pending' => 'نیا آرڈر',
        'confirmed' => 'کنفرم',
        'packed' => 'پیک ہو گیا',
        'shipped' => 'روانہ ہو گیا',
        'delivered' => 'ڈیلیور ہو گیا',
        'cancelled' => 'منسوخ',
    ];

    private const SOURCE_UR = ['website' => 'انگلینڈ ویب سائٹ', 'admin' => 'ڈیش بورڈ'];

    /** A new website / dashboard order. $order is ShopOrderRepo::detail(). */
    public function orderCreated(?array $order): void
    {
        if (!$order || empty($order['id'])) {
            return;
        }
        $id = (int) $order['id'];
        $code = (string) ($order['code'] ?? '');
        $name = trim((string) ($order['customer']['name'] ?? ''));
        $city = trim((string) ($order['customer']['city'] ?? ''));
        $count = is_array($order['items'] ?? null) ? count($order['items']) : 0;
        $source = self::SOURCE_UR[(string) ($order['source'] ?? '')] ?? null;

        $parts = array_filter([
            $name !== '' ? $name . ($city !== '' ? " ({$city})" : '') : null,
            $count > 0 ? "{$count} چیزیں" : null,
            $source,
        ]);
        $this->write(
            "order.created:{$id}",
            self::TYPE_ORDER_CREATED,
            'نیا آرڈر' . ($code !== '' ? " — {$code}" : ''),
            $parts ? implode(' · ', $parts) : 'ایک نیا آرڈر آیا ہے۔',
            "/orders/{$id}",
            'website',
            $id,
            ['code' => $code, 'source' => $order['source'] ?? null],
        );
    }

    /**
     * An admin changed an order's status. $historyId (the fmcg_order_status_history row this
     * change wrote) makes the event unique, so the same move twice is two events, a retry is one.
     */
    public function orderStatusChanged(int $orderId, string $code, string $from, string $to, int $historyId): void
    {
        if ($from === $to || $orderId <= 0) {
            return;
        }
        $fromUr = self::STATUS_UR[$from] ?? $from;
        $toUr = self::STATUS_UR[$to] ?? $to;
        $this->write(
            "order.status:{$orderId}:{$historyId}",
            self::TYPE_ORDER_STATUS,
            'آرڈر' . ($code !== '' ? " {$code}" : '') . " — {$toUr}",
            "حالت بدلی: {$fromUr} ← {$toUr}",
            "/orders/{$orderId}",
            'website',
            $orderId,
            ['code' => $code, 'from' => $from, 'to' => $to],
        );
    }

    /** A new England invoice copied from the ERP (fmcg_erp_sales row $localId). */
    public function erpSaleCreated(int $localId, int $erpSaleId, string $invoice, ?string $customer, ?string $city, string $saleDate): void
    {
        if ($localId <= 0 || $erpSaleId <= 0) {
            return;
        }
        $who = trim((string) $customer);
        $where = trim((string) $city);
        $parts = array_filter([
            $who !== '' ? $who . ($where !== '' ? " ({$where})" : '') : null,
            "انوائس کی تاریخ {$saleDate}",
        ]);
        $this->write(
            "erp.sale:{$erpSaleId}",
            self::TYPE_ERP_SALE,
            "نئی ERP سیل — انوائس {$invoice}",
            implode(' · ', $parts),
            "/erp-sales/{$localId}",
            'erp',
            $localId,
            ['erp_sale_id' => $erpSaleId, 'invoice_no' => $invoice],
        );
    }

    /**
     * Push a NEW row to the team's phones (StaffPush). In a web request it runs after the response
     * is sent, so Firebase can never slow down or fail the order / status change / sync; on the
     * command line (scheduled ERP sync) it runs straight away. StaffPush never throws.
     */
    private function push(int $id): void
    {
        if ($id <= 0) {
            return;
        }
        $run = static fn () => app(StaffPush::class)->forNotification($id);
        if (app()->runningInConsole()) {
            $run();
        } else {
            dispatch($run)->afterResponse();
        }
    }

    private function write(string $key, string $type, string $title, string $body, string $route, ?string $refType, ?int $refId, array $meta): void
    {
        try {
            $now = now('UTC')->format('Y-m-d H:i:s');
            // insertOrIgnore + the unique dedupe_key: a second write of the same event is a no-op.
            $written = DB::table('fmcg_app_notifications')->insertOrIgnore([
                'type' => $type,
                'title' => mb_substr($title, 0, 191),
                'body' => $body,
                'route' => mb_substr($route, 0, 191),
                'ref_type' => $refType,
                'ref_id' => $refId,
                'dedupe_key' => mb_substr($key, 0, 191),
                'meta' => json_encode($meta, JSON_UNESCAPED_UNICODE),
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            if ($written === 1) {
                $this->push((int) DB::table('fmcg_app_notifications')->where('dedupe_key', mb_substr($key, 0, 191))->value('id'));
            }
        } catch (\Throwable $e) {
            Log::warning('Staff notification not written (' . $key . '): ' . $e->getMessage());
        }
    }
}
