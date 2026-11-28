# Request and Response Examples — England Orders app

Every example below is an **actual response** of this backend, captured by `tests/Feature/ScreenApiContractTest.php` against a throw-away database with TEST records (no real customers, invoices or credentials; the login token is replaced by a placeholder). Grouped by screen. The same examples are in Swagger and in the Postman collection.

## EO-01 · Splash / session restore

### `EO-01_after_logout` — GET /app/orders → 401

Response:

```json
{
  "error": true,
  "message": "Your session has ended. Sign in again.",
  "code": 401,
  "data": {
    "reason": "unauthenticated"
  }
}
```

### `EO-01_me` — GET /app/auth/me → 200

Response:

```json
{
  "error": false,
  "message": "Signed-in user.",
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

### `EO-01_me_unauthenticated` — GET /app/auth/me → 401

Response:

```json
{
  "error": true,
  "message": "Your session has ended. Sign in again.",
  "code": 401,
  "data": {
    "reason": "unauthenticated"
  }
}
```

## EO-02 · Login

### `EO-02_login` — POST /app/auth/login → 200

Request body:

```json
{
  "username": "teamlead",
  "password": "<password>"
}
```

Response:

```json
{
  "error": false,
  "message": "Signed in.",
  "code": 200,
  "data": {
    "token": "<sanctum-token-from-login>",
    "user": {
      "id": 1,
      "username": "teamlead",
      "role": "admin"
    }
  }
}
```

### `EO-02_login_invalid` — POST /app/auth/login → 401

Request body:

```json
{
  "username": "teamlead",
  "password": "<password>"
}
```

Response:

```json
{
  "error": true,
  "message": "Wrong username or password.",
  "code": 401,
  "data": {
    "reason": "invalid_credentials"
  }
}
```

### `EO-02_login_validation` — POST /app/auth/login → 422

Response:

```json
{
  "error": true,
  "message": "Enter your username and password.",
  "code": 422,
  "data": {
    "reason": "validation_failed",
    "fields": {
      "username": "Enter your username.",
      "password": "Enter your password."
    }
  }
}
```

## EO-03 · Orders home (Today / Yesterday / Previous / All)

### `EO-03_erp_sync` — POST /app/erp-sales/sync → 200

Response:

```json
{
  "error": false,
  "message": "ERP sales refreshed.",
  "code": 200,
  "data": {
    "summary": {
      "fetched": 1,
      "upserted": 1,
      "removed": 0,
      "restored": 0,
      "healed": 0,
      "pages": 1,
      "reconciled": false,
      "payments": {
        "checked": 0,
        "changed": 0,
        "requests": 0,
        "skipped": "not_due"
      },
      "builty_linked": 0
    },
    "erp": {
      "enabled": true,
      "last_success_at": "2026-11-04T05:00:00+00:00",
      "last_attempt_at": "2026-11-04T05:00:00+00:00",
      "ok": true,
      "error": null
    }
  }
}
```

### `EO-03_orders_all` — GET /app/orders?tab=all&page=1&per_page=5 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 3,
        "key": "erp-3",
        "origin": "erp",
        "code": "TEST-INV-501",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-11-04T04:10:00+00:00",
        "order_date": "2026-11-04",
        "delivery_date": null,
        "effective_date": "2026-11-04",
        "customer": {
          "name": "TEST ERP Kiryana 501",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5011,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        },
        "payment": null
      },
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
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      },
      {
        "id": 2,
        "key": "erp-2",
        "origin": "erp",
        "code": "TEST-INV-502",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-11-03T11:00:00+00:00",
        "order_date": "2026-11-03",
        "delivery_date": null,
        "effective_date": "2026-11-03",
        "customer": {
          "name": "TEST ERP Kiryana 502",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5021,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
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
      },
      {
        "id": 2,
        "key": "web-2",
        "origin": "website",
        "code": "ENG-1002",
        "status": "delivered",
        "source": "website",
        "placed_at": "2026-11-03T10:00:00+00:00",
        "order_date": "2026-11-03",
        "delivery_date": null,
        "effective_date": "2026-11-03",
        "customer": {
          "name": "TEST Bilal Store",
          "phone": "03217654321",
          "city": "Multan"
        },
        "pandi_name": null,
        "adda_name": null,
        "items": [
          {
            "id": 2,
            "name": "England Classic Razer",
            "sub": "",
            "unit": "Carton",
            "qty": 2
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      },
      {
        "id": 3,
        "key": "web-3",
        "origin": "website",
        "code": "ENG-1003",
        "status": "shipped",
        "source": "website",
        "placed_at": "2026-10-28T07:00:00+00:00",
        "order_date": "2026-10-28",
        "delivery_date": null,
        "effective_date": "2026-10-28",
        "customer": {
          "name": "TEST Ali Kiryana",
          "phone": "03001234567",
          "city": "Lahore"
        },
        "pandi_name": null,
        "adda_name": null,
        "items": [
          {
            "id": 3,
            "name": "England Classic Razer",
            "sub": "",
            "unit": "Carton",
            "qty": 2
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      }
    ],
    "meta": {
      "tab": "all",
      "page": 1,
      "per_page": 5,
      "total": 7,
      "last_page": 2,
      "has_more": true,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 2,
      "yesterday": 2,
      "previous": 2,
      "all": 7,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

### `EO-03_orders_all_page2` — GET /app/orders?tab=all&page=2&per_page=5 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 1,
        "key": "erp-1",
        "origin": "erp",
        "code": "TEST-INV-503",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-10-27T10:00:00+00:00",
        "order_date": "2026-10-27",
        "delivery_date": null,
        "effective_date": "2026-10-27",
        "customer": {
          "name": "TEST ERP Kiryana 503",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5031,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        },
        "payment": null
      },
      {
        "id": 4,
        "key": "web-4",
        "origin": "website",
        "code": "ENG-1004",
        "status": "cancelled",
        "source": "website",
        "placed_at": "2026-10-01T10:00:00+00:00",
        "order_date": "2026-10-01",
        "delivery_date": null,
        "effective_date": "2026-10-01",
        "customer": {
          "name": "TEST Bilal Store",
          "phone": "03217654321",
          "city": "Multan"
        },
        "pandi_name": null,
        "adda_name": null,
        "items": [
          {
            "id": 4,
            "name": "England Classic Razer",
            "sub": "",
            "unit": "Carton",
            "qty": 2
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      }
    ],
    "meta": {
      "tab": "all",
      "page": 2,
      "per_page": 5,
      "total": 7,
      "last_page": 2,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 2,
      "yesterday": 2,
      "previous": 2,
      "all": 7,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

### `EO-03_orders_empty` — GET /app/orders?tab=today&q=no-such-order-zz → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [],
    "meta": {
      "tab": "today",
      "page": 1,
      "per_page": 20,
      "total": 0,
      "last_page": 1,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 0,
      "yesterday": 0,
      "previous": 0,
      "all": 0,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

### `EO-03_orders_previous` — GET /app/orders?tab=previous&page=1&per_page=20 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 3,
        "key": "web-3",
        "origin": "website",
        "code": "ENG-1003",
        "status": "shipped",
        "source": "website",
        "placed_at": "2026-10-28T07:00:00+00:00",
        "order_date": "2026-10-28",
        "delivery_date": null,
        "effective_date": "2026-10-28",
        "customer": {
          "name": "TEST Ali Kiryana",
          "phone": "03001234567",
          "city": "Lahore"
        },
        "pandi_name": null,
        "adda_name": null,
        "items": [
          {
            "id": 3,
            "name": "England Classic Razer",
            "sub": "",
            "unit": "Carton",
            "qty": 2
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      },
      {
        "id": 1,
        "key": "erp-1",
        "origin": "erp",
        "code": "TEST-INV-503",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-10-27T10:00:00+00:00",
        "order_date": "2026-10-27",
        "delivery_date": null,
        "effective_date": "2026-10-27",
        "customer": {
          "name": "TEST ERP Kiryana 503",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5031,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        },
        "payment": null
      }
    ],
    "meta": {
      "tab": "previous",
      "page": 1,
      "per_page": 20,
      "total": 2,
      "last_page": 1,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 2,
      "yesterday": 2,
      "previous": 2,
      "all": 7,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

### `EO-03_orders_search` — GET /app/orders?tab=all&q=TEST-INV-502 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 2,
        "key": "erp-2",
        "origin": "erp",
        "code": "TEST-INV-502",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-11-03T11:00:00+00:00",
        "order_date": "2026-11-03",
        "delivery_date": null,
        "effective_date": "2026-11-03",
        "customer": {
          "name": "TEST ERP Kiryana 502",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5021,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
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
      "page": 1,
      "per_page": 20,
      "total": 1,
      "last_page": 1,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 0,
      "yesterday": 1,
      "previous": 0,
      "all": 1,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

### `EO-03_orders_today` — GET /app/orders?tab=today&page=1&per_page=20 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 3,
        "key": "erp-3",
        "origin": "erp",
        "code": "TEST-INV-501",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-11-04T04:10:00+00:00",
        "order_date": "2026-11-04",
        "delivery_date": null,
        "effective_date": "2026-11-04",
        "customer": {
          "name": "TEST ERP Kiryana 501",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5011,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        },
        "payment": null
      },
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
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      }
    ],
    "meta": {
      "tab": "today",
      "page": 1,
      "per_page": 20,
      "total": 2,
      "last_page": 1,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 2,
      "yesterday": 2,
      "previous": 2,
      "all": 7,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

### `EO-03_orders_yesterday` — GET /app/orders?tab=yesterday&page=1&per_page=20 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 2,
        "key": "erp-2",
        "origin": "erp",
        "code": "TEST-INV-502",
        "status": "posted",
        "source": "erp",
        "placed_at": "2026-11-03T11:00:00+00:00",
        "order_date": "2026-11-03",
        "delivery_date": null,
        "effective_date": "2026-11-03",
        "customer": {
          "name": "TEST ERP Kiryana 502",
          "phone": "03211112233",
          "city": "Multan"
        },
        "pandi_name": "TEST Pandi",
        "adda_name": "TEST Adda",
        "items": [
          {
            "id": 5021,
            "name": "England Today Razor",
            "urdu_name": "ٹوڈے ریزر",
            "sub": "48 pcs/box",
            "unit": "CTN",
            "qty": 2,
            "qty_text": "2 CTN + 5 PCS",
            "bonus": "3 PCS",
            "type": "sale"
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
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
      },
      {
        "id": 2,
        "key": "web-2",
        "origin": "website",
        "code": "ENG-1002",
        "status": "delivered",
        "source": "website",
        "placed_at": "2026-11-03T10:00:00+00:00",
        "order_date": "2026-11-03",
        "delivery_date": null,
        "effective_date": "2026-11-03",
        "customer": {
          "name": "TEST Bilal Store",
          "phone": "03217654321",
          "city": "Multan"
        },
        "pandi_name": null,
        "adda_name": null,
        "items": [
          {
            "id": 2,
            "name": "England Classic Razer",
            "sub": "",
            "unit": "Carton",
            "qty": 2
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      }
    ],
    "meta": {
      "tab": "yesterday",
      "page": 1,
      "per_page": 20,
      "total": 2,
      "last_page": 1,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 2,
      "yesterday": 2,
      "previous": 2,
      "all": 7,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

## EO-04 · Filter sheet

### `EO-04_orders_filtered` — GET /app/orders?tab=all&origin=website&status=delivered&builty=pending&from=2026-11-01&to=2026-11-04 → 200

Response:

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": {
    "orders": [
      {
        "id": 2,
        "key": "web-2",
        "origin": "website",
        "code": "ENG-1002",
        "status": "delivered",
        "source": "website",
        "placed_at": "2026-11-03T10:00:00+00:00",
        "order_date": "2026-11-03",
        "delivery_date": null,
        "effective_date": "2026-11-03",
        "customer": {
          "name": "TEST Bilal Store",
          "phone": "03217654321",
          "city": "Multan"
        },
        "pandi_name": null,
        "adda_name": null,
        "items": [
          {
            "id": 2,
            "name": "England Classic Razer",
            "sub": "",
            "unit": "Carton",
            "qty": 2
          }
        ],
        "items_count": 1,
        "builty": {
          "front": {
            "uploaded": false,
            "uploaded_at": null
          },
          "back": {
            "uploaded": false,
            "uploaded_at": null
          },
          "uploaded_count": 0,
          "complete": false
        }
      }
    ],
    "meta": {
      "tab": "all",
      "page": 1,
      "per_page": 20,
      "total": 1,
      "last_page": 1,
      "has_more": false,
      "today": "2026-11-04",
      "timezone": "Asia/Karachi",
      "ranges": {
        "today": {
          "from": "2026-11-04",
          "to": "2026-11-04"
        },
        "yesterday": {
          "from": "2026-11-03",
          "to": "2026-11-03"
        },
        "previous": {
          "from": "2026-10-26",
          "to": "2026-11-01"
        },
        "all": null,
        "tomorrow": {
          "from": "2026-11-05",
          "to": "2026-11-05"
        }
      }
    },
    "counts": {
      "today": 0,
      "yesterday": 1,
      "previous": 0,
      "all": 1,
      "tomorrow": 0
    },
    "sources": {
      "website": {
        "enabled": true
      },
      "erp": {
        "enabled": true,
        "last_success_at": "2026-11-04T05:00:00+00:00",
        "last_attempt_at": "2026-11-04T05:00:00+00:00",
        "ok": true,
        "error": null
      }
    }
  }
}
```

