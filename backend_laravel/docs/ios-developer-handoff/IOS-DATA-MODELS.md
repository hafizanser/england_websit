# iOS Data Models

Swift `Codable` models generated from the Swagger schemas: **[EnglandOrdersModels.swift](EnglandOrdersModels.swift)** (drop it into the Xcode project). Regenerate with `build_handoff.py` whenever the API changes.

## Rules

- Decode every `/app/*` response as `AppEnvelope<T>`; check `error` before reading `data`. Errors decode as `AppEnvelope<AppErrorData>` — `data.reason` is the stable machine code, `message` is for display, `data.fields` holds validation messages.
- JSON keys are mapped with explicit `CodingKeys` (no `convertFromSnakeCase` needed). `createdAt` in notifications is already camelCase.
- All properties are optional, so an added server field or a missing optional one never breaks decoding; the screens decide what is required to render.
- **Dates:** keep as `String`. Business dates (`order_date`, `delivery_date`, `effective_date`, `today`, `meta.today`, `meta.ranges.*`, `sale_date`) are `YYYY-MM-DD` days in Pakistan time — never convert them to the phone's time zone. Timestamps (`placed_at`, `uploaded_at`, `checked_at`, `createdAt`, `url_expires_at`) are ISO-8601 with offset.
- **Money:** `total`, `payment.amount/paid/remaining`, `candidates[].total`, `erp_link.total` are returned but **the app shows no prices** — show `payment.status` only.
- **Ids:** website order ids and ERP sale ids overlap. Identify a record by `key` (`web-12`, `erp-12`) or by (`origin`, `id`).

## Models per endpoint

| Endpoint | `data` model |
|---|---|
| `POST /app/auth/login` | `PostAuthLoginData` |
| `GET /app/auth/me` | `GetAuthMeData` |
| `POST /app/auth/logout` | `PostAuthLogoutData` |
| `GET /app/orders` | `GetOrdersData` |
| `GET /app/notifications` | `GetNotificationsData` |
| `POST /app/notifications/{id}/read` | `PostNotificationsIdReadData` |
| `POST /app/notifications/read-all` | `PostNotificationsReadAllData` |
| `GET /app/orders/{id}` | `GetOrdersIdData` |
| `GET /app/erp-sales/{id}` | `GetErpSalesIdData` |
| `PATCH /app/orders/{id}/delivery` | `PatchOrdersIdDeliveryData` |
| `PATCH /app/erp-sales/{id}/delivery` | `PatchErpSalesIdDeliveryData` |
| `GET /app/orders/{id}/builty` | `GetOrdersIdBuiltyData` |
| `GET /app/erp-sales/{id}/builty` | `GetErpSalesIdBuiltyData` |
| `POST /app/orders/{id}/builty/{side}` | `PostOrdersIdBuiltySideData` |
| `POST /app/erp-sales/{id}/builty/{side}` | `PostErpSalesIdBuiltySideData` |
| `GET /app/orders/{id}/erp-link` | `GetOrdersIdErpLinkData` |
| `POST /app/orders/{id}/erp-link` | `PostOrdersIdErpLinkData` |
| `DELETE /app/orders/{id}/erp-link` | `DeleteOrdersIdErpLinkData` |
| `POST /app/devices` | `PostDevicesData` |
| `POST /app/devices/unregister` | `PostDevicesUnregisterData` |
| `POST /app/erp-sales/sync` | `PostErpSalesSyncData` |
| `GET /app/orders/{id}/erp-sync` | `GetOrdersIdErpSyncData` |
| `POST /app/orders/{id}/erp-sync/retry` | `PostOrdersIdErpSyncRetryData` |
| `GET /app/erp-sales/{id}/erp-sync` | `GetErpSalesIdErpSyncData` |
| `POST /app/erp-sales/{id}/erp-sync/retry` | `PostErpSalesIdErpSyncRetryData` |

## Model fields

### `PostAuthLoginData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `token` | `token` | `String?` |  |
| `user` | `user` | `AppUser?` |  |

### `AppUser`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `username` | `username` | `String?` |  |
| `role` | `role` | `String?` |  |

### `GetAuthMeData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `user` | `user` | `AppUser?` |  |

### `PostAuthLogoutData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `loggedOut` | `logged_out` | `Bool?` |  |

### `GetOrdersData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `orders` | `orders` | `[OrderCard]?` |  |
| `meta` | `meta` | `GetOrdersDataMeta?` |  |
| `counts` | `counts` | `GetOrdersDataCounts?` | Total of every list for the SAME q/filters (independent of `tab`). |
| `sources` | `sources` | `GetOrdersDataSources?` |  |

