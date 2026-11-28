# EO-12 — My account

**Route:** `/account`  
**Purpose:** Username, role, app version, England phones, server, logout.

## APIs

### `GET /app/auth/me`

Same as [EO-01](EO-01-splash.md) — use cached user from splash/login.

```json
{
  "error": false,
  "code": 200,
  "data": {
    "user": {
      "id": 1,
      "username": "teamlead",
      "role": "admin"
    }
  }
}
```

### Logout

`POST /app/auth/logout` + `POST /app/devices/unregister` when push was registered.  
See [EO-11](EO-11-settings.md) and [EO-16](EO-16-push.md).

No password-change API — staff contact the website admin.
