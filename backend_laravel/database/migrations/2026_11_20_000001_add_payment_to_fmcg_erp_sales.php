<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Invoice payment status for ERP sales (20 Nov 2026): the staff app colours each ERP order card by
 * the payment status of THAT invoice, as the Accountrix ERP works it out (App\Services\CustomerAccounts::
 * invoiceStatuses in the ERP: cash/bank received on the invoice plus receipt amounts a user applied to it).
 *
 * Additive only: five NULLABLE columns on fmcg_erp_sales (the app's own read-only copy). Every existing row
 * keeps all its data and gets NULL here, which the API reports as "payment unknown" (no colour) until the
 * next sync fills it from the ERP. No ERP data and no website order data is touched.
 * down() drops just these five columns.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('fmcg_erp_sales', function (Blueprint $table) {
            // paid | partial | unpaid — exactly the ERP's word; NULL = the ERP has not reported one.
            $table->string('payment_status', 16)->nullable()->after('other_company_lines');
            // Whole-invoice figures from the ERP (every line, every company), like net_total.
            $table->decimal('payment_amount', 14, 2)->nullable()->after('payment_status');
            $table->decimal('payment_paid', 14, 2)->nullable()->after('payment_amount');
            $table->decimal('payment_remaining', 14, 2)->nullable()->after('payment_paid');
            // UTC: when the ERP last confirmed this invoice's payment figures (rotation of the refresh).
            $table->timestamp('payment_checked_at')->nullable()->after('payment_remaining');
        });
    }

    public function down(): void
    {
        Schema::table('fmcg_erp_sales', function (Blueprint $table) {
            $table->dropColumn(['payment_status', 'payment_amount', 'payment_paid', 'payment_remaining', 'payment_checked_at']);
        });
    }
};