### `OrderCard`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `key` | `key` | `String?` |  |
| `origin` | `origin` | `String?` |  |
| `code` | `code` | `String?` |  |
| `status` | `status` | `String?` |  |
| `source` | `source` | `String?` |  |
| `placedAt` | `placed_at` | `String?` |  |
| `orderDate` | `order_date` | `String?` |  |
| `deliveryDate` | `delivery_date` | `String?` |  |
| `effectiveDate` | `effective_date` | `String?` |  |
| `customer` | `customer` | `Customer?` |  |
| `pandiName` | `pandi_name` | `String?` |  |
| `addaName` | `adda_name` | `String?` |  |
| `items` | `items` | `[OrderLine]?` |  |
| `itemsCount` | `items_count` | `Int?` |  |
| `builty` | `builty` | `BuiltySummary?` |  |
| `payment` | `payment` | `Payment?` |  |

### `Customer`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `name` | `name` | `String?` |  |
| `phone` | `phone` | `String?` |  |
| `city` | `city` | `String?` |  |
| `address` | `address` | `String?` | Detail only. |

### `OrderLine`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `name` | `name` | `String?` |  |
| `sub` | `sub` | `String?` |  |
| `unit` | `unit` | `String?` |  |
| `qty` | `qty` | `Int?` |  |
| `urduName` | `urdu_name` | `String?` | ERP lines only. |
| `qtyText` | `qty_text` | `String?` | ERP lines only, e.g. `2 CTN + 5 PCS`. |
| `bonus` | `bonus` | `String?` | ERP lines only, e.g. `3 PCS`. |
| `type` | `type` | `String?` | ERP lines only (`sale`). |

### `BuiltySummary`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `front` | `front` | `BuiltySideSummary?` |  |
| `back` | `back` | `BuiltySideSummary?` |  |
| `uploadedCount` | `uploaded_count` | `Int?` |  |
| `complete` | `complete` | `Bool?` | True when the FRONT is uploaded (the back is optional). |

### `BuiltySideSummary`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `uploaded` | `uploaded` | `Bool?` |  |
| `uploadedAt` | `uploaded_at` | `String?` |  |

### `Payment`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `status` | `status` | `String?` |  |
| `amount` | `amount` | `Double?` |  |
| `paid` | `paid` | `Double?` |  |
| `remaining` | `remaining` | `Double?` |  |
| `scope` | `scope` | `String?` |  |
| `source` | `source` | `String?` |  |
| `checkedAt` | `checked_at` | `String?` |  |

### `GetOrdersDataMeta`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `tab` | `tab` | `String?` |  |
| `page` | `page` | `Int?` |  |
| `perPage` | `per_page` | `Int?` |  |
| `total` | `total` | `Int?` |  |
| `lastPage` | `last_page` | `Int?` |  |
| `hasMore` | `has_more` | `Bool?` |  |
| `today` | `today` | `String?` |  |
| `timezone` | `timezone` | `String?` |  |
| `ranges` | `ranges` | `GetOrdersDataMetaRanges?` | Inclusive business-day range of each list (`all` = null). |

### `GetOrdersDataMetaRanges`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `today` | `today` | `DateRange?` |  |
| `yesterday` | `yesterday` | `DateRange?` |  |
| `previous` | `previous` | `DateRange?` |  |
| `all` | `all` | `DateRange?` |  |
| `tomorrow` | `tomorrow` | `DateRange?` |  |

### `DateRange`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `from` | `from` | `String?` |  |
| `to` | `to` | `String?` |  |

### `GetOrdersDataCounts`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `today` | `today` | `Int?` |  |
| `yesterday` | `yesterday` | `Int?` |  |
| `previous` | `previous` | `Int?` |  |
| `all` | `all` | `Int?` |  |
| `tomorrow` | `tomorrow` | `Int?` |  |

### `GetOrdersDataSources`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `website` | `website` | `GetOrdersDataSourcesWebsite?` |  |
| `erp` | `erp` | `ErpSourceStatus?` |  |

### `GetOrdersDataSourcesWebsite`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `enabled` | `enabled` | `Bool?` |  |

### `ErpSourceStatus`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `enabled` | `enabled` | `Bool?` |  |
| `lastSuccessAt` | `last_success_at` | `String?` |  |
| `lastAttemptAt` | `last_attempt_at` | `String?` |  |
| `ok` | `ok` | `Bool?` |  |
| `error` | `error` | `String?` |  |

### `GetNotificationsData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `notifications` | `notifications` | `[AppNotification]?` |  |
| `unread` | `unread` | `Int?` |  |

