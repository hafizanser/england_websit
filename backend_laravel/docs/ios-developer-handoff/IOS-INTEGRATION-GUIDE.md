# iOS Integration Guide

> Screen IDs (EO-01 … EO-17) are defined in [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md); ready Codable models are in [EnglandOrdersModels.swift](EnglandOrdersModels.swift) (the model sketches below show the shape; prefer the generated file).

Practical guidance and Swift examples for connecting a native iOS app to the England Orders staff API, matching what the Android app does today. Models are in [IOS-DATA-MODELS.md](IOS-DATA-MODELS.md).

> The Swift below targets iOS 16+ with Swift Concurrency. It was written against the verified contracts but **not compiled in this package** (no Swift toolchain was available). Treat it as a reference implementation and compile it in your project.

## Contents

1. [Base URL and environments](#1-base-url-and-environments)
2. [API client architecture](#2-api-client-architecture)
3. [Authentication interceptor](#3-authentication-interceptor)
4. [Request and response decoding](#4-request-and-response-decoding)
5. [Error handling](#error-handling)
6. [Endpoint wrappers](#6-endpoint-wrappers)
7. [Multipart Builty upload](#7-multipart-builty-upload)
8. [Image loading and caching (signed URLs)](#8-image-loading-and-caching-signed-urls)
9. [Share and download (there are no PDFs)](#9-share-and-download-there-are-no-pdfs)
10. [Pagination and the order list](#10-pagination-and-the-order-list)
11. [Retries, duplicates and cancellation](#11-retries-duplicates-and-cancellation)
12. [Loading, empty and error states](#12-loading-empty-and-error-states)
13. [Polling and app lifecycle](#13-polling-and-app-lifecycle)
14. [Dates, numbers and RTL](#14-dates-numbers-and-rtl)
15. [Checklist](#15-checklist)

## 1. Base URL and environments

| Environment | Base URL | Notes |
|---|---|---|
| Production | `https://englandwaly.com/api` | Live data. Only GET calls are safe for testing |
| Local | `http://127.0.0.1:8000` (simulator) or `http://<PC LAN IP>:8000` (device) | `php artisan serve` in `backend_laravel/`. The Android dev proxy uses port 8010 |

All paths in this package are relative to the base, e.g. `<base>/app/orders`. Never hard-code a host elsewhere: Builty image `path` values are also relative to the base.

```swift
enum APIEnvironment: String, CaseIterable {
    case production, local
    var baseURL: URL {
        switch self {
        case .production: return URL(string: "https://englandwaly.com/api")!
        case .local:      return URL(string: "http://127.0.0.1:8000")!   // override per developer
        }
    }
}
```

Select the environment per build configuration (e.g. an `API_BASE_URL` entry in an `.xcconfig` read from Info.plist). A local `http://` base needs an App Transport Security exception **in Debug only**. Like Android's `vite.config.js`, refuse a Release build whose base is not the production HTTPS URL.

## 2. API client architecture

```
Views / ViewModels
      │  async calls, typed results
      ▼
EnglandAPI (endpoint wrappers: login(), orders(), order(origin:id:) …)
      │
      ▼
APIClient (URLSession, JSON encode/decode, envelope check, auth header, 401 hook, timeouts)
      │                     │
      ▼                     ▼
TokenStore (Keychain)   SessionManager (signed-in state; reacts to 401 → Login)
```

- One `URLSession` with `URLSessionConfiguration.default`, `requestCachePolicy = .reloadIgnoringLocalCacheData` for `/app/*` (the server sends `no-store` anyway) and `waitsForConnectivity = false`, so offline errors appear immediately as on Android.
- Timeouts: 20 s for JSON calls and 120 s for uploads (Android values).
- Route every record call by `Origin`: `.website` → `/app/orders/{id}…`, `.erp` → `/app/erp-sales/{id}…`.

```swift
extension Origin {
    var base: String { self == .erp ? "/app/erp-sales" : "/app/orders" }
}
```

## 3. Authentication interceptor

```swift
actor TokenStore {
    private let service = "com.englandbymt.orders.auth"
    func token() -> String? { Keychain.read(service: service, account: "token") }
    func save(_ t: String) { Keychain.write(t, service: service, account: "token",
                                            accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly) }
    func clear() { Keychain.delete(service: service, account: "token") }
}
// `Keychain` = a thin SecItemAdd / SecItemCopyMatching / SecItemDelete wrapper.

final class APIClient {
    let baseURL: URL
    let session: URLSession
    let tokens: TokenStore
    var onUnauthorized: (() -> Void)?      // SessionManager signs out once

    init(baseURL: URL, tokens: TokenStore, session: URLSession = .shared) {
        self.baseURL = baseURL; self.tokens = tokens; self.session = session
    }

    func makeRequest(_ path: String, method: String = "GET", query: [String: String?] = [:],
                     body: Encodable? = nil, auth: Bool = true, timeout: TimeInterval = 20) async throws -> URLRequest {
        var comps = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        let items = query.compactMap { k, v in (v?.isEmpty == false) ? URLQueryItem(name: k, value: v) : nil }
        if !items.isEmpty { comps.queryItems = items }          // empty values are left out, like Android
        var req = URLRequest(url: comps.url!, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if auth, let t = await tokens.token() { req.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder.snake.encode(AnyEncodable(body))
        }
        return req
    }
}

extension JSONEncoder {
    static let snake: JSONEncoder = { let e = JSONEncoder(); e.keyEncodingStrategy = .convertToSnakeCase; return e }()
}
extension JSONDecoder {
    static let snake: JSONDecoder = { let d = JSONDecoder(); d.keyDecodingStrategy = .convertFromSnakeCase; return d }()
}
struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ v: Encodable) { value = v }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}
```

Rules:
- Add the Bearer header to every call except `POST /app/auth/login` and signed image URLs.
- On **401 for any call except login**: call `onUnauthorized` once (clear the Keychain, clear caches, show Login with the "session ended" notice).
- Never log headers or bodies of auth calls.

## 4. Request and response decoding

```swift
extension APIClient {
    func send<T: Decodable>(_ req: URLRequest, as: T.Type, isLogin: Bool = false) async throws -> T {
        let (data, resp): (Data, URLResponse)
        do { (data, resp) = try await session.data(for: req) }
        catch let e as URLError where e.code == .cancelled { throw CancellationError() }
        catch let e as URLError {
            throw APIError(status: 0, reason: e.code == .timedOut ? "timeout" : "offline",
                           fields: nil, serverMessage: nil, offline: true)
        }
        return try decodeEnvelope(data: data, response: resp, as: T.self, isLogin: isLogin)
    }

    /// Envelope check shared by JSON calls and uploads.
    func decodeEnvelope<T: Decodable>(data: Data, response: URLResponse, as: T.Type, isLogin: Bool = false) throws -> T {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        // Success only when 2xx AND the body is our envelope with error == false (Android: isOk()).
        if (200..<300).contains(status),
           let env = try? JSONDecoder.snake.decode(AppEnvelope<T>.self, from: data), env.error == false {
            return env.data
        }
        let errEnv = try? JSONDecoder.snake.decode(AppEnvelope<AppErrorData>.self, from: data)
        if status == 401 && !isLogin { onUnauthorized?() }
        throw APIError(status: status,
                       reason: errEnv?.data.reason ?? derivedReason(status: status, body: data),
                       fields: errEnv?.data.fields,
                       serverMessage: errEnv?.message,
                       offline: false)
    }

    /// When there is no data.reason (proxy errors, HTML bodies, old servers).
    private func derivedReason(status: Int, body: Data) -> String? {
        if status == 401 || status == 429 { return nil }
        // The website envelope {"ok": …} from an /app call means the server is older than the app.
        if let obj = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
           obj["ok"] is Bool, !(obj["error"] is Bool) { return "server_outdated" }
        if (200..<300).contains(status) { return "bad_response" }
        return nil
    }
}
```

Notes:
- Decode `AppEnvelope<T>` and use `data`. A 2xx without `error: false` is an error (`bad_response`).
- 201 is a success for Builty upload and ERP link.
- Keep business dates as `String` (see the models).

## Error handling

Map `reason` (or, without one, the HTTP status) to the Urdu messages the Android app uses (`lib/api.js`, `REASON_UR` and `friendly()`). Users never see server English.

| Reason | Urdu message |
|---|---|
| `invalid_credentials` | یوزر نیم یا پاس ورڈ غلط ہے۔ |
| `unauthenticated` | آپ کا سیشن ختم ہو گیا ہے۔ دوبارہ لاگ اِن کریں۔ |
| `order_not_found` | یہ آرڈر نہیں ملا۔ (ERP routes: یہ ERP سیل نہیں ملی۔ ہو سکتا ہے ERP میں حذف ہو گئی ہو۔) |
| `order_mismatch` | یہ تصویر اس آرڈر کی نہیں — کچھ محفوظ نہیں ہوا۔ صفحہ تازہ کر کے دوبارہ کوشش کریں۔ |
| `image_too_large` | تصویر بہت بڑی ہے (زیادہ سے زیادہ 10 MB)۔ کچھ محفوظ نہیں ہوا۔ |
| `image_type_not_allowed` | صرف JPG، PNG یا WebP تصویر لگائیں۔ کچھ محفوظ نہیں ہوا۔ |
| `image_too_small` | تصویر بہت چھوٹی ہے، پڑھی نہیں جا سکتی۔ صاف تصویر لگائیں۔ |
| `image_unreadable` | یہ فائل تصویر نہیں ہے یا خراب ہے۔ کچھ محفوظ نہیں ہوا۔ |
| `upload_incomplete` | تصویر پوری نہیں پہنچی۔ دوبارہ کوشش کریں۔ |
| `storage_failed` | سرور پر تصویر محفوظ نہیں ہو سکی۔ دوبارہ کوشش کریں۔ |
| `image_not_found` | یہ تصویر موجود نہیں۔ |
| `image_replaced` | یہ تصویر تبدیل ہو چکی ہے۔ صفحہ تازہ کریں۔ |
| `link_expired` | تصویر کا لنک پرانا ہو گیا۔ صفحہ تازہ کریں۔ |
| `rate_limited` | بہت زیادہ کوششیں ہو گئیں۔ ایک منٹ رک کر دوبارہ کوشش کریں۔ |
| `server_error` | سرور میں مسئلہ آ گیا۔ کچھ محفوظ نہیں ہوا — دوبارہ کوشش کریں۔ |
| `not_found` | یہ صفحہ نہیں ملا۔ ایپ اپ ڈیٹ کریں۔ |
| `erp_unreachable` | ERP سے رابطہ نہیں ہو سکا۔ پچھلی بار والی ERP سیلز دکھائی جا رہی ہیں۔ |
| `erp_not_configured` | اس سرور پر ERP سیلز ابھی منسلک نہیں۔ |
| `invoice_mismatch` | انوائس نمبر منتخب ERP انوائس سے نہیں ملتا۔ کچھ نہیں جوڑا گیا۔ |
| `order_linked` | یہ آرڈر پہلے ہی کسی اور ERP انوائس سے جڑا ہے۔ پہلے وہ لنک ہٹائیں۔ |
| `sale_linked` | یہ ERP انوائس پہلے ہی کسی اور آرڈر سے جڑی ہے۔ کچھ نہیں جوڑا گیا۔ |
| `sale_not_found` | یہ ERP انوائس ایپ میں نہیں ملی (یا ERP میں ہٹا دی گئی)۔ ریفریش کر کے دوبارہ کوشش کریں۔ |
| `validation_failed` | login: یوزر نیم اور پاس ورڈ دونوں لکھیں۔ · image field: تصویر منتخب کریں۔ کچھ محفوظ نہیں ہوا۔ · other: معلومات درست نہیں۔ نشان زدہ خانے چیک کریں۔ |
| `server_outdated` (client) | سرور پر ابھی پرانا سسٹم چل رہا ہے، اس لیے آرڈر نہیں آ سکے۔ ایڈمن سے سرور اپ ڈیٹ کروائیں، پھر دوبارہ کوشش کریں۔ |
| `bad_response` (client) | سرور سے درست جواب نہیں آیا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔ |
| offline | انٹرنیٹ دستیاب نہیں۔ کنکشن چیک کر کے دوبارہ کوشش کریں۔ |
| timeout | سرور جواب نہیں دے رہا۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔ |

The Android table also maps `same_as_other_side` ("یہ وہی تصویر ہے جو بلٹی کے دوسرے رخ پر لگی ہے…"), left over from an older backend. The current server never sends it (duplicate photos are allowed), so iOS does not need it.

Fallbacks by status when there is no reason: 401 → unauthenticated (login: invalid credentials), 403 → "آپ کو اس کی اجازت نہیں۔", 404 → "یہ آرڈر نہیں ملا۔", 409 → order_mismatch text, 413 → image_too_large, 422 → validation text, 429 → rate_limited, ≥500 → server_error, otherwise "کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔".

Field errors (`fields`): show under the field. Android converts English field messages to Urdu per field (`delivery_date`, `pandi_name`, `adda_name`, `image`, `username`, `password`; see `FIELD_UR` in `lib/api.js`), with a generic "یہ معلومات درست نہیں۔" for any other field.

## 6. Endpoint wrappers

```swift
struct OrderQuery {
    var tab: String = "today"            // today | yesterday | previous | all — each answered by the server
    var q = "", status = "", builty = "", origin = "", from = "", to = ""
    var page = 1, perPage = 20
    var items: [String: String?] {
        ["tab": tab, "q": q, "status": status, "builty": builty, "origin": origin, "from": from, "to": to,
         "page": String(page), "per_page": String(perPage)]
    }
}

final class EnglandAPI {
    let c: APIClient
    init(client: APIClient) { c = client }

    func login(_ u: String, _ p: String) async throws -> LoginData {
        let r = try await c.makeRequest("/app/auth/login", method: "POST",
                                        body: LoginRequest(username: u.trimmingCharacters(in: .whitespaces), password: p), auth: false)
        return try await c.send(r, as: LoginData.self, isLogin: true)
    }
    func logout() async {   // body {} — a body-less POST may be refused (406) by the live firewall
        if let r = try? await c.makeRequest("/app/auth/logout", method: "POST", body: EmptyBody()) { _ = try? await c.send(r, as: Empty.self) }
    }
    func me() async throws -> AppUser { try await c.send(try await c.makeRequest("/app/auth/me"), as: MeData.self).user }

    func orders(_ q: OrderQuery) async throws -> OrdersData {
        try await c.send(try await c.makeRequest("/app/orders", query: q.items), as: OrdersData.self)
    }
    func order(_ origin: Origin, _ id: Int) async throws -> OrderDetail {
        try await c.send(try await c.makeRequest("\(origin.base)/\(id)"), as: OrderDetailData.self).order
    }
    func updateDelivery(_ origin: Origin, _ id: Int, _ body: DeliveryUpdate) async throws -> OrderDetail {
        try await c.send(try await c.makeRequest("\(origin.base)/\(id)/delivery", method: "PATCH", body: body),
                         as: OrderDetailData.self).order
    }
    func builty(_ origin: Origin, _ id: Int) async throws -> BuiltyData {
        try await c.send(try await c.makeRequest("\(origin.base)/\(id)/builty"), as: BuiltyData.self)
    }
    func erpLink(_ id: Int, q: String = "") async throws -> ErpLinkData {
        try await c.send(try await c.makeRequest("/app/orders/\(id)/erp-link", query: ["q": q]), as: ErpLinkData.self)
    }
    func link(_ id: Int, code: String, sale: Int, invoice: String) async throws -> ErpLinkResult {
        try await c.send(try await c.makeRequest("/app/orders/\(id)/erp-link", method: "POST",
                         body: ErpLinkRequest(orderCode: code, erpSale: sale, invoiceNo: invoice)), as: ErpLinkResult.self)
    }
    func unlink(_ id: Int, code: String) async throws -> ErpUnlinkResult {      // DELETE with a JSON body
        try await c.send(try await c.makeRequest("/app/orders/\(id)/erp-link", method: "DELETE",
                         body: OrderCodeBody(orderCode: code)), as: ErpUnlinkResult.self)
    }
    func notifications() async throws -> NotificationsData {
        try await c.send(try await c.makeRequest("/app/notifications"), as: NotificationsData.self)
    }
    func markRead(_ id: Int) async throws -> AppNotification {                   // body {} — never body-less (406)
        try await c.send(try await c.makeRequest("/app/notifications/\(id)/read", method: "POST", body: EmptyBody()),
                         as: MarkReadData.self).notification
    }
    func markAllRead() async throws -> Int {
        try await c.send(try await c.makeRequest("/app/notifications/read-all", method: "POST", body: EmptyBody()),
                         as: MarkAllData.self).marked
    }
}
```

The server changes only the keys it receives, and `""` clears a value. Android sends all three fields (`delivery_date`, `pandi_name`, `adda_name`) with their current values on every save, plus `order_code`; do the same, or leave out unchanged keys with `encodeIfPresent`. Both are valid.

## 7. Multipart Builty upload

```swift
extension EnglandAPI {
    /// side: "front" | "back". Returns only after the server confirmed the save (HTTP 201).
    func uploadBuilty(_ origin: Origin, _ id: Int, code: String, side: String, jpeg: Data,
                      progress: @escaping (Double) -> Void) async throws -> BuiltyUploadData {
        let boundary = "EnglandOrders" + UUID().uuidString.replacingOccurrences(of: "-", with: "")
        var req = try await c.makeRequest("\(origin.base)/\(id)/builty/\(side)", method: "POST", timeout: 120)
        req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        func add(_ s: String) { body.append(s.data(using: .utf8)!) }
        add("--\(boundary)\r\nContent-Disposition: form-data; name=\"order_code\"\r\n\r\n\(code)\r\n")
        add("--\(boundary)\r\nContent-Disposition: form-data; name=\"image\"; filename=\"\(code)-\(side).jpg\"\r\n")
        add("Content-Type: image/jpeg\r\n\r\n"); body.append(jpeg); add("\r\n--\(boundary)--\r\n")

        let delegate = UploadProgress(progress)
        let (data, resp) = try await c.session.upload(for: req, from: body, delegate: delegate)
        let r = try c.decodeEnvelope(data: data, response: resp, as: BuiltyUploadData.self)
        guard r.orderId == id, side == "front" ? r.builty.front.uploaded : r.builty.back.uploaded else {
            throw APIError(status: 0, reason: "bad_response", fields: nil, serverMessage: nil, offline: false)
        }
        return r
    }
}
final class UploadProgress: NSObject, URLSessionTaskDelegate {
    let cb: (Double) -> Void
    init(_ cb: @escaping (Double) -> Void) { self.cb = cb }
    func urlSession(_ s: URLSession, task: URLSessionTask, didSendBodyData _: Int64, totalBytesSent sent: Int64,
                    totalBytesExpectedToSend total: Int64) { if total > 0 { cb(Double(sent) / Double(total)) } }
}
```

**Prepare the photo on the device first** (same rules as Android `lib/image.js`):
- Accept JPEG / PNG / WebP / HEIC input from the camera or photo library. iOS can decode HEIC, so convert it rather than refusing it as Android does.
- Refuse if the longest edge is under 200 px.
- Scale so the **longest edge is at most 2000 px** (never upscale). Draw transparent PNGs on white.
- Encode **JPEG quality 0.85**; if the result is over 10 MB, use 0.7; still over 10 MB → refuse.
- Fix orientation (`UIImage` `imageOrientation`) before encoding.

**Sequence:** front first, then back. If the front fails and no front is saved yet, do not send the back. Front is required: a Builty with only a back photo is "partial".

## 8. Image loading and caching (signed URLs)

```swift
extension APIClient {
    /// Builty image URL: the server's relative signed `path`, on OUR base URL. No Authorization header.
    func imageURL(_ side: BuiltySide) -> URL? {
        guard side.uploaded, let p = side.path else { return nil }
        return URL(string: baseURL.absoluteString + p)      // do not re-encode the query
    }
}
```

- Use `path`, not `url`. The Android app builds `API_BASE + path` (`lib/builty.js imageSrc`), which keeps the host and `/api` prefix right.
- Load **without** the bearer header (a plain `URLSession` data task, or `AsyncImage`).
- Links expire after **30 minutes** (`url_expires_at`). When an image fails with 403 `link_expired` or 410 `image_replaced`, call `GET …/builty` (or the detail) for fresh paths and retry **once**.
- Caching: the server allows `private, max-age=600`. Cache by **record + side + sha256** (or the `v` parameter), not by the full URL, because the signature changes on every fetch. An in-memory `NSCache` keyed by `"\(origin)-\(id)-\(side)-\(sha256)"` avoids re-downloading while the photo is unchanged.
- Thumbnails: downsample with `CGImageSourceCreateThumbnailAtIndex` for the detail screen.

## 9. Share and download (there are no PDFs)

The app has **no PDF, invoice or document feature**. The only files it handles are Builty photos.

- **Share** (Android: share sheet with real image files): download each image from its signed URL to `FileManager.default.temporaryDirectory/builty-share/<code>-builty-<side>.<ext>`, then present `UIActivityViewController(activityItems: fileURLs, …)`. Clear that folder before each share.
- **Download** (Android: `Documents/England Orders/<file>`): on iOS, offer "Save to Files" with `UIDocumentPickerViewController(forExporting:)`, or "Save Image" to the photo library (needs `NSPhotoLibraryAddUsageDescription`).
- File name: code with only `A–Z a–z 0–9 -` kept, `-builty-<front|back>.<jpg|png|webp>` (extension from `mime`).
- On a 403/410 during share or download: refresh the links (`GET …/builty`) and try once more, as Android does.
- Never put the signed URL itself in the share sheet; share the file.

## 10. Pagination and the order list

```swift
@MainActor final class OrdersModel: ObservableObject {
    @Published private(set) var rows: [OrderCard] = []
    @Published private(set) var meta: ListMeta?
    @Published private(set) var counts: [String: Int] = [:]
    private var task: Task<Void, Never>?
    let api: EnglandAPI
    init(api: EnglandAPI) { self.api = api }

    func load(_ q: OrderQuery, append: Bool = false) {
        task?.cancel()                                        // newest request wins
        task = Task {
            do {
                let r = try await api.orders(q)
                guard !Task.isCancelled else { return }
                guard r.meta.tab == q.tab else { throw APIError(status: 0, reason: "list_mismatch", fields: nil, serverMessage: nil, offline: false) }
                if append {
                    let seen = Set(rows.map(\.key))
                    rows += r.orders.filter { !seen.contains($0.key) }
                } else { rows = r.orders }
                meta = r.meta; counts = r.counts
            } catch is CancellationError { } catch { /* show error state (never an empty list) */ }
        }
    }
    var hasMore: Bool { (meta?.page ?? 1) < (meta?.lastPage ?? 1) }
}
```

- Page size 20; next page when the last rows come into view; append and de-duplicate by `key`.
- **All four tabs come from the server** (since 27 Nov 2026): `tab=today|yesterday|previous|all`, with `counts` for every badge and `meta.ranges` for the date line under the title. Reject an answer whose `meta.tab` differs from the tab asked for. (Client-side building — W06 — is only needed against an older server without `counts.yesterday`.)
- Keep the tab, search and filters in the screen state so returning from a detail restores the same list and scroll position.
- Cache the last answer per (tab, q, filters) and show it immediately on return, but drop all cached lists when `meta.today` changes (midnight, Pakistan time). Never paint a cached *empty* list as the answer.

## 11. Retries, duplicates and cancellation

- **No automatic retry for writes** (`PATCH`, `POST`, `DELETE`). Uploads, delivery saves and links are retried only by the user. The server is protected anyway: delivery saves are idempotent, links answer 200 when already linked, and uploads keep history.
- **Automatic retry only for:** expired image links (once, after refreshing the paths) and the periodic list / inbox polls.
- **No duplicate calls:** cancel the previous list request when a new one starts. Debounce search (350 ms list, 300 ms ERP-link). Ignore a second card tap within 700 ms. Disable buttons while busy (login, save, upload, link, mark-all). Never run two inbox requests at once: return the in-flight one.
- **Throttles:** login 10/min, uploads and links 30/min, mark-read 120/min. On 429 show the message; do not loop.
- Treat `URLError.cancelled` as silent.

## 12. Loading, empty and error states

| Screen | Loading | Empty | Error |
|---|---|---|---|
| Orders | 4 skeleton cards (first load only); spinner in the refresh button; footer spinner for paging | Per-tab text; "کوئی آرڈر نہیں ملا" when searching or filtering | No rows: full error + retry. Rows shown: red notice + retry. ERP-unreachable warning from `sources.erp` |
| Detail | 3 skeleton cards | — | Full error + retry; refresh failure: notice above the old data |
| Builty viewer | 2 skeletons; spinner per image | Placeholder per missing side | Full error + retry; per-image "تصویر نہیں کھل سکی" + retry |
| Builty upload | 2 skeletons; "تصویر تیار ہو رہی ہے…"; progress % per side | Empty slots with camera / gallery | Error line under each slot |
| ERP link | 2 skeletons | "کوئی ERP انوائس نہیں ملی" | Full error + retry; action errors as toasts |
| Notifications | 4 skeleton rows | "ابھی کوئی اطلاع نہیں"; "unavailable" when the inbox route is 404 | Full error + retry, or a warning above the old list |
| Login | Spinner in the button; form locked | — | One error line above the button; field errors under fields |

Rule from the Android code: a failed request is **always** an error on screen, never an empty list, and a cancelled request is silent.

## 13. Polling and app lifecycle

| Job | When | Call |
|---|---|---|
| Session check | App launch with a stored token | `GET /app/auth/me` |
| Order list refresh | Every 60 s while the list is visible, near the top and online; on `scenePhase == .active` | `GET /app/orders` (page 1) |
| Inbox | On sign-in, every 60 s in the foreground, on becoming active, on opening the screen | `GET /app/notifications` |
| ERP sales | Never directly: each list call makes the server refresh its ERP copy at most every 60 s | — |

Stop timers when backgrounded and when signed out. Use `Timer.publish` or a `Task` loop tied to the scene phase.

## 14. Dates, numbers and RTL

- Business dates (`order_date`, `delivery_date`, `meta.today`, `sale_date`) are Pakistan days. Compare them as strings or with a `Calendar` in UTC. Compute "today / yesterday / tomorrow / older" against **`meta.today` / `order.today`**, never the device date.
- Timestamps: parse with `ISO8601DateFormatter` (`[.withInternetDateTime]`), display in `TimeZone(identifier: "Asia/Karachi")`, Urdu month and day names (see `lib/format.js`). Empty `createdAt` → "—".
- Delivery date sent as `yyyy-MM-dd` (use `DateFormatter` with `en_US_POSIX` and the Asia/Karachi time zone).
- Quantities: show `qty_text` (+ `bonus` "بونس") when present, else `qty` + Urdu unit (`unitUr` table in `lib/format.js`).
- Layout is right to left (`.environment(\.layoutDirection, .rightToLeft)` with Urdu localisation). Numbers, codes, phone numbers and usernames are shown left to right. Fonts used on Android: Noto Nastaliq Urdu, Noto Naskh Arabic, Manrope.
- **Never display amounts** (`total`, payment amounts, candidate totals).

## 15. Checklist

- [ ] Base URL per configuration; Release refuses a non-production base.
- [ ] Token in the Keychain (`…ThisDeviceOnly`); user cached; nothing secret in logs.
- [ ] Launch shows the app at once with the cached user; `/app/auth/me` in the background.
- [ ] Global 401 → sign out once → Login with the expired notice (not for the login call).
- [ ] Envelope check: success only when 2xx and `error == false`.
- [ ] `reason` → Urdu messages; field errors under fields.
- [ ] Every record call routed by `origin`; list identity = `key`.
- [ ] Order list: tabs, debounced search, filters, paging, 60 s refresh, foreground refresh, cancel stale requests.
- [ ] Four tabs from the server (`today`, `yesterday`, `previous`, `all`), date line from `meta.ranges`; never show an answer whose `meta.tab` differs from the tab asked for.
- [ ] Detail: no amounts; payment badge from `payment` only; date chip from `order_date` vs `today`.
- [ ] Delivery edit sends `order_code` plus the three fields (as Android does) or only the changed ones; `""` clears.
- [ ] Builty images via `base + path`, no auth header, refresh on 403/410, cache by sha256.
- [ ] Upload: front first, prepared JPEG ≤2000 px / ≤10 MB, `order_code` always, confirm 201 + uploaded flag.
- [ ] ERP link: confirm by typed invoice number; DELETE with a JSON body.
- [ ] Notification POSTs and logout send `{}`; inbox polled every 60 s; optimistic read with rollback.
- [ ] No push until the backend supports iOS (see gaps).
