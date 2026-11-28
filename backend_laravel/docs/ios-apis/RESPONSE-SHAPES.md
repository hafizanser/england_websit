# Complete response shapes

Base: `https://englandwaly.com/api`  
Rule: **list → `data: [...]`** · **one record → `data: {...}`** · empty list → **`data: []`**  
No wrappers: no `orders`, `order`, `user`, `notifications`, `notification`, `device`.

---

## 1. Login — `POST /app/auth/login` → 200

```json
{
  "error": false,
  "message": "Signed in.",
  "code": 200,
  "data": {
    "token": "1|abcdefghijklmnopqrstuvwxyz0123456789",
    "id": 1,
    "username": "teamlead",
    "role": "admin"
  }
}
```

### Login invalid — 401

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

### Login validation — 422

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

---

## 2. Me — `GET /app/auth/me` → 200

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

### Unauthenticated — 401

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

---

## 3. Logout — `POST /app/auth/logout` → 200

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

---

## 4. Orders list — `GET /app/orders?tab=all&page=1&per_page=20` → 200

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": [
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
      },
      "payment": null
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
    }
  ],
  "meta": {
    "tab": "all",
    "today": "2026-11-04",
    "page": 1,
    "per_page": 20,
    "total": 3,
    "last_page": 1,
    "has_more": false,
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
      "all": null
    }
  },
  "counts": {
    "today": 2,
    "yesterday": 1,
    "previous": 0,
    "all": 3
  },
  "sources": {
    "website": {
      "enabled": true
    },
    "erp": {
      "enabled": true,
      "ok": true,
      "last_success_at": "2026-11-04T05:00:00+00:00",
      "last_attempt_at": "2026-11-04T05:00:00+00:00",
      "error": null
    }
  }
}
```

### Empty list

```json
{
  "error": false,
  "message": "Orders retrieved.",
  "code": 200,
  "data": [],
  "meta": {
    "tab": "today",
    "today": "2026-11-04",
    "page": 1,
    "per_page": 20,
    "total": 0,
    "last_page": 1,
    "has_more": false,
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
      "all": null
    }
  },
  "counts": {
    "today": 0,
    "yesterday": 0,
    "previous": 0,
    "all": 0
  },
  "sources": {
    "website": {
      "enabled": true
    },
    "erp": {
      "enabled": true,
      "ok": true,
      "error": null
    }
  }
}
```

---

## 5. Website order detail — `GET /app/orders/1` → 200

```json
{
  "error": false,
  "message": "Order retrieved.",
  "code": 200,
  "data": {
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
```

### Not found — 404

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

---

## 6. ERP sale detail — `GET /app/erp-sales/2` → 200

```json
{
  "error": false,
  "message": "ERP sale retrieved.",
  "code": 200,
  "data": {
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
```

---

## 7. Delivery save — `PATCH /app/orders/1/delivery` → 200

**Request**

```json
{
  "order_code": "ENG-1001",
  "delivery_date": "2026-11-05",
  "pandi_name": "TEST Pandi",
  "adda_name": "TEST Adda"
}
```

**Response** (same shape as detail — `data` is the updated record)

```json
{
  "error": false,
  "message": "Delivery details saved.",
  "code": 200,
  "data": {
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
```

### Validation — 422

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

### Wrong order code — 409

```json
{
  "error": true,
  "message": "This photo does not belong to this order.",
  "code": 409,
  "data": {
    "reason": "order_mismatch"
  }
}
```

---

## 8. Builty GET — `GET /app/orders/1/builty` → 200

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
        "url": "https://englandwaly.com/api/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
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

---

## 9. Builty upload — `POST /app/orders/1/builty/front` → 201

**multipart:** `order_code`, `image`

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
        "url": "https://englandwaly.com/api/app/orders/1/builty/front/image?expires=1793770200&v=0479c08203af&signature=d5788d83a7b49026c47b94e12c3dfdf2056d269b0b5cd93c2b6df082a213c0dc",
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

### Missing image — 422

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

---

## 10. Notifications list — `GET /app/notifications` → 200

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
    },
    {
      "id": 2,
      "type": "order_status",
      "title": "آرڈر ENG-1002 روانہ ہو گیا",
      "body": "نیا آرڈر — TEST Bilal Store (Multan)",
      "route": "/orders/2",
      "read": true,
      "createdAt": "2026-11-03T10:00:00+00:00"
    }
  ],
  "unread": 1
}
```

### Empty

```json
{
  "error": false,
  "message": "Notifications retrieved.",
  "code": 200,
  "data": [],
  "unread": 0
}
```

---

## 11. Mark one read — `POST /app/notifications/1/read` → 200

**Body:** `{}`

```json
{
  "error": false,
  "message": "Marked as read.",
  "code": 200,
  "data": {
    "id": 1,
    "type": "order.new",
    "title": "TEST New order ENG-1001",
    "body": "TEST Ali Kiryana · Lahore",
    "route": "/orders/1",
    "read": true,
    "createdAt": "2026-11-04T04:00:00+00:00"
  }
}
```

---

## 12. Mark all read — `POST /app/notifications/read-all` → 200

**Body:** `{}`

```json
{
  "error": false,
  "message": "2 notifications marked as read.",
  "code": 200,
  "data": {
    "marked": 2
  }
}
```

---

## 13. ERP link — `GET /app/orders/1/erp-link?q=TEST-INV-501` → 200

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
        "erp_sale_id": 10,
        "invoice_no": "TEST-INV-501",
        "sale_date": "2026-11-04",
        "customer_name": "TEST ERP Kiryana 501",
        "total": 5000
      }
    ]
  }
}
```

### Link create — `POST /app/orders/1/erp-link` → 201

**Request**

```json
{
  "order_code": "ENG-1001",
  "erp_sale": 10,
  "invoice_no": "TEST-INV-501"
}
```

**Response**

```json
{
  "error": false,
  "message": "Order linked to ERP invoice TEST-INV-501.",
  "code": 201,
  "data": {
    "order_id": 1,
    "order_code": "ENG-1001",
    "erp_link": {
      "erp_sale_id": 10,
      "invoice_no": "TEST-INV-501",
      "sale_date": "2026-11-04",
      "total": 5000,
      "sync": {
        "front": null,
        "back": null
      }
    }
  }
}
```

### Unlink — `DELETE /app/orders/1/erp-link` → 200

**Body**

```json
{
  "order_code": "ENG-1001"
}
```

**Response**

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
    "sent_to_erp": false
  }
}
```

---

## 14. Device register — `POST /app/devices` → 200

**Request**

```json
{
  "token": "test-fcm-token-0001",
  "platform": "android",
  "device_id": "test-device-1",
  "app_version": "1.8.3"
}
```

**Response**

```json
{
  "error": false,
  "message": "Device registered.",
  "code": 200,
  "data": {
    "id": 1,
    "registered": true
  }
}
```

---

## 15. Device unregister — `POST /app/devices/unregister` → 200

**Request**

```json
{
  "token": "test-fcm-token-0001"
}
```

**Response**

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
