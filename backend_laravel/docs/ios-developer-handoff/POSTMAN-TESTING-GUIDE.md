# Postman Testing Guide

## 1. Files

Download from https://englandwaly.com/api/docs/ (top bar) or use the copies in [api/](api/) (the test photo is only in `api/`):

| File | Use |
|---|---|
| `england-orders-api.postman_collection.json` | Collection v2.1 — all 123 operations |
| `england-orders-production.postman_environment.json` | `base_url = https://englandwaly.com/api`, every secret empty |
| `england-orders-local.postman_environment.json` | `base_url = http://127.0.0.1:8000` (local `php artisan serve`) |
| `builty-sample.jpg` | TEST photo used by the two Builty upload requests (put it in Postman's working directory) |

Import the collection and one environment, select the environment, then fill `app_username` and `app_password` in the
**environment** (never in the collection, never committed). For the push request set `fcm_token` to any test value.

## 2. Folder map

`England Orders App — by screen (iOS)` has one folder per app screen, in the order the run needs:

| Folder | Requests |
|---|---|
| EO-02 Login | `POST /app/auth/login` — its test script stores `app_token` |
| EO-01 Splash / session restore | `GET /app/auth/me` |
| EO-03 Orders home | `GET /app/orders` (stores `order_id`, `order_code`, `erp_sale_id`, `erp_invoice_no` from the first cards), `GET /app/notifications` |
| EO-04 Filter sheet | `GET /app/orders` with filters |
| EO-05 / EO-06 Details | `GET /app/orders/{id}`, `GET /app/erp-sales/{id}` |
| EO-07 Delivery edit sheet | both `PATCH …/delivery` **[WRITE]** |
| EO-09 Builty upload | both `POST …/builty/{side}` **[WRITE]** (multipart, `builty-sample.jpg`) |
| EO-08 Builty viewer | `GET …/builty` (stores the signed `builty_front_url` / `erp_builty_front_url`), then the image requests that open those URLs without a token |
| EO-10 ERP invoice link | `GET`, `POST`, `DELETE …/erp-link` **[WRITE]** |
| EO-11 … EO-16 | settings, account, notifications (stores `notification_id`), push registration |
| Support (not called by a screen) | ERP sync and Builty → ERP status/retry |
| Sign out (run last) | `POST /app/auth/logout` — revokes `app_token` |

Each request has the actual responses (TEST records) as saved examples: success, empty and error cases.
The website, customer and admin folders follow.

## 3. On production: read-only only

1. EO-02 Login with a real staff account (this signs that account out of the Android app — use a spare account).
2. Run only GET requests: EO-01, EO-03, EO-04, EO-05/06 (with real ids from EO-03), EO-08 `GET …/builty` and the image requests, EO-13 `GET /app/notifications`.
3. Do **not** run [WRITE] requests on production: they change real orders, push photos to the ERP or mark real notifications read.
4. Finish with Sign out.

## 4. Everything, on a local server

Run the whole `England Orders App — by screen (iOS)` folder against a local copy of the backend with TEST data:

```bash
# run in the folder that contains builty-sample.jpg
npx newman run england-orders-api.postman_collection.json \
  -e england-orders-local.postman_environment.json \
  --folder "England Orders App — by screen (iOS)" \
  --working-dir . \
  --env-var app_username=<local test user> --env-var app_password=<local test password> \
  --env-var fcm_token=test-fcm-token
```

Result on 27 Nov 2026 (local server running this backend, TEST records): **40 requests, 80 assertions, 0 failures**.
On a fresh local database without an ERP connection, `POST /app/erp-sales/sync` answers 503 `erp_not_configured` and the
Builty → ERP retries answer 409/503; their tests accept those documented statuses.

## 5. Error cases worth checking (safe everywhere)

| Request | Expect |
|---|---|
| Any `/app/*` request without a token | 401 `unauthenticated` |
| EO-02 Login with a wrong password | 401 `invalid_credentials` |
| EO-02 Login with an empty body | 422 `validation_failed` with `data.fields` |
| `GET /app/orders/999999` | 404 `order_not_found` |
| `GET /app/orders?tab=today&q=no-such-order-zz` | 200 with `orders: []`, `meta.total: 0` |
| A Builty image URL without its query string | 403 `link_expired` |

## 6. Comparing Postman answers with the iOS models

Paste a response body into a unit test that decodes `AppEnvelope<…Data>` with `EnglandOrdersModels.swift` (the model
of each endpoint is listed in [IOS-DATA-MODELS.md](IOS-DATA-MODELS.md)). All captured responses map onto the models.
