# EO-16 — Push registration & push tap

**Route:** background  
**Purpose:** Register FCM token; on tap mark notification read and open `route`.

## APIs

### `POST /app/devices`

**Auth:** Bearer · **Rate:** 30 / min

```json
{
  "token": "<fcm-device-token>",
  "platform": "ios",
  "app_version": "1.0.0"
}
```

> **Gap:** production currently accepts `platform: "android"` only until iOS push is enabled.  
> Until then, poll `GET /app/notifications` every 60 s.

**Success 200 — flat**

```json
{
  "error": false,
  "message": "Device registered.",
  "code": 200,
  "data": { "id": 1, "registered": true }
}
```

### `POST /app/devices/unregister`

```json
{ "token": "<fcm-device-token>" }
```

```json
{
  "error": false,
  "code": 200,
  "data": { "removed": 1 }
}
```

### Push tap

`POST /app/notifications/{id}/read` with `{}` — see [EO-13](EO-13-notifications.md).
