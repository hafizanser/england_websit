<?php

declare(strict_types=1);

namespace App\Http\Controllers\MobileApp;

use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Repositories\ErpSaleRepo;
use App\Repositories\OrderDeliveryRepo;
use App\Repositories\OrderErpLinkRepo;
use App\Services\ErpSalesSync;
use App\Support\AppApi;
use App\Support\SlipStorage;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;
use RuntimeException;

/**
 * API for the England Orders staff app (internal team only; admin accounts).
 *
 * Two sources, one list:
 *  - website orders: the real storefront/admin orders (fmcg_orders, fmcg_customers,
 *    fmcg_order_items), routes /app/orders/{id}*;
 *  - ERP sales: the read-only copy of posted Accountrix ERP sales (fmcg_erp_sales, kept by
 *    App\Services\ErpSalesSync), routes /app/erp-sales/{id}*.
 * Writes ONLY fmcg_order_deliveries / fmcg_erp_sale_deliveries (delivery date, Pandi Name,
 * Adda Name, Builty front/back images). Order status, quantities, prices, totals and stock
 * are never changed here, and the ERP is never written. Line prices are never returned;
 * each record carries its grand total.
 *
 * Every response uses the {error, message, code, data} envelope (App\Support\AppApi).
 */
class OrderAppController extends Controller
{
    private const TOKEN_NAME = 'england-orders-app';
    private const SIDES = ['front', 'back'];

    // ---- auth ---------------------------------------------------------------

    /** Sign in with an admin account. Replaces only this app's earlier tokens, so the website admin stays signed in. */
    public function login(Request $request)
    {
        $username = trim((string) $request->input('username', ''));
        $password = (string) $request->input('password', '');
        $fields = [];
        if ($username === '') {
            $fields['username'] = 'Enter your username.';
        }
        if ($password === '') {
            $fields['password'] = 'Enter your password.';
        }
        if ($fields) {
            AppApi::invalid($fields, 'Enter your username and password.');
        }
        $admin = Admin::where('username', $username)->first();
        if (!$admin || !password_verify($password, (string) $admin->password) || $admin->role !== 'admin') {
            AppApi::halt('Wrong username or password.', 401, 'invalid_credentials');
        }
        $admin->tokens()->where('name', self::TOKEN_NAME)->delete();
        $token = $admin->createToken(self::TOKEN_NAME)->plainTextToken;
        // data = { token, id, username, role } — no nested "user".
        return AppApi::ok('Signed in.', ['token' => $token] + $this->userData($admin));
    }

    public function logout(Request $request)
    {
        $bearer = $request->bearerToken();
        if ($bearer && ($token = PersonalAccessToken::findToken($bearer)) && $token->name === self::TOKEN_NAME) {
            // Phones registered for push under this sign-in stop receiving it (see DeviceAppController).
            try {
                \Illuminate\Support\Facades\DB::table('fmcg_app_devices')->where('access_token_id', $token->id)->delete();
            } catch (\Throwable) {
                // Push table not migrated yet: sign-out must still work.
            }
            $token->delete();
        }
        return AppApi::ok('Signed out.', ['logged_out' => true]);
    }

    public function me(Request $request)
    {
        // data = { id, username, role } — no nested "user".
        return AppApi::ok('Signed-in user.', $this->userData($this->admin($request)));
    }

    private function userData(Admin $a): array
    {
        return ['id' => (int) $a->id, 'username' => $a->username, 'role' => $a->role];
    }

    // ---- orders -------------------------------------------------------------

