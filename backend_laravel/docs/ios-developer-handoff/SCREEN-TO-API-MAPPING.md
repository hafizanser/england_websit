# Screen-to-API Mapping — England Orders app

Every screen of [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md) with every API call it makes. Base URL `https://englandwaly.com/api`. Generated from the same data as the Swagger file, and checked by `tests/Feature/ScreenApiContractTest.php` (every row below is called in that test).

| Screen ID | Screen Name | Navigation Route | API Endpoint | Method | Authentication | UI Actions | Response Data | Ref |
|---|---|---|---|---|---|---|---|---|
| EO-01 | Splash / session restore | `(app start)` | `/app/auth/me` | GET | Bearer app token | App start (automatic) | `user` | A03 |
| EO-02 | Login | `(no token)` | `/app/auth/login` | POST | None | Sign in button | `token`, `user` | A01 |
| EO-03 | Orders home (Today / Yesterday / Previous / All) | `/?tab=today\|yesterday\|previous\|all&q=…` | `/app/orders` | GET | Bearer app token | Open screen, switch tab, search, refresh, 60 s auto-refresh, scroll for more | `orders`, `meta`, `counts`, `sources` | A04 |
| EO-03 | Orders home (Today / Yesterday / Previous / All) | `/?tab=today\|yesterday\|previous\|all&q=…` | `/app/notifications` | GET | Bearer app token | Background poll every 60 s (gear dot) | `notifications`, `unread` | A18 |
| EO-04 | Filter sheet | `/ (bottom sheet)` | `/app/orders` | GET | Bearer app token | Apply filters | `orders`, `meta`, `counts`, `sources` | A04 |
| EO-05 | Website order detail | `/orders/:id` | `/app/orders/{id}` | GET | Bearer app token | Open card / notification / push | `order` | A05 |
| EO-05 | Website order detail | `/orders/:id` | `/app/orders/{id}/builty/{side}/image` | GET | Signed URL (no header) | Builty thumbnails load | image bytes | A13 |
| EO-06 | ERP sale detail | `/erp-sales/:id` | `/app/erp-sales/{id}` | GET | Bearer app token | Open ERP card / notification / push | `order` | A06 |
| EO-06 | ERP sale detail | `/erp-sales/:id` | `/app/erp-sales/{id}/builty/{side}/image` | GET | Signed URL (no header) | Builty thumbnails load | image bytes | A14 |
| EO-07 | Delivery edit sheet | `/orders/:id · /erp-sales/:id (bottom sheet)` | `/app/orders/{id}/delivery` | PATCH | Bearer app token | Save (website order) | `order` | A07 |
| EO-07 | Delivery edit sheet | `/orders/:id · /erp-sales/:id (bottom sheet)` | `/app/erp-sales/{id}/delivery` | PATCH | Bearer app token | Save (ERP sale) | `order` | A08 |
| EO-08 | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | `/app/orders/{id}` | GET | Bearer app token | Share text details | `order` | A05 |
| EO-08 | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | `/app/erp-sales/{id}` | GET | Bearer app token | Share text details | `order` | A06 |
| EO-08 | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | `/app/orders/{id}/builty` | GET | Bearer app token | Open viewer (website) | `origin`, `order_id`, `order_code`, `builty` | A09 |
| EO-08 | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | `/app/erp-sales/{id}/builty` | GET | Bearer app token | Open viewer (ERP) | `origin`, `order_id`, `order_code`, `builty` | A10 |
| EO-08 | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | `/app/orders/{id}/builty/{side}/image` | GET | Signed URL (no header) | Show photo, download | image bytes | A13 |
| EO-08 | Builty viewer | `/orders/:id/builty · /erp-sales/:id/builty` | `/app/erp-sales/{id}/builty/{side}/image` | GET | Signed URL (no header) | Show photo, download | image bytes | A14 |
| EO-09 | Builty upload | `/orders/:id/builty/upload · /erp-sales/:id/builty/upload` | `/app/orders/{id}` | GET | Bearer app token | Open upload (website) | `order` | A05 |
| EO-09 | Builty upload | `/orders/:id/builty/upload · /erp-sales/:id/builty/upload` | `/app/erp-sales/{id}` | GET | Bearer app token | Open upload (ERP) | `order` | A06 |
| EO-09 | Builty upload | `/orders/:id/builty/upload · /erp-sales/:id/builty/upload` | `/app/orders/{id}/builty/{side}` | POST | Bearer app token | Save photos (front, then back) | `origin`, `order_id`, `order_code`, `side`, `builty` | A11 |
| EO-09 | Builty upload | `/orders/:id/builty/upload · /erp-sales/:id/builty/upload` | `/app/erp-sales/{id}/builty/{side}` | POST | Bearer app token | Save photos (front, then back) | `origin`, `order_id`, `order_code`, `side`, `builty` | A12 |
| EO-10 | ERP invoice link | `/orders/:id/erp-link` | `/app/orders/{id}/erp-link` | GET | Bearer app token | Open screen, search candidates | `order_id`, `order_code`, `erp_link`, `candidates` | A15 |
| EO-10 | ERP invoice link | `/orders/:id/erp-link` | `/app/orders/{id}/erp-link` | POST | Bearer app token | Link (after typing the invoice number) | `order_id`, `order_code`, `erp_link` | A16 |
| EO-10 | ERP invoice link | `/orders/:id/erp-link` | `/app/orders/{id}/erp-link` | DELETE | Bearer app token | Unlink (after confirm) | `order_id`, `order_code`, `erp_link`, `unlinked_invoice_no`, `sent_to_erp` | A17 |
| EO-11 | Settings | `/settings` | `/app/auth/me` | GET | Bearer app token | User shown (from launch) | `user` | A03 |
| EO-11 | Settings | `/settings` | `/app/auth/logout` | POST | Bearer app token (optional) | Logout (after confirm) | `logged_out` | A02 |
| EO-11 | Settings | `/settings` | `/app/notifications` | GET | Bearer app token | Unread badge | `notifications`, `unread` | A18 |
| EO-11 | Settings | `/settings` | `/app/devices/unregister` | POST | Bearer app token | Logout, when push was registered | `removed` | A22 |
| EO-12 | My account | `/account` | `/app/auth/me` | GET | Bearer app token | Username/role shown (from launch) | `user` | A03 |
| EO-12 | My account | `/account` | `/app/auth/logout` | POST | Bearer app token (optional) | Logout (after confirm) | `logged_out` | A02 |
| EO-12 | My account | `/account` | `/app/devices/unregister` | POST | Bearer app token | Logout, when push was registered | `removed` | A22 |
| EO-13 | Notifications | `/notifications` | `/app/notifications` | GET | Bearer app token | Open screen, refresh | `notifications`, `unread` | A18 |
| EO-13 | Notifications | `/notifications` | `/app/notifications/{id}/read` | POST | Bearer app token | Open an unread row | `notification` | A19 |
| EO-13 | Notifications | `/notifications` | `/app/notifications/read-all` | POST | Bearer app token | Mark all read | `marked` | A20 |
| EO-14 | Builty share sheet | `(sheet on EO-08)` | `/app/orders/{id}` | GET | Bearer app token | Share text (already loaded) | `order` | A05 |
| EO-14 | Builty share sheet | `(sheet on EO-08)` | `/app/erp-sales/{id}` | GET | Bearer app token | Share text (already loaded) | `order` | A06 |
| EO-14 | Builty share sheet | `(sheet on EO-08)` | `/app/orders/{id}/builty/{side}/image` | GET | Signed URL (no header) | Send to WhatsApp | image bytes | A13 |
| EO-14 | Builty share sheet | `(sheet on EO-08)` | `/app/erp-sales/{id}/builty/{side}/image` | GET | Signed URL (no header) | Send to WhatsApp | image bytes | A14 |
| EO-15 | Dialogs & toasts | `(overlays)` | `/app/auth/logout` | POST | Bearer app token (optional) | Logout confirm → OK | `logged_out` | A02 |
| EO-15 | Dialogs & toasts | `(overlays)` | `/app/orders/{id}/erp-link` | DELETE | Bearer app token | Unlink confirm → OK | `order_id`, `order_code`, `erp_link`, `unlinked_invoice_no`, `sent_to_erp` | A17 |
| EO-16 | Push registration & push tap | `(background)` | `/app/notifications/{id}/read` | POST | Bearer app token | Push tapped | `notification` | A19 |
| EO-16 | Push registration & push tap | `(background)` | `/app/devices` | POST | Bearer app token | After sign-in / token refresh (automatic) | `device` | A21 |
| EO-16 | Push registration & push tap | `(background)` | `/app/devices/unregister` | POST | Bearer app token | Logout | `removed` | A22 |
| EO-17 | Camera capture restore | `(Android background)` | — (no API) | — | — | On restart: navigate list → detail → EO-09 and reattach the photo | — | — |

