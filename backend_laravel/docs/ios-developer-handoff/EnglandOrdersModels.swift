// EnglandOrdersModels.swift — generated from openapi.json (2026.11.27) by build_handoff.py.
// Do not edit by hand: regenerate when the API changes. JSON keys are the backend's exact names (CodingKeys).
// Every property is optional unless the schema guarantees it, so a new server field never breaks decoding.

import Foundation

/// The England Orders app envelope: every `/app/*` JSON response.
public struct AppEnvelope<T: Decodable>: Decodable {
    public let error: Bool
    public let message: String
    public let code: Int
    public let data: T?
}

/// Any JSON value (used for free-form objects such as `result` or `fields`).
public enum JSONValue: Codable, Equatable {
    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null } else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) } else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) } else { self = .object(try c.decode([String: JSONValue].self)) }
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self { case .string(let s): try c.encode(s); case .number(let n): try c.encode(n); case .bool(let b): try c.encode(b)
        case .object(let o): try c.encode(o); case .array(let a): try c.encode(a); case .null: try c.encodeNil() }
    }
}

public struct PostAuthLoginData: Codable {
    public let token: String?
    public let user: AppUser?

    enum CodingKeys: String, CodingKey {
        case token
        case user
    }
}

public struct AppUser: Codable {
    public let id: Int?
    public let username: String?
    public let role: String?

    enum CodingKeys: String, CodingKey {
        case id
        case username
        case role
    }
}

public struct GetAuthMeData: Codable {
    public let user: AppUser?

    enum CodingKeys: String, CodingKey {
        case user
    }
}

public struct PostAuthLogoutData: Codable {
    public let loggedOut: Bool?

    enum CodingKeys: String, CodingKey {
        case loggedOut = "logged_out"
    }
}

public struct GetOrdersData: Codable {
    public let orders: [OrderCard]?
    public let meta: GetOrdersDataMeta?
    /// Total of every list for the SAME q/filters (independent of `tab`).
    public let counts: GetOrdersDataCounts?
    public let sources: GetOrdersDataSources?

    enum CodingKeys: String, CodingKey {
        case orders
        case meta
        case counts
        case sources
    }
}

public struct OrderCard: Codable {
    public let id: Int?
    public let key: String?
    public let origin: String?
    public let code: String?
    public let status: String?
    public let source: String?
    public let placedAt: String?
    public let orderDate: String?
    public let deliveryDate: String?
    public let effectiveDate: String?
    public let customer: Customer?
    public let pandiName: String?
    public let addaName: String?
    public let items: [OrderLine]?
    public let itemsCount: Int?
    public let builty: BuiltySummary?
    public let payment: Payment?

    enum CodingKeys: String, CodingKey {
        case id
        case key
        case origin
        case code
        case status
        case source
        case placedAt = "placed_at"
        case orderDate = "order_date"
        case deliveryDate = "delivery_date"
        case effectiveDate = "effective_date"
        case customer
        case pandiName = "pandi_name"
        case addaName = "adda_name"
        case items
        case itemsCount = "items_count"
        case builty
        case payment
    }
}

public struct Customer: Codable {
    public let name: String?
    public let phone: String?
    public let city: String?
    /// Detail only.
    public let address: String?

    enum CodingKeys: String, CodingKey {
        case name
        case phone
        case city
        case address
    }
}

public struct OrderLine: Codable {
    public let id: Int?
    public let name: String?
    public let sub: String?
    public let unit: String?
    public let qty: Int?
    /// ERP lines only.
    public let urduName: String?
    /// ERP lines only, e.g. `2 CTN + 5 PCS`.
    public let qtyText: String?
    /// ERP lines only, e.g. `3 PCS`.
    public let bonus: String?
    /// ERP lines only (`sale`).
    public let type: String?

    enum CodingKeys: String, CodingKey {
        case id
        case name
        case sub
        case unit
        case qty
        case urduName = "urdu_name"
        case qtyText = "qty_text"
        case bonus
        case type
    }
}

public struct BuiltySummary: Codable {
    public let front: BuiltySideSummary?
    public let back: BuiltySideSummary?
    public let uploadedCount: Int?
    /// True when the FRONT is uploaded (the back is optional).
    public let complete: Bool?

    enum CodingKeys: String, CodingKey {
        case front
        case back
        case uploadedCount = "uploaded_count"
        case complete
    }
}

public struct BuiltySideSummary: Codable {
    public let uploaded: Bool?
    public let uploadedAt: String?

    enum CodingKeys: String, CodingKey {
        case uploaded
        case uploadedAt = "uploaded_at"
    }
}

