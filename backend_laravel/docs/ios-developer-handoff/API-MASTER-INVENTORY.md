# API Index — England Orders

Swagger version **2026.11.27**: 123 operations on 88 paths — **29 England Orders app operations** (`/app/*`) and 94 website / customer / admin / system operations that the app never calls.

Ids **A01–A22** are the endpoints the screens call, **U01–U07** the app endpoints no screen calls (support / legacy). They are used by [END-TO-END-WORKFLOWS.md](END-TO-END-WORKFLOWS.md) and the integration guide. Full request/response contracts: Swagger (`/api/docs/`) and [API-REQUEST-RESPONSE-EXAMPLES.md](API-REQUEST-RESPONSE-EXAMPLES.md).

## England Orders app (`/app/*`)

| Id | Method | Path | Summary | Auth | Screens | Rate limit |
|---|---|---|---|---|---|---|
| A01 | POST | `/app/auth/login` | Sign in (staff) | None | EO-02 | throttle:10,1 |
| A02 | POST | `/app/auth/logout` | Sign out (staff) | Bearer app token (optional) | EO-11, EO-12, EO-15 | — |
| A03 | GET | `/app/auth/me` | Current staff user | Bearer app token | EO-01, EO-11, EO-12 | — |
| A04 | GET | `/app/orders` | List orders (website orders + ERP invoices) | Bearer app token | EO-03, EO-04 | — |
| A05 | GET | `/app/orders/{id}` | Website order detail | Bearer app token | EO-05, EO-08, EO-09, EO-14 | — |
| A06 | GET | `/app/erp-sales/{id}` | ERP invoice detail | Bearer app token | EO-06, EO-08, EO-09, EO-14 | — |
| A07 | PATCH | `/app/orders/{id}/delivery` | Save delivery details (website order) | Bearer app token | EO-07 | — |
| A08 | PATCH | `/app/erp-sales/{id}/delivery` | Save delivery details (ERP invoice) | Bearer app token | EO-07 | — |
| A09 | GET | `/app/orders/{id}/builty` | Builty photos of a website order | Bearer app token | EO-08 | — |
| A10 | GET | `/app/erp-sales/{id}/builty` | Builty photos of an ERP invoice | Bearer app token | EO-08 | — |
| A11 | POST | `/app/orders/{id}/builty/{side}` | Upload / replace a Builty side (website order) | Bearer app token | EO-09 | throttle:30,1 |
| A12 | POST | `/app/erp-sales/{id}/builty/{side}` | Upload / replace a Builty side (ERP invoice) | Bearer app token | EO-09 | throttle:30,1 |
| A13 | GET | `/app/orders/{id}/builty/{side}/image` | Builty image bytes (signed URL, website order) | Signed URL (no header) | EO-05, EO-08, EO-14 | throttle:120,1 |
| A14 | GET | `/app/erp-sales/{id}/builty/{side}/image` | Builty image bytes (signed URL, ERP invoice) | Signed URL (no header) | EO-06, EO-08, EO-14 | throttle:120,1 |
| A15 | GET | `/app/orders/{id}/erp-link` | ERP invoice link of a website order | Bearer app token | EO-10 | — |
| A16 | POST | `/app/orders/{id}/erp-link` | Link a website order to an ERP invoice | Bearer app token | EO-10 | throttle:30,1 |
| A17 | DELETE | `/app/orders/{id}/erp-link` | Unlink a website order from its ERP invoice | Bearer app token | EO-10, EO-15 | throttle:30,1 |
| A18 | GET | `/app/notifications` | Staff inbox | Bearer app token | EO-03, EO-11, EO-13 | — |
| A19 | POST | `/app/notifications/{id}/read` | Mark one notification read | Bearer app token | EO-13, EO-16 | throttle:120,1 |
| A20 | POST | `/app/notifications/read-all` | Mark all notifications read | Bearer app token | EO-13 | throttle:30,1 |
| A21 | POST | `/app/devices` | Register this phone for push (FCM) | Bearer app token | EO-16 | throttle:30,1 |
| A22 | POST | `/app/devices/unregister` | Remove a push token | Bearer app token | EO-11, EO-12, EO-16 | throttle:30,1 |
| U01 | POST | `/app/erp-sales/sync` | Refresh ERP sales now | Bearer app token | support (no screen) | throttle:erp-sync |
| U02 | GET | `/app/orders/{id}/erp-sync` | Builty → ERP sync status (website order) | Bearer app token | support (no screen) | — |
| U03 | POST | `/app/orders/{id}/erp-sync/retry` | Retry sending Builty to the ERP (website order) | Bearer app token | support (no screen) | throttle:20,1 |
| U04 | GET | `/app/erp-sales/{id}/erp-sync` | Builty → ERP sync status (ERP invoice) | Bearer app token | support (no screen) | — |
| U05 | POST | `/app/erp-sales/{id}/erp-sync/retry` | Retry sending Builty to the ERP (ERP invoice) | Bearer app token | support (no screen) | throttle:20,1 |
| U06 | POST | `/app/orders/{id}/slip` | Legacy: upload Builty front (APK 1.1.x) | Bearer app token | legacy | — |
| U07 | GET | `/app/orders/{id}/slip` | Legacy: Builty front image bytes (APK 1.1.x) | Bearer app token | legacy | — |

