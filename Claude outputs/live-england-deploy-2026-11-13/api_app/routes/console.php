<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// England Staff app: copy new/changed Accountrix ERP sales (no-op until ERP_SALES_URL/TOKEN are set).
// Needs the usual Laravel scheduler cron: * * * * * php artisan schedule:run
// Every minute: new ERP invoices reach the app within about a minute.
\Illuminate\Support\Facades\Schedule::command('erp:sync-sales')->everyMinute()->withoutOverlapping(5);

// England Staff app: send Builty photos the ERP does not have yet to the ERP sale's Attachments — ERP sales'
// own photos and photos of England orders staff linked to their ERP invoice (retries earlier failures).
\Illuminate\Support\Facades\Schedule::command('erp:push-builty')->everyFiveMinutes()->withoutOverlapping();