public struct Payment: Codable {
    public let status: String?
    public let amount: Double?
    public let paid: Double?
    public let remaining: Double?
    public let scope: String?
    public let source: String?
    public let checkedAt: String?

    enum CodingKeys: String, CodingKey {
        case status
        case amount
        case paid
        case remaining
        case scope
        case source
        case checkedAt = "checked_at"
    }
}

public struct GetOrdersDataMeta: Codable {
    public let tab: String?
    public let page: Int?
    public let perPage: Int?
    public let total: Int?
    public let lastPage: Int?
    public let hasMore: Bool?
    public let today: String?
    public let timezone: String?
    /// Inclusive business-day range of each list (`all` = null).
    public let ranges: GetOrdersDataMetaRanges?

    enum CodingKeys: String, CodingKey {
        case tab
        case page
        case perPage = "per_page"
        case total
        case lastPage = "last_page"
        case hasMore = "has_more"
        case today
        case timezone
        case ranges
    }
}

public struct GetOrdersDataMetaRanges: Codable {
    public let today: DateRange?
    public let yesterday: DateRange?
    public let previous: DateRange?
    public let all: DateRange?
    public let tomorrow: DateRange?

    enum CodingKeys: String, CodingKey {
        case today
        case yesterday
        case previous
        case all
        case tomorrow
    }
}

public struct DateRange: Codable {
    public let from: String?
    public let to: String?

    enum CodingKeys: String, CodingKey {
        case from
        case to
    }
}

public struct GetOrdersDataCounts: Codable {
    public let today: Int?
    public let yesterday: Int?
    public let previous: Int?
    public let all: Int?
    public let tomorrow: Int?

    enum CodingKeys: String, CodingKey {
        case today
        case yesterday
        case previous
        case all
        case tomorrow
    }
}

public struct GetOrdersDataSources: Codable {
    public let website: GetOrdersDataSourcesWebsite?
    public let erp: ErpSourceStatus?

    enum CodingKeys: String, CodingKey {
        case website
        case erp
    }
}

public struct GetOrdersDataSourcesWebsite: Codable {
    public let enabled: Bool?

    enum CodingKeys: String, CodingKey {
        case enabled
    }
}

public struct ErpSourceStatus: Codable {
    public let enabled: Bool?
    public let lastSuccessAt: String?
    public let lastAttemptAt: String?
    public let ok: Bool?
    public let error: String?

    enum CodingKeys: String, CodingKey {
        case enabled
        case lastSuccessAt = "last_success_at"
        case lastAttemptAt = "last_attempt_at"
        case ok
        case error
    }
}

public struct GetNotificationsData: Codable {
    public let notifications: [AppNotification]?
    public let unread: Int?

    enum CodingKeys: String, CodingKey {
        case notifications
        case unread
    }
}

public struct AppNotification: Codable {
    public let id: Int?
    public let type: String?
    public let title: String?
    public let body: String?
    public let route: String?
    public let read: Bool?
    public let createdAt: String?

    enum CodingKeys: String, CodingKey {
        case id
        case type
        case title
        case body
        case route
        case read
        case createdAt
    }
}

public struct PostNotificationsIdReadData: Codable {
    public let notification: AppNotification?

    enum CodingKeys: String, CodingKey {
        case notification
    }
}

public struct PostNotificationsReadAllData: Codable {
    public let marked: Int?

    enum CodingKeys: String, CodingKey {
        case marked
    }
}

public struct GetOrdersIdData: Codable {
    public let order: OrderDetail?

    enum CodingKeys: String, CodingKey {
        case order
    }
}

public struct OrderDetail: Codable {
    public let id: Int?
    public let key: String?
    public let origin: String?
    public let code: String?
    public let status: String?
    public let source: String?
    public let placedAt: String?
    public let orderDate: String?
    public let deliveryDate: String?
    public let effectiveDate: String?
    public let customer: Customer?
    public let pandiName: String?
    public let addaName: String?
    public let items: [OrderLine]?
    public let itemsCount: Int?
    public let builty: BuiltyInfo?
    public let payment: Payment?
    public let today: String?
    public let total: Double?
    public let totalScope: String?
    public let note: String?
    public let erpLink: ErpLinkStatus?
    /// ERP invoices only.
    public let erp: OrderDetailErp?
    /// ERP invoices only.
    public let pandiFromErp: Bool?
    /// ERP invoices only.
    public let addaFromErp: Bool?
    public let history: [OrderDetailHistoryItem]?