    public function index(Request $request)
    {
        // New ERP sales show up without anyone adding them: a list request refreshes the
        // copy when it is older than fmcg.erp_sales.sync_seconds (never fails the request).
        $sync = new ErpSalesSync();
        $sync->maybeRun();

        $result = (new OrderDeliveryRepo())->paginate(
            (string) $request->query('tab', 'today'),
            [
                'q' => (string) $request->query('q', ''),
                'status' => (string) $request->query('status', ''),
                'origin' => (string) $request->query('origin', ''),
                'builty' => (string) $request->query('builty', (string) $request->query('slip', '')),
                'payment' => (string) $request->query('payment', ''),
                'city' => (string) $request->query('city', ''),
                'from' => (string) $request->query('from', ''),
                'to' => (string) $request->query('to', ''),
            ],
            (int) $request->query('page', 1),
            (int) $request->query('per_page', 20)
        );
        // Invoice payment status on each ERP card (20 Nov 2026): the ERP's status of THAT invoice, or empty
        // payment object when not reported yet. Website cards get the same empty shape (no nulls).
        $erpIds = [];
        foreach ($result['orders'] as $o) {
            if (($o['origin'] ?? '') === 'erp') {
                $erpIds[] = (int) $o['id'];
            }
        }
        $payments = $erpIds ? (new ErpSaleRepo())->paymentsFor($erpIds) : [];
        foreach ($result['orders'] as $i => $o) {
            if (($o['origin'] ?? '') === 'erp') {
                $result['orders'][$i]['payment'] = $payments[(int) $o['id']] ?? ErpSaleRepo::emptyPayment();
            } else {
                $result['orders'][$i]['payment'] = ErpSaleRepo::emptyPayment();
            }
        }
        $orders = array_values($result['orders'] ?? []);
        return AppApi::ok('Orders retrieved.', $orders, 200, [
            'meta' => (object) ($result['meta'] ?? []),
            'counts' => (object) ($result['counts'] ?? []),
            'sources' => (object) [
                'website' => ['enabled' => true],
                'erp' => $sync->status(),
            ],
        ]);
    }

    public function show(int $id)
    {
        return $this->showRecord('website', $id);
    }

    public function erpShow(int $id)
    {
        return $this->showRecord('erp', $id);
    }

    private function showRecord(string $kind, int $id)
    {
        $order = $this->repo($kind)->detail($id);
        if (!$order) {
            AppApi::halt($kind === 'erp' ? 'ERP sale not found.' : 'Order not found.', 404, 'order_not_found');
        }
        // data is the order object itself (no nested "order" wrapper).
        return AppApi::ok($kind === 'erp' ? 'ERP sale retrieved.' : 'Order retrieved.', $order);
    }

    /** Refresh the ERP sales copy now (pull-to-refresh). Reports the ERP as unreachable instead of failing silently. */
    public function erpSync()
    {
        $sync = new ErpSalesSync();
        if (!$sync->enabled()) {
            AppApi::halt('ERP sales are not connected on this server.', 503, 'erp_not_configured');
        }
        try {
            $summary = $sync->run();
        } catch (\Throwable $e) {
            report($e);
            AppApi::halt('Could not reach the ERP. The last copied sales are still shown.', 502, 'erp_unreachable', ['erp' => $sync->status()]);
        }
        return AppApi::ok('ERP sales refreshed.', ['summary' => $summary, 'erp' => $sync->status()]);
    }

    /** Set the delivery date, Pandi Name and/or Adda Name (only the fields sent). */
    public function updateDelivery(Request $request, int $id)
    {
        return $this->saveDelivery($request, 'website', $id);
    }

    public function erpUpdateDelivery(Request $request, int $id)
    {
        return $this->saveDelivery($request, 'erp', $id);
    }

