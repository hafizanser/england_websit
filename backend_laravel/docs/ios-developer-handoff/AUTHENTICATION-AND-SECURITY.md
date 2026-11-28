# Authentication and Security

How the England Orders app authenticates today (LIVE-CODE unless marked otherwise), and how to do the same safely on iOS. No real credentials, tokens or PINs appear in this package; use placeholders such as `{{app_username}}`.

## 1. Who can sign in

- Accounts are the **website admin accounts** (table `fmcg_admins`). The same username and password work in the website admin panel.
- Only accounts with `role == "admin"` are accepted. Any other account gets 401 `invalid_credentials`, the same answer as a wrong password (no account enumeration).
- There is no registration, password reset or password change in the app or the staff API. "Forgot password" means contacting the website admin.

## 2. Login request and response

```
POST https://englandwaly.com/api/app/auth/login
Accept: application/json
Content-Type: application/json

{"username": "{{app_username}}", "password": "{{app_password}}"}
```

- The server trims `username`; the password is used as typed. The app trims the username before sending and never trims the password.
- Throttle: 10 requests per minute per IP, then 429 `rate_limited`.
- Success (200): `data.token` and `data.user` {`id`, `username`, `role`}.
- On success the server **deletes every earlier England Orders app token of this admin** (token name `england-orders-app`). Consequences:
  - One active app session per admin account, across Android and iOS. Signing in on iPhone signs the same account out on the Android phone (and the reverse); the other device gets 401 on its next call.
  - The website admin-panel token is a different kind and is not touched.

## 3. Bearer token

- Format: Laravel Sanctum plain-text personal access token, `<numeric id>|<random secret>`. Treat it as an **opaque string**: never parse, shorten or log it.
- Send it on every protected call: `Authorization: Bearer <token>`.
- **No expiry.** The project has no `config/sanctum.php`, so Sanctum's packaged config applies, and it sets `'expiration' => null` (checked in `vendor/laravel/sanctum/config/sanctum.php`; the live server's `config/` folder itself was not listed). A token stays valid until:
  - the user logs out (`POST /app/auth/logout`),
  - the same account signs in again on any device,
  - an administrator deletes it, or the admin account loses the `admin` role or is deleted.
- There is no refresh token and no refresh endpoint. Any 401 means "sign in again".
- Which tokens the middleware accepts (`App\Support\TokenAuth::admin`, LIVE-CODE): **any** Sanctum token whose owner is an `Admin` with role `admin`. In practice this includes a website admin-panel token, but iOS must use only the token from `/app/auth/login`. Logout only revokes app tokens, and the website panel's own login revokes panel tokens.

## 4. Secure storage on iOS

