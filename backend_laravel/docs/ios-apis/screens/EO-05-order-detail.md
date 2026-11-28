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
    "delivery_date": null,
    "effective_date": "2026-11-04",
    "today": "2026-11-04",
    "total": 5000,
    "total_scope": "order",
    "note": null,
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
    "pandi_name": null,
    "adda_name": null,
    "builty": {
      "front": { "uploaded": false },
      "back": { "uploaded": false },
      "uploaded_count": 0,
      "complete": false
    },
    "erp_link": null,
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

When `builty.front.url` / `builty.back.url` are present (after upload / Builty GET):

`GET /app/orders/{id}/builty/{front|back}/image?expires=…&signature=…`  
**Auth:** signed URL only (no Bearer) → image bytes.

## Related screens

- Edit delivery → EO-07  
- Builty → EO-08 / EO-09  
- ERP link → EO-10  