## EO-05 · Website order detail

### `EO-05_order_detail` — GET /app/orders/1 → 200

Response:

```json
{
  "error": false,
  "message": "Order retrieved.",
  "code": 200,
  "data": {
    "order": {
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
      "today": "2026-11-04",
      "total": 5000,
      "total_scope": "order",
      "note": null,
      "customer": {
        "name": "TEST Ali Kiryana",
        "phone": "03001234567",
        "address": "Shop 4, Test Market",
        "city": "Lahore"
      },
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
      "pandi_name": null,
      "adda_name": null,
      "builty": {
        "front": {
          "uploaded": false
        },
        "back": {
          "uploaded": false
        },
        "uploaded_count": 0,
        "complete": false
      },
      "erp_link": null,
      "history": []
    }
  }
}
```

### `EO-05_order_not_found` — GET /app/orders/999999 → 404

Response:

```json
{
  "error": true,
  "message": "Order not found.",
  "code": 404,
  "data": {
    "reason": "order_not_found"
  }
}
```

## EO-06 · ERP sale detail

### `EO-06_erp_sale_detail` — GET /app/erp-sales/2 → 200

Response:

```json
{
  "error": false,
  "message": "ERP sale retrieved.",
  "code": 200,
  "data": {
    "order": {
      "id": 2,
      "key": "erp-2",
      "origin": "erp",
      "code": "TEST-INV-502",
      "status": "posted",
      "source": "erp",
      "erp": {
        "sale_id": 502,
        "invoice_no": "TEST-INV-502",
        "offline_no": null,
        "vehicle": null,
        "remarks": null,
        "pandi_name": "TEST Pandi",
        "pandi_phone": "03001112233",
        "adda_name": "TEST Adda",
        "synced_at": "2026-11-04T05:00:00+00:00",
        "other_company_lines": 2
      },
      "placed_at": "2026-11-03T11:00:00+00:00",
      "order_date": "2026-11-03",
      "delivery_date": null,
      "effective_date": "2026-11-03",
      "today": "2026-11-04",
      "total": 12345.5,
      "total_scope": "whole_invoice",
      "payment": {
        "status": "partial",
        "amount": 12345.5,
        "paid": 5000,
        "remaining": 7345.5,
        "scope": "whole_invoice",
        "source": "erp",
        "checked_at": "2026-11-04T04:30:00+00:00"
      },
      "note": null,
      "customer": {
        "name": "TEST ERP Kiryana 502",
        "phone": "03211112233",
        "address": "Test Mandi",
        "city": "Multan"
      },
      "items": [
        {
          "id": 5021,
          "name": "England Today Razor",
          "urdu_name": "ٹوڈے ریزر",
          "sub": "48 pcs/box",
          "unit": "CTN",
          "qty": 2,
          "qty_text": "2 CTN + 5 PCS",
          "bonus": "3 PCS",
          "type": "sale"
        }
      ],
      "items_count": 1,
      "pandi_name": "TEST Pandi",
      "adda_name": "TEST Adda",
      "pandi_from_erp": true,
      "adda_from_erp": true,
      "builty": {
        "front": {
          "uploaded": false
        },
        "back": {
          "uploaded": false
        },
        "uploaded_count": 0,
        "complete": false
      },
      "history": []
    }
  }
}
```

