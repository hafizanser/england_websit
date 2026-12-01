<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\BlogController;
use App\Http\Controllers\CartController;
use App\Http\Controllers\CatalogController;
use App\Http\Controllers\CheckoutController;
use App\Http\Controllers\HomepageVideoController;
use App\Http\Controllers\ImageController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\PdfController;
use App\Http\Controllers\ReviewController;
use App\Http\Controllers\Admin\BlogController as AdminBlogController;
use App\Http\Controllers\Admin\HomepageVideoController as AdminHomepageVideoController;
use App\Http\Controllers\Admin\CategoryController as AdminCategoryController;
use App\Http\Controllers\Admin\CustomerController as AdminCustomerController;
use App\Http\Controllers\Admin\NotificationController as AdminNotificationController;
use App\Http\Controllers\Admin\OfferController as AdminOfferController;
use App\Http\Controllers\Admin\OrderController as AdminOrderController;
use App\Http\Controllers\Admin\PdfDocumentController as AdminPdfDocumentController;
use App\Http\Controllers\Admin\ProductController as AdminProductController;
use App\Http\Controllers\Admin\ProfitController as AdminProfitController;
use App\Http\Controllers\Admin\ReportController as AdminReportController;
use App\Http\Controllers\Admin\ReviewController as AdminReviewController;
use App\Http\Controllers\Admin\VideoUploadController as AdminVideoUploadController;
use Illuminate\Support\Facades\Route;

// ===========================================================================
// CACHING POLICY (see bootstrap/app.php for the aliases)
//
//   cache.public:<max-age>        Public, identical-for-everyone catalogue data.
//                                 Adds Cache-Control + an ETag that folds in the
//                                 catalogue version token, and answers a
//                                 conditional GET with a 304. 15 seconds is
//                                 deliberately short — see the middleware for why
//                                 a long window here would be the wrong lever.
//   cache.private                 Anything tied to a person: no-store, full stop.
//   catalog.bump                  Wraps the write paths. A successful non-GET
//                                 retires the whole catalogue — server cache,
//                                 ETags and the SPA's own cache in one move.
//
// Two rules keep this honest:
//   1. A route that can return DIFFERENT bytes to two visitors is never
//      cache.public. If in doubt it goes under cache.private.
//   2. A route that CHANGES catalogue data is wrapped in catalog.bump, so no
//      shopper has to wait out a TTL (or clear their cache) to see an edit.
// ===========================================================================

// ---- health / root --------------------------------------------------------
Route::middleware('cache.public:15')->group(function () {
    Route::get('/', [CatalogController::class, 'categories']);
    Route::get('/api', [CatalogController::class, 'categories']);
});

// ---- Shared images (public) ----------------------------------------------
// Stored filenames are content-immutable, so the controller sets its own
// one-year `immutable` header rather than going through cache.public.
Route::get('/image', [ImageController::class, 'show']);

// ---- PDF documents (public) ----------------------------------------------
// Catalogue PDFs are regenerated in place under a stable name, so they must
// keep revalidating — no long-lived cache here.
Route::get('/pdf', [PdfController::class, 'show']);

// ---- Homepage reel videos (public) ---------------------------------------
Route::get('/homepage-videos', [HomepageVideoController::class, 'index'])
    ->middleware('cache.public:15');
Route::get('/video', [HomepageVideoController::class, 'stream']); // immutable, set in the controller

// ---- Catalog (public) -----------------------------------------------------
Route::middleware('cache.public:15')->group(function () {
    Route::get('/products/top-selling', [CatalogController::class, 'topSelling']);
    Route::get('/products', [CatalogController::class, 'products']);
    Route::get('/products/{id}/reviews', [ReviewController::class, 'index']);
    Route::get('/products/{id}', [CatalogController::class, 'product']);
    Route::get('/reviews/featured', [ReviewController::class, 'featured']);
});

Route::middleware('cache.public:15')->group(function () {
    Route::get('/categories', [CatalogController::class, 'categories']);
    Route::get('/offers/featured', [CatalogController::class, 'featuredOffers']);
    Route::get('/offers', [CatalogController::class, 'offers']);
    Route::get('/offers/{slug}', [CatalogController::class, 'offer']);
    Route::get('/blogs', [BlogController::class, 'index']);
    Route::get('/blogs/{slug}', [BlogController::class, 'show']);
});

// A new review changes the rating shown on every card for that product.
Route::post('/products/{id}/reviews', [ReviewController::class, 'store'])
    ->middleware('catalog.bump');

