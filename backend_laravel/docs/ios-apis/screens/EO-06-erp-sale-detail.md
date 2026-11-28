# EO-06 — ERP sale detail

**Route:** `/erp-sales/:id`  
**Purpose:** Same layout as EO-05 for an Accountrix ERP invoice (England lines only).

## APIs

### `GET /app/erp-sales/{id}`

**Auth:** Bearer  
**Success 200 — `data` is the sale object**

```json
{
  "error": false,
  "message": "ERP sale retrieved.",
  "code": 200,
  "data": {
    "id": 2,
    "key": "erp-2",
    "origin": "erp",
    "code": "TEST-INV-502",
    "status": "posted",
    "source": "erp",
    "placed_at": "2026-11-03T11:00:00+00:00",
    "order_date": "2026-11-03",
    "delivery_date": null,
    "effective_date": "2026-11-03",
    "today": "2026-11-04",
    "total": 12345.5,
    "total_scope": "whole_invoice",
    "customer": {
      "name": "TEST ERP Kiryana 502",
      "phone": "03211112233",
      "address": null,
      "city": "Multan"
    },
    "items": [
      {
        "id": 5021,
        "name": "England Today Razor",
        "urdu_name": "ٹوڈے ریزر",
        "sub": "48 pcs/box",
        "unit": "CTN",
        "qty": 2,
        "qty_text": "2 CTN + 5 PCS",
        "bonus": "3 PCS",
        "type": "sale"
      }
    ],
    "items_count": 1,
    "pandi_name": "TEST Pandi",
    "adda_name": "TEST Adda",
    "builty": {
      "front": { "uploaded": false },
      "back": { "uploaded": false },
      "uploaded_count": 0,
      "complete": false
    },
    "payment": {
      "status": "partial",
      "amount": 12345.5,
      "paid": 5000,
      "remaining": 7345.5,
      "scope": "whole_invoice",
      "source": "erp",
      "checked_at": "2026-11-04T04:30:00+00:00"
    },
    "erp": {
      "other_company_lines": 2
    },
    "history": []
  }
}
```

### Image bytes

`GET /app/erp-sales/{id}/builty/{front|back}/image?…` — signed URL, no Bearer.

## iOS notes

- If `erp.other_company_lines > 0`, show a notice that other companies’ lines are omitted.
- `total_scope: whole_invoice` → total is whole invoice (do not show amount in UI).
- Payment badge from `payment.status` only.