| What | Android today | iOS recommendation |
|---|---|---|
| Token | Capacitor Preferences (app-private SharedPreferences), key `eo.token` | **Keychain**, `kSecClassGenericPassword`, service e.g. `com.englandbymt.orders.auth`, accessibility `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (excluded from backups and device migration) |
| User JSON (`id`, `username`, `role`) | Preferences, key `eo.user` | Keychain next to the token, or `UserDefaults` (not secret, but delete it together with the token) |
| Push device id | Preferences `eo.device.id` (random 32 hex) | Keychain, if push is ever added |
| Theme | localStorage `eo.theme` | `UserDefaults` |
| Remembered order lists (instant repaint) | **In memory only** (lost when the app restarts) | In memory |
| Pending camera capture (restart recovery) | localStorage key `eo:capture` (expires after 6 h) | `UserDefaults` or an app-container file; never a shared container |

Never store the password. Do not put the token in `UserDefaults`, files, the pasteboard, crash reports, analytics or URL query strings.

## 5. Session restoration (app launch)

Same sequence as Android (`state/app.jsx`):

1. Read the token and user from storage.
2. **No token** → show Login.
3. **Token present** → set it on the API client and show the signed-in UI **immediately** with the stored user (no blocking spinner).
4. In the background call `GET /app/auth/me`:
   - 200 → replace the stored user with `data.user`.
   - 401 → global sign-out (section 7) with the "session ended" notice.
   - Network error → ignore and keep the user signed in; the next call decides (screens show their own offline errors).

## 6. Authenticating requests

- Every `/app/*` request except login and the signed image URLs carries `Authorization: Bearer <token>` and `Accept: application/json`.
- Logout carries the bearer token when available (the server answers 200 either way). Android sends this POST **without a body**. The app's own source notes that the live host's firewall answers 406 to a body-less POST; that was not reproduced in this audit, but if it happens the server token is **not** revoked (the phone still forgets it). iOS should send `{}` as the body, which the server ignores.
- **Signed image URLs** (`…/builty/{side}/image?expires=…&signature=…&v=…`) must be loaded **without** the Authorization header. Do not add query parameters to them or re-encode them: the signature covers the path and query exactly as given.
- Use HTTPS only (`englandwaly.com` has a valid certificate; keep App Transport Security at its defaults). Android forbids mixed content; do the same.

## 7. 401 and 403 handling

| Case | Server answer | App behaviour (copy this) |
|---|---|---|
| Token missing, revoked, replaced by a newer sign-in, or not an admin | 401 `unauthenticated` ("Your session has ended. Sign in again.") | Global sign-out: clear token and user, forget push state locally, show Login with the "آپ کا سیشن ختم ہو گیا تھا" notice. No call to logout. |
| Wrong credentials on login | 401 `invalid_credentials` | Stay on Login; show "یوزر نیم یا پاس ورڈ غلط ہے۔". Never trigger the global sign-out for the login call. |
| Signed image URL expired or tampered | 403 `link_expired` | Not an auth problem: fetch fresh links (`GET …/builty` or the detail) and retry once. |
| Image replaced since the link was made | 410 `image_replaced` | Same as 403. |
| Other 403 (not produced by `/app/*` today) | — | Show "آپ کو اس کی اجازت نہیں۔"; do not sign out. |

Make the 401 handler idempotent: several requests can fail at once; sign out once and cancel the rest.

## 8. Logout

`Account → لاگ آؤٹ → confirm`:

1. (Push builds only) `POST /app/devices/unregister {"token": <FCM token>}` while still signed in; ignore errors.
2. `POST /app/auth/logout` with the bearer token and body `{}`; ignore errors (the client treats logout as best effort). Android sends no body here; see section 6 for why iOS should send `{}`.
3. Delete the token and user from storage, clear in-memory caches (order lists, inbox), show Login.

On the server, logout deletes this app token and every push device registered with it.

## 9. Rate limits that affect sign-in and session

| Endpoint | Limit |
|---|---|
| `POST /app/auth/login` | 10/min per IP |
| `POST …/builty/{side}`, `POST`/`DELETE …/erp-link`, `POST /app/devices*`, `POST /app/notifications/read-all` | 30/min |
| `POST …/erp-sync/retry` | 20/min |
| `POST /app/notifications/{id}/read`, signed image GET | 120/min |
| `POST /app/erp-sales/sync` | 6/min per token |

429 answers carry reason `rate_limited`. Do not retry automatically in a loop; show the message and let the user try again.

## 10. Not logging secrets

- Never log the `Authorization` header, request bodies of `/app/auth/login`, the login response body, FCM tokens, or full signed image URLs (the query string is a credential for 30 minutes). The Android app strips URLs from share/download error logs (`classifyFileError`).
- In `URLSession` logging or a network inspector, redact `Authorization`, `password`, `token`, `signature`, `expires`.
- Do not show server `message` strings to users. They are English and meant for logs; map `data.reason` to Urdu text (see [IOS-INTEGRATION-GUIDE.md](IOS-INTEGRATION-GUIDE.md#error-handling)).
- Screenshots and bug reports: redact customer names and phone numbers, which are personal data.

## 11. Data protection rules carried over from the Android app

- The app never shows prices, totals or payment amounts, although some responses contain them (`total`, `payment.amount/paid/remaining`, `candidates[].total`, `erp_link.total`). Keep them out of the UI and out of logs.
- Builty photos shared or downloaded go only where the user chooses (share sheet, Files). Delete temporary shared copies (Android clears its `builty-share` cache folder before each share).
- The `order_code` sent with every write is a safety check against writing to the wrong record. Always send the code that came from the server for that record, never a typed one; the ERP-link confirmation is the one exception, and there it is checked against `invoice_no`.