// ---- Promo + cart pricing (public) ---------------------------------------
// Priced against the caller's own cart — never cacheable, and deliberately NOT
// under catalog.bump: these fire on every keystroke in the promo box and change
// nothing anybody else can see.
Route::middleware('cache.private')->group(function () {
    Route::post('/promo/validate', [CatalogController::class, 'validateCode']);
    Route::post('/cart/quote', [CatalogController::class, 'quote']);
});

// ---- Checkout + customer orders (public) ----------------------------------
// Checkout reserves stock, so it bumps; the order views are per-customer.
Route::post('/checkout', [CheckoutController::class, 'place'])
    ->middleware(['cache.private', 'catalog.bump']);
Route::middleware('cache.private')->group(function () {
    Route::post('/orders/lookup', [OrderController::class, 'lookup']);
    Route::get('/orders/{code}', [OrderController::class, 'show']);
});

// ---- Customer auth --------------------------------------------------------
Route::middleware('cache.private')->group(function () {
    Route::post('/auth/customer/register', [AuthController::class, 'customerRegister']);
    Route::post('/auth/customer/login', [AuthController::class, 'customerLogin']);
    Route::post('/auth/customer/phone-login', [AuthController::class, 'customerPhoneLogin']);
    Route::post('/auth/customer/logout', [AuthController::class, 'customerLogout']);
});

Route::middleware(['cache.private', 'customer.auth'])->group(function () {
    Route::get('/auth/customer/me', [AuthController::class, 'customerMe']);
    Route::get('/customer/orders', [OrderController::class, 'myOrders']);

    // Saved cart (persists across logins)
    Route::get('/customer/cart', [CartController::class, 'show']);
    Route::put('/customer/cart', [CartController::class, 'save']);
    Route::post('/customer/cart', [CartController::class, 'save']);
    Route::delete('/customer/cart', [CartController::class, 'clear']);
});

// ---- Admin auth -----------------------------------------------------------
Route::middleware('cache.private')->group(function () {
    Route::post('/auth/admin/login', [AuthController::class, 'adminLogin']);
    Route::post('/auth/admin/logout', [AuthController::class, 'adminLogout']);
    Route::get('/auth/admin/me', [AuthController::class, 'adminMe'])->middleware('admin.auth');
});

// ---- Admin: product video upload, in pieces -------------------------------
// Same guard as the admin group below, minus `catalog.bump`: a piece of a file
// changes nothing a shopper can see, and bumping on every piece would retire
// the storefront catalogue a dozen times per clip. The product save that
// attaches the finished clip goes through the group below and bumps once.
// Why pieces at all: App\Support\ChunkedUpload.
Route::middleware(['cache.private', 'admin.auth'])->group(function () {
    Route::post('/admin/video-uploads', [AdminVideoUploadController::class, 'start']);
    Route::post('/admin/video-uploads/{id}', [AdminVideoUploadController::class, 'chunk']);
    Route::delete('/admin/video-uploads/{id}', [AdminVideoUploadController::class, 'discard']);
});

