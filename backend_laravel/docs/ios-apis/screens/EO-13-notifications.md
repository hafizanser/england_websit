# EO-13 — Notifications

**Route:** `/notifications`  
**Purpose:** Inbox, open target order, mark one / all read.

## APIs

### `GET /app/notifications`

**Auth:** Bearer  
**Success — `data` is the array; `unread` is a sibling**

```json
{
  "error": false,
  "message": "Notifications retrieved.",
  "code": 200,
  "data": [
    {
      "id": 1,
      "type": "order.new",
      "title": "TEST New order ENG-1001",
      "body": "TEST Ali Kiryana · Lahore",
      "route": "/orders/1",
      "read": false,
      "createdAt": "2026-11-04T04:00:00+00:00"
    }
  ],
  "unread": 1
}
```

Empty: `"data": []`, `"unread": 0`.

Also polled from EO-03 / EO-11 for the unread badge.

### `POST /app/notifications/{id}/read`

**Body:** `{}`

```json
{
  "error": false,
  "message": "Marked as read.",
  "code": 200,
  "data": {
    "id": 1,
    "type": "order.new",
    "title": "…",
    "body": "…",
    "route": "/orders/1",
    "read": true,
    "createdAt": "…"
  }
}
```

### `POST /app/notifications/read-all`

**Body:** `{}`

```json
{
  "error": false,
  "message": "1 notification marked as read.",
  "code": 200,
  "data": { "marked": 1 }
}
```

## iOS behaviour

Tap row → mark read if unread → navigate `route`.
