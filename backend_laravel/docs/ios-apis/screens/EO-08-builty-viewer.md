# EO-08 — Builty viewer

**Route:** `/orders/:id/builty` · `/erp-sales/:id/builty`  
**Purpose:** Front/back photo, zoom, download, replace, share.

## APIs

### Refresh Builty + signed URLs

| Origin | Endpoint |
|---|---|
| website | `GET /app/orders/{id}/builty` |
| erp | `GET /app/erp-sales/{id}/builty` |

**Success 200**

```json
{
  "error": false,
  "message": "Builty images retrieved.",
  "code": 200,
  "data": {
    "origin": "website",
    "order_id": 1,
    "order_code": "ENG-1001",
    "builty": {
      "front": {
        "uploaded": true,
        "url": "/app/orders/1/builty/front/image?expires=…&signature=…",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "uploaded_at": "2026-11-04T04:00:00+00:00"
      },
      "back": {
        "uploaded": false
      },
      "uploaded_count": 1,
      "complete": true
    }
  }
}
```

### Image bytes

`GET …/builty/{front|back}/image?expires=&v=&signature=`  
**No Bearer** — signed query only. ~30 min TTL; refresh with Builty GET when expired.

### Order text for share

Reuse detail already loaded, or:

- `GET /app/orders/{id}` / `GET /app/erp-sales/{id}`  
  → `data` is the record object (see EO-05 / EO-06).

## Related

Replace / upload → EO-09 · Share sheet → EO-14