    enum CodingKeys: String, CodingKey {
        case id
        case key
        case origin
        case code
        case status
        case source
        case placedAt = "placed_at"
        case orderDate = "order_date"
        case deliveryDate = "delivery_date"
        case effectiveDate = "effective_date"
        case customer
        case pandiName = "pandi_name"
        case addaName = "adda_name"
        case items
        case itemsCount = "items_count"
        case builty
        case payment
        case today
        case total
        case totalScope = "total_scope"
        case note
        case erpLink = "erp_link"
        case erp
        case pandiFromErp = "pandi_from_erp"
        case addaFromErp = "adda_from_erp"
        case history
    }
}

public struct BuiltyInfo: Codable {
    public let front: BuiltySide?
    public let back: BuiltySide?
    public let uploadedCount: Int?
    public let complete: Bool?

    enum CodingKeys: String, CodingKey {
        case front
        case back
        case uploadedCount = "uploaded_count"
        case complete
    }
}

public struct BuiltySide: Codable {
    public let uploaded: Bool?
    /// Relative temporary signed URL (30 min) to the image bytes.
    public let path: String?
    /// Absolute temporary signed URL (30 min).
    public let url: String?
    public let urlExpiresAt: String?
    public let mime: String?
    public let size: Int?
    public let width: Int?
    public let height: Int?
    public let sha256: String?
    public let uploadedAt: String?

    enum CodingKeys: String, CodingKey {
        case uploaded
        case path
        case url
        case urlExpiresAt = "url_expires_at"
        case mime
        case size
        case width
        case height
        case sha256
        case uploadedAt = "uploaded_at"
    }
}

public struct ErpLinkStatus: Codable {
    public let erpSale: Int?
    public let invoiceNo: String?
    public let customerName: String?
    public let total: Double?
    public let saleDate: String?
    public let linkedAt: String?
    public let erpUnavailable: Bool?
    public let sync: ErpLinkStatusSync?
    public let syncError: String?

    enum CodingKeys: String, CodingKey {
        case erpSale = "erp_sale"
        case invoiceNo = "invoice_no"
        case customerName = "customer_name"
        case total
        case saleDate = "sale_date"
        case linkedAt = "linked_at"
        case erpUnavailable = "erp_unavailable"
        case sync
        case syncError = "sync_error"
    }
}

public struct ErpLinkStatusSync: Codable {
    public let front: String?
    public let back: String?

    enum CodingKeys: String, CodingKey {
        case front
        case back
    }
}

public struct OrderDetailErp: Codable {
    public let saleId: Int?
    public let invoiceNo: String?
    public let offlineNo: String?
    public let vehicle: String?
    public let remarks: String?
    public let pandiName: String?
    public let pandiPhone: String?
    public let addaName: String?
    public let syncedAt: String?
    public let otherCompanyLines: Int?

    enum CodingKeys: String, CodingKey {
        case saleId = "sale_id"
        case invoiceNo = "invoice_no"
        case offlineNo = "offline_no"
        case vehicle
        case remarks
        case pandiName = "pandi_name"
        case pandiPhone = "pandi_phone"
        case addaName = "adda_name"
        case syncedAt = "synced_at"
        case otherCompanyLines = "other_company_lines"
    }
}

public struct OrderDetailHistoryItem: Codable {
    public let status: String?
    public let note: String?
    public let at: String?

    enum CodingKeys: String, CodingKey {
        case status
        case note
        case at
    }
}

public struct GetErpSalesIdData: Codable {
    public let order: OrderDetail?

    enum CodingKeys: String, CodingKey {
        case order
    }
}

public struct PatchOrdersIdDeliveryData: Codable {
    public let order: OrderDetail?

    enum CodingKeys: String, CodingKey {
        case order
    }
}

public struct PatchErpSalesIdDeliveryData: Codable {
    public let order: OrderDetail?

    enum CodingKeys: String, CodingKey {
        case order
    }
}

public struct GetOrdersIdBuiltyData: Codable {
    public let origin: String?
    public let orderId: Int?
    public let orderCode: String?
    public let builty: BuiltyInfo?

    enum CodingKeys: String, CodingKey {
        case origin
        case orderId = "order_id"
        case orderCode = "order_code"
        case builty
    }
}

public struct GetErpSalesIdBuiltyData: Codable {
    public let origin: String?
    public let orderId: Int?
    public let orderCode: String?
    public let builty: BuiltyInfo?

    enum CodingKeys: String, CodingKey {
        case origin
        case orderId = "order_id"
        case orderCode = "order_code"
        case builty
    }
}

