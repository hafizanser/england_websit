# EO-14 — Builty share sheet

**Route:** sheet on EO-08  
**Purpose:** Preview photos + order text → system share (WhatsApp).

## APIs

No dedicated share endpoint. Reuse:

| Need | Endpoint |
|---|---|
| Order / sale fields | `GET /app/orders/{id}` or `GET /app/erp-sales/{id}` → `data` = record |
| Photo bytes | Signed `…/builty/{side}/image` URLs from EO-08 |

Build share text on device (invoice, customer, city, phone, adda, pandi, qty, items).  
Share images via `UIActivityViewController` / WhatsApp.
