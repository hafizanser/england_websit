# EO-02 — Login

**Route:** `(no token)`  
**Purpose:** Username + password sign-in (admin role only).

## APIs

### `POST /app/auth/login`

**Auth:** none · **Rate:** 10 / minute

**Request**

```json
{ "username": "teamlead", "password": "<password>" }
```

**Success 200 — flat (token + user fields together)**

```json
{
  "error": false,
  "message": "Signed in.",
  "code": 200,
  "data": {
    "token": "<sanctum-token>",
    "id": 1,
    "username": "teamlead",
    "role": "admin"
  }
}
```

Store `data.token` in Keychain; store `{ id, username, role }` as the user.

**401** — `data.reason: "invalid_credentials"`  
**422** — `data.reason: "validation_failed"`, `data.fields`

## Navigates to

EO-03 on success.
