# Envelope & errors

Every `/app/*` JSON response uses this envelope.

## Success

```json
{
  "error": false,
  "message": "Human-readable English (logs / docs).",
  "code": 200,
  "data": {}
}
```

- `code` matches the HTTP status.
- `data` is either a **JSON object** or a **JSON array** (lists). Never `null`.

### List success (orders)

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": [],
  "meta": {},
  "counts": {},
  "sources": {}
}
```

`data` = array of cards. Empty list → `"data": []`.  
`meta` / `counts` / `sources` are **siblings** of `data`, not inside it.

### Single-record success (order / ERP / delivery)

```json
{
  "error": false,
  "message": "Order retrieved.",
  "code": 200,
  "data": {
    "id": 1,
    "code": "ENG-1001"
  }
}
```

`data` **is** the record. There is no `"order"` wrapper.

## Failure

```json
{
  "error": true,
  "message": "English message.",
  "code": 401,
  "data": {
    "reason": "unauthenticated",
    "fields": {}
  }
}
```

| Field | Use on iOS |
|---|---|
| `data.reason` | Stable key → map to Urdu UI copy |
| `data.fields` | Validation map (`field` → message) on 422 |
| HTTP `code` / body `code` | Same number |

### Common `reason` values

| reason | Typical HTTP |
|---|---|
| `unauthenticated` | 401 |
| `invalid_credentials` | 401 |
| `validation_failed` | 422 |
| `order_not_found` | 404 |
| `order_mismatch` | 409 |
| `rate_limited` | 429 |
| `erp_unreachable` | 502 |
| `erp_not_configured` | 503 |

## Auth header

```
Authorization: Bearer <sanctum-token>
Accept: application/json
```

Token from `POST /app/auth/login` → store in Keychain.  
On **401** (except login): clear token → EO-02 with session-expired notice.
