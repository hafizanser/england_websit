# England Orders — iOS Developer Handoff

Everything an iOS developer needs to rebuild the **England Orders** staff app (today an Android/Capacitor app) on iOS,
screen by screen, against the live England backend.

- **API base:** `https://englandwaly.com/api`
- **Swagger:** https://englandwaly.com/api/docs/ (England Orders app endpoints grouped by screen, EO-01 … EO-17)
- **Package version:** 2026.11.27 (Swagger `info.version` is the same)

## Start here

1. **[../ios-apis/](../ios-apis/)** — **screen-wise API docs** (EO-01 … EO-17) with current request/response shapes (`data` array for lists, `data` object for a single order).
2. [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md) — the 17 screens, sheets, dialogs and background flows, with their Screen IDs.
3. [NAVIGATION-FLOW.md](NAVIGATION-FLOW.md) — how the screens connect, routes, tabs and Back behaviour.
4. [SCREEN-TO-API-MAPPING.md](SCREEN-TO-API-MAPPING.md) — which endpoint each screen and each button calls.
5. [IOS-INTEGRATION-GUIDE.md](IOS-INTEGRATION-GUIDE.md) and [EnglandOrdersModels.swift](EnglandOrdersModels.swift) — client architecture and ready Codable models.
6. Import the Postman files from [api/](api/) and walk the screen folders ([POSTMAN-TESTING-GUIDE.md](POSTMAN-TESTING-GUIDE.md)).

## Documents

| File | What it is |
|---|---|
| [../ios-apis/](../ios-apis/) | **Screen-wise API folder** — one doc per screen (method, path, auth, request, response). Prefer this for iOS API wiring. |
| [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md) | Every screen: route, purpose, UI components, data shown, actions, API calls, loading/empty/error/success states, navigation |
| [NAVIGATION-FLOW.md](NAVIGATION-FLOW.md) | Navigation diagram, routes, tabs, Back rules |
| [SCREEN-TO-API-MAPPING.md](SCREEN-TO-API-MAPPING.md) | The required mapping columns (Screen ID, Screen Name, Navigation Route, API Endpoint, Method, Authentication, UI Actions, Response Data), multi-API screens, shared APIs, completeness check |
| [SCREEN-API-MATRIX.csv](SCREEN-API-MATRIX.csv) | The same mapping as CSV |
| [API-MASTER-INVENTORY.md](API-MASTER-INVENTORY.md) | API index: all 123 operations; the 29 app operations with ids A01–A22 / U01–U07, auth, screens, rate limits |
| [API-REQUEST-RESPONSE-EXAMPLES.md](API-REQUEST-RESPONSE-EXAMPLES.md) | Actual requests and responses per screen (TEST records) — success, empty, validation, auth and conflict cases |
| [AUTHENTICATION-AND-SECURITY.md](AUTHENTICATION-AND-SECURITY.md) | Login, token storage (Keychain), session restore, 401 handling, logout, rate limits |
| [IOS-INTEGRATION-GUIDE.md](IOS-INTEGRATION-GUIDE.md) | API client, envelope decoding, error handling, multipart Builty upload, signed image URLs, paging, polling, dates/RTL |
| [IOS-DATA-MODELS.md](IOS-DATA-MODELS.md) + [EnglandOrdersModels.swift](EnglandOrdersModels.swift) | Swift Codable models generated from the OpenAPI schemas (53 structs) and the model of each endpoint |
| [END-TO-END-WORKFLOWS.md](END-TO-END-WORKFLOWS.md) | W01–W14: the exact call sequence of each user journey |
| [POSTMAN-TESTING-GUIDE.md](POSTMAN-TESTING-GUIDE.md) | Importing and running the collection safely |
| [API-GAPS-AND-UNVERIFIED.md](API-GAPS-AND-UNVERIFIED.md) | What is missing for iOS (push), live/repo differences, open points |
| [api/](api/) | `openapi.json`, `openapi.yaml` (OpenAPI 3.0.3), Postman collection + Production/Local environments (no secrets), `screens.json`, `builty-sample.jpg` (test photo for upload requests) |

## Key facts before writing any code

- **Two record kinds, one list.** Website orders (`origin: website`, route `/orders/{id}`) and Accountrix ERP invoices (`origin: erp`, route `/erp-sales/{id}`). Their ids overlap: identify a record by `key` (`web-12` / `erp-12`) or by (`origin`, `id`), and call the endpoint family of its origin.
- **The data is real ERP and website data.** Nothing in the app is seeded or hard-coded; ERP invoices are read-only copies kept in step by the server.
- **Four tabs, all answered by the server:** `today`, `yesterday`, `previous` (previous calendar week, Monday–Sunday), `all`, by order date in Pakistan time. `GET /app/orders` returns the cards, every tab's count and every tab's date range (`meta.ranges`) in one call. Never compute dates from the phone's clock.
- **Mixed invoices:** an ERP invoice lists England lines only; `erp.other_company_lines > 0` means the invoice has other companies' lines, and `total` with `total_scope: whole_invoice` is the whole invoice's total.
- **No prices in the app.** Amounts are present in some responses (`total`, `payment.*`, candidate totals) but the app shows only the payment status badge.
- **Builty** = transport receipt photo, front (required) and back (optional). Upload is multipart with `order_code`; images are read through 30-minute **signed URLs without** the Authorization header.
- **One app session per account:** signing in on iOS revokes the same account's Android token.
- **Envelope:** every `/app/*` response is `{error, message, code, data}`; errors carry a stable `data.reason` and `data.fields` for validation.
- **List vs detail:** `GET /app/orders` → `data` is a **JSON array** (empty `[]`); `meta` / `counts` / `sources` sit beside `data`. Detail / delivery save → `data` is the **order object** (no nested `"order"` key). Full examples: [../ios-apis/](../ios-apis/).

## How this package was verified (27 Nov 2026)

| Check | Result |
|---|---|
| App source audited screen by screen (`mobile-app/src`, v1.8.3 redesign) | 17 screens; every API call of the app (16 client methods + signed image URLs) mapped |
| Every documented endpoint vs `php artisan route:list` | 123 documented = 123 Laravel operations; none missing either way |
| Screen contract test (`tests/Feature/ScreenApiContractTest.php`) | 43 calls across all screens, 356 assertions, passing; its responses are the examples in Swagger, Postman and this package |
| Backend test suite | 84 passed; 1 pre-existing failure in Laravel's stock `ExampleTest` (`GET /` on an API-only app), unrelated |
| OpenAPI JSON + YAML | Valid OpenAPI 3.0.3 (openapi-spec-validator); YAML identical to JSON; all 49 app examples validate against their schemas; no response field undocumented |
| Postman | Collection imported and run with newman against a local server running this backend: 40 requests, 80 assertions, 0 failures |
| Live deploy (27 Nov 2026) | Swagger/OpenAPI/Postman on https://englandwaly.com/api/docs/ byte-identical to [api/](api/) (SHA-256 checked over HTTPS); server-side Yesterday/previous-week lists live and checked read-only; 126 routes, unchanged |
| Swift models | Every field of every captured response maps to a model property; Swift syntax checked with the tree-sitter Swift grammar (no Swift compiler was available to type-check) |

## Safety rules for whoever tests this

- Production holds real customer orders and ERP invoices. On production, use only GET requests and a real staff account; do every write (delivery save, Builty upload, ERP link) on a local server or on a record the business has marked for testing.
- Builty uploads on ERP invoices — and on website orders linked to an ERP invoice — are also sent to the Accountrix ERP.
- Never commit, log or paste tokens or passwords. The Postman environments ship with empty secret values.
