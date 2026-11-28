<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * England Orders staff app — phones registered for push (Firebase Cloud Messaging).
 *
 * One row per FCM token. `token_hash` (sha256) is the unique key, so a token can belong to only
 * one admin at a time (registering it again under another admin moves it). `device_id` is a random
 * per-install id: a refreshed token replaces that phone's old row. `access_token_id` is the app
 * sign-in (personal_access_tokens.id) that registered it — a push is sent only while that sign-in
 * still exists, so signing out, expiring or signing in again elsewhere stops pushes to the old one.
 * `disabled_at` is set when FCM reports the token as no longer valid.
 *
 * Purely additive. Rolling back drops only this table.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fmcg_app_devices', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('admin_id');
            $t->unsignedBigInteger('access_token_id')->nullable();
            $t->char('token_hash', 64)->unique();
            $t->text('token');
            $t->string('platform', 20)->default('android');
            $t->string('device_id', 64)->nullable();
            $t->string('app_version', 20)->nullable();
            $t->timestamp('last_seen_at')->nullable();
            $t->timestamp('last_push_at')->nullable();
            $t->timestamp('disabled_at')->nullable();
            $t->string('disabled_reason', 64)->nullable();
            $t->timestamps();
            $t->index('admin_id');
            $t->index('device_id');
            $t->index('access_token_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fmcg_app_devices');
    }
};
