# EO-07 — Delivery edit sheet

**Route:** sheet on EO-05 / EO-06  
**Purpose:** Save delivery date, Pandi name, Adda name.

## APIs

### Website

`PATCH /app/orders/{id}/delivery`

### ERP

`PATCH /app/erp-sales/{id}/delivery`

**Auth:** Bearer  
**Request** (send only fields that change; always send `order_code`)

```json
{
  "order_code": "ENG-1001",
  "delivery_date": "2026-11-05",
  "pandi_name": "TEST Pandi",
  "adda_name": "TEST Adda"
}
```

- Empty `delivery_date` string → clear (use invoice/order day).
- Empty pandi/adda → clear to "".

**Success 200 — `data` is the updated record**

```json
{
  "error": false,
  "message": "Delivery details saved.",
  "code": 200,
  "data": {
    "id": 1,
    "code": "ENG-1001",
    "delivery_date": "2026-11-05",
    "pandi_name": "TEST Pandi",
    "adda_name": "TEST Adda",
    "customer": {},
    "items": [],
        "front_url": "",
    "back_url": ""
  }
}
```

**409 wrong code**

```json
{
  "error": true,
  "code": 409,
  "data": { "reason": "order_mismatch" }
}
```

**422**

```json
{
  "error": true,
  "code": 422,
  "data": {
    "reason": "validation_failed",
    "fields": { "delivery_date": "Choose a valid date." }
  }
}
```