### `AppNotification`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `type` | `type` | `String?` |  |
| `title` | `title` | `String?` |  |
| `body` | `body` | `String?` |  |
| `route` | `route` | `String?` |  |
| `read` | `read` | `Bool?` |  |
| `createdAt` | `createdAt` | `String?` |  |

### `PostNotificationsIdReadData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `notification` | `notification` | `AppNotification?` |  |

### `PostNotificationsReadAllData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `marked` | `marked` | `Int?` |  |

### `GetOrdersIdData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `order` | `order` | `OrderDetail?` |  |

### `OrderDetail`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `key` | `key` | `String?` |  |
| `origin` | `origin` | `String?` |  |
| `code` | `code` | `String?` |  |
| `status` | `status` | `String?` |  |
| `source` | `source` | `String?` |  |
| `placedAt` | `placed_at` | `String?` |  |
| `orderDate` | `order_date` | `String?` |  |
| `deliveryDate` | `delivery_date` | `String?` |  |
| `effectiveDate` | `effective_date` | `String?` |  |
| `customer` | `customer` | `Customer?` |  |
| `pandiName` | `pandi_name` | `String?` |  |
| `addaName` | `adda_name` | `String?` |  |
| `items` | `items` | `[OrderLine]?` |  |
| `itemsCount` | `items_count` | `Int?` |  |
| `builty` | `builty` | `BuiltyInfo?` |  |
| `payment` | `payment` | `Payment?` |  |
| `today` | `today` | `String?` |  |
| `total` | `total` | `Double?` |  |
| `totalScope` | `total_scope` | `String?` |  |
| `note` | `note` | `String?` |  |
| `erpLink` | `erp_link` | `ErpLinkStatus?` |  |
| `erp` | `erp` | `OrderDetailErp?` | ERP invoices only. |
| `pandiFromErp` | `pandi_from_erp` | `Bool?` | ERP invoices only. |
| `addaFromErp` | `adda_from_erp` | `Bool?` | ERP invoices only. |
| `history` | `history` | `[OrderDetailHistoryItem]?` |  |

### `BuiltyInfo`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `front` | `front` | `BuiltySide?` |  |
| `back` | `back` | `BuiltySide?` |  |
| `uploadedCount` | `uploaded_count` | `Int?` |  |
| `complete` | `complete` | `Bool?` |  |

### `BuiltySide`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `uploaded` | `uploaded` | `Bool?` |  |
| `path` | `path` | `String?` | Relative temporary signed URL (30 min) to the image bytes. |
| `url` | `url` | `String?` | Absolute temporary signed URL (30 min). |
| `urlExpiresAt` | `url_expires_at` | `String?` |  |
| `mime` | `mime` | `String?` |  |
| `size` | `size` | `Int?` |  |
| `width` | `width` | `Int?` |  |
| `height` | `height` | `Int?` |  |
| `sha256` | `sha256` | `String?` |  |
| `uploadedAt` | `uploaded_at` | `String?` |  |

### `ErpLinkStatus`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `erpSale` | `erp_sale` | `Int?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `customerName` | `customer_name` | `String?` |  |
| `total` | `total` | `Double?` |  |
| `saleDate` | `sale_date` | `String?` |  |
| `linkedAt` | `linked_at` | `String?` |  |
| `erpUnavailable` | `erp_unavailable` | `Bool?` |  |
| `sync` | `sync` | `ErpLinkStatusSync?` |  |
| `syncError` | `sync_error` | `String?` |  |

### `ErpLinkStatusSync`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `front` | `front` | `String?` |  |
| `back` | `back` | `String?` |  |

### `OrderDetailErp`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `saleId` | `sale_id` | `Int?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `offlineNo` | `offline_no` | `String?` |  |
| `vehicle` | `vehicle` | `String?` |  |
| `remarks` | `remarks` | `String?` |  |
| `pandiName` | `pandi_name` | `String?` |  |
| `pandiPhone` | `pandi_phone` | `String?` |  |
| `addaName` | `adda_name` | `String?` |  |
| `syncedAt` | `synced_at` | `String?` |  |
| `otherCompanyLines` | `other_company_lines` | `Int?` |  |

### `OrderDetailHistoryItem`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `status` | `status` | `String?` |  |
| `note` | `note` | `String?` |  |
| `at` | `at` | `String?` |  |

### `GetErpSalesIdData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `order` | `order` | `OrderDetail?` |  |

### `PatchOrdersIdDeliveryData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `order` | `order` | `OrderDetail?` |  |

### `PatchErpSalesIdDeliveryData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `order` | `order` | `OrderDetail?` |  |

### `GetOrdersIdBuiltyData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `builty` | `builty` | `BuiltyInfo?` |  |

### `GetErpSalesIdBuiltyData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `builty` | `builty` | `BuiltyInfo?` |  |