### `EO-06_erp_sale_sync_status` — GET /app/erp-sales/2/erp-sync → 200

Response:

```json
{
  "error": false,
  "message": "ERP sync status.",
  "code": 200,
  "data": {
    "origin": "erp",
    "linked": true,
    "invoice_no": "TEST-INV-502",
    "enabled": true,
    "state": "synced",
    "sides": {
      "front": {
        "state": "sent",
        "current_sent": true,
        "photos_kept": 1
      },
      "back": {
        "state": "none",
        "current_sent": false,
        "photos_kept": 0
      }
    },
    "last_error": null
  }
}
```

## EO-07 · Delivery edit sheet

### `EO-07_delivery_mismatch` — PATCH /app/orders/1/delivery → 409

Request body:

```json
{
  "order_code": "ENG-1",
  "adda_name": "x"
}
```

Response:

```json
{
  "error": true,
  "message": "This does not belong to order ENG-1001. Nothing was saved.",
  "code": 409,
  "data": {
    "reason": "order_mismatch"
  }
}
```

### `EO-07_delivery_save` — PATCH /app/orders/1/delivery → 200

Request body:

```json
{
  "order_code": "ENG-1001",
  "delivery_date": "2026-11-05",
  "pandi_name": "TEST Pandi",
  "adda_name": "TEST Adda"
}
```

