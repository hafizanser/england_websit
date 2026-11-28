<?php

declare(strict_types=1);

namespace App\Repositories;

use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * The explicit link between an England order (fmcg_orders) and the ERP sale it was invoiced as
 * (fmcg_erp_sales), made by a staff member in the England Orders app. See the migration
 * 2026_11_13_000001_create_fmcg_order_erp_links_table for why matching is never automatic.
 *
 * Only this link lets an England order's Builty photos reach an ERP sale (App\Services\ErpBuiltyPush).
 */
class OrderErpLinkRepo
{
    public const TABLE = 'fmcg_order_erp_links';

    /** Outcome codes of link(). */
    public const LINKED = 'linked';
    public const UNCHANGED = 'unchanged';

    public function forOrder(int $orderId): ?array
    {
        $r = DB::table(self::TABLE)->where('order_id', $orderId)->first();
        return $r ? (array) $r : null;
    }

    public function forErpSale(int $erpLocalId): ?array
    {
        $r = DB::table(self::TABLE)->where('erp_local_id', $erpLocalId)->first();
        return $r ? (array) $r : null;
    }

    /**
     * Link an order to one ERP sale. The caller has checked the order exists and its code; here:
     *  - the ERP sale must be in the app's copy and still listed by the ERP;
     *  - $invoiceNo must equal that sale's invoice number (the staff member's confirmation);
     *  - an order already linked to ANOTHER sale, or a sale already linked to ANOTHER order, is refused
     *    (unlink first) — the unique keys make this hold even for two simultaneous requests.
     *
     * @return array{0:string, 1:array} [LINKED|UNCHANGED, link row]
     * @throws \DomainException with code 404 sale_not_found | 409 invoice_mismatch | order_linked | sale_linked
     */
    public function link(int $orderId, int $erpLocalId, string $invoiceNo, ?int $adminId): array
    {
        $sale = DB::table('fmcg_erp_sales')->where('id', $erpLocalId)->whereNull('erp_removed_at')
            ->first(['id', 'erp_sale_id', 'invoice_no']);
        if (!$sale) {
            throw new \DomainException('sale_not_found', 404);
        }
        if (!hash_equals((string) $sale->invoice_no, trim($invoiceNo))) {
            throw new \DomainException('invoice_mismatch', 409);
        }
        $mine = $this->forOrder($orderId);
        if ($mine) {
            if ((int) $mine['erp_local_id'] === $erpLocalId) {
                return [self::UNCHANGED, $mine];
            }
            throw new \DomainException('order_linked', 409);
        }
        $taken = $this->forErpSale($erpLocalId);
        if ($taken) {
            throw new \DomainException('sale_linked', 409);
        }
        $now = CarbonImmutable::now('UTC')->format('Y-m-d H:i:s');
        try {
            DB::table(self::TABLE)->insert([
                'order_id' => $orderId, 'erp_local_id' => $erpLocalId, 'erp_sale_id' => (int) $sale->erp_sale_id,
                'invoice_no' => (string) $sale->invoice_no, 'linked_by' => $adminId, 'linked_at' => $now,
                'created_at' => $now, 'updated_at' => $now,
            ]);
        } catch (QueryException $e) {
            // Lost a race against another link of this order or sale: report what now holds it.
            $mine = $this->forOrder($orderId);
            if ($mine && (int) $mine['erp_local_id'] === $erpLocalId) {
                return [self::UNCHANGED, $mine];
            }
            throw new \DomainException($mine ? 'order_linked' : 'sale_linked', 409);
        }
        return [self::LINKED, $this->forOrder($orderId)];
    }

    /** Remove the link. Photos the ERP already received stay on that ERP sale (removed there by hand if wrong). */
    public function unlink(int $orderId): ?array
    {
        $link = $this->forOrder($orderId);
        if ($link) {
            DB::table(self::TABLE)->where('order_id', $orderId)->delete();
        }
        return $link;
    }

