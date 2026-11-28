# EO-09 — Builty upload

**Route:** `/orders/:id/builty/upload` · `/erp-sales/:id/builty/upload`  
**Purpose:** Camera or gallery → front then back; progress; retry.

## APIs

### Load summary (optional)

`GET /app/orders/{id}` or `GET /app/erp-sales/{id}` → `data` = record.

### Upload / replace one side

| Origin | Endpoint |
|---|---|
| website | `POST /app/orders/{id}/builty/{side}` |
| erp | `POST /app/erp-sales/{id}/builty/{side}` |

`side` = `front` \| `back`  
**Auth:** Bearer  
**Content-Type:** `multipart/form-data`  
**Rate limit:** 30 / minute

| Field | Value |
|---|---|
| `order_code` | Order / invoice code (required; mismatch → 409) |
| `image` | JPEG / PNG / WebP file |

**Success 201**

```json
{
  "error": false,
  "message": "Builty front image saved.",
  "code": 201,
  "data": {
    "origin": "website",
    "order_id": 1,
    "order_code": "ENG-1001",
    "side": "front",
    "builty": {
      "front": {
        "uploaded": true,
        "url": "/app/orders/1/builty/front/image?expires=…&signature=…",
        "url_expires_at": "…",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "…",
        "uploaded_at": "…"
      },
      "back": { "uploaded": false },
      "uploaded_count": 1,
      "complete": true
    }
  }
}
```

**422 missing image**

```json
{
  "error": true,
  "code": 422,
  "data": {
    "reason": "validation_failed",
    "fields": { "image": "Choose a photo." }
  }
}
```

## Notes

- Replacing a side keeps the old file in server history — **no delete API**.
- ERP / linked website uploads may also push to Accountrix after the response.
