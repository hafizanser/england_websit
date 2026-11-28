# API Gaps, Live/Repository Differences and Open Points

State on 27 Nov 2026. "Live" = englandwaly.com; "repository" = `backend_laravel/` on the developer PC.

## Summary

| # | Topic | Impact on iOS | Status |
|---|---|---|---|
| 1 | Server-side Yesterday / previous-week lists (`tab=yesterday`, `counts.yesterday`, `meta.ranges`) | One call per tab; no client-side list building | **Live since 27 Nov 2026 09:44 UTC — verified** |
| 2 | ERP payment status (`payment` on ERP cards and details) was live but missing from the repository | None for iOS (live already sends it) | **Repository synced to live 27 Nov 2026 — verified by SHA-256** |
| 3 | No push on production at all: FCM credentials are not configured on the server (0 registered devices), and `POST /app/devices` accepts `platform: "android"` only | Use the 60 s inbox poll (as Android v1.8.3 does) | **Missing — needs a decision** (see section 2) |
| 4 | Signed-in HTTP calls were not made on production (no staff credentials used) | Live list logic verified read-only on the server; the HTTP layer is unchanged code | **Partly verified (by design)** |
| 5 | One app session per admin account | Signing in on iOS signs Android out | Behaviour to communicate |

## 1. Live server vs repository

Compared by SHA-256 of the live files against the repository. On 27 Nov 2026 09:42 UTC the live source tree was re-hashed: **identical to the 24 Nov snapshot** (no file under `app`, `routes`, `config`, `database`, `bootstrap` changed since), and the payment migration shows *Ran* in `migrate:status`.

| File | Before 27 Nov | Action taken (approved 27 Nov 2026) |
|---|---|---|
| `app/Repositories/OrderDeliveryRepo.php` | Live had tabs `today/tomorrow/previous/all` (`previous` = every day before today). Repository had `today/yesterday/previous/all` (+ legacy `tomorrow`), `previous` = previous calendar week, and `meta.ranges` | Repository version deployed to live, after a backup and the full test suite against live's other files |
| `app/Http/Controllers/MobileApp/OrderAppController.php`, `app/Repositories/ErpSaleRepo.php`, `app/Services/ErpSalesSync.php`, `config/fmcg.php` | Live had the 20 Nov ERP payment-status work; the repository did not | Live versions copied into the repository (after a PC backup), with their migration file `2026_11_20_000001_add_payment_to_fmcg_erp_sales.php` and `tests/Feature/ErpPaymentSyncTest.php`. No migration was run anywhere |
| All other `/app` code (`routes/api.php`, auth middleware, notifications, devices, Builty storage, ERP link) | Same | — |

**Deployment (27 Nov 2026, 09:44 UTC)** — server folder `/home1/codelpsc/deploy-backups/20261127-england-ios-api/`
(`01-audit.txt`, `02-prepare.txt`, `03-apply.txt`, `04-verify.txt`, `backup/`, `backup.sha256`, `99-rollback.sh`):

| Deployed file | SHA-256 before | SHA-256 after |
|---|---|---|
| `api_app/app/Repositories/OrderDeliveryRepo.php` | `8a8e2f74…2a78` | `9f01f7e3…ecb3a` |
| `api/docs/openapi.json` | `702ac414…7399` | `e6a5a688…f1ac` |
| `api/docs/openapi.yaml` | `08a4d426…e728` | `1237decc…c051` |
| `api/docs/england-orders-api.postman_collection.json` | `83cddf81…fd16` | `98ba23e4…c790` |
| `api/docs/england-orders-local.postman_environment.json` | `e71e5fa9…6ac2` | `bc4bbd0d…a2ad` |
| `api/docs/england-orders-production.postman_environment.json` | `6e7302a2…c90b` | `8953ee4c…2fb6` |
| `api/docs/index.html` | `f0c0e9ce…8791` | `c5a3a9dc…8074` |
| `api/docs/screens.json` | (new) | `dd586b38…35b5` |

Swagger UI assets and the docs `.htaccess` were not touched. Routes after the deploy: 126 (29 `/app`), the same as on 24 Nov.

**Live read-only check after the deploy** (repository called directly on the server, counts and dates only):

| Tab | `meta.ranges` | Total | Order dates seen |
|---|---|---|---|
| today | 2026-11-27 | 1 | 2026-11-27 |
| yesterday | 2026-11-26 | 4 | 2026-11-26 only |
| previous | 2026-11-16 … 2026-11-22 (Mon–Sun) | 26 | all inside the range |
| all | — | 82 | — |
| tomorrow (legacy) | 2026-11-28 | 0 | — |

