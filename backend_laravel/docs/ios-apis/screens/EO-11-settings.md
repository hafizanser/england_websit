# EO-11 — Settings

**Route:** `/settings`  
**Purpose:** Account row, notifications badge, theme (local), logout.

## APIs

| Action | Method | Path | Doc |
|---|---|---|---|
| User (from launch) | `GET` | `/app/auth/me` | [EO-01](EO-01-splash.md) |
| Unread badge | `GET` | `/app/notifications` | [EO-13](EO-13-notifications.md) |
| Logout | `POST` | `/app/auth/logout` | below |
| Unregister push | `POST` | `/app/devices/unregister` | [EO-16](EO-16-push.md) |

### `POST /app/auth/logout`

**Auth:** Bearer (optional)

```json
{
  "error": false,
  "message": "Signed out.",
  "code": 200,
  "data": { "logged_out": true }
}
```

Theme is local only (light / dark / system) — no API.
