# EO-05 — Website order detail

**Route:** `/orders/:id`  
**Purpose:** Full website order — customer, items, delivery, Builty, ERP link, note, history.

## APIs

### `GET /app/orders/{id}`

**Auth:** Bearer  
**Success 200 — `data` is the order object (no `"order"` key)**

```json
{
  "error": false,
  "message": "Order retrieved.",
  "code": 200,
  "data": {
    "id": 1,
    "key": "web-1",
    "origin": "website",
    "code": "ENG-1001",
    "status": "pending",
    "source": "website",
    "placed_at": "2026-11-04T03:00:00+00:00",
    "order_date": "2026-11-04",
    "delivery_date": "",
    "effective_date": "2026-11-04",
    "today": "2026-11-04",
    "total": 5000,
    "total_scope": "order",
    "note": "",
    "customer": {
      "name": "TEST Ali Kiryana",
      "phone": "03001234567",
      "address": "Shop 4, Test Market",
      "city": "Lahore"
    },
    "items": [
      {
        "id": 1,
        "name": "England Classic Razer",
        "sub": "",
        "unit": "Carton",
        "qty": 2
      }
    ],
    "items_count": 1,
    "pandi_name": "",
    "adda_name": "",
        "front_url": "",
    "back_url": "",
    "erp_link": { "erp_sale": 0, "invoice_no": "", "customer_name": "", "total": 0, "sale_date": "", "linked_at": "", "erp_unavailable": false, "sync": { "front": "none", "back": "none" }, "sync_error": "" },
    "history": []
  }
}
```

**404**

```json
{
  "error": true,
  "message": "Order not found.",
  "code": 404,
  "data": { "reason": "order_not_found" }
}
```

### Builty thumbnails

When `front_url.url` / `back_url.url` are present (after upload / Builty GET):

`GET /app/orders/{id}/builty/{front|back}/image?expires=…&signature=…`  
**Auth:** signed URL only (no Bearer) → image bytes.

## Related screens

- Edit delivery → EO-07  
- Builty → EO-08 / EO-09  
- ERP link → EO-10  