Response:

```json
{
  "error": false,
  "message": "Delivery details saved.",
  "code": 200,
  "data": {
    "order": {
      "id": 1,
      "key": "web-1",
      "origin": "website",
      "code": "ENG-1001",
      "status": "pending",
      "source": "website",
      "placed_at": "2026-11-04T03:00:00+00:00",
      "order_date": "2026-11-04",
      "delivery_date": "2026-11-05",
      "effective_date": "2026-11-04",
      "today": "2026-11-04",
      "total": 5000,
      "total_scope": "order",
      "note": null,
      "customer": {
        "name": "TEST Ali Kiryana",
        "phone": "03001234567",
        "address": "Shop 4, Test Market",
        "city": "Lahore"
      },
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
      "pandi_name": "TEST Pandi",
      "adda_name": "TEST Adda",
      "builty": {
        "front": {
          "uploaded": false
        },
        "back": {
          "uploaded": false
        },
        "uploaded_count": 0,
        "complete": false
      },
      "erp_link": null,
      "history": []
    }
  }
}
```

### `EO-07_delivery_validation` — PATCH /app/orders/1/delivery → 422

Request body:

```json
{
  "order_code": "ENG-1001",
  "delivery_date": "2026-02-30"
}
```

Response:

```json
{
  "error": true,
  "message": "Please check the highlighted fields.",
  "code": 422,
  "data": {
    "reason": "validation_failed",
    "fields": {
      "delivery_date": "Choose a valid date."
    }
  }
}
```