public struct PostOrdersIdBuiltySideData: Codable {
    public let origin: String?
    public let orderId: Int?
    public let orderCode: String?
    public let side: String?
    public let builty: BuiltyInfo?

    enum CodingKeys: String, CodingKey {
        case origin
        case orderId = "order_id"
        case orderCode = "order_code"
        case side
        case builty
    }
}

public struct PostErpSalesIdBuiltySideData: Codable {
    public let origin: String?
    public let orderId: Int?
    public let orderCode: String?
    public let side: String?
    public let builty: BuiltyInfo?

    enum CodingKeys: String, CodingKey {
        case origin
        case orderId = "order_id"
        case orderCode = "order_code"
        case side
        case builty
    }
}

public struct GetOrdersIdErpLinkData: Codable {
    public let orderId: Int?
    public let orderCode: String?
    public let erpLink: ErpLinkStatus?
    public let candidates: [GetOrdersIdErpLinkDataCandidatesItem]?

    enum CodingKeys: String, CodingKey {
        case orderId = "order_id"
        case orderCode = "order_code"
        case erpLink = "erp_link"
        case candidates
    }
}

public struct GetOrdersIdErpLinkDataCandidatesItem: Codable {
    public let id: Int?
    public let invoiceNo: String?
    public let customerName: String?
    public let customerPhone: String?
    public let city: String?
    public let saleDate: String?
    public let total: Double?
    public let linkedHere: Bool?

    enum CodingKeys: String, CodingKey {
        case id
        case invoiceNo = "invoice_no"
        case customerName = "customer_name"
        case customerPhone = "customer_phone"
        case city
        case saleDate = "sale_date"
        case total
        case linkedHere = "linked_here"
    }
}

public struct PostOrdersIdErpLinkData: Codable {
    public let orderId: Int?
    public let orderCode: String?
    public let erpLink: ErpLinkStatus?

    enum CodingKeys: String, CodingKey {
        case orderId = "order_id"
        case orderCode = "order_code"
        case erpLink = "erp_link"
    }
}

public struct DeleteOrdersIdErpLinkData: Codable {
    public let orderId: Int?
    public let orderCode: String?
    public let erpLink: JSONValue?
    public let unlinkedInvoiceNo: String?
    public let sentToErp: [String]?

    enum CodingKeys: String, CodingKey {
        case orderId = "order_id"
        case orderCode = "order_code"
        case erpLink = "erp_link"
        case unlinkedInvoiceNo = "unlinked_invoice_no"
        case sentToErp = "sent_to_erp"
    }
}

public struct PostDevicesData: Codable {
    public let device: PostDevicesDataDevice?

    enum CodingKeys: String, CodingKey {
        case device
    }
}

public struct PostDevicesDataDevice: Codable {
    public let id: Int?
    public let registered: Bool?

    enum CodingKeys: String, CodingKey {
        case id
        case registered
    }
}

public struct PostDevicesUnregisterData: Codable {
    public let removed: Int?

    enum CodingKeys: String, CodingKey {
        case removed
    }
}

public struct PostErpSalesSyncData: Codable {
    public let summary: PostErpSalesSyncDataSummary?
    public let erp: ErpSourceStatus?

    enum CodingKeys: String, CodingKey {
        case summary
        case erp
    }
}

public struct PostErpSalesSyncDataSummary: Codable {
    public let fetched: Int?
    public let upserted: Int?
    public let removed: Int?
    public let restored: Int?
    public let healed: Int?
    public let pages: Int?
    /// True when this run also re-checked the ERP's id list.
    public let reconciled: Bool?
    public let builtyLinked: Int?
    /// ERP payment-status check of this run.
    public let payments: PostErpSalesSyncDataSummaryPayments?

    enum CodingKeys: String, CodingKey {
        case fetched
        case upserted
        case removed
        case restored
        case healed
        case pages
        case reconciled
        case builtyLinked = "builty_linked"
        case payments
    }
}

public struct PostErpSalesSyncDataSummaryPayments: Codable {
    public let checked: Int?
    public let changed: Int?
    public let requests: Int?
    public let skipped: String?

    enum CodingKeys: String, CodingKey {
        case checked
        case changed
        case requests
        case skipped
    }
}

public struct GetOrdersIdErpSyncData: Codable {
    public let origin: String?
    public let linked: Bool?
    public let invoiceNo: String?
    public let enabled: Bool?
    public let state: String?
    public let sides: JSONValue?
    public let lastError: String?

    enum CodingKeys: String, CodingKey {
        case origin
        case linked
        case invoiceNo = "invoice_no"
        case enabled
        case state
        case sides
        case lastError = "last_error"
    }
}

