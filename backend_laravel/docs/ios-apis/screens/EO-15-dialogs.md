# EO-15 — Dialogs & toasts

**Route:** overlays  
**Purpose:** Confirm call, logout, ERP unlink, unsaved delivery, discard photo.

## APIs used by confirms

| Dialog | API |
|---|---|
| Logout OK | `POST /app/auth/logout` (+ devices unregister) |
| ERP unlink OK | `DELETE /app/orders/{id}/erp-link` with JSON `{ "order_code": "…" }` |
| Call / unsaved / discard | **No API** (local / `tel:`) |

See [EO-11](EO-11-settings.md) and [EO-10](EO-10-erp-link.md) for response shapes.