## Screens that call more than one API, and why

- **EO-03 Orders home (Today / Yesterday / Previous / All):** the list call carries everything for the cards, tabs and counts; the notifications call is the shared 60 s poll for the unread dot (separate resource, also used by EO-11/EO-13).
- **EO-05 Website order detail:** detail JSON + the Builty thumbnail bytes from the signed URLs the detail already contains.
- **EO-06 ERP sale detail:** as EO-05 for an ERP sale.
- **EO-07 Delivery edit sheet:** one PATCH per origin (website / ERP); a screen instance calls only one of them.
- **EO-08 Builty viewer:** Builty refresh (new signed URLs), the image bytes, and the order detail for the share text.
- **EO-09 Builty upload:** the detail for the order_code/summary, then one multipart POST per side (front, then back).
- **EO-10 ERP invoice link:** read link + candidates, create link, delete link — three user actions.
- **EO-11 Settings:** unread badge (shared poll), user (from launch), logout + push-token removal.
- **EO-12 My account:** user (from launch) and logout.
- **EO-13 Notifications:** list, mark one, mark all — three user actions.
- **EO-14 Builty share sheet:** image bytes + order details already loaded by EO-08.
- **EO-15 Dialogs & toasts:** the confirmed action of the dialog (logout or unlink).
- **EO-16 Push registration & push tap:** register, unregister and mark-read when a push is tapped.

