# App Screen Inventory — England Orders (iOS handoff)

Audited screen by screen from the current app source (`mobile-app/src`, v1.8.3 with the 26 Nov 2026 redesign) on 27 Nov 2026. Every screen, sheet, dialog and background flow has a unique **Screen ID** (EO-01 … EO-17) used everywhere in this package, in Swagger (`x-screens`, screen tags) and in the Postman folders.

**Total: 17 screens** — 11 full screens, 3 sheets/overlays (EO-04, EO-07, EO-14), 1 dialog set (EO-15), 2 background flows (EO-16, EO-17).

| ID | Screen | Route | Purpose |
|---|---|---|---|
| [EO-01](#eo-01) | Splash / session restore | `(app start)` | Restores the saved token and checks it; 401 → EO-02 with the session-expired notice. |
| [EO-02](#eo-02) | Login | `(no token)` | Username + password sign-in (admin-role accounts only). |
| [EO-03](#eo-03) | Orders home (Today / Yesterday / Previous / All) | `/?tab=today\|yesterday\|previous\|all&q=…` | Header (refresh, settings gear with unread dot), search, bottom tab bar with server counts, order/invoice cards, infinite scroll, 60 s auto-refresh, ERP-offline notice. |
| [EO-04](#eo-04) | Filter sheet | `/ (bottom sheet)` | Delivery-date quick chips and from/to, Builty, origin and status filters — all applied by the server. |
| [EO-05](#eo-05) | Website order detail | `/orders/:id` | Status band, customer, products, delivery, Builty tiles, ERP link section, note, history. |
| [EO-06](#eo-06) | ERP sale detail | `/erp-sales/:id` | Same layout for an ERP invoice: England lines only, whole-invoice total flag, payment badge, ERP fields. |
| [EO-07](#eo-07) | Delivery edit sheet | `/orders/:id · /erp-sales/:id (bottom sheet)` | Delivery date, Pandi and Adda; unsaved-changes guard. |
| [EO-08](#eo-08) | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | Front/back photo, zoom, download, replace, WhatsApp share. |
| [EO-09](#eo-09) | Builty upload | `/orders/:id/builty/upload · /erp-sales/:id/builty/upload` | Camera or gallery, front first then back, progress, retry. |
| [EO-10](#eo-10) | ERP invoice link | `/orders/:id/erp-link` | Search ERP invoices, confirm by typing the invoice number, link / unlink (website orders only). |
| [EO-11](#eo-11) | Settings | `/settings` | Account, notifications (with unread badge), theme, logout. |
| [EO-12](#eo-12) | My account | `/account` | Username and role from the server, app version, England phones, server, logout. |
| [EO-13](#eo-13) | Notifications | `/notifications` | Inbox, open target order, mark one / all read. |
| [EO-14](#eo-14) | Builty share sheet | `(sheet on EO-08)` | Previews photos + order text, then the phone's share list (WhatsApp). |
| [EO-15](#eo-15) | Dialogs & toasts | `(overlays)` | Call confirm, logout confirm, ERP unlink confirm, unsaved changes, discard photo. |
| [EO-16](#eo-16) | Push registration & push tap | `(background)` | Registers the FCM token; a tapped push marks its inbox row read and opens its route. |
| [EO-17](#eo-17) | Camera capture restore | `(Android background)` | If Android kills the app during the camera, the photo is reattached on EO-09 — no extra API. |

---

## EO-01

### Splash / session restore

- **Route:** `(app start)`
- **Source:** `src/App.jsx (Screens, splash), src/state/app.jsx (AuthProvider)`
- **Purpose:** Restores the saved token and checks it; 401 → EO-02 with the session-expired notice.

**UI components**

- Splash: logo, app name, subtitle, spinner

**Data displayed**

- data.user (id, username, role)

**User actions**

- None (automatic)

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/auth/me` | Validates the token kept in secure storage. 200 → user saved, go to EO-03. 401 → token removed, go to EO-02 with the session-expired notice. Network error → keep the stored user and open EO-03 (lists then show their own error/retry). |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Splash with spinner until the check finishes. | — | 401 → EO-02 (expired notice). Other errors keep the stored session. | EO-03 opens; push registration (EO-16) starts. |

**Navigates to:** EO-03 (signed in), EO-02 (no token / 401)

---

## EO-02

### Login

- **Route:** `(no token)`
- **Source:** `src/screens/Login.jsx`
- **Purpose:** Username + password sign-in (admin-role accounts only).

**UI components**

- Logo + brand title
- Session-expired notice (after a 401)
- Username field
- Password field with show/hide
- Sign-in button (busy state)
- Inline form error

**Data displayed**

- data.token
- data.user (id, username, role)

**User actions**

- Show/hide password (no API)
- Sign in → POST /app/auth/login

**API calls**

| Endpoint | Request / why |
|---|---|
| `POST /app/auth/login` | Body {username, password}. Store `data.token` in the Keychain; one app session per account (signing in elsewhere revokes this token). |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Button busy, fields disabled. | Empty fields → 422 `validation_failed` with `data.fields`; show the message under the form. | 401 `invalid_credentials` → 'wrong username or password'; 429 → wait; network → retry message. | EO-03. |

**Navigates to:** EO-03

---

## EO-03

### Orders home (Today / Yesterday / Previous / All)

- **Route:** `/?tab=today|yesterday|previous|all&q=…`
- **Source:** `src/screens/Orders.jsx, src/components/OrderCard.jsx, src/components/Contact.jsx, src/lib/orderLists.js`
- **Purpose:** Header (refresh, settings gear with unread dot), search, bottom tab bar with server counts, order/invoice cards, infinite scroll, 60 s auto-refresh, ERP-offline notice.

**UI components**

- Header: logo, brand title, refresh button, settings gear with unread dot
- Search field (customer name, phone, order or invoice number) with clear
- Filter button with active-filter count
- List head: tab title, date range text from meta.ranges, order count pill
- Active filter chips + 'clear filters and search'
- ERP-offline notice
- Order / ERP invoice cards: customer name, Adda, city, payment badge (ERP), order/invoice number chip, call + WhatsApp buttons, product lines, Builty line, day label
- Skeleton cards, empty state per tab, error state with retry, inline error notice when rows exist
- Infinite scroll sentinel and 'that's all' end note
- Bottom tab bar: آج کے آرڈر / گزشتہ کل / پچھلے آرڈر / تمام آرڈر with server counts

**Data displayed**

- data.orders[] (key, id, origin, code, status, order_date, customer.name/phone/city, adda_name, items[], items_count, builty.front/back.uploaded, builty.complete, payment.status)
- data.counts.today / yesterday / previous / all
- data.meta (tab, today, page, last_page, total, has_more, ranges)
- data.sources.erp (enabled, ok)
- notifications: data.unread (gear dot)

**User actions**

- Switch tab → GET /app/orders?tab=…&page=1
- Type search (debounced 350 ms) → GET /app/orders?q=…
- Refresh button / app returns to foreground / every 60 s at the top → GET /app/orders (page 1)
- Scroll to end → GET /app/orders?page=n+1
- Open card → EO-05 or EO-06
- Call → EO-15 call-confirm dialog → phone dialler (no API)
- WhatsApp → wa.me link (no API)
- Filter button → EO-04
- Gear → EO-11
- Empty search result with matches in All → 'see in All' switches tab
- Android back: clears search/filters, then returns to Today, then leaves the app

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/orders` | One call per tab/search/filter/page; it carries the cards, all four tab counts, the business day and every tab's date range — the screen needs nothing else. |
| `GET /app/notifications` | Polled every 60 s while signed in (NotificationsProvider) for the unread dot on the gear; shared with EO-11 and EO-13. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| 3 skeleton cards (a remembered list paints instantly while it refreshes). Count pill and tab badges show placeholders, never 0, until answered. | Per-tab empty text; with search/filters: 'nothing found' + clear button, or 'N found in All' when counts.all > 0. | Error state with retry (no rows) or an inline notice (rows kept). A list answered for another tab (meta.tab ≠ tab) is refused. | Cards + counts; 'that's all' when has_more is false. |

**Navigates to:** EO-04 (filter), EO-05 / EO-06 (card), EO-11 (gear), EO-15 (call confirm)

---

## EO-04

### Filter sheet

- **Route:** `/ (bottom sheet)`
- **Source:** `src/screens/Orders.jsx (FilterSheet)`
- **Purpose:** Delivery-date quick chips and from/to, Builty, origin and status filters — all applied by the server.

**UI components**

- Bottom sheet 'فلٹر'
- Delivery date: quick chips (today, yesterday, last 7 days, this month — from meta.today), from/to date fields, from>to error
- Builty segment: all / uploaded / partial / pending
- Origin segment: all / website / ERP
- Status chips: all + pending, confirmed, packed, shipped, delivered, cancelled
- Buttons: clear all, apply

**Data displayed**

- meta.today (quick chip dates)

**User actions**

- Apply → EO-03 reloads GET /app/orders with status, builty, origin, from, to
- Clear all (local)
- Close sheet

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/orders` | Same endpoint as EO-03 with the filter parameters; the server filters, so paging and counts stay correct. There is no payment or city filter on the server, so the app offers none. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| EO-03 loading state after apply. | EO-03 'nothing found' state. | Local: 'from' after 'to' disables Apply. | Sheet closes; chips appear on EO-03. |

**Navigates to:** EO-03

---

## EO-05

### Website order detail

- **Route:** `/orders/:id`
- **Source:** `src/screens/OrderDetail.jsx`
- **Purpose:** Status band, customer, products, delivery, Builty tiles, ERP link section, note, history.

**UI components**

- App bar with back, title, #code
- Status band (status pill, order date / placed time, source)
- Customer card: name, phone with call + WhatsApp, address, city
- Products (collapsible): name, sub, unit, qty
- Delivery card: delivery date, Pandi, Adda, edit button
- Builty tiles: front/back thumbnails or 'add' tiles
- ERP invoice card (website orders): linked invoice + sync state, or 'link to ERP invoice' button
- Note
- History (status changes)

**Data displayed**

- data.order: id, code, origin, status, source, placed_at, order_date, effective_date, today, customer.{name,phone,address,city}, items[], items_count, delivery_date, pandi_name, adda_name, builty.{front,back}.{uploaded,url,uploaded_at}, builty.complete, erp_link.{invoice_no,sync,sale_date,erp_unavailable}, note, history[]

**User actions**

- Back
- Call / WhatsApp (EO-15, no API)
- Edit delivery → EO-07
- Builty tile → EO-08 (uploaded) or EO-09 (missing)
- Link / manage ERP invoice → EO-10
- Pull/refresh on return

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/orders/{id}` | One call returns every section, Builty thumbnails included (signed `url`s). No separate Builty call is needed for the tiles. |
| `GET /app/orders/{id}/builty/{side}/image` | Thumbnail bytes, loaded from `builty.{side}.url` with no Authorization header. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Skeleton cards. | Missing values show 'درج نہیں' (not entered); no Builty → add tiles. | 404 `order_not_found` / network → error state with retry. | All sections filled. |

**Navigates to:** EO-07, EO-08, EO-09, EO-10, EO-03 (back)

---

## EO-06

### ERP sale detail

- **Route:** `/erp-sales/:id`
- **Source:** `src/screens/OrderDetail.jsx (origin=erp)`
- **Purpose:** Same layout for an ERP invoice: England lines only, whole-invoice total flag, payment badge, ERP fields.

**UI components**

- Same layout as EO-05
- Payment band/badge (paid / partial / unpaid)
- ERP fields: invoice no, offline no, vehicle
- Mixed-invoice note when other companies' lines exist (England lines only are listed)
- Pandi/Adda 'from ERP' markers
- No ERP-link section (an ERP sale is its own invoice)

**Data displayed**

- data.order (as EO-05) + erp.{invoice_no, offline_no, vehicle, other_company_lines, pandi_phone, synced_at}, pandi_from_erp, adda_from_erp, payment.status, total_scope, items[].{qty_text,bonus,urdu_name}

**User actions**

- As EO-05 except ERP link

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/erp-sales/{id}` | One call for the whole screen. |
| `GET /app/erp-sales/{id}/builty/{side}/image` | Thumbnail bytes via the signed `url`. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Skeleton cards. | As EO-05. | 404 `order_not_found` when the ERP no longer lists the sale. | All sections filled. |

**Navigates to:** EO-07, EO-08, EO-09, EO-03 (back)

---

## EO-07

### Delivery edit sheet

- **Route:** `/orders/:id · /erp-sales/:id (bottom sheet)`
- **Source:** `src/screens/OrderDetail.jsx (DeliverySheet)`
- **Purpose:** Delivery date, Pandi and Adda; unsaved-changes guard.

**UI components**

- Bottom sheet 'ڈیلیوری کی معلومات'
- Delivery date field
- Pandi name field
- Adda name field
- Back / Save buttons (Save enabled only when changed)
- Field errors
- Unsaved-changes confirm (EO-15)

**Data displayed**

- data.order after save (the detail is replaced by the answer)

**User actions**

- Save → PATCH …/delivery with only the changed keys + order_code
- Close with changes → confirm dialog

**API calls**

| Endpoint | Request / why |
|---|---|
| `PATCH /app/orders/{id}/delivery` | Website order. Body {order_code, delivery_date?, pandi_name?, adda_name?}; empty string clears a value. |
| `PATCH /app/erp-sales/{id}/delivery` | ERP sale (stored in England only; the ERP invoice is never changed). order_code = invoice number. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Save button busy. | — | 422 `validation_failed` → `data.fields.<name>` under the field; 409 `order_mismatch` → nothing saved. | Toast 'saved'; EO-05/EO-06 re-rendered from `data.order`. |

**Navigates to:** EO-05 / EO-06

---

## EO-08

### Builty viewer

- **Route:** `/orders/:id/builty · /erp-sales/:id/builty`
- **Source:** `src/screens/BuiltyViewer.jsx, src/lib/builty.js`
- **Purpose:** Front/back photo, zoom, download, replace, WhatsApp share.

**UI components**

- App bar with #code
- Front/back switch
- Photo with pinch zoom
- Status line (uploaded / missing, uploaded time)
- Download button
- WhatsApp share button → EO-14
- Replace / add photo → EO-09

**Data displayed**

- data.builty.{front,back}.{uploaded,url,url_expires_at,mime,width,height,sha256,uploaded_at}
- order (for share text): code, customer.name/city, adda_name, pandi_name, delivery_date

**User actions**

- Switch side (local)
- Download → saves the image bytes to Photos/Files
- Share → EO-14
- Replace → EO-09

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/orders/{id}/builty \| GET /app/erp-sales/{id}/builty` | Fresh signed URLs for both sides (they expire after 30 minutes). |
| `GET …/builty/{side}/image` | Image bytes from `url`, no Authorization header; 403 = link expired → call the Builty endpoint again; 410 = replaced. |
| `GET /app/orders/{id} \| GET /app/erp-sales/{id}` | Order details for the share text (the Builty response has only the code). |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Spinner in the photo area. | Missing side: 'not added yet' + add button. | Error state with retry; download errors as toasts (permission / failed). | Photo shown. |

**Navigates to:** EO-09, EO-14, EO-05 / EO-06 (back)

---

## EO-09

### Builty upload

- **Route:** `/orders/:id/builty/upload · /erp-sales/:id/builty/upload`
- **Source:** `src/screens/BuiltyUpload.jsx, src/lib/capture.js, src/lib/image.js`
- **Purpose:** Camera or gallery, front first then back, progress, retry.

**UI components**

- App bar with #code and guarded back
- Order summary (customer, invoice/order number)
- Front slot (required) and back slot (optional): camera button, gallery button, preview, remove, state (uploaded / to save / saved)
- Per-slot progress and error
- Save button (needs a front photo)

**Data displayed**

- order (code, customer) from the detail call
- upload answer: data.side, data.builty.{front,back}.uploaded

**User actions**

- Take photo / pick from gallery (local, resized to ≤ 2000 px JPEG)
- Remove photo (local)
- Save → POST …/builty/front then …/builty/back (multipart)
- Back with unsaved photos → EO-15 confirm

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/orders/{id} \| GET /app/erp-sales/{id}` | Order summary and the order_code that every upload must send. |
| `POST /app/orders/{id}/builty/{side} \| POST /app/erp-sales/{id}/builty/{side}` | multipart: order_code + image. Front first; back optional. Replacing keeps the old photo in history. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Per-slot progress bar; Save busy. | Save disabled until a front photo is chosen. | 422 image errors (`image_too_large`, `image_invalid`, …) on the slot; 409 `order_mismatch`; network → retry. | Toast; goes to EO-08 (replace) when both sides are saved. |

**Navigates to:** EO-08, EO-05 / EO-06 (back)

---

## EO-10

### ERP invoice link

- **Route:** `/orders/:id/erp-link`
- **Source:** `src/screens/ErpLink.jsx`
- **Purpose:** Search ERP invoices, confirm by typing the invoice number, link / unlink (website orders only).

**UI components**

- App bar with #code
- Current link card (invoice, sync state) with unlink button
- Search field (invoice no, customer name or phone)
- Candidate list (invoice no, customer, city, date)
- Confirm field: type the invoice number
- Link button (enabled only when the typed number matches)

**Data displayed**

- data.erp_link (invoice_no, sync.front/back, sale_date)
- data.candidates[] (id, invoice_no, customer_name, customer_phone, city, sale_date, linked_here)

**User actions**

- Search → GET …/erp-link?q=
- Pick candidate (local)
- Link → POST …/erp-link
- Unlink → EO-15 confirm → DELETE …/erp-link

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/orders/{id}/erp-link` | Current link + up to 20 candidates. |
| `POST /app/orders/{id}/erp-link` | Body {order_code, erp_sale, invoice_no}; 201 linked, 200 already linked. Builty photos are then pushed to that ERP sale by the server. |
| `DELETE /app/orders/{id}/erp-link` | JSON body {order_code}. `sent_to_erp` lists sides already in the ERP (they stay there). |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Skeleton cards; Link busy. | 'No ERP invoice found' — change the search. | 409 `invoice_mismatch` / `order_linked` / `sale_linked`, 404 `sale_not_found` → toast; list error → retry. | Toast; back to EO-05. |

**Navigates to:** EO-05, EO-15

---

## EO-11

### Settings

- **Route:** `/settings`
- **Source:** `src/screens/Settings.jsx`
- **Purpose:** Account, notifications (with unread badge), theme, logout.

**UI components**

- App bar 'ترتیبات'
- Row: my account → EO-12
- Row: notifications with unread badge → EO-13
- Theme choice: light / dark / follow phone (stored on the phone)
- Logout button

**Data displayed**

- user (from EO-01/EO-02)
- notifications data.unread

**User actions**

- Open account / notifications
- Change theme (local)
- Logout → EO-15 confirm → POST /app/devices/unregister (if push registered) + POST /app/auth/logout

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/notifications` | Unread badge (shared poll). |
| `POST /app/auth/logout` | Revokes the token; always 200. |
| `POST /app/devices/unregister` | Only when this phone registered a push token. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| — | No badge when unread = 0. | Logout never blocks: local sign-out happens even if the request fails. | EO-02. |

**Navigates to:** EO-12, EO-13, EO-02 (after logout)

---

## EO-12

### My account

- **Route:** `/account`
- **Source:** `src/screens/Account.jsx`
- **Purpose:** Username and role from the server, app version, England phones, server, logout.

**UI components**

- Profile header (username)
- Account info: username, role
- About: app version, England phone numbers (app constants), server host
- Logout button

**Data displayed**

- user.username, user.role (from /app/auth/me or login)

**User actions**

- Logout (as EO-11)

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/auth/me` | The user shown is the one the server returned at launch/sign-in; no extra call is needed on open. |
| `POST /app/auth/logout` | As EO-11. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| — | '—' for a missing value. | As EO-11. | EO-02 after logout. |

**Navigates to:** EO-11 (back), EO-02

---

## EO-13

### Notifications

- **Route:** `/notifications`
- **Source:** `src/screens/Notifications.jsx, src/lib/inbox.js, src/state/notifications.jsx`
- **Purpose:** Inbox, open target order, mark one / all read.

**UI components**

- App bar with unread count and refresh
- 'Mark all read' button
- Notification rows (title, body, time, unread style)
- Empty and error states

**Data displayed**

- data.notifications[] (id, type, title, body, route, read, createdAt)
- data.unread

**User actions**

- Open row → POST /app/notifications/{id}/read (if unread) → navigate to its route (EO-05/EO-06)
- Mark all → POST /app/notifications/read-all
- Refresh → GET /app/notifications

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET /app/notifications` | Latest 100 with this user's read state. |
| `POST /app/notifications/{id}/read` | Idempotent. |
| `POST /app/notifications/read-all` | Returns `marked`. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Spinner on first load. | 'No notifications yet'. | Error state with retry; failed mark-read → toast (row stays unread). | List. |

**Navigates to:** EO-05 / EO-06 (row route), EO-11 (back)

---

## EO-14

### Builty share sheet

- **Route:** `(sheet on EO-08)`
- **Source:** `src/screens/BuiltyViewer.jsx (share sheet), src/lib/builty.js (shareImages)`
- **Purpose:** Previews photos + order text, then the phone's share list (WhatsApp).

**UI components**

- Sheet 'واٹس ایپ پر بھیجیں'
- Photo previews
- Share text preview (order/invoice no, customer, city, Adda, Pandi, delivery date)
- Send button (busy)

**Data displayed**

- builty side urls (EO-08)
- order details (EO-08's detail call)

**User actions**

- Send → downloads the photos and opens the system share sheet (WhatsApp)

**API calls**

| Endpoint | Request / why |
|---|---|
| `GET …/builty/{side}/image` | Bytes of each saved side (signed URL). |
| `GET /app/orders/{id} \| GET /app/erp-sales/{id}` | Already loaded by EO-08. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Send busy 'getting ready…'. | Send disabled when no side is saved. | Toast with the share/download error. | System share sheet. |

**Navigates to:** EO-08

---

## EO-15

### Dialogs & toasts

- **Route:** `(overlays)`
- **Source:** `src/components/ui.jsx (Dialog, Toast), Contact.jsx, Account.jsx, ErpLink.jsx, OrderDetail.jsx, BuiltyUpload.jsx`
- **Purpose:** Call confirm, logout confirm, ERP unlink confirm, unsaved changes, discard photo.

**UI components**

- Call confirm (name, number, invoice · city)
- Logout confirm
- ERP unlink confirm
- Unsaved delivery changes confirm
- Discard unsaved Builty photos confirm
- Toasts (info / ok / error)

**Data displayed**

- None of their own

**User actions**

- Confirm / cancel

**API calls**

| Endpoint | Request / why |
|---|---|
| `POST /app/auth/logout` | After the logout confirm. |
| `DELETE /app/orders/{id}/erp-link` | After the unlink confirm. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| Confirm button busy where it calls an API. | — | Toast. | Toast / navigation. |

**Navigates to:** Back to the calling screen

---

## EO-16

### Push registration & push tap

- **Route:** `(background)`
- **Source:** `src/lib/push.js, src/components/PushBridge.jsx`
- **Purpose:** Registers the FCM token; a tapped push marks its inbox row read and opens its route.

**UI components**

- No UI (in-app toast when a push arrives while open)

**Data displayed**

- push payload data: notification_id, route, type

**User actions**

- Register token after sign-in → POST /app/devices
- Tap a push → POST /app/notifications/{id}/read → open its route
- Logout → POST /app/devices/unregister

**API calls**

| Endpoint | Request / why |
|---|---|
| `POST /app/devices` | {token, platform, device_id, app_version}. Today the server accepts platform `android` only — see API-GAPS (iOS push). |
| `POST /app/devices/unregister` | {token}. |
| `POST /app/notifications/{id}/read` | When a push is tapped. |

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| — | Push is compiled out unless the build has Firebase (v1.8.3 ships with it off); the 60 s inbox poll covers it. | Registration errors are ignored (retried on next launch). | — |

**Navigates to:** EO-05 / EO-06 (push route)

---

## EO-17

### Camera capture restore

- **Route:** `(Android background)`
- **Source:** `src/App.jsx (CaptureRestore), src/lib/capture.js`
- **Purpose:** If Android kills the app during the camera, the photo is reattached on EO-09 — no extra API.

**UI components**

- No UI of its own

**Data displayed**

- The photo and the context saved before the camera opened

**User actions**

- On restart: navigate list → detail → EO-09 and reattach the photo

**API calls**

None — this flow uses data already on the phone.

**States**

| Loading | Empty | Error | Success |
|---|---|---|---|
| — | — | 'Camera photo could not be found' on the slot. | Toast 'camera photo is back — review and save'. |

**Navigates to:** EO-09
