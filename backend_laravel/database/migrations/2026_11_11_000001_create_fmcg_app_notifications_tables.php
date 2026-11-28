<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * England Orders staff app — in-app notification inbox.
 *
 * fmcg_app_notifications       one row per real England event (new order, order status change,
 *                              new ERP invoice). `dedupe_key` is unique, so the same event can
 *                              never be written twice (a retried request, a re-run sync).
 * fmcg_app_notification_reads  per-admin read state: the inbox is shared by the England team,
 *                              but "read" is personal to each signed-in admin.
 *
 * Purely additive: no existing table or row is touched. Rolling back drops only these two tables.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fmcg_app_notifications', function (Blueprint $t) {
            $t->id();
            $t->string('type', 40);                 // order_created | order_status | erp_sale_created
            $t->string('title', 191);
            $t->text('body');
            $t->string('route', 191)->default('');  // in-app screen, e.g. /orders/24 or /erp-sales/7
            $t->string('ref_type', 20)->nullable(); // website | erp
            $t->unsignedBigInteger('ref_id')->nullable();
            $t->string('dedupe_key', 191)->unique();
            $t->json('meta')->nullable();
            $t->timestamps();
            $t->index('created_at');
            $t->index(['ref_type', 'ref_id']);
        });

        Schema::create('fmcg_app_notification_reads', function (Blueprint $t) {
            $t->unsignedBigInteger('notification_id');
            $t->unsignedBigInteger('admin_id');
            $t->timestamp('read_at')->useCurrent();
            $t->primary(['notification_id', 'admin_id']);
            $t->index('admin_id');
            $t->foreign('notification_id')->references('id')->on('fmcg_app_notifications')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fmcg_app_notification_reads');
        Schema::dropIfExists('fmcg_app_notifications');
    }
};