### `PostOrdersIdBuiltySideData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `side` | `side` | `String?` |  |
| `builty` | `builty` | `BuiltyInfo?` |  |

### `PostErpSalesIdBuiltySideData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `side` | `side` | `String?` |  |
| `builty` | `builty` | `BuiltyInfo?` |  |

### `GetOrdersIdErpLinkData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `erpLink` | `erp_link` | `ErpLinkStatus?` |  |
| `candidates` | `candidates` | `[GetOrdersIdErpLinkDataCandidatesItem]?` |  |

### `GetOrdersIdErpLinkDataCandidatesItem`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `customerName` | `customer_name` | `String?` |  |
| `customerPhone` | `customer_phone` | `String?` |  |
| `city` | `city` | `String?` |  |
| `saleDate` | `sale_date` | `String?` |  |
| `total` | `total` | `Double?` |  |
| `linkedHere` | `linked_here` | `Bool?` |  |

### `PostOrdersIdErpLinkData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `erpLink` | `erp_link` | `ErpLinkStatus?` |  |

### `DeleteOrdersIdErpLinkData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `orderId` | `order_id` | `Int?` |  |
| `orderCode` | `order_code` | `String?` |  |
| `erpLink` | `erp_link` | `JSONValue?` |  |
| `unlinkedInvoiceNo` | `unlinked_invoice_no` | `String?` |  |
| `sentToErp` | `sent_to_erp` | `[String]?` |  |

### `PostDevicesData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `device` | `device` | `PostDevicesDataDevice?` |  |

### `PostDevicesDataDevice`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `id` | `id` | `Int?` |  |
| `registered` | `registered` | `Bool?` |  |

### `PostDevicesUnregisterData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `removed` | `removed` | `Int?` |  |

### `PostErpSalesSyncData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `summary` | `summary` | `PostErpSalesSyncDataSummary?` |  |
| `erp` | `erp` | `ErpSourceStatus?` |  |

### `PostErpSalesSyncDataSummary`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `fetched` | `fetched` | `Int?` |  |
| `upserted` | `upserted` | `Int?` |  |
| `removed` | `removed` | `Int?` |  |
| `restored` | `restored` | `Int?` |  |
| `healed` | `healed` | `Int?` |  |
| `pages` | `pages` | `Int?` |  |
| `reconciled` | `reconciled` | `Bool?` | True when this run also re-checked the ERP's id list. |
| `builtyLinked` | `builty_linked` | `Int?` |  |
| `payments` | `payments` | `PostErpSalesSyncDataSummaryPayments?` | ERP payment-status check of this run. |

### `PostErpSalesSyncDataSummaryPayments`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `checked` | `checked` | `Int?` |  |
| `changed` | `changed` | `Int?` |  |
| `requests` | `requests` | `Int?` |  |
| `skipped` | `skipped` | `String?` |  |

### `GetOrdersIdErpSyncData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `linked` | `linked` | `Bool?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `enabled` | `enabled` | `Bool?` |  |
| `state` | `state` | `String?` |  |
| `sides` | `sides` | `JSONValue?` |  |
| `lastError` | `last_error` | `String?` |  |

### `PostOrdersIdErpSyncRetryData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `linked` | `linked` | `Bool?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `enabled` | `enabled` | `Bool?` |  |
| `state` | `state` | `String?` |  |
| `sides` | `sides` | `JSONValue?` |  |
| `lastError` | `last_error` | `String?` |  |
| `result` | `result` | `JSONValue?` |  |

### `GetErpSalesIdErpSyncData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `linked` | `linked` | `Bool?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `enabled` | `enabled` | `Bool?` |  |
| `state` | `state` | `String?` |  |
| `sides` | `sides` | `JSONValue?` |  |
| `lastError` | `last_error` | `String?` |  |

### `PostErpSalesIdErpSyncRetryData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `origin` | `origin` | `String?` |  |
| `linked` | `linked` | `Bool?` |  |
| `invoiceNo` | `invoice_no` | `String?` |  |
| `enabled` | `enabled` | `Bool?` |  |
| `state` | `state` | `String?` |  |
| `sides` | `sides` | `JSONValue?` |  |
| `lastError` | `last_error` | `String?` |  |
| `result` | `result` | `JSONValue?` |  |

### `AppError`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `error` | `error` | `Bool?` |  |
| `message` | `message` | `String?` |  |
| `code` | `code` | `Int?` |  |
| `data` | `data` | `AppErrorData?` |  |

### `AppErrorData`

| Swift | JSON key | Type | Notes |
|---|---|---|---|
| `reason` | `reason` | `String?` | Machine-readable reason. |
| `fields` | `fields` | `JSONValue?` |  |