// ---- Admin (token-guarded) -----------------------------------------------
// `cache.private` on the whole group: admin reads (orders, customers, profit,
// reports) must never be written to any cache. `catalog.bump` on the whole group
// too, so every product / category / offer / blog / reel / review write retires
// the storefront catalogue — including routes added here in the future.
Route::middleware(['cache.private', 'admin.auth', 'catalog.bump'])->group(function () {
    // orders
    Route::get('/admin/orders', [AdminOrderController::class, 'index']);
    Route::post('/admin/orders', [AdminOrderController::class, 'store']);
    Route::get('/admin/orders/{id}', [AdminOrderController::class, 'show']);
    Route::patch('/admin/orders/{id}/status', [AdminOrderController::class, 'updateStatus']);
    Route::patch('/admin/orders/{id}/items/{item}/discount', [AdminOrderController::class, 'setItemDiscount']);

    // customers
    Route::get('/admin/customers', [AdminCustomerController::class, 'index']);
    Route::post('/admin/customers', [AdminCustomerController::class, 'store']);
    Route::get('/admin/customers/{id}', [AdminCustomerController::class, 'show']);
    Route::put('/admin/customers/{id}', [AdminCustomerController::class, 'update']);
    Route::delete('/admin/customers/{id}', [AdminCustomerController::class, 'destroy']);

    // profit (PIN-gated inside the controller)
    Route::post('/admin/profit/verify', [AdminProfitController::class, 'verify']);
    Route::get('/admin/profit/orders', [AdminProfitController::class, 'orders']);
    Route::get('/admin/profit/orders/{id}', [AdminProfitController::class, 'orderDetail']);
    Route::get('/admin/profit', [AdminProfitController::class, 'index']);

    // products
    Route::get('/admin/products', [AdminProductController::class, 'index']);
    Route::post('/admin/products', [AdminProductController::class, 'store']);
    Route::get('/admin/products/{id}', [AdminProductController::class, 'show']);
    Route::post('/admin/products/{id}', [AdminProductController::class, 'update']); // multipart updates
    Route::put('/admin/products/{id}', [AdminProductController::class, 'update']);
    Route::delete('/admin/products/{id}', [AdminProductController::class, 'destroy']);

    // categories
    Route::get('/admin/categories', [AdminCategoryController::class, 'index']);
    Route::post('/admin/categories', [AdminCategoryController::class, 'store']);
    Route::post('/admin/categories/{id}', [AdminCategoryController::class, 'update']);
    Route::put('/admin/categories/{id}', [AdminCategoryController::class, 'update']);
    Route::delete('/admin/categories/{id}', [AdminCategoryController::class, 'destroy']);

    // offers
    Route::get('/admin/offers', [AdminOfferController::class, 'index']);
    Route::post('/admin/offers', [AdminOfferController::class, 'store']);
    Route::post('/admin/offers/{id}', [AdminOfferController::class, 'update']); // multipart updates
    Route::put('/admin/offers/{id}', [AdminOfferController::class, 'update']);
    Route::delete('/admin/offers/{id}', [AdminOfferController::class, 'destroy']);

    // reporting
    Route::get('/admin/reports/summary', [AdminReportController::class, 'summary']);

    // reviews + notifications
    Route::get('/admin/reviews', [AdminReviewController::class, 'index']);
    Route::post('/admin/reviews/{id}', [AdminReviewController::class, 'update']);
    Route::put('/admin/reviews/{id}', [AdminReviewController::class, 'update']);
    Route::delete('/admin/reviews/{id}', [AdminReviewController::class, 'destroy']);
    Route::get('/admin/notifications', [AdminNotificationController::class, 'index']);

    // homepage reel videos (reorder registered before {id} so it isn't captured)
    Route::get('/admin/homepage-videos', [AdminHomepageVideoController::class, 'index']);
    Route::post('/admin/homepage-videos', [AdminHomepageVideoController::class, 'store']);
    Route::post('/admin/homepage-videos/reorder', [AdminHomepageVideoController::class, 'reorder']);
    Route::post('/admin/homepage-videos/{id}', [AdminHomepageVideoController::class, 'update']); // multipart updates
    Route::put('/admin/homepage-videos/{id}', [AdminHomepageVideoController::class, 'update']);
    Route::delete('/admin/homepage-videos/{id}', [AdminHomepageVideoController::class, 'destroy']);

    // blog
    Route::get('/admin/blogs', [AdminBlogController::class, 'index']);
    Route::post('/admin/blogs', [AdminBlogController::class, 'store']);
    Route::get('/admin/blogs/{id}', [AdminBlogController::class, 'show']);
    Route::post('/admin/blogs/{id}', [AdminBlogController::class, 'update']); // multipart updates
    Route::put('/admin/blogs/{id}', [AdminBlogController::class, 'update']);
    Route::delete('/admin/blogs/{id}', [AdminBlogController::class, 'destroy']);

    // pdf documents
    Route::get('/admin/pdf-documents', [AdminPdfDocumentController::class, 'index']);
    Route::post('/admin/pdf-documents', [AdminPdfDocumentController::class, 'store']);
    Route::get('/admin/pdf-documents/{id}', [AdminPdfDocumentController::class, 'show']);
    Route::post('/admin/pdf-documents/{id}', [AdminPdfDocumentController::class, 'update']); // multipart updates
    Route::put('/admin/pdf-documents/{id}', [AdminPdfDocumentController::class, 'update']);
    Route::delete('/admin/pdf-documents/{id}', [AdminPdfDocumentController::class, 'destroy']);
});

// ---- England Orders mobile app (internal team) ------------------------------
// Admin accounts only. Reads the real orders; writes only fmcg_order_deliveries
// (delivery date, Pandi Name, Adda Name, Pandi slip photo). Never cached, never
// bumps the catalogue (nothing a shopper sees changes). See OrderAppController.
Route::post('/app/auth/login', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'login'])
    ->middleware(['cache.private', 'throttle:10,1']);
Route::post('/app/auth/logout', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'logout'])
    ->middleware('cache.private');
// Builty image bytes: opened by a temporary signed URL (bound to order id + side + image
// version, 30 min) so the app's <img> and native download work without a bearer header.
Route::get('/app/orders/{id}/builty/{side}/image', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'builtyImage'])
    ->middleware(['signed:relative', 'throttle:120,1'])
    ->whereNumber('id')->whereIn('side', ['front', 'back'])
    ->name('app.builty.image');
