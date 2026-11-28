# EO-10 — ERP invoice link

**Route:** `/orders/:id/erp-link`  
**Purpose:** Link a **website** order to an ERP invoice (search → type invoice no → link / unlink).

## APIs

### `GET /app/orders/{id}/erp-link?q=`

**Auth:** Bearer

```json
{
  "error": false,
  "message": "ERP invoice link retrieved.",
  "code": 200,
  "data": {
    "order_id": 1,
    "order_code": "ENG-1001",
    "erp_link": { "erp_sale": 0, "invoice_no": "", "customer_name": "", "total": 0, "sale_date": "", "linked_at": "", "erp_unavailable": false, "sync": { "front": "none", "back": "none" }, "sync_error": "" },
    "candidates": [
      {
        "erp_sale_id": 10,
        "invoice_no": "TEST-INV-501",
        "sale_date": "2026-11-04",
        "customer_name": "…",
        "total": 5000
      }
    ]
  }
}
```

When linked, `erp_link` is an object (`invoice_no`, `erp_sale_id`, `sync`, …).

### `POST /app/orders/{id}/erp-link`

```json
{
  "order_code": "ENG-1001",
  "erp_sale": 10,
  "invoice_no": "TEST-INV-501"
}
```

User must type the invoice number to confirm. Mismatch → `invoice_mismatch` (409).

**Success 201** — `data` includes `order_id`, `order_code`, `erp_link`.

### `DELETE /app/orders/{id}/erp-link`

**Body required** (JSON):

```json
{ "order_code": "ENG-1001" }
```

**Success 200**

```json
{
  "error": false,
  "code": 200,
  "data": {
    "order_id": 1,
    "order_code": "ENG-1001",
    "erp_link": { "erp_sale": 0, "invoice_no": "", "customer_name": "", "total": 0, "sale_date": "", "linked_at": "", "erp_unavailable": false, "sync": { "front": "none", "back": "none" }, "sync_error": "" },
    "unlinked_invoice_no": "TEST-INV-501",
    "sent_to_erp": false
  }
}
```

## iOS note

ERP sales (`origin: erp`) do not use this screen.
