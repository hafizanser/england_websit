<?php

// Central configuration for the Barkat / FMCG backend (ported from the legacy
// PHP backend's config/config.php).
return [
    // Default admin account, seeded on first run; change after deploy.
    'admin' => [
        'username' => env('FMCG_ADMIN_USERNAME', 'admin'),
        'password' => env('FMCG_ADMIN_PASSWORD', 'admin123'),
    ],

    // Allowed order statuses (storefront/admin order lifecycle).
    'order_statuses' => ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'],

    // 4-digit PIN protecting the Profit Breakdown pages.
    'profit_pin' => env('FMCG_PROFIT_PIN', '2244'),

    // Product / category / offer / blog images live in the order_management
    // public/uploads folder, served by Apache. New uploads from this dashboard
    // are written there too so both projects stay in sync. They are streamed
    // back through this backend's GET /image route.
    'uploads_path' => env('FMCG_UPLOADS_PATH') ?: base_path('uploads'),

    // Homepage video reels (uploaded or re-hosted from Google Drive). These are
    // NOT web-served directly — they stream back through this backend's
    // GET /video route (with HTTP range support) so playback matches the
    // self-hosted <video> behaviour on the homepage. Kept separate from the
    // image uploads folder so a stray .mp4 never lands in an Apache-served dir.
    'videos_path' => env('FMCG_VIDEOS_PATH', base_path('uploads/videos')),

    // PDF documents storage, streamed through GET /pdf route.
    'pdfs_path' => env('FMCG_PDFS_PATH', base_path('uploads/pdfs')),

    // ffmpeg / ffprobe binaries used to optimise/compress uploaded (or
    // Drive-fetched) reels. Defaults to the PATH lookup; set an absolute path if
    // they aren't on PATH. If ffmpeg is unavailable the original file is stored
    // as-is (no compression) so the feature still works.
    // England Orders mobile app (internal team). Order dates are stored in UTC;
    // "today / tomorrow" are worked out in the business's own timezone.
    'business_timezone' => env('FMCG_BUSINESS_TIMEZONE', 'Asia/Karachi'),

    // Pandi delivery-slip photos. Private: never web-served directly, only streamed
    // back to a signed-in admin through GET /app/orders/{id}/slip.
    'slips_path' => env('FMCG_SLIPS_PATH') ?: storage_path('app/pandi-slips'),
    'slip_max_kb' => (int) env('FMCG_SLIP_MAX_KB', 10240),
    // How long a Builty image URL given to the staff app stays valid (signed, per order and side).
    'builty_url_minutes' => (int) env('FMCG_BUILTY_URL_MINUTES', 30),

    // Accountrix ERP sales shown in the staff app (App\Services\ErpSalesSync). Pulled
    // server-to-server from the ERP's read-only feed /api/integrations/england/*; off
    // (website orders only) until both the URL and the token are set.
    'erp_sales' => [
        'url' => rtrim((string) env('ERP_SALES_URL', ''), '/'),   // e.g. https://codelps.com/accountrix_erp
        'token' => (string) env('ERP_SALES_TOKEN', ''),            // the ERP keeps only its sha256
        'timeout' => (int) env('ERP_SALES_TIMEOUT', 8),            // seconds per request
        'sync_seconds' => (int) env('ERP_SALES_SYNC_SECONDS', 60), // a list request refreshes at most this often
        // Days checked for sales deleted in / missing from the ERP feed. 0 (default, 18 Nov 2026) = the whole
        // history, so no invoice date is ever cut off; a positive number narrows it to that many recent days.
        'reconcile_days' => (int) env('ERP_SALES_RECONCILE_DAYS', 0),
        'max_pages' => (int) env('ERP_SALES_MAX_PAGES', 20),       // per sync run (100 sales a page)
        // Safety (18 Nov 2026). The deletion check never hides more than this many invoices at once when that is also
        // more than this share of the checked ones (an empty or cut-short ERP id list); it pauses and records an error.
        'hide_guard_count' => (int) env('ERP_SALES_HIDE_GUARD_COUNT', 3),
        'hide_guard_share' => (float) env('ERP_SALES_HIDE_GUARD_SHARE', 0.2),
        // A newly copied invoice is announced only if the ERP created it after the previous successful sync, less
        // this many hours (late commits, short outages). Older invoices that appear later are history: silent.
        'announce_window_hours' => (int) env('ERP_SALES_ANNOUNCE_WINDOW_HOURS', 24),
        // Invoice payment status (20 Nov 2026). Receipts and applied credit in the ERP do not change the sale, so the
        // payment of copied invoices is re-read from the ERP's /sales/payments: at most this many invoices per run
        // (longest unchecked first, so all of them rotate), and at most every this many minutes. 0 max = off.
        'payment_refresh_max' => (int) env('ERP_SALES_PAYMENT_REFRESH_MAX', 1000),
        'payment_refresh_minutes' => (int) env('ERP_SALES_PAYMENT_REFRESH_MINUTES', 2),
        // A payment status the ERP has not confirmed for this many hours is not shown (no colour instead of an old
        // one) — e.g. while the ERP is unreachable or its feed was rolled back. 0 = no limit.
        'payment_max_age_hours' => (int) env('ERP_SALES_PAYMENT_MAX_AGE_HOURS', 24),
    ],

    // Push notifications to the staff app (Firebase Cloud Messaging HTTP v1, App\Services\Push).
    // Same env names as Accountrix/Masoom: FCM_SERVICE_ACCOUNT_PATH + FCM_PROJECT_ID.
    // Absolute path to the service-account JSON (preferably outside the web root). Empty / unreadable
    // or missing project id = push off; the in-app inbox works either way.
    'push' => [
        'service_account_path' => (string) env('FCM_SERVICE_ACCOUNT_PATH', env('FCM_CREDENTIALS', '')),
        'project_id' => (string) env('FCM_PROJECT_ID', ''),
        'server_key' => (string) env('FCM_SERVER_KEY', ''), // unused (legacy); HTTP v1 uses the JSON
        'timeout' => (int) env('FCM_TIMEOUT', 6),
        // Back-compat alias used by older tests / docs.
        'credentials' => (string) env('FCM_SERVICE_ACCOUNT_PATH', env('FCM_CREDENTIALS', '')),
    ],

    'ffmpeg_path'  => env('FMCG_FFMPEG_PATH', 'ffmpeg'),
    'ffprobe_path' => env('FMCG_FFPROBE_PATH', 'ffprobe'),
];