### `EO-07_erp_delivery_save` — PATCH /app/erp-sales/2/delivery → 200

Request body:

```json
{
  "order_code": "TEST-INV-502",
  "delivery_date": "2026-11-06"
}
```

Response:

```json
{
  "error": false,
  "message": "Delivery details saved.",
  "code": 200,
  "data": {
    "order": {
      "id": 2,
      "key": "erp-2",
      "origin": "erp",
      "code": "TEST-INV-502",
      "status": "posted",
      "source": "erp",
      "erp": {
        "sale_id": 502,
        "invoice_no": "TEST-INV-502",
        "offline_no": null,
        "vehicle": null,
        "remarks": null,
        "pandi_name": "TEST Pandi",
        "pandi_phone": "03001112233",
        "adda_name": "TEST Adda",
        "synced_at": "2026-11-04T05:00:00+00:00",
        "other_company_lines": 2
      },
      "placed_at": "2026-11-03T11:00:00+00:00",
      "order_date": "2026-11-03",
      "delivery_date": "2026-11-06",
      "effective_date": "2026-11-03",
      "today": "2026-11-04",
      "total": 12345.5,
      "total_scope": "whole_invoice",
      "payment": {
        "status": "partial",
        "amount": 12345.5,
        "paid": 5000,
        "remaining": 7345.5,
        "scope": "whole_invoice",
        "source": "erp",
        "checked_at": "2026-11-04T04:30:00+00:00"
      },
      "note": null,
      "customer": {
        "name": "TEST ERP Kiryana 502",
        "phone": "03211112233",
        "address": "Test Mandi",
        "city": "Multan"
      },
      "items": [
        {
          "id": 5021,
          "name": "England Today Razor",
          "urdu_name": "ٹوڈے ریزر",
          "sub": "48 pcs/box",
          "unit": "CTN",
          "qty": 2,
          "qty_text": "2 CTN + 5 PCS",
          "bonus": "3 PCS",
          "type": "sale"
        }
      ],
      "items_count": 1,
      "pandi_name": "TEST Pandi",
      "adda_name": "TEST Adda",
      "pandi_from_erp": true,
      "adda_from_erp": true,
      "builty": {
        "front": {
          "uploaded": false
        },
        "back": {
          "uploaded": false
        },
        "uploaded_count": 0,
        "complete": false
      },
      "history": []
    }
  }
}
```

