# England Orders — iOS APIs (screen-wise)

Screen-by-screen API documentation for the **England Orders** staff iOS app.

| | |
|---|---|
| **Base URL** | `https://englandwaly.com/api` |
| **Auth** | `Authorization: Bearer <token>` (from login) |
| **Envelope** | See [00-envelope.md](00-envelope.md) |
| **All shapes (cheat sheet)** | **[RESPONSE-SHAPES.md](RESPONSE-SHAPES.md)** |
| **Related package** | [../ios-developer-handoff/](../ios-developer-handoff/) (models, Postman, OpenAPI) |

## Data shape (important)

| Kind | `data` value |
|---|---|
| **List** (orders, notifications) | JSON **array** `[...]` — empty → `[]`. Extras (`meta`, `counts`, `unread`, …) sit **beside** `data`. |
| **Single record** (order, me, mark-read, device) | JSON **object** `{...}` — **no** nested `"order"` / `"user"` / `"notification"` / `"device"`. |
| **Login** | Flat `{ token, id, username, role }`. |

## Screens index

| ID | Screen | Doc |
|---|---|---|
| — | Envelope, errors, auth header | [00-envelope.md](00-envelope.md) |
| EO-01 | Splash / session restore | [screens/EO-01-splash.md](screens/EO-01-splash.md) |
| EO-02 | Login | [screens/EO-02-login.md](screens/EO-02-login.md) |
| EO-03 | Orders home (tabs + search) | [screens/EO-03-orders-home.md](screens/EO-03-orders-home.md) |
| EO-04 | Filter sheet | [screens/EO-04-filters.md](screens/EO-04-filters.md) |
| EO-05 | Website order detail | [screens/EO-05-order-detail.md](screens/EO-05-order-detail.md) |
| EO-06 | ERP sale detail | [screens/EO-06-erp-sale-detail.md](screens/EO-06-erp-sale-detail.md) |
| EO-07 | Delivery edit sheet | [screens/EO-07-delivery-edit.md](screens/EO-07-delivery-edit.md) |
| EO-08 | Builty viewer | [screens/EO-08-builty-viewer.md](screens/EO-08-builty-viewer.md) |
| EO-09 | Builty upload | [screens/EO-09-builty-upload.md](screens/EO-09-builty-upload.md) |
| EO-10 | ERP invoice link | [screens/EO-10-erp-link.md](screens/EO-10-erp-link.md) |
| EO-11 | Settings | [screens/EO-11-settings.md](screens/EO-11-settings.md) |
| EO-12 | My account | [screens/EO-12-account.md](screens/EO-12-account.md) |
| EO-13 | Notifications | [screens/EO-13-notifications.md](screens/EO-13-notifications.md) |
| EO-14 | Builty share sheet | [screens/EO-14-builty-share.md](screens/EO-14-builty-share.md) |
| EO-15 | Dialogs (logout / unlink) | [screens/EO-15-dialogs.md](screens/EO-15-dialogs.md) |
| EO-16 | Push registration | [screens/EO-16-push.md](screens/EO-16-push.md) |
| EO-17 | Camera capture restore | [screens/EO-17-camera-restore.md](screens/EO-17-camera-restore.md) |

## Quick rules for iOS

1. Identify a row by `key` (`web-12` / `erp-12`) or `(origin, id)` — never by `id` alone.
2. Website → `/app/orders/{id}…` · ERP → `/app/erp-sales/{id}…`.
3. Tabs use **order date** (Pakistan time): `today` | `yesterday` | `previous` | `all`.
4. Builty image URLs are **signed** (no Bearer). Refresh via Builty GET when expired.
5. Show payment **status** badge only — never amounts.
6. One app session per admin account (new login revokes the previous app token).