No screen has to merge unrelated responses: each screen's main data comes from one endpoint (EO-03 → `GET /app/orders`, EO-05/06 → the detail, EO-08 → the Builty endpoint, EO-10 → the ERP-link endpoint, EO-13 → notifications).

## Shared APIs (one endpoint, several screens)

| Endpoint | Screens |
|---|---|
| `GET /app/auth/me` | EO-01 Splash / session restore, EO-11 Settings, EO-12 My account |
| `POST /app/auth/logout` | EO-11 Settings, EO-12 My account, EO-15 Dialogs & toasts |
| `GET /app/orders` | EO-03 Orders home (Today / Yesterday / Previous / All), EO-04 Filter sheet |
| `GET /app/notifications` | EO-03 Orders home (Today / Yesterday / Previous / All), EO-11 Settings, EO-13 Notifications |
| `POST /app/notifications/{id}/read` | EO-13 Notifications, EO-16 Push registration & push tap |
| `GET /app/orders/{id}` | EO-05 Website order detail, EO-08 Builty viewer, EO-09 Builty upload, EO-14 Builty share sheet |
| `GET /app/erp-sales/{id}` | EO-06 ERP sale detail, EO-08 Builty viewer, EO-09 Builty upload, EO-14 Builty share sheet |
| `GET /app/orders/{id}/builty/{side}/image` | EO-05 Website order detail, EO-08 Builty viewer, EO-14 Builty share sheet |
| `GET /app/erp-sales/{id}/builty/{side}/image` | EO-06 ERP sale detail, EO-08 Builty viewer, EO-14 Builty share sheet |
| `DELETE /app/orders/{id}/erp-link` | EO-10 ERP invoice link, EO-15 Dialogs & toasts |
| `POST /app/devices/unregister` | EO-11 Settings, EO-12 My account, EO-16 Push registration & push tap |

## App endpoints no screen calls

| Endpoint | Why it exists |
|---|---|
| `POST /app/erp-sales/sync` | Manual ERP refresh. The server already refreshes during `GET /app/orders` (at most every 60 s); `Api.syncErp` exists in the Android client but nothing calls it. |
| `GET /app/orders/{id}/erp-sync` | Builty → ERP sending status; the screens read `erp_link.sync` from the detail instead. |
| `POST /app/orders/{id}/erp-sync/retry` | Manual resend; the server retries by itself. |
| `GET /app/erp-sales/{id}/erp-sync` | As above, for ERP sales. |
| `POST /app/erp-sales/{id}/erp-sync/retry` | As above, for ERP sales. |
| `POST /app/orders/{id}/slip` | Legacy APK 1.1.x upload — iOS must not use it. |
| `GET /app/orders/{id}/slip` | Legacy APK 1.1.x image — iOS must not use it. |

## Completeness check

- App endpoints in Swagger: **29**; mapped to a screen: **22**; support-only: **5**; legacy: **2**; unmapped: **0**.
- Screens: **17**; without an API of their own: **EO-17** (EO-17 reuses EO-09's upload).
- Every clickable action that reads, creates, updates, uploads, downloads, shares or deletes is listed in the UI Actions column. Actions with **no API** (call, WhatsApp, theme, show password, switch Builty side, local photo pick/remove) are marked as such in the inventory.