    /**
     * ERP invoices a staff member can pick for an order: still listed by the ERP, not linked to any other
     * order, newest first. $q narrows by invoice number (exact or start) or customer name / phone — this is
     * only to FIND an invoice; linking still needs the staff member to confirm the invoice number.
     */
    public function candidates(int $orderId, string $q = '', int $limit = 20): array
    {
        $query = DB::table('fmcg_erp_sales as e')
            ->leftJoin(self::TABLE . ' as l', 'l.erp_local_id', '=', 'e.id')
            ->whereNull('e.erp_removed_at')
            ->where(fn ($w) => $w->whereNull('l.id')->orWhere('l.order_id', $orderId));
        $q = trim($q);
        if ($q !== '') {
            $digits = preg_replace('/\D+/', '', $q);
            $query->where(function ($w) use ($q, $digits) {
                $w->where('e.invoice_no', $q)->orWhere('e.invoice_no', 'like', $q . '%')
                  ->orWhere('e.customer_name', 'like', '%' . $q . '%');
                if (strlen((string) $digits) >= 4) {
                    $w->orWhere('e.customer_phone', 'like', '%' . $digits . '%');
                }
            });
        }
        return $query->orderByDesc('e.sale_date')->orderByDesc('e.id')->limit(max(1, min(50, $limit)))
            ->get(['e.id', 'e.erp_sale_id', 'e.invoice_no', 'e.customer_name', 'e.customer_phone', 'e.city', 'e.sale_date', 'e.net_total', 'l.order_id'])
            ->map(fn ($r) => [
                'id' => (int) $r->id,
                'invoice_no' => (string) $r->invoice_no,
                'customer_name' => (string) $r->customer_name,
                'customer_phone' => (string) $r->customer_phone,
                'city' => (string) $r->city,
                'sale_date' => substr((string) $r->sale_date, 0, 10),
                'total' => (float) $r->net_total,
                'linked_here' => $r->order_id !== null && (int) $r->order_id === $orderId,
            ])->all();
    }

    /**
     * The link as the app shows it, with each side's ERP state:
     *   none     the order has no photo of that side
     *   sent     the ERP confirmed this exact photo (same sha256)
     *   pending  not in the ERP yet (new / replaced photo, or the ERP was unreachable — retried automatically)
     *   failed   the last attempt failed (sync_error says why; retried automatically)
     *   erp_own  the ERP invoice has its own photo of this side from its own card in the app, which wins
     */
    /** Empty erp_link object (not linked). invoice_no "" means unlinked — no nulls in /app JSON. */
    public function emptyStatus(): array
    {
        return [
            'erp_sale' => 0,
            'invoice_no' => '',
            'customer_name' => '',
            'total' => 0,
            'sale_date' => '',
            'linked_at' => '',
            'erp_unavailable' => false,
            'sync' => ['front' => 'none', 'back' => 'none'],
            'sync_error' => '',
        ];
    }

    public function status(int $orderId): array
    {
        $link = $this->forOrder($orderId);
        if (!$link) {
            return $this->emptyStatus();
        }
        $sale = DB::table('fmcg_erp_sales')->where('id', $link['erp_local_id'])->first(['erp_sale_id', 'erp_removed_at', 'customer_name', 'net_total', 'sale_date']);
        $d = DB::table('fmcg_order_deliveries')->where('order_id', $orderId)->first();
        $own = DB::table('fmcg_erp_sale_deliveries')->where('erp_sale_id', $link['erp_local_id'])->first();
        $sides = [];
        foreach (OrderDeliveryRepo::SIDES as $side => $col) {
            $sha = $d ? (string) ($d->{$col['sha256']} ?? '') : '';
            $hasPath = $d && !empty($d->{$col['path']});
            if (!$hasPath || $sha === '') {
                $sides[$side] = 'none';
            } elseif ($own && !empty($own->{$col['path']})) {
                $sides[$side] = 'erp_own';
            } elseif (($link[$side . '_erp_sha256'] ?? null) === $sha) {
                $sides[$side] = 'sent';
            } else {
                $sides[$side] = $link['sync_error'] ? 'failed' : 'pending';
            }
        }
        $stale = !$sale || $sale->erp_removed_at || (int) $sale->erp_sale_id !== (int) $link['erp_sale_id'];
        return [
            'erp_sale' => (int) $link['erp_local_id'],
            'invoice_no' => (string) $link['invoice_no'],
            'customer_name' => $sale ? (string) $sale->customer_name : '',
            'total' => $sale ? (float) $sale->net_total : 0.0,
            'sale_date' => $sale ? substr((string) $sale->sale_date, 0, 10) : '',
            'linked_at' => $link['linked_at'] ? CarbonImmutable::parse($link['linked_at'], 'UTC')->toIso8601String() : '',
            'erp_unavailable' => $stale,
            'sync' => $sides,
            'sync_error' => (string) ($link['sync_error'] ?? ''),
        ];
    }
}
