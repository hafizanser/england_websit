# EO-04 — Filter sheet

**Route:** bottom sheet on EO-03  
**Purpose:** Server-side filters for the orders list.

## APIs

Same endpoint as EO-03:

### `GET /app/orders`

Extra query params applied together with `tab` / `q` / `page`:

| Param | Values |
|---|---|
| `from` | `YYYY-MM-DD` |
| `to` | `YYYY-MM-DD` |
| `front_url` / `back_url` | `uploaded` \| `partial` \| `pending` |
| `origin` | `website` \| `erp` |
| `status` | `pending` \| `confirmed` \| `packed` \| `shipped` \| `delivered` \| `cancelled` |

Quick chips (today / yesterday / last 7 days / this month) only set `from` / `to` from `meta.today` — no extra API.

**Response:** same shape as [EO-03](EO-03-orders-home.md) (`data` array + `meta` / `counts` / `sources`).

## Not on the server

- **Payment** filter  
- **City** filter  

Do not invent client-only paging filters for those (hides later pages).

## iOS behaviour

Apply → reload EO-03 page 1 with the query.  
If a date range is set and current tab ≠ `all`, switch to `all` (matches Android behaviour).