    private function saveDelivery(Request $request, string $kind, int $id)
    {
        $repo = $this->repo($kind);
        $row = $this->recordOr404($kind, $id);
        $this->guardCode($request, $row);
        $values = [];
        $fields = [];
        if ($request->has('delivery_date')) {
            $v = trim((string) $request->input('delivery_date', ''));
            if ($v === '') {
                $values['delivery_date'] = null;
            } elseif (preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) && CarbonImmutable::createFromFormat('!Y-m-d', $v)?->format('Y-m-d') === $v) {
                $values['delivery_date'] = $v;
            } else {
                $fields['delivery_date'] = 'Choose a valid date.';
            }
        }
        foreach (['pandi_name', 'adda_name'] as $f) {
            if ($request->has($f)) {
                $v = trim(preg_replace('/\s+/u', ' ', (string) $request->input($f, '')) ?? '');
                if (mb_strlen($v) > 120) {
                    $fields[$f] = 'Maximum 120 characters.';
                }
                $values[$f] = $v === '' ? null : $v;
            }
        }
        if ($fields) {
            AppApi::invalid($fields);
        }
        if ($values) {
            $values['updated_by'] = (int) $this->admin($request)->id;
            $repo->upsert($id, $values);
        }
        return AppApi::ok('Delivery details saved.', $repo->detail($id) ?? ['id' => $id]);
    }

    // ---- Builty images ----------------------------------------------------------

    /** Both Builty images of one order, with fresh signed URLs (the viewer screen). */
    public function builty(int $id)
    {
        return $this->builtyOf('website', $id);
    }

    public function erpBuilty(int $id)
    {
        return $this->builtyOf('erp', $id);
    }

    private function builtyOf(string $kind, int $id)
    {
        $repo = $this->repo($kind);
        $row = $this->recordOr404($kind, $id);
        return AppApi::ok('Builty images retrieved.', [
            'origin' => $kind,
            'order_id' => $id,
            'order_code' => (string) $row['code'],
        ] + $repo->builtyInfo($id, $repo->deliveryRow($id)));
    }

    /**
     * Attach (or replace) the front or back Builty image of exactly this order.
     *
     * The request must carry the order's code too; a mismatch is refused, so an image
     * can never land on another order. The new file is written under a fresh name and becomes
     * the side's current image; the previous photo of that side is kept (file and a row in
     * fmcg_builty_photos — Builty history, never deleted). A failed save removes only the new file. The
     * response is sent only after both are saved; that is what the app's tick waits for.
     */
    public function uploadBuilty(Request $request, int $id, string $side)
    {
        return $this->storeBuilty($request, 'website', $id, $side);
    }

    public function erpUploadBuilty(Request $request, int $id, string $side)
    {
        return $this->storeBuilty($request, 'erp', $id, $side);
    }

    /** Clear the current Builty image of one side (history rows / files are kept). */
    public function deleteBuilty(Request $request, int $id, string $side)
    {
        return $this->clearBuilty($request, 'website', $id, $side);
    }

    public function erpDeleteBuilty(Request $request, int $id, string $side)
    {
        return $this->clearBuilty($request, 'erp', $id, $side);
    }

    private function clearBuilty(Request $request, string $kind, int $id, string $side)
    {
        if (!in_array($side, self::SIDES, true)) {
            AppApi::halt('Unknown Builty side. Use front or back.', 404, 'not_found');
        }
        $repo = $this->repo($kind);
        $row = $this->recordOr404($kind, $id);
        $this->guardCode($request, $row, true);
        $col = OrderDeliveryRepo::SIDES[$side];
        $values = [];
        foreach (['path', 'mime', 'size', 'width', 'height', 'sha256', 'uploaded_at', 'uploaded_by'] as $k) {
            $values[$col[$k]] = null;
        }
        // ERP confirmation of this side no longer applies once the current photo is cleared.
        if ($kind === 'erp') {
            $values[$side === 'front' ? 'slip_erp_sha256' : 'builty_back_erp_sha256'] = null;
        } else {
            $link = DB::table('fmcg_order_erp_links')->where('order_id', $id)->first();
            if ($link) {
                DB::table('fmcg_order_erp_links')->where('order_id', $id)->update([
                    ($side === 'front' ? 'front_erp_sha256' : 'back_erp_sha256') => null,
                    'updated_at' => gmdate('Y-m-d H:i:s'),
                ]);
            }
        }
        $repo->upsert($id, $values);
        return AppApi::ok(
            'Builty ' . $side . ' image removed.',
            [
                'origin' => $kind,
                'order_id' => $id,
                'order_code' => (string) $row['code'],
                'side' => $side,
            ] + $repo->builtyInfo($id, $repo->deliveryRow($id))
        );
    }

    private function storeBuilty(Request $request, string $kind, int $id, string $side)
    {
        if (!in_array($side, self::SIDES, true)) {
            AppApi::halt('Unknown Builty side. Use front or back.', 404, 'not_found');
        }
        $repo = $this->repo($kind);
        $row = $this->recordOr404($kind, $id);
        $this->guardCode($request, $row, true);

        // `slip` is accepted for the legacy POST /orders/{id}/slip alias.
        $file = $request->file('image') ?? $request->file('slip');
        if (!$file) {
            AppApi::invalid(['image' => 'Choose a photo.'], 'Choose a photo of the Builty ' . $side . '.');
        }
        try {
            $meta = SlipStorage::store($file, $id, (string) $row['code'], $side, $kind === 'erp' ? 'erp-' . $id : null);
        } catch (RuntimeException $e) {
            $reason = SlipStorage::REASONS[$e->getCode()] ?? 'image_invalid';
            if ($reason === 'storage_failed') {
                report($e);
                AppApi::halt('Could not save the photo on the server. Please try again.', 500, $reason);
            }
            AppApi::halt($e->getMessage(), 422, $reason, ['fields' => ['image' => $e->getMessage()]]);
        }

        $col = OrderDeliveryRepo::SIDES[$side];
        $prev = $repo->deliveryRow($id);
        // No duplicate check (18 Nov 2026): the same image may be uploaded more than once — for both sides, or
        // again on the same side. Integrity is still checked (SlipStorage::inspect: real image, type, size,
        // dimensions); every upload is stored under its own new file name and kept in the Builty history.
        try {
            $values = [];
            foreach (['path', 'mime', 'size', 'width', 'height', 'sha256'] as $k) {
                $values[$col[$k]] = $meta[$k];
            }
            $values[$col['uploaded_at']] = gmdate('Y-m-d H:i:s');
            $values[$col['uploaded_by']] = (int) $this->admin($request)->id;
            DB::transaction(function () use ($repo, $id, $values, $kind, $side, $col, $prev) {
                $repo->upsert($id, $values);
                // Builty history: the earlier photo of this side (if any) and the new one are both kept.
                // Nothing is deleted any more when a photo is replaced (approved 13 Nov 2026).
                foreach ([(array) $prev, $values] as $p) {
                    if (!empty($p[$col['path']]) && !empty($p[$col['sha256']])) {
                        $this->rememberBuilty($kind, $id, $side, $col, $p);
                    }
                }
            });
        } catch (\Throwable $e) {
            SlipStorage::delete($meta['path']); // keep the previous image; nothing half-saved
            report($e);
            AppApi::halt('Could not save the photo. Please try again.', 500, 'server_error');
        }

        // An ERP sale's photo is also linked to that sale's Attachments in the ERP — after the app has its answer,
        // so a slow or unreachable ERP never delays or fails the upload (retried by ErpBuiltyPush::pending()).
        // An England order's photo goes to the ERP only when staff have linked the order to its ERP invoice.
        if ($kind === 'erp' || (new OrderErpLinkRepo())->forOrder($id)) {
            app()->terminating(function () use ($kind, $id) {
                try {
                    $push = app(\App\Services\ErpBuiltyPush::class);
                    $kind === 'erp' ? $push->push($id) : $push->pushLinked($id);
                } catch (\Throwable $e) {
                    report($e);
                }
            });
        }

        return AppApi::ok(
            'Builty ' . $side . ' image saved.',
            [
                'origin' => $kind,
                'order_id' => $id,
                'order_code' => (string) $row['code'],
                'side' => $side,
            ] + $repo->builtyInfo($id, $repo->deliveryRow($id)),
            201
        );
    }

    /**
     * The image itself, through a temporary signed URL (route middleware `signed`).
     * The signature binds order id + side + image version, so a URL opens exactly one
     * order's one image and stops working when it expires or the image is replaced.
     */
    public function builtyImage(Request $request, int $id, string $side)
    {
        return $this->streamBuilty($request, 'website', $id, $side);
    }

    public function erpBuiltyImage(Request $request, int $id, string $side)
    {
        return $this->streamBuilty($request, 'erp', $id, $side);
    }

    private function streamBuilty(Request $request, string $kind, int $id, string $side)
    {
        if (!in_array($side, self::SIDES, true)) {
            AppApi::halt('Unknown Builty side.', 404, 'not_found');
        }
        $d = $this->repo($kind)->deliveryRow($id) ?? [];
        $col = OrderDeliveryRepo::SIDES[$side];
        $abs = !empty($d[$col['path']]) ? SlipStorage::absolute((string) $d[$col['path']]) : null;
        if (!$abs || !is_file($abs)) {
            AppApi::halt('No Builty ' . $side . ' image for this order.', 404, 'image_not_found');
        }
        $version = (string) $request->query('v', '');
        if ($version !== '' && !hash_equals(substr((string) $d[$col['sha256']], 0, 12), $version)) {
            AppApi::halt('This image has been replaced. Open the order again.', 410, 'image_replaced');
        }
        $code = $kind === 'erp'
            ? DB::table('fmcg_erp_sales')->where('id', $id)->value('invoice_no')
            : DB::table('fmcg_orders')->where('id', $id)->value('code');
        $name = preg_replace('/[^A-Za-z0-9-]/', '', (string) $code) . '-builty-' . $side . '.' . (SlipStorage::MIMES[$d[$col['mime']]] ?? 'jpg');
        return response()->file($abs, [
            'Content-Type' => $d[$col['mime']] ?: 'image/jpeg',
            'Content-Disposition' => 'inline; filename="' . $name . '"',
            'Cache-Control' => 'private, max-age=600',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    /** Legacy alias: POST /orders/{id}/slip (field `slip`) uploads the FRONT image. */
    public function uploadSlip(Request $request, int $id)
    {
        return $this->uploadBuilty($request, $id, 'front');
    }

    /** Legacy alias: GET /orders/{id}/slip streams the FRONT image to a signed-in admin. */
    public function slip(Request $request, int $id)
    {
        $request->query->remove('v');
        return $this->builtyImage($request, $id, 'front');
    }

    // ---- helpers ------------------------------------------------------------------

    /**
     * GET /app/orders/{id}/erp-link?q=…  The order's ERP invoice link (or null) and ERP invoices to pick from.
     * Only website / admin orders have one: an ERP sale's photos already go to its own invoice.
     */
    public function erpLink(Request $request, int $id)
    {
        $row = $this->recordOr404('website', $id);
        $links = new OrderErpLinkRepo();
        return AppApi::ok('ERP invoice link retrieved.', [
            'order_id' => $id,
            'order_code' => (string) $row['code'],
            'erp_link' => $links->status($id),
            'candidates' => $links->candidates($id, (string) $request->query('q', ''), 20),
        ]);
    }

    /**
     * POST /app/orders/{id}/erp-link  { order_code, erp_sale (fmcg_erp_sales.id), invoice_no }
     * Link the order to one ERP invoice. order_code must be this order's code and invoice_no that sale's
     * invoice number (both typed/confirmed in the app), so a wrong tap cannot link the wrong records.
     * Then the order's existing photos are sent to that ERP sale (after the response; retried if needed).
     */
    public function linkErp(Request $request, int $id)
    {
        $row = $this->recordOr404('website', $id);
        $this->guardCode($request, $row, true);
        $saleId = (int) $request->input('erp_sale', 0);
        $invoice = trim((string) $request->input('invoice_no', ''));
        if ($saleId <= 0 || $invoice === '') {
            AppApi::invalid(['erp_sale' => 'Choose the ERP invoice.', 'invoice_no' => 'Confirm the invoice number.'], 'Choose the ERP invoice and confirm its number.');
        }
        try {
            [$outcome] = (new OrderErpLinkRepo())->link($id, $saleId, $invoice, (int) $this->admin($request)->id);
        } catch (\DomainException $e) {
            $msg = [
                'sale_not_found' => 'That ERP invoice is not in the app (or was removed in the ERP). Pull to refresh and try again.',
                'invoice_mismatch' => 'The invoice number does not match the chosen ERP invoice. Nothing was linked.',
                'order_linked' => 'This order is already linked to another ERP invoice. Unlink it first.',
                'sale_linked' => 'That ERP invoice is already linked to another order. Nothing was linked.',
            ][$e->getMessage()] ?? 'Could not link.';
            AppApi::halt($msg, $e->getCode() ?: 409, $e->getMessage());
        }
        app()->terminating(function () use ($id) {
            try {
                app(\App\Services\ErpBuiltyPush::class)->pushLinked($id);
            } catch (\Throwable $e) {
                report($e);
            }
        });
        return AppApi::ok(
            $outcome === OrderErpLinkRepo::LINKED ? 'Order linked to the ERP invoice.' : 'Order was already linked to this ERP invoice.',
            ['order_id' => $id, 'order_code' => (string) $row['code'], 'erp_link' => (new OrderErpLinkRepo())->status($id)],
            $outcome === OrderErpLinkRepo::LINKED ? 201 : 200
        );
    }

    /**
     * DELETE /app/orders/{id}/erp-link  { order_code }  Remove the link. Nothing is deleted in the ERP:
     * photos it already received stay on that invoice (sent_to_erp lists the sides), to be removed there if wrong.
     */
    public function unlinkErp(Request $request, int $id)
    {
        $row = $this->recordOr404('website', $id);
        $this->guardCode($request, $row, true);
        $links = new OrderErpLinkRepo();
        $before = $links->status($id);
        $wasLinked = ($before['invoice_no'] ?? '') !== '';
        $links->unlink($id);
        $sent = $wasLinked ? array_keys(array_filter($before['sync'], fn ($v) => $v === 'sent')) : [];
        return AppApi::ok($wasLinked ? 'Order unlinked from ERP invoice ' . $before['invoice_no'] . '.' : 'Order was not linked.', [
            'order_id' => $id, 'order_code' => (string) $row['code'], 'erp_link' => $links->emptyStatus(),
            'unlinked_invoice_no' => $wasLinked ? (string) $before['invoice_no'] : '', 'sent_to_erp' => $sent,
        ]);
    }

    /** One photo in the England Builty history (fmcg_builty_photos); a photo already there is left as it is. */
    private function rememberBuilty(string $kind, int $id, string $side, array $col, array $p): void
    {
        $now = gmdate('Y-m-d H:i:s');
        DB::table('fmcg_builty_photos')->insertOrIgnore([
            'kind' => $kind, 'record_id' => $id, 'side' => $side, 'path' => (string) $p[$col['path']],
            'mime' => $p[$col['mime']] ?? null, 'size' => $p[$col['size']] ?? null, 'width' => $p[$col['width']] ?? null,
            'height' => $p[$col['height']] ?? null, 'sha256' => (string) $p[$col['sha256']],
            'uploaded_at' => $p[$col['uploaded_at']] ?? null, 'uploaded_by' => $p[$col['uploaded_by']] ?? null,
            'created_at' => $now, 'updated_at' => $now,
        ]);
    }

    /**
     * Builty → ERP status of one record for the app: the link (website orders), and per side the photos kept
     * in England (total), whether the current one is confirmed by the ERP, and the last error. No prices.
     */
    private function erpSyncState(string $kind, int $id): array
    {
        $push = app(\App\Services\ErpBuiltyPush::class);
        if ($kind === 'erp') {
            $d = (array) (DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $id)->first() ?? []);
            $confirmed = ['front' => $d['slip_erp_sha256'] ?? null, 'back' => $d['builty_back_erp_sha256'] ?? null];
            $error = $d['erp_link_error'] ?? null;
            $linked = true;
            $invoice = (string) DB::table('fmcg_erp_sales')->where('id', $id)->value('invoice_no');
        } else {
            $d = (array) (DB::table('fmcg_order_deliveries')->where('order_id', $id)->first() ?? []);
            $link = DB::table('fmcg_order_erp_links')->where('order_id', $id)->first();
            $confirmed = ['front' => $link->front_erp_sha256 ?? null, 'back' => $link->back_erp_sha256 ?? null];
            $error = $link->sync_error ?? null;
            $linked = (bool) $link;
            $invoice = $link ? (string) $link->invoice_no : '';
        }
        $sides = [];
        foreach (OrderDeliveryRepo::SIDES as $side => $col) {
            $sha = (string) ($d[$col['sha256']] ?? '');
            $total = DB::table('fmcg_builty_photos')->where('kind', $kind)->where('record_id', $id)->where('side', $side)->count();
            $total = max($total, $sha !== '' ? 1 : 0);
            $state = $sha === '' ? 'none' : (!$linked ? 'not_linked' : (($confirmed[$side] ?? null) === $sha ? 'sent' : ($error ? 'failed' : 'pending')));
            $sides[$side] = ['state' => $state, 'current_sent' => $state === 'sent', 'photos_kept' => (int) $total];
        }
        $states = array_column($sides, 'state');
        return [
            'origin' => $kind, 'linked' => $linked, 'invoice_no' => (string) $invoice, 'enabled' => $push->enabled(),
            'state' => !$linked ? 'not_linked' : (in_array('failed', $states, true) ? 'error' : (in_array('pending', $states, true) ? 'syncing' : 'synced')),
            'sides' => $sides,
            'last_error' => $error && $error !== 'sending (not confirmed yet)' ? (string) $error : '',
        ];
    }

    /** GET /app/orders/{id}/erp-sync and /app/erp-sales/{id}/erp-sync: Builty → ERP status. */
    public function erpSyncStatus(int $id)
    {
        $this->recordOr404('website', $id);
        return AppApi::ok('ERP sync status.', $this->erpSyncState('website', $id));
    }

    public function erpSaleSyncStatus(int $id)
    {
        $this->recordOr404('erp', $id);
        return AppApi::ok('ERP sync status.', $this->erpSyncState('erp', $id));
    }

    /**
     * POST …/erp-sync/retry { order_code }: send this record's current Builty photos to its ERP sale now.
     * Safe to repeat: a photo the ERP already confirmed (same sha256) is not sent again, and the ERP itself
     * keeps one document per sale + side + sha256. A website order must be linked first.
     */
    public function erpSyncRetry(Request $request, int $id)
    {
        return $this->retrySync($request, 'website', $id);
    }

    public function erpSaleSyncRetry(Request $request, int $id)
    {
        return $this->retrySync($request, 'erp', $id);
    }

    private function retrySync(Request $request, string $kind, int $id)
    {
        $row = $this->recordOr404($kind, $id);
        $this->guardCode($request, $row, true);
        $push = app(\App\Services\ErpBuiltyPush::class);
        if ($kind === 'website' && !(new OrderErpLinkRepo())->forOrder($id)) {
            AppApi::halt('This order is not linked to an ERP invoice yet.', 409, 'not_linked');
        }
        if (!$push->enabled()) {
            AppApi::halt('Sending to the ERP is not set up on the server.', 503, 'erp_not_configured');
        }
        $result = $kind === 'erp' ? $push->push($id) : $push->pushLinked($id);
        return AppApi::ok('Retry finished.', $this->erpSyncState($kind, $id) + ['result' => $result]);
    }

    private function repo(string $kind): OrderDeliveryRepo|ErpSaleRepo
    {
        return $kind === 'erp' ? new ErpSaleRepo() : new OrderDeliveryRepo();
    }

    /** The website order or ERP sale being written to; 404 when it does not exist (or the ERP no longer lists it). */
    private function recordOr404(string $kind, int $id): array
    {
        $row = $kind === 'erp' ? (new ErpSaleRepo())->saleRow($id) : (new OrderDeliveryRepo())->orderRow($id);
        if (!$row) {
            AppApi::halt($kind === 'erp' ? 'ERP sale not found.' : 'Order not found.', 404, 'order_not_found');
        }
        return $row;
    }

    /**
     * The order code the app shows must match the order id it is writing to.
     * Website: ENG-… code. ERP sales: the invoice number (`code` / `invoice_no`, e.g. "96").
     * Mismatch reason is always `order_mismatch` (not invoice_mismatch — that is only for ERP-link APIs).
     */
    private function guardCode(Request $request, array $row, bool $required = false): void
    {
        $code = trim((string) $request->input('order_code', ''));
        if ($code === '' && !$required) {
            return;
        }
        if ($code === '' || !hash_equals((string) $row['code'], $code)) {
            AppApi::halt('This does not belong to order ' . $row['code'] . '. Nothing was saved.', 409, 'order_mismatch');
        }
    }
}
