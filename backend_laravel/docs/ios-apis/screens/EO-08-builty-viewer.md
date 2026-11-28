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
        "front_url": "https://englandwaly.com/api/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=abc",
    "back_url": ""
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
