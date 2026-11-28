# EO-03 — Orders home

**Route:** `/?tab=today|yesterday|previous|all&q=…`  
**Purpose:** Tabbed list, search, counts, infinite scroll, 60 s refresh, unread gear dot.

## APIs

### `GET /app/orders`

**Auth:** Bearer  
**Query**

| Param | Values / notes |
|---|---|
| `tab` | `today` \| `yesterday` \| `previous` \| `all` (default `today`) |
| `q` | Search: name, phone, order/invoice code |
| `page` | 1-based (default 1) |
| `per_page` | default 20 |
| `status` | website statuses (optional; see EO-04) |
| `origin` | `website` \| `erp` \| omit for all |
| `builty` | `uploaded` \| `partial` \| `pending` |
| `from` / `to` | `YYYY-MM-DD` (delivery date if set, else order date) |

**Success 200 — `data` is an array**

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": [
    {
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
      "customer": {
        "name": "TEST Ali Kiryana",
        "phone": "03001234567",
        "city": "Lahore"
      },
      "pandi_name": null,
      "adda_name": null,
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
      "builty": {
        "front": { "uploaded": false, "uploaded_at": null },
        "back": { "uploaded": false, "uploaded_at": null },
        "uploaded_count": 0,
        "complete": false
      },
      "payment": null
    },
    {
      "id": 2,
      "key": "erp-2",
      "origin": "erp",
      "code": "TEST-INV-502",
      "status": "posted",
      "order_date": "2026-11-03",
      "customer": { "name": "…", "phone": "…", "city": "Multan" },
      "pandi_name": "TEST Pandi",
      "adda_name": "TEST Adda",
      "items": [],
      "items_count": 1,
      "builty": {
        "front": { "uploaded": false, "uploaded_at": null },
        "back": { "uploaded": false, "uploaded_at": null },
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
      }
    }
  ],
  "meta": {
    "tab": "all",
    "today": "2026-11-04",
    "page": 1,
    "per_page": 20,
    "total": 2,
    "last_page": 1,
    "has_more": false,
    "ranges": {
      "today": { "from": "2026-11-04", "to": "2026-11-04" },
      "yesterday": { "from": "2026-11-03", "to": "2026-11-03" },
      "previous": { "from": "2026-10-26", "to": "2026-11-01" },
      "all": null
    }
  },
  "counts": {
    "today": 1,
    "yesterday": 1,
    "previous": 0,
    "all": 2
  },
  "sources": {
    "website": { "enabled": true },
    "erp": { "enabled": true, "ok": true, "error": null }
  }
}
```

**Empty list**

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": [],
  "meta": { "tab": "today", "total": 0, "page": 1, "last_page": 1, "has_more": false },
  "counts": { "today": 0, "yesterday": 0, "previous": 0, "all": 0 },
  "sources": { "website": { "enabled": true }, "erp": { "enabled": true, "ok": true } }
}
```

### `GET /app/notifications` (gear unread dot)

Poll every ~60 s while signed in. See [EO-13-notifications.md](EO-13-notifications.md).

## iOS notes

- Decode `data` as `[OrderCard]`.
- Use `meta.tab` — ignore a reply meant for another tab.
- Open card → EO-05 if `origin == website`, EO-06 if `erp`.
- Show payment **status** only (`paid` / `partial` / `due`); hide amounts.
