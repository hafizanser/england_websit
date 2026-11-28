# End-to-End Workflows

Fourteen user journeys, each as the exact call sequence the Android app makes (traced in source), with the data each step needs from the step before, and the success, failure, refresh and navigation behaviour. API ids (A01–A22) refer to [API-MASTER-INVENTORY.md](API-MASTER-INVENTORY.md); screen ids (EO-01–EO-17) to [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md) and [SCREEN-TO-API-MAPPING.md](SCREEN-TO-API-MAPPING.md).

| # | Workflow | Main calls |
|---|---|---|
| [W01](#w01--app-launch-and-session-restore) | App launch and session restore | A03, A18 |
| [W02](#w02--login) | Login | A01, A04, A18 |
| [W03](#w03--logout) | Logout | (A22), A02 |
| [W04](#w04--session-expired-anywhere) | Session expired anywhere | any → 401 |
| [W05](#w05--order-list-tabs-search-filters-paging-refresh) | Order list: tabs, search, filters, paging, refresh | A04 |
| [W06](#w06--yesterday-and-previous-week-fallback-older-server-only) | Yesterday and Previous week — fallback for an older server only | A04 ×n |
| [W07](#w07--order-or-erp-invoice-detail) | Order or ERP invoice detail | A05 / A06, A13 / A14 |
| [W08](#w08--edit-delivery-details) | Edit delivery details | A07 / A08 |
| [W09](#w09--builty-view-zoom-share-download) | Builty: view, zoom, share, download | A09 / A10, A13 / A14 |
| [W10](#w10--builty-upload-front-required-back-optional) | Builty upload (front required, back optional) | A05 / A06, A11 / A12 |
| [W11](#w11--camera-capture-survives-the-app-being-killed) | Camera capture survives the app being killed | (local), A05 / A06, A11 / A12 |
| [W12](#w12--link--unlink-a-website-order-and-an-erp-invoice) | Link / unlink a website order and an ERP invoice | A15, A16, A17 |
| [W13](#w13--notifications-inbox) | Notifications inbox | A18, A19, A20 |
| [W14](#w14--push-notifications-compiled-out-of-v183) | Push notifications (compiled out of v1.8.3) | A21, A22, A18, A19 |

---

## W01 — App launch and session restore

```
App start
 ├─ read token + user (secure storage)
 ├─ no token ──────────────▶ Login (W02)
 └─ token ──▶ show Orders list immediately with the cached user
              ├─ background: GET /app/auth/me (A03)
              │    ├─ 200 → replace user
              │    ├─ 401 → W04 (sign out, "session ended")
              │    └─ network error → ignore
              ├─ Orders list loads (W05)
              └─ inbox poll starts: GET /app/notifications (A18) now, then every 60 s (W13)
```

- **Needs:** a stored token from W02.
- **Android also:** checks for a camera photo pending from a restart (W11) and the theme.
- **Refresh:** none of its own.

## W02 — Login

```
Login screen
 ├─ local check: username and password not empty (else inline errors, no call)
 ├─ POST /app/auth/login {username, password} (A01)
 │    ├─ 200 → store data.token + data.user → Orders list (W05) + inbox poll (W13)
 │    │         (push builds: register for push, W14)
 │    ├─ 401 invalid_credentials → "یوزر نیم یا پاس ورڈ غلط ہے۔", stay
 │    ├─ 422 → "یوزر نیم اور پاس ورڈ دونوں لکھیں۔"
 │    ├─ 429 → wait-a-minute message
 │    └─ offline / 20 s timeout → connection message
```

- **Side effect:** every other app session of this account ends (one session per account).
- **Navigation after success:** the route that was open before sign-in is shown. That is normally the Orders list (Today); after a session expiry it is the screen the user was on, which then loads again.

## W03 — Logout

```
Account → لاگ آؤٹ → confirm dialog
 ├─ (push builds) POST /app/devices/unregister {token} (A22), errors ignored
 ├─ POST /app/auth/logout (A02), errors ignored   (Android: no body; iOS: send {})
 └─ delete token + user, clear caches → Login
```

- No retry; logout always completes locally.

## W04 — Session expired anywhere

```
Any authenticated call → 401 (reason "unauthenticated")
 ├─ (push builds) forget FCM token on the phone (no server call)
 ├─ delete token + user
 └─ Login with notice "آپ کا سیشن ختم ہو گیا تھا"
```

- **Causes:** the same account signed in on another phone, logout elsewhere, an admin removed the token, or the account lost its admin role.
- The login call is excluded (its 401 is "wrong credentials").

## W05 — Order list: tabs, search, filters, paging, refresh

**Needs:** token.

```
Orders list (tab = today by default)
 ├─ paint a remembered copy of this exact list if it is from the same business day and non-empty
 ├─ GET /app/orders?tab=<tab>&q&status&builty&origin&from&to&page=1&per_page=20 (A04)
 │    (only on an older server without counts.yesterday do tabs yesterday/previous go through W06)
 │    ├─ 200 → check: meta.tab == asked tab (else refuse: "server answered another list")
 │    │         if meta.today changed since last answer → drop every remembered list (midnight PK time)
 │    │         rows = orders; counts = newest counts for this search+filters; heading = meta.total
 │    │         ERP warning when sources.erp.enabled && !sources.erp.ok
 │    └─ error → full error with retry (no rows) / red notice (rows shown); never an empty list
 ├─ tab tap ─────────▶ same call with the new tab, scroll to top
 ├─ search (350 ms) ─▶ same call with q
 ├─ filter apply / chip remove ─▶ same call with the filters
 ├─ scroll near end ─▶ page = meta.page + 1, append rows not already present (by key)
 ├─ refresh button ──▶ page 1
 ├─ every 60 s ──────▶ page 1, only if visible, scrollY < 200 and online
 └─ app foreground ──▶ page 1
```

- **Cancel stale requests:** a new request cancels the previous one; an answer for a list that is no longer on screen is dropped. Counters are replaced only by a newer request's answer.
- **Tab badges:** the open tab shows `meta.total` of the rows on screen; the others show the newest `counts`. Unknown counts show a placeholder, never 0.
- **Navigation:** tapping a card goes to `/orders/{id}` (website) or `/erp-sales/{id}` (ERP), passing `code`. The card's Builty button goes straight to the viewer (front saved) or the upload screen.

## W06 — Yesterday and Previous week (fallback, older server only)

**Since 27 Nov 2026 the live server answers `tab=yesterday` and `tab=previous` (previous calendar week, Monday–Sunday) itself**, with `counts.yesterday` and `meta.ranges`. iOS can simply call `GET /app/orders?tab=yesterday|previous` (W05) and does not need this workflow. It is kept for reference because Android v1.8.3 still contains it: an older server's tabs are `today`, `tomorrow`, `previous` (every day before today) and `all`, and the app builds the two lists itself from that `previous` list (`lib/orderLists.js`), switching off as soon as an answer has `counts.yesterday`.

**Detection:** an answer whose `counts` has **no** `yesterday` key comes from the older server. Remember that for the session.

**Unknown tab trap (older server):** `GET /app/orders?tab=yesterday` is answered with the **Today** list (unknown tabs fall back to `today`, so `meta.tab` is `"today"`). Android's very first request for a built tab hits exactly this; it discards that answer (it only uses it to detect the older server) and builds the list instead. On iOS, either detect the server first with a Today/All request, or always reject an answer whose `meta.tab` differs from the tab asked for (Android shows an error in that case).

**Algorithm:**

```
filters = q, status, builty, origin, from, to   (same as the visible list)

scan(filters):
  rows = []
  for page in 1...40:
      r = GET /app/orders?tab=previous&<filters>&page=<page>&per_page=50
      require r.meta.tab == "previous" and r.meta.today (else error)
      if first page: today = r.meta.today; ranges = rangesFor(today)
      rows += r.orders
      stopBefore = (earliest of ranges.previous.from, ranges.yesterday.from) − 1 day
      lastDate = r.orders.last.order_date ?? r.orders.last.effective_date
      if !(r.meta.has_more) or r.orders.isEmpty or lastDate < stopBefore: return (first r, rows, ranges)
  error "too many earlier orders — see All"

rangesFor(today):                       // pure date arithmetic on "YYYY-MM-DD"
  monday    = today − weekday(today)     // weekday: Monday = 0
  yesterday = { from: today−1, to: today−1 }
  previous  = { from: monday−7, to: monday−1 }      // last calendar week, Mon–Sun

list(tab ∈ {yesterday, previous}) = rows where ranges[tab].from <= order_date <= ranges[tab].to
counts.yesterday / counts.previous = sizes of those two lists
paginate the built list locally (20 per page)
```

- **Today / All on the older server:** use the server's answer as it is, and run `scan` once to add `counts.yesterday` and `counts.previous`. If the scan fails, Today / All are still shown, but the Yesterday and Previous-week tabs are **hidden** (Android shows only tabs whose count is known) until a later scan succeeds; an open built tab stays visible and shows its error.
- **Monday overlap:** on a Monday, yesterday (Sunday) is the last day of the previous week, so Sunday's orders appear in both Yesterday and Previous week. The PC (undeployed) server uses the same ranges.
- **Re-use:** a scan for the same filters is shared for 15 s; the refresh button forces a new scan.
- **Why `stopBefore` is one day earlier:** website orders in the server's `previous` list are sorted by their UTC day, which can be one day earlier than their Pakistan order date.
- **Never** use the phone's clock for the ranges; `meta.today` is the business day.
- **No Tomorrow tab:** the app ignores `counts.tomorrow`.

## W07 — Order or ERP invoice detail

**Needs:** `origin`, `id` (and `code` for the title) from the list, a notification route, or the restart recovery.

```
GET /app/orders/{id}          (origin website, A05)
GET /app/erp-sales/{id}       (origin erp, A06)
 ├─ 200 → render data.order: summary, payment (ERP), date hero (order_date vs today),
 │         customer, items, delivery, Builty thumbnails (signed paths → A13/A14),
 │         ERP link card (website) / invoice details (ERP), note + history
 ├─ 404 order_not_found → error ("…نہیں ملی۔ ہو سکتا ہے ERP میں حذف ہو گئی ہو۔" for ERP)
 └─ other → error with retry; on refresh failure keep the old data with a notice
```

- **Refresh:** app-bar button (quiet reload). Coming back from the upload or link screens re-opens the route, which reloads.
- **Navigation:** Builty → W09 / W10; ERP link (website) → W12; call → dialler.

## W08 — Edit delivery details

**Needs:** the loaded detail (`id`, `code`, `origin`, current values).

```
Delivery card → تبدیل کریں → sheet (date, Pandi, Adda)
 └─ محفوظ کریں (enabled only when something changed)
      PATCH /app/orders/{id}/delivery      or   PATCH /app/erp-sales/{id}/delivery
      {order_code: <record code>, delivery_date: "YYYY-MM-DD" | "", pandi_name, adda_name}
       ├─ 200 → replace the whole detail with data.order, close sheet, toast
       ├─ 422 → data.fields.<field> under the field
       ├─ 409 order_mismatch → error line (the record changed; reload)
       └─ other → error line, sheet stays open
```

- Leaving with unsaved edits asks for confirmation.
- Only `fmcg_order_deliveries` / `fmcg_erp_sale_deliveries` change; the order and the ERP invoice never change.
- Android sends all three fields (current values) on every save; the server trims names and collapses spaces.

## W09 — Builty: view, zoom, share, download

**Needs:** `origin`, `id`.

```
GET …/builty (A09 / A10) → order_code + builty with 30-minute signed paths
 ├─ each saved side: image = GET <API base><path> (A13 / A14, no auth header)
 │    └─ load error (first time) → GET …/builty again → new paths → retry
 ├─ tap image → zoom viewer (local)
 ├─ share (one side / all) → download each image natively → share sheet with the files
 │    └─ 403 / 410 / expired → GET …/builty again → share once more; else toast
 └─ download → save to Documents/England Orders/<code>-builty-<side>.<ext> → toast with location
      └─ failure → toast, refresh links
```

- File names: `<code with only A–Z a–z 0–9 ->-builty-<front|back>.<jpg|png|webp>`.
- iOS equivalent of the Android behaviour: `UIActivityViewController` with file URLs from a temporary directory (deleted afterwards), and "save" via `UIDocumentPickerViewController` (export) or the photo library. See the integration guide.

## W10 — Builty upload (front required, back optional)

**Needs:** `origin`, `id`; the screen loads the record itself.

```
GET /app/orders/{id} or /app/erp-sales/{id} (A05 / A06) → code, customer, current builty
 ├─ pick camera / gallery per side → prepare on device (≤2000 px JPEG q0.85, ≤10 MB) → preview
 └─ Save (needs a front: saved before or picked now)
      for side in [front, back] where a new photo is picked:
         if side == back and the front just failed and no front is saved → stop
         POST …/builty/{side}  multipart {order_code: code, image: <JPEG "<code>-<side>.jpg">} (A11 / A12)
          ├─ 201 and data.order_id == id and data.builty.<side>.uploaded → slot "saved"
          └─ else → slot error (order_mismatch, image_*, rate_limited, storage_failed, offline, 120 s timeout)
      all sent OK:
         front saved → toast → replace this screen with the Builty viewer (W09)
         only back saved → toast "سامنے کی تصویر ابھی باقی ہے", stay
```

- **Server afterwards:** an ERP invoice's photo, or a linked website order's photo, is sent to the ERP after the response; the app does not wait or poll for it.
- **Leaving with unsaved photos** asks for confirmation.
- The same photo may be uploaded again or for both sides; there is no duplicate check.

## W11 — Camera capture survives the app being killed

Android can kill the app while the camera is open. Before opening the camera the app remembers `{route, id, origin, code, side, list}`. On the next start, if the native camera plugin has a pending photo less than 6 hours old for that context, the app navigates **list → detail → upload** and attaches the photo to the same side of the same record (only if id and origin match). The photo is forgotten once saved, removed or abandoned. No extra API calls: the upload screen loads as in W10.

On iOS the camera runs in-process (`UIImagePickerController` / `AVCapture`), so this recovery is usually unnecessary. If you use an external flow, persist the same context.

## W12 — Link / unlink a website order and an ERP invoice

**Needs:** website order `id` and `code` (detail screen). ERP invoices have no link screen.

```
GET /app/orders/{id}/erp-link (A15)
 ├─ erp_link != null → show link card (invoice, customer, date, sync front/back, warnings)
 │     └─ لنک ہٹائیں → confirm → DELETE /app/orders/{id}/erp-link {order_code} (A17)
 │            ├─ 200 → link removed; toast lists sent_to_erp sides; GET erp-link again (A15)
 │            └─ error → toast
 └─ erp_link == null → candidates (≤20); search q (300 ms) → GET erp-link?q= (A15)
       └─ pick candidate → user types its invoice number → must equal candidate.invoice_no
            POST /app/orders/{id}/erp-link {order_code, erp_sale: candidate.id, invoice_no: typed} (A16)
              ├─ 201 / 200 → show link card, toast
              └─ 409 invoice_mismatch | order_linked | sale_linked | order_mismatch, 404 sale_not_found, 422 → toast
```

- After linking, the server sends the order's existing Builty photos to that ERP invoice (in the background).
- Returning to the detail screen reloads it, so its ERP card updates.

## W13 — Notifications inbox

```
Signed in:
  GET /app/notifications (A18) now, every 60 s in the foreground, on resume, on screen open, on refresh
    ├─ 200 → replace the list (de-duplicate by id), unread → bottom-nav badge
    ├─ first answer 404 → "unavailable": hide the Notifications tab
    └─ error → keep the old list with a warning (or error + retry when empty)
  Never two requests at once; drop answers that arrive after sign-out / another sign-in.

Tap unread row → mark read locally → POST /app/notifications/{id}/read {} (A19)
   ├─ 200 → keep
   ├─ 404 → remove the row
   └─ error → back to unread + toast
  then open route if "/orders/<id>" or "/erp-sales/<id>" (→ W07), else stay

سب کو پڑھا ہوا نشان کریں → all read locally → POST /app/notifications/read-all {} (A20)
   └─ error → restore previous state + toast
```

- The inbox is per admin: rows are shared, read state belongs to the signed-in admin.

## W14 — Push notifications (compiled out of v1.8.3)

Present in the code (`lib/push.js`, `components/PushBridge.jsx`) but **disabled** in the shipped build (`VITE_FCM_ENABLED` empty). For reference:

```
After sign-in: ask notification permission → create channel "orders" → FCM register
  → POST /app/devices {token, platform:"android", device_id, app_version} (A21)  (also on every token refresh)
Push while open → refresh inbox (A18) + toast with the push title
Push tapped → (sign in first if needed) → GET /app/notifications (A18) → POST …/{notification_id}/read (A19)
  → open data.route if it is a record route, else /notifications
Logout → POST /app/devices/unregister {token} (A22) → delete FCM token
401 → delete FCM token locally (no server call)
```

Push payload data: `{notification_id, route, type}` plus a title. **iOS push is not supported by the backend** (`platform` must be `android`, FCM only); see [API-GAPS-AND-UNVERIFIED.md](API-GAPS-AND-UNVERIFIED.md#2-missing-apis-and-backend-changes-needed-for-ios).
