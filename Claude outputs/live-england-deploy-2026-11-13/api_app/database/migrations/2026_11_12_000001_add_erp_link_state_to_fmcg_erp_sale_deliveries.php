<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Builty photos of ERP sales → the ERP sale's Attachments (App\Services\ErpBuiltyPush).
 *
 * Per side, the sha256 of the image the ERP has confirmed it holds for that sale. A side whose
 * slip_sha256 / builty_back_sha256 differs from its *_erp_sha256 still has to be sent (new photo,
 * or the ERP was unreachable), so a retry never sends an image twice and never misses one.
 * erp_link_error keeps the last failure for support; erp_link_attempted_at paces the retries.
 *
 * Additive only: four nullable columns on fmcg_erp_sale_deliveries. No other table, no existing
 * column or row value changes. Rolling back drops just these.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('fmcg_erp_sale_deliveries', function (Blueprint $table) {
            $table->string('slip_erp_sha256', 64)->nullable()->after('slip_sha256');
            $table->string('builty_back_erp_sha256', 64)->nullable()->after('builty_back_sha256');
            $table->timestamp('erp_link_attempted_at')->nullable();
            $table->string('erp_link_error', 500)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('fmcg_erp_sale_deliveries', function (Blueprint $table) {
            $table->dropColumn(['slip_erp_sha256', 'builty_back_erp_sha256', 'erp_link_attempted_at', 'erp_link_error']);
        });
    }
};