## Website, customer, admin and system (not used by the app)

| Method | Path | Summary | Module |
|---|---|---|---|
| GET | `/up` | Health check | System |
| GET | `/` | API root (same as GET /categories) | System |
| GET | `/api` | Legacy root alias (same as GET /categories) | System |
| GET | `/categories` | Categories | Storefront – Catalog |
| GET | `/products` | Products | Storefront – Catalog |
| GET | `/products/top-selling` | Top-selling products (8) | Storefront – Catalog |
| GET | `/products/{id}` | Product detail | Storefront – Catalog |
| GET | `/offers` | Offers | Storefront – Catalog |
| GET | `/offers/featured` | Featured offers (hero + sides) | Storefront – Catalog |
| GET | `/offers/{slug}` | Offer detail | Storefront – Catalog |
| GET | `/blogs` | Published blog posts | Storefront – Catalog |
| GET | `/blogs/{slug}` | Blog post | Storefront – Catalog |
| GET | `/homepage-videos` | Homepage reel videos (active) | Storefront – Catalog |
| GET | `/products/{id}/reviews` | Product reviews + rating summary | Storefront – Reviews |
| POST | `/products/{id}/reviews` | Submit a product review | Storefront – Reviews |
| GET | `/reviews/featured` | Featured approved reviews | Storefront – Reviews |
| GET | `/image` | Image file | Storefront – Media files |
| GET | `/pdf` | PDF document file | Storefront – Media files |
| GET | `/video` | Video file | Storefront – Media files |
| POST | `/promo/validate` | Validate a promo code against a cart | Storefront – Cart & checkout |
| POST | `/cart/quote` | Price a cart | Storefront – Cart & checkout |
| POST | `/checkout` | Place an order | Storefront – Cart & checkout |
| POST | `/orders/lookup` | Find orders by phone number | Storefront – Order tracking |
| GET | `/orders/{code}` | Order by code | Storefront – Order tracking |
| POST | `/auth/customer/register` | Register a customer | Customer – Auth |
| POST | `/auth/customer/login` | Customer login (phone or email + password) | Customer – Auth |
| POST | `/auth/customer/phone-login` | Customer phone login (creates the account if new) | Customer – Auth |
| POST | `/auth/customer/logout` | Customer logout | Customer – Auth |
| GET | `/auth/customer/me` | Current customer | Customer – Account |
| GET | `/customer/orders` | My orders | Customer – Account |
| GET | `/customer/cart` | Saved cart | Customer – Account |
| PUT | `/customer/cart` | Save cart | Customer – Account |
| POST | `/customer/cart` | Save cart (POST alias) | Customer – Account |
| DELETE | `/customer/cart` | Clear saved cart | Customer – Account |
| POST | `/auth/admin/login` | Admin panel login | Admin – Auth |
| POST | `/auth/admin/logout` | Admin panel logout | Admin – Auth |
| GET | `/auth/admin/me` | Current admin | Admin – Auth |
| GET | `/admin/orders` | List website orders | Admin – Orders |
| POST | `/admin/orders` | Create an order (admin entry) | Admin – Orders |
| GET | `/admin/orders/{id}` | Order detail | Admin – Orders |
| PATCH | `/admin/orders/{id}/status` | Change order status | Admin – Orders |
| PATCH | `/admin/orders/{id}/items/{item}/discount` | Set a line discount | Admin – Orders |
| GET | `/admin/customers` | List customers | Admin – Customers |
| POST | `/admin/customers` | Create customer | Admin – Customers |
| GET | `/admin/customers/{id}` | Customer detail | Admin – Customers |
| PUT | `/admin/customers/{id}` | Update customer | Admin – Customers |
| DELETE | `/admin/customers/{id}` | Delete customer | Admin – Customers |
| POST | `/admin/profit/verify` | Verify profit PIN | Admin – Profit (PIN) |
| GET | `/admin/profit` | Profit by product | Admin – Profit (PIN) |
| GET | `/admin/profit/orders` | Profit by order | Admin – Profit (PIN) |
| GET | `/admin/profit/orders/{id}` | Profit detail of one order | Admin – Profit (PIN) |
| GET | `/admin/products` | List products | Admin – Products |
| POST | `/admin/products` | Create product | Admin – Products |
| GET | `/admin/products/{id}` | Product detail | Admin – Products |
| POST | `/admin/products/{id}` | Update product (multipart POST) | Admin – Products |
| PUT | `/admin/products/{id}` | Update product | Admin – Products |
| DELETE | `/admin/products/{id}` | Delete product | Admin – Products |
| POST | `/admin/video-uploads` | Start a chunked video upload | Admin – Product video upload |
| POST | `/admin/video-uploads/{id}` | Send one piece | Admin – Product video upload |
| DELETE | `/admin/video-uploads/{id}` | Discard an upload | Admin – Product video upload |
| GET | `/admin/categories` | List categorys | Admin – Categories |
| POST | `/admin/categories` | Create category | Admin – Categories |
| POST | `/admin/categories/{id}` | Update category (multipart POST) | Admin – Categories |
| PUT | `/admin/categories/{id}` | Update category | Admin – Categories |
| DELETE | `/admin/categories/{id}` | Delete category | Admin – Categories |
| GET | `/admin/offers` | List offers | Admin – Offers |
| POST | `/admin/offers` | Create offer | Admin – Offers |
| POST | `/admin/offers/{id}` | Update offer (multipart POST) | Admin – Offers |
| PUT | `/admin/offers/{id}` | Update offer | Admin – Offers |
| DELETE | `/admin/offers/{id}` | Delete offer | Admin – Offers |
| GET | `/admin/reports/summary` | Dashboard summary | Admin – Reports |
| GET | `/admin/reviews` | List reviews | Admin – Reviews |
| POST | `/admin/reviews/{id}` | Update review (multipart POST) | Admin – Reviews |
| PUT | `/admin/reviews/{id}` | Update review | Admin – Reviews |
| DELETE | `/admin/reviews/{id}` | Delete review | Admin – Reviews |
| GET | `/admin/notifications` | Admin panel bell (latest orders + reviews) | Admin – Notifications |
| GET | `/admin/homepage-videos` | List homepage videos | Admin – Homepage videos |
| POST | `/admin/homepage-videos` | Create homepage video | Admin – Homepage videos |
| POST | `/admin/homepage-videos/{id}` | Update homepage video (multipart POST) | Admin – Homepage videos |
| PUT | `/admin/homepage-videos/{id}` | Update homepage video | Admin – Homepage videos |
| DELETE | `/admin/homepage-videos/{id}` | Delete homepage video | Admin – Homepage videos |
| POST | `/admin/homepage-videos/reorder` | Reorder homepage videos | Admin – Homepage videos |
| GET | `/admin/blogs` | List blogs | Admin – Blogs |
| POST | `/admin/blogs` | Create blog | Admin – Blogs |
| GET | `/admin/blogs/{id}` | Blog detail | Admin – Blogs |
| POST | `/admin/blogs/{id}` | Update blog (multipart POST) | Admin – Blogs |
| PUT | `/admin/blogs/{id}` | Update blog | Admin – Blogs |
| DELETE | `/admin/blogs/{id}` | Delete blog | Admin – Blogs |
| GET | `/admin/pdf-documents` | List PDF documents | Admin – PDF documents |
| POST | `/admin/pdf-documents` | Create PDF document | Admin – PDF documents |
| GET | `/admin/pdf-documents/{id}` | Pdf document detail | Admin – PDF documents |
| POST | `/admin/pdf-documents/{id}` | Update PDF document (multipart POST) | Admin – PDF documents |
| PUT | `/admin/pdf-documents/{id}` | Update PDF document | Admin – PDF documents |
| DELETE | `/admin/pdf-documents/{id}` | Delete PDF document | Admin – PDF documents |
