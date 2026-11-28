# EO-01 — Splash / session restore

**Route:** `(app start)`  
**Purpose:** Restore Keychain token; validate; open EO-03 or EO-02.

## APIs

### `GET /app/auth/me`

**Auth:** Bearer required

**Success 200 — `data` is the user (flat)**

```json
{
  "error": false,
  "message": "Signed-in user.",
  "code": 200,
  "data": {
    "id": 1,
    "username": "teamlead",
    "role": "admin"
  }
}
```

**401**

```json
{
  "error": true,
  "message": "Your session has ended. Sign in again.",
  "code": 401,
  "data": { "reason": "unauthenticated" }
}
```

## iOS behaviour

| Result | Action |
|---|---|
| 200 | Save `data`, go EO-03, start push (EO-16) |
| 401 | Clear token, go EO-02 (session expired) |
| Network error | Keep cached user, open EO-03 |