public struct PostOrdersIdErpSyncRetryData: Codable {
    public let origin: String?
    public let linked: Bool?
    public let invoiceNo: String?
    public let enabled: Bool?
    public let state: String?
    public let sides: JSONValue?
    public let lastError: String?
    public let result: JSONValue?

    enum CodingKeys: String, CodingKey {
        case origin
        case linked
        case invoiceNo = "invoice_no"
        case enabled
        case state
        case sides
        case lastError = "last_error"
        case result
    }
}

public struct GetErpSalesIdErpSyncData: Codable {
    public let origin: String?
    public let linked: Bool?
    public let invoiceNo: String?
    public let enabled: Bool?
    public let state: String?
    public let sides: JSONValue?
    public let lastError: String?

    enum CodingKeys: String, CodingKey {
        case origin
        case linked
        case invoiceNo = "invoice_no"
        case enabled
        case state
        case sides
        case lastError = "last_error"
    }
}

public struct PostErpSalesIdErpSyncRetryData: Codable {
    public let origin: String?
    public let linked: Bool?
    public let invoiceNo: String?
    public let enabled: Bool?
    public let state: String?
    public let sides: JSONValue?
    public let lastError: String?
    public let result: JSONValue?

    enum CodingKeys: String, CodingKey {
        case origin
        case linked
        case invoiceNo = "invoice_no"
        case enabled
        case state
        case sides
        case lastError = "last_error"
        case result
    }
}

public struct AppError: Codable {
    public let error: Bool?
    public let message: String?
    public let code: Int?
    public let data: AppErrorData?

    enum CodingKeys: String, CodingKey {
        case error
        case message
        case code
        case data
    }
}

public struct AppErrorData: Codable {
    /// Machine-readable reason.
    public let reason: String?
    public let fields: JSONValue?

    enum CodingKeys: String, CodingKey {
        case reason
        case fields
    }
}

// Response type of each endpoint the screens call: AppEnvelope<…>.
public enum EnglandOrdersEndpoints {
    // POST /app/auth/login → AppEnvelope<PostAuthLoginData>
    // GET /app/auth/me → AppEnvelope<GetAuthMeData>
    // POST /app/auth/logout → AppEnvelope<PostAuthLogoutData>
    // GET /app/orders → AppEnvelope<GetOrdersData>
    // GET /app/notifications → AppEnvelope<GetNotificationsData>
    // POST /app/notifications/{id}/read → AppEnvelope<PostNotificationsIdReadData>
    // POST /app/notifications/read-all → AppEnvelope<PostNotificationsReadAllData>
    // GET /app/orders/{id} → AppEnvelope<GetOrdersIdData>
    // GET /app/erp-sales/{id} → AppEnvelope<GetErpSalesIdData>
    // PATCH /app/orders/{id}/delivery → AppEnvelope<PatchOrdersIdDeliveryData>
    // PATCH /app/erp-sales/{id}/delivery → AppEnvelope<PatchErpSalesIdDeliveryData>
    // GET /app/orders/{id}/builty → AppEnvelope<GetOrdersIdBuiltyData>
    // GET /app/erp-sales/{id}/builty → AppEnvelope<GetErpSalesIdBuiltyData>
    // POST /app/orders/{id}/builty/{side} → AppEnvelope<PostOrdersIdBuiltySideData>
    // POST /app/erp-sales/{id}/builty/{side} → AppEnvelope<PostErpSalesIdBuiltySideData>
    // GET /app/orders/{id}/erp-link → AppEnvelope<GetOrdersIdErpLinkData>
    // POST /app/orders/{id}/erp-link → AppEnvelope<PostOrdersIdErpLinkData>
    // DELETE /app/orders/{id}/erp-link → AppEnvelope<DeleteOrdersIdErpLinkData>
    // POST /app/devices → AppEnvelope<PostDevicesData>
    // POST /app/devices/unregister → AppEnvelope<PostDevicesUnregisterData>
    // POST /app/erp-sales/sync → AppEnvelope<PostErpSalesSyncData>
    // GET /app/orders/{id}/erp-sync → AppEnvelope<GetOrdersIdErpSyncData>
    // POST /app/orders/{id}/erp-sync/retry → AppEnvelope<PostOrdersIdErpSyncRetryData>
    // GET /app/erp-sales/{id}/erp-sync → AppEnvelope<GetErpSalesIdErpSyncData>
    // POST /app/erp-sales/{id}/erp-sync/retry → AppEnvelope<PostErpSalesIdErpSyncRetryData>
}