Note: the days of the current week before yesterday (23–25 Nov on that date) are in neither Yesterday nor Previous; they appear under All. This is how the app defines the tabs.

**Android compatibility:** Android v1.8.3 reads `counts.yesterday` to decide: with it, it uses the server's lists;
without it, it builds Yesterday and Previous week itself ([W06](END-TO-END-WORKFLOWS.md#w06--yesterday-and-previous-week-fallback-older-server-only)).
Old builds ≤ 1.7.0 still get `tab=tomorrow`. No app release is needed.

## 2. Missing APIs and backend changes needed for iOS

| Need | Today | What would be needed |
|---|---|---|
| **Push notifications on iOS** | Production has **no push at all** today: `FCM_CREDENTIALS` is not configured on the server (checked 27 Nov 2026, booleans only) and `fmcg_app_devices` has 0 rows; Android v1.8.3 is built without Firebase. `POST /app/devices` rejects `platform: "ios"` (422, deliberate — `PushAppApiTest` asserts it) | 1) A Firebase project with an Android and an iOS app; 2) an APNs auth key uploaded to Firebase; 3) the service-account key on the server outside the web root and `FCM_CREDENTIALS` set; 4) accept `platform: "ios"` in `DeviceAppController` (one line) and update that test; 5) iOS: Firebase Messaging SDK, register the FCM token with `POST /app/devices`. The FCM v1 message the server builds (`notification` title/body + `data.route`, `data.notification_id`) works for iOS through FCM; an `apns` block (sound/badge) is optional. **Nothing was changed — needs your approval.** Until then iOS polls `GET /app/notifications` every 60 s while open |
| Password reset / change | None | Not planned; staff contact the website admin |
| Token refresh | None; tokens do not expire | Not needed |
| Payment / city filter on the order list | None on the server | Not offered by the app either (filtering one page on the phone would hide orders on later pages) |
| PDF / invoice documents | None | No such feature |

**No screen lacks an API.** Every screen and action maps to an endpoint (or uses data already on the phone — EO-17).
No new endpoint was needed: each screen's main data already comes from one screen-shaped endpoint
(see [SCREEN-TO-API-MAPPING.md](SCREEN-TO-API-MAPPING.md)), so adding parallel "screen" endpoints would only duplicate them.

## 3. App endpoints no screen calls

- `POST /app/erp-sales/sync` (U01): the server already refreshes ERP sales during `GET /app/orders` (at most every 60 s).
- `GET|POST …/erp-sync[/retry]` (U02–U05): Builty → ERP status and manual resend; the screens read `erp_link.sync`.
- `POST|GET /app/orders/{id}/slip` (U06–U07): APK 1.1.x only. **iOS must not use them.**

## 4. Unverified behaviour

- Signed-in production HTTP responses were not requested (no staff credentials were used). After the deploy the live
  list logic was checked read-only on the server (counts and ranges only), and unauthenticated live calls answered as
  documented (`/app/orders` and `/app/auth/me` → 401 `unauthenticated`; empty login → 422 `validation_failed`).
- The Postman run was against a local server with TEST data, not production.
- Swift models were syntax-checked, not compiled (no Swift toolchain was available).

## 5. Behaviour worth knowing (by design)

- **One app session per admin account.** `POST /app/auth/login` deletes the account's earlier app tokens.
- **Any admin-role Sanctum token passes `/app/*` auth**, including a website panel token. iOS must use only the token from `/app/auth/login`.
- **Responses contain amounts** (`total`, `payment.amount/paid/remaining`, `candidates[].total`, `erp_link.total`); the app never shows them.
- **`DELETE /app/orders/{id}/erp-link` takes a JSON body** (`order_code`). Make sure the HTTP layer sends a body with DELETE.
- **Status filter:** the six website statuses; ERP invoices carry ERP statuses (e.g. `posted`), so filtering by a website status hides ERP invoices.
- **Date filter** (`from`, `to`) matches the delivery date when set, otherwise the order date. The tabs always use the order date.
- **Sorting** is server-side only (newest first). There is no sort parameter.
- **Builty history:** replacing a photo keeps the old one on the server; there is no API to list or delete history.
- **ERP side effects:** Builty uploads on ERP invoices, and on website orders linked to an ERP invoice, are pushed to the Accountrix ERP after the response.
