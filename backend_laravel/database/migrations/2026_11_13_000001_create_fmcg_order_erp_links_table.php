<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Explicit link: one England order (fmcg_orders, e.g. ENG-1024) ↔ the ERP sale it was invoiced as
 * (fmcg_erp_sales, e.g. Invoice 29), so the order's Builty photos also reach that sale in the ERP.
 *
 * Why a link at all: a website/admin order and an ERP sale are separate records with nothing in either
 * system that ties them (the ERP sale carries no England order number). Matching them on customer, phone,
 * date, total or invoice number would sooner or later attach photos to the wrong invoice, so the link is
 * made by a staff member in the England Orders app, who picks the ERP invoice and confirms its number.
 *
 *  - order_id      fmcg_orders.id                 — UNIQUE: an order is linked to at most one ERP sale
 *  - erp_local_id  fmcg_erp_sales.id              — UNIQUE: an ERP sale takes photos from at most one order
 *  - erp_sale_id   the ERP's own sales.id (from its feed) at the time of linking; the photo sender only
 *                  sends while fmcg_erp_sales still holds this same id for erp_local_id
 *  - invoice_no    the ERP invoice number the staff member confirmed (shown in the app, kept for audit)
 *  - front_erp_sha256 / back_erp_sha256: sha256 of the photo the ERP has confirmed for that side via this
 *                  link — a side is sent only while the order's photo differs (no duplicates on retry)
 *  - sync_attempted_at / sync_error: last attempt and its failure, for support and retry pacing
 *
 * Additive only: one new table. No existing table, column or row is changed. down() drops just it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fmcg_order_erp_links', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('order_id')->unique();
            $table->unsignedBigInteger('erp_local_id')->unique();
            $table->unsignedBigInteger('erp_sale_id');
            $table->string('invoice_no', 60);
            $table->unsignedBigInteger('linked_by')->nullable();
            $table->timestamp('linked_at')->nullable();
            $table->string('front_erp_sha256', 64)->nullable();
            $table->string('back_erp_sha256', 64)->nullable();
            $table->timestamp('sync_attempted_at')->nullable();
            $table->string('sync_error', 500)->nullable();
            $table->timestamps();
            $table->index('erp_sale_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fmcg_order_erp_links');
    }
};
