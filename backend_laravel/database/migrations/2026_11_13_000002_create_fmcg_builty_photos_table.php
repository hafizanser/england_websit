<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Builty history in England: every Front/Back photo ever saved for a website order or an ERP sale copy.
 * The delivery row still points at the newest photo of each side (what the app shows and what is sent to
 * the ERP); a replaced photo is no longer deleted — its file stays and its row stays here.
 *
 * Additive only: one new table. No existing table, column or row changes. down() drops just it
 * (the photo files themselves are never touched by up() or down()).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fmcg_builty_photos', function (Blueprint $t) {
            $t->id();
            $t->string('kind', 10);                      // website | erp
            $t->unsignedBigInteger('record_id');         // fmcg_orders.id | fmcg_erp_sales.id
            $t->string('side', 5);                       // front | back
            $t->string('path', 255);
            $t->string('mime', 40)->nullable();
            $t->unsignedInteger('size')->nullable();
            $t->unsignedInteger('width')->nullable();
            $t->unsignedInteger('height')->nullable();
            $t->char('sha256', 64);
            $t->timestamp('uploaded_at')->nullable();    // UTC
            $t->unsignedBigInteger('uploaded_by')->nullable();
            $t->timestamps();
            $t->unique(['kind', 'record_id', 'side', 'path'], 'fmcg_builty_photos_unique');
            $t->index(['kind', 'record_id', 'side']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fmcg_builty_photos');
    }
};