Route::get('/app/erp-sales/{id}/builty/{side}/image', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpBuiltyImage'])
    ->middleware(['signed:relative', 'throttle:120,1'])
    ->whereNumber('id')->whereIn('side', ['front', 'back'])
    ->name('app.erp.builty.image');
Route::middleware(['cache.private', 'app.admin'])->prefix('app')->group(function () {
    Route::get('/auth/me', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'me']);
    Route::get('/orders', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'index']);
    Route::get('/orders/{id}', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'show'])->whereNumber('id');
    Route::patch('/orders/{id}/delivery', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'updateDelivery'])->whereNumber('id');
    Route::get('/orders/{id}/builty', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'builty'])->whereNumber('id');
    Route::post('/orders/{id}/builty/{side}', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'uploadBuilty'])
        ->whereNumber('id')->whereIn('side', ['front', 'back'])->middleware('throttle:30,1');
    Route::delete('/orders/{id}/builty/{side}', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'deleteBuilty'])
        ->whereNumber('id')->whereIn('side', ['front', 'back'])->middleware('throttle:30,1');
    // Legacy (APK 1.1.x): the single "slip" is the Builty FRONT image.
    Route::post('/orders/{id}/slip', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'uploadSlip'])->whereNumber('id');
    Route::get('/orders/{id}/slip', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'slip'])->whereNumber('id');
    // The ERP invoice an England order was billed as (explicit, made by staff): its Builty photos then also
    // reach that ERP sale. GET shows the link and invoices to pick from; POST links; DELETE unlinks.
    Route::get('/orders/{id}/erp-link', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpLink'])->whereNumber('id');
    Route::post('/orders/{id}/erp-link', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'linkErp'])->whereNumber('id')->middleware('throttle:30,1');
    Route::delete('/orders/{id}/erp-link', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'unlinkErp'])->whereNumber('id')->middleware('throttle:30,1');
    // Builty → ERP sync status per side and a manual retry (idempotent: the ERP keeps one document per sha256).
    Route::get('/orders/{id}/erp-sync', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpSyncStatus'])->whereNumber('id');
    Route::post('/orders/{id}/erp-sync/retry', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpSyncRetry'])->whereNumber('id')->middleware('throttle:20,1');
    Route::get('/erp-sales/{id}/erp-sync', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpSaleSyncStatus'])->whereNumber('id');
    Route::post('/erp-sales/{id}/erp-sync/retry', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpSaleSyncRetry'])->whereNumber('id')->middleware('throttle:20,1');

    // Accountrix ERP sales (read-only copy, see App\Services\ErpSalesSync). They appear in GET /orders
    // with origin "erp"; these act on one of them. Delivery details and Builty images are kept in
    // the England database (fmcg_erp_sale_deliveries) — the ERP's invoice is never changed.
    Route::post('/erp-sales/sync', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpSync'])->middleware('throttle:erp-sync');
    Route::get('/erp-sales/{id}', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpShow'])->whereNumber('id');
    Route::patch('/erp-sales/{id}/delivery', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpUpdateDelivery'])->whereNumber('id');
    Route::get('/erp-sales/{id}/builty', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpBuilty'])->whereNumber('id');
    Route::post('/erp-sales/{id}/builty/{side}', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpUploadBuilty'])
        ->whereNumber('id')->whereIn('side', ['front', 'back'])->middleware('throttle:30,1');
    Route::delete('/erp-sales/{id}/builty/{side}', [\App\Http\Controllers\MobileApp\OrderAppController::class, 'erpDeleteBuilty'])
        ->whereNumber('id')->whereIn('side', ['front', 'back'])->middleware('throttle:30,1');

    // Staff inbox (England events only — see App\Services\StaffNotifications). Same contract as the
    // ERP's shopkeeper inbox: list + unread, mark one read, mark all read. Read state is per admin.
    Route::get('/notifications', [\App\Http\Controllers\MobileApp\NotificationAppController::class, 'index']);
    Route::post('/notifications/read-all', [\App\Http\Controllers\MobileApp\NotificationAppController::class, 'readAll'])->middleware('throttle:30,1');
    Route::post('/notifications/{id}/read', [\App\Http\Controllers\MobileApp\NotificationAppController::class, 'read'])
        ->whereNumber('id')->middleware('throttle:120,1');

    // Push (FCM): this phone's registration token, stored against the admin and this app sign-in.
    Route::post('/devices', [\App\Http\Controllers\MobileApp\DeviceAppController::class, 'store'])->middleware('throttle:30,1');
    Route::post('/devices/unregister', [\App\Http\Controllers\MobileApp\DeviceAppController::class, 'destroy'])->middleware('throttle:30,1');
});