## EO-08 · Builty viewer

### `EO-08_builty` — GET /app/orders/1/builty → 200

Response:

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
        "path": "/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
        "url": "http://localhost/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
      },
      "back": {
        "uploaded": true,
        "path": "/app/orders/1/builty/back/image?expires=1793770200&v=0479c08203af&signature=2a41de30df9cecf0a4d4522603035bd928f3a6668d8ba7770de6f8e6375b943a",
        "url": "http://localhost/app/orders/1/builty/back/image?expires=1793770200&v=0479c08203af&signature=2a41de30df9cecf0a4d4522603035bd928f3a6668d8ba7770de6f8e6375b943a",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
      },
      "uploaded_count": 2,
      "complete": true
    }
  }
}
```

### `EO-08_erp_builty` — GET /app/erp-sales/2/builty → 200

Response:

```json
{
  "error": false,
  "message": "Builty images retrieved.",
  "code": 200,
  "data": {
    "origin": "erp",
    "order_id": 2,
    "order_code": "TEST-INV-502",
    "builty": {
      "front": {
        "uploaded": true,
        "path": "/app/erp-sales/2/builty/front/image?expires=1793770200&v=0479c08203af&signature=8765314e5d77cd44d0c6447d16567b836e0d7c8c7ee394f6554c0256ac3d6909",
        "url": "http://localhost/app/erp-sales/2/builty/front/image?expires=1793770200&v=0479c08203af&signature=8765314e5d77cd44d0c6447d16567b836e0d7c8c7ee394f6554c0256ac3d6909",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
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

## EO-09 · Builty upload

### `EO-09_builty_upload_back` — POST /app/orders/1/builty/back → 201

multipart/form-data:

```json
{
  "order_code": "ENG-1001",
  "image": "<binary JPEG>"
}
```

Response:

```json
{
  "error": false,
  "message": "Builty back image saved.",
  "code": 201,
  "data": {
    "origin": "website",
    "order_id": 1,
    "order_code": "ENG-1001",
    "side": "back",
    "builty": {
      "front": {
        "uploaded": true,
        "path": "/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
        "url": "http://localhost/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
      },
      "back": {
        "uploaded": true,
        "path": "/app/orders/1/builty/back/image?expires=1793770200&v=0479c08203af&signature=2a41de30df9cecf0a4d4522603035bd928f3a6668d8ba7770de6f8e6375b943a",
        "url": "http://localhost/app/orders/1/builty/back/image?expires=1793770200&v=0479c08203af&signature=2a41de30df9cecf0a4d4522603035bd928f3a6668d8ba7770de6f8e6375b943a",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
      },
      "uploaded_count": 2,
      "complete": true
    }
  }
}
```

### `EO-09_builty_upload_front` — POST /app/orders/1/builty/front → 201

multipart/form-data:

```json
{
  "order_code": "ENG-1001",
  "image": "<binary JPEG>"
}
```

Response:

```json
{
  "error": false,
  "message": "Builty front image saved.",
  "code": 201,
  "data": {
    "origin": "website",
    "order_id": 1,
    "order_code": "ENG-1001",
    "side": "front",
    "builty": {
      "front": {
        "uploaded": true,
        "path": "/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
        "url": "http://localhost/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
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

### `EO-09_builty_upload_missing` — POST /app/orders/1/builty/front → 422

multipart/form-data:

```json
{
  "order_code": "ENG-1001"
}
```

Response:

```json
{
  "error": true,
  "message": "Choose a photo of the Builty front.",
  "code": 422,
  "data": {
    "reason": "validation_failed",
    "fields": {
      "image": "Choose a photo."
    }
  }
}
```

### `EO-09_erp_builty_upload_front` — POST /app/erp-sales/2/builty/front → 201

multipart/form-data:

```json
{
  "order_code": "TEST-INV-502",
  "image": "<binary JPEG>"
}
```

Response:

```json
{
  "error": false,
  "message": "Builty front image saved.",
  "code": 201,
  "data": {
    "origin": "erp",
    "order_id": 2,
    "order_code": "TEST-INV-502",
    "side": "front",
    "builty": {
      "front": {
        "uploaded": true,
        "path": "/app/erp-sales/2/builty/front/image?expires=1793770200&v=0479c08203af&signature=8765314e5d77cd44d0c6447d16567b836e0d7c8c7ee394f6554c0256ac3d6909",
        "url": "http://localhost/app/erp-sales/2/builty/front/image?expires=1793770200&v=0479c08203af&signature=8765314e5d77cd44d0c6447d16567b836e0d7c8c7ee394f6554c0256ac3d6909",
        "url_expires_at": "2026-11-04T05:30:00+00:00",
        "mime": "image/jpeg",
        "size": 36398,
        "width": 1200,
        "height": 1600,
        "sha256": "0479c08203af47ad004d11cd45dfe8a7e58557568032d3d04d1c6329221c5e6c",
        "uploaded_at": "2026-11-27T07:34:46+00:00"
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

## EO-10 · ERP invoice link

### `EO-10_erp_link` — GET /app/orders/1/erp-link?q=TEST-INV-501 → 200

Response:

```json
{
  "error": false,
  "message": "ERP invoice link retrieved.",
  "code": 200,
  "data": {
    "order_id": 1,
    "order_code": "ENG-1001",
    "erp_link": null,
    "candidates": [
      {
        "id": 3,
        "invoice_no": "TEST-INV-501",
        "customer_name": "TEST ERP Kiryana 501",
        "customer_phone": "03211112233",
        "city": "Multan",
        "sale_date": "2026-11-04",
        "total": 12345.5,
        "linked_here": false
      }
    ]
  }
}
```

### `EO-10_erp_link_create` — POST /app/orders/1/erp-link → 201

Request body:

```json
{
  "order_code": "ENG-1001",
  "erp_sale": 3,
  "invoice_no": "TEST-INV-501"
}
```

Response:

```json
{
  "error": false,
  "message": "Order linked to the ERP invoice.",
  "code": 201,
  "data": {
    "order_id": 1,
    "order_code": "ENG-1001",
    "erp_link": {
      "erp_sale": 3,
      "invoice_no": "TEST-INV-501",
      "customer_name": "TEST ERP Kiryana 501",
      "total": 12345.5,
      "sale_date": "2026-11-04",
      "linked_at": "2026-11-04T05:00:00+00:00",
      "erp_unavailable": false,
      "sync": {
        "front": "pending",
        "back": "pending"
      },
      "sync_error": null
    }
  }
}
```

### `EO-10_erp_link_delete` — DELETE /app/orders/1/erp-link → 200

Request body:

```json
{
  "order_code": "ENG-1001"
}
```

Response:

```json
{
  "error": false,
  "message": "Order unlinked from ERP invoice TEST-INV-501.",
  "code": 200,
  "data": {
    "order_id": 1,
    "order_code": "ENG-1001",
    "erp_link": null,
    "unlinked_invoice_no": "TEST-INV-501",
    "sent_to_erp": [
      "front",
      "back"
    ]
  }
}
```

### `EO-10_erp_link_mismatch` — POST /app/orders/1/erp-link → 409

Request body:

```json
{
  "order_code": "ENG-1001",
  "erp_sale": 3,
  "invoice_no": "TEST-INV-999"
}
```

Response:

```json
{
  "error": true,
  "message": "The invoice number does not match the chosen ERP invoice. Nothing was linked.",
  "code": 409,
  "data": {
    "reason": "invoice_mismatch"
  }
}
```

### `EO-10_erp_sync_retry` — POST /app/orders/1/erp-sync/retry → 200

Request body:

```json
{
  "order_code": "ENG-1001"
}
```

Response:

```json
{
  "error": false,
  "message": "Retry finished.",
  "code": 200,
  "data": {
    "origin": "website",
    "linked": true,
    "invoice_no": "TEST-INV-501",
    "enabled": true,
    "state": "synced",
    "sides": {
      "front": {
        "state": "sent",
        "current_sent": true,
        "photos_kept": 1
      },
      "back": {
        "state": "sent",
        "current_sent": true,
        "photos_kept": 1
      }
    },
    "last_error": null,
    "result": {
      "front": "unchanged",
      "back": "unchanged"
    }
  }
}
```

### `EO-10_erp_sync_status` — GET /app/orders/1/erp-sync → 200

Response:

```json
{
  "error": false,
  "message": "ERP sync status.",
  "code": 200,
  "data": {
    "origin": "website",
    "linked": true,
    "invoice_no": "TEST-INV-501",
    "enabled": true,
    "state": "synced",
    "sides": {
      "front": {
        "state": "sent",
        "current_sent": true,
        "photos_kept": 1
      },
      "back": {
        "state": "sent",
        "current_sent": true,
        "photos_kept": 1
      }
    },
    "last_error": null
  }
}
```

## EO-12 · My account

### `EO-12_logout` — POST /app/auth/logout → 200

Response:

```json
{
  "error": false,
  "message": "Signed out.",
  "code": 200,
  "data": {
    "logged_out": true
  }
}
```

## EO-13 · Notifications

### `EO-13_notification_not_found` — POST /app/notifications/999999/read → 404

Response:

```json
{
  "error": true,
  "message": "No such notification.",
  "code": 404,
  "data": {
    "reason": "not_found"
  }
}
```

### `EO-13_notification_read` — POST /app/notifications/1/read → 200

Response:

```json
{
  "error": false,
  "message": "Marked as read.",
  "code": 200,
  "data": {
    "notification": {
      "id": 1,
      "type": "order.new",
      "title": "TEST New order ENG-1001",
      "body": "TEST Ali Kiryana · Lahore",
      "route": "/orders/1",
      "read": true,
      "createdAt": "2026-11-04T04:00:00+00:00"
    }
  }
}
```

### `EO-13_notifications` — GET /app/notifications → 200

Response:

```json
{
  "error": false,
  "message": "Notifications retrieved.",
  "code": 200,
  "data": {
    "notifications": [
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
}
```

### `EO-13_notifications_read_all` — POST /app/notifications/read-all → 200

Response:

```json
{
  "error": false,
  "message": "0 notifications marked as read.",
  "code": 200,
  "data": {
    "marked": 0
  }
}
```

## EO-16 · Push registration & push tap

### `EO-16_device_register` — POST /app/devices → 200

Request body:

```json
{
  "token": "test-fcm-token-0001",
  "platform": "android",
  "device_id": "test-device-1",
  "app_version": "1.8.3"
}
```

Response:

```json
{
  "error": false,
  "message": "Device registered.",
  "code": 200,
  "data": {
    "device": {
      "id": 1,
      "registered": true
    }
  }
}
```

### `EO-16_device_register_validation` — POST /app/devices → 422

Response:

```json
{
  "error": true,
  "message": "Please check the highlighted fields.",
  "code": 422,
  "data": {
    "reason": "validation_failed",
    "fields": {
      "token": "A valid FCM registration token is required."
    }
  }
}
```

### `EO-16_device_unregister` — POST /app/devices/unregister → 200

Request body:

```json
{
  "token": "test-fcm-token-0001"
}
```

Response:

```json
{
  "error": false,
  "message": "Device removed.",
  "code": 200,
  "data": {
    "removed": 1
  }
}
```
