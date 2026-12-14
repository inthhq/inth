import Foundation

// MARK: - Request Errors

/// A consent request the backend answered with a non-2xx status (`ConsentRequestError` in transport.ts).
@_spi(InthInternal) public struct SessionRequestError: Error, Equatable, Sendable, CustomStringConvertible {
    public let status: Int
    public let code: String?
    public let reason: String?
    public let message: String?

    public init(status: Int, code: String? = nil, reason: String? = nil, message: String? = nil) {
        self.status = status
        self.code = code
        self.reason = reason
        self.message = message
    }

    public var description: String {
        let parts = [code, reason].compactMap { $0 }.joined(separator: ": ")
        return "Consent request failed (\(status)\(parts.isEmpty ? "" : " \(parts)"))"
    }

    /// Parses `{ error: { code, message, details: { reason } } }` without throwing.
    public static func from(response: HTTPResponse) -> SessionRequestError {
        guard let obj = try? JSONSerialization.jsonObject(with: response.body) as? [String: Any],
              let errorObj = obj["error"] as? [String: Any]
        else {
            return SessionRequestError(status: response.status)
        }
        let code = errorObj["code"] as? String
        let message = errorObj["message"] as? String
        let details = errorObj["details"] as? [String: Any]
        let reason = details?["reason"] as? String
        return SessionRequestError(status: response.status, code: code, reason: reason, message: message)
    }
}

/// `/v1/consent/init` answered a body that is not wire schema 3.
@_spi(InthInternal) public struct UnsupportedInitSchemaError: Error, Equatable, Sendable, CustomStringConvertible {
    public init() {}
    public var description: String { "/v1/consent/init answered a body that is not schema 3" }
}

// MARK: - Transport Protocol (Schema 3 Only)

/// Schema-3 consent transport: `GET /v1/consent/init`, `POST /v1/consent/state`,
/// `POST /v1/consent/commands`, and `POST /v1/consent/impressions`, plus optional
/// IAB GVL / Additional Consent fetches.
@_spi(InthInternal) public protocol SessionTransport: Sendable {
    func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput
    func fetchState(_ request: SessionStateRequest) async throws -> SessionWireState
    func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse
    func sendImpression(_ impression: SessionImpressionRequest) async throws
    func fetchGVL(vendorIds: [Int]?, url: URL?) async throws -> GlobalVendorList?
    func fetchAdTechProviders(providerIds: [Int], url: URL?) async throws -> [AdTechProvider]?
    /// Sends, unchanged, one `POST /v1/consent/records` body the old Swift SDK queued
    /// and never delivered. Throws ``SessionRequestError`` when the backend answers
    /// with an error status.
    func sendLegacyRecord(_ body: Data) async throws
    func invalidate()
}

/// The transport has no `/v1/consent/records` route, so queued legacy records have
/// nowhere to go.
@_spi(InthInternal) public struct SessionLegacyRecordUnsupportedError: Error, Equatable, Sendable {}

@_spi(InthInternal) public extension SessionTransport {
    func sendImpression(_ impression: SessionImpressionRequest) async throws {}
    func fetchGVL(vendorIds: [Int]?, url: URL?) async throws -> GlobalVendorList? { nil }
    func fetchAdTechProviders(providerIds: [Int], url: URL?) async throws -> [AdTechProvider]? { nil }
    func sendLegacyRecord(_ body: Data) async throws { throw SessionLegacyRecordUnsupportedError() }
    func invalidate() {}
}

// MARK: - Request Deadlines

/// How long the hosted transport waits for each route before the request
/// counts as failed (`transport.ts`). A failed request is retried like any
/// network failure, so a hung backend cannot hold start-up, the banner or the
/// send loop.
@_spi(InthInternal) public struct SessionTransportTimeouts: Equatable, Sendable {
    /// `/init` and `/commands`: the most the hosted consent route takes to answer.
    public var initMs: Int64
    public var commandsMs: Int64
    /// `/state`: a banner waits for the first one, so it must end soon.
    public var stateMs: Int64
    public var impressionMs: Int64

    public static let standard = SessionTransportTimeouts(initMs: 10_000, commandsMs: 10_000, stateMs: 3_000, impressionMs: 3_000)

    public init(initMs: Int64, commandsMs: Int64, stateMs: Int64, impressionMs: Int64) {
        self.initMs = initMs
        self.commandsMs = commandsMs
        self.stateMs = stateMs
        self.impressionMs = impressionMs
    }
}

/// A request that did not answer within its deadline.
@_spi(InthInternal) public struct SessionRequestTimeoutError: Error, Equatable, Sendable, CustomStringConvertible {
    public let route: String
    public let timeoutMs: Int64
    public var description: String { "\(route) did not answer within \(timeoutMs) ms" }
}

/// Resumes one continuation once, from whichever side finishes first.
private final class Settle<T: Sendable>: @unchecked Sendable {
    private let lock = Lock()
    private var continuation: CheckedContinuation<T, Error>?

    init(_ continuation: CheckedContinuation<T, Error>) {
        self.continuation = continuation
    }

    @discardableResult
    func resume(_ result: Result<T, Error>) -> Bool {
        let taken: CheckedContinuation<T, Error>? = lock.withLock {
            defer { continuation = nil }
            return continuation
        }
        taken?.resume(with: result)
        return taken != nil
    }
}

/// Runs `request`, and fails with `SessionRequestTimeoutError` after
/// `timeoutMs` even when the request ignores cancellation; the request is
/// cancelled then. Cancelling the caller cancels the request.
func withSessionDeadline<T: Sendable>(
    _ timeoutMs: Int64,
    route: String,
    _ request: @escaping @Sendable () async throws -> T
) async throws -> T {
    let work = Lock()
    var tasks: [Task<Void, Never>] = []
    return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<T, Error>) in
            let settle = Settle(continuation)
            let requestTask = Task {
                do {
                    settle.resume(.success(try await request()))
                } catch {
                    settle.resume(.failure(error))
                }
            }
            let timer = Task {
                try? await Task.sleep(nanoseconds: UInt64(max(0, timeoutMs)) * 1_000_000)
                guard !Task.isCancelled else { return }
                if settle.resume(.failure(SessionRequestTimeoutError(route: route, timeoutMs: timeoutMs))) {
                    requestTask.cancel()
                }
            }
            let finished = Task {
                await requestTask.value
                timer.cancel()
            }
            work.withLock { tasks = [requestTask, timer, finished] }
            // A cancel that ran before the tasks were stored found none to cancel.
            if Task.isCancelled {
                requestTask.cancel()
            }
        }
    } onCancel: {
        for task in work.withLock({ tasks }) {
            task.cancel()
        }
    }
}

// MARK: - Hosted Schema-3 Transport

/// Talks to an Inth backend's schema-3 routes:
/// `GET /v1/consent/init`, `POST /v1/consent/state`, `POST /v1/consent/commands`.
@_spi(InthInternal) public struct HostedSessionTransport: SessionTransport, Sendable {
    public static let testContextHeader = "x-inth-test-context"
    public static let defaultGVLEndpoint = URL(string: "https://gvl.inth.app")!
    public static let defaultAdTechProvidersEndpoint = URL(string: "https://gvl.inth.app/additional-consent")!
    private static let maxQueryIdCount = 500

    public let baseURL: URL
    public let property: String
    public let testContext: String?
    public let extraHeaders: [String: String]
    /// How long each route may take before the request counts as failed.
    public let timeouts: SessionTransportTimeouts
    @_spi(InthInternal) public let client: any HTTPTransport

    @_spi(InthInternal) public init(
        baseURL: URL,
        property: String? = nil,
        testContext: String? = nil,
        extraHeaders: [String: String] = [:],
        client: any HTTPTransport = URLSession.shared,
        timeouts: SessionTransportTimeouts = .standard
    ) {
        let trimmed = baseURL.trimmingTrailingSlash()
        self.baseURL = trimmed
        let configured = property?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.property = ((configured?.isEmpty == false ? configured : nil) ?? trimmed.host ?? trimmed.absoluteString)
            .lowercased()
        self.testContext = testContext
        self.extraHeaders = extraHeaders
        self.client = client
        self.timeouts = timeouts
    }

    private func send(_ request: HTTPRequest, route: String, timeoutMs: Int64) async throws -> HTTPResponse {
        let client = client
        return try await withSessionDeadline(timeoutMs, route: route) {
            try await client.send(request)
        }
    }

    public func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput {
        let url = buildInitURL(query)
        var headers = baseHeaders(withBody: false, includeTestContext: true)
        let package: String
        switch headers["x-inth-platform"]?.components(separatedBy: "->").first {
        case "rn": package = "@inth/react-native"
        case "nitro-ui": package = "@inth/nitro-ui"
        default: package = "inth-swift"
        }
        headers["x-inth-sdk"] = "\(package)@\(Inth.version); mode=hosted"
        if let lang = query.lang, !lang.isEmpty {
            headers["accept-language"] = lang
        }
        let response = try await send(
            HTTPRequest(method: .get, url: url, headers: headers, body: nil),
            route: "/v1/consent/init",
            timeoutMs: timeouts.initMs
        )
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        guard let obj = try? JSONSerialization.jsonObject(with: response.body) as? [String: Any],
              (obj["schema"] as? Int) == 3
        else {
            throw UnsupportedInitSchemaError()
        }
        return try JSONDecoder().decode(SessionInitOutput.self, from: response.body)
    }

    public func fetchState(_ request: SessionStateRequest) async throws -> SessionWireState {
        let url = baseURL.appendingPathComponent("v1/consent/state")
        let body = try JSONEncoder().encode(request)
        let headers = baseHeaders(withBody: true, includeTestContext: true)
        let response = try await send(
            HTTPRequest(method: .post, url: url, headers: headers, body: body),
            route: "/v1/consent/state",
            timeoutMs: timeouts.stateMs
        )
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        return try JSONDecoder().decode(SessionStateResponse.self, from: response.body).state
    }

    public func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse {
        let url = baseURL.appendingPathComponent("v1/consent/commands")
        let body = try JSONEncoder().encode(batch)
        let headers = baseHeaders(withBody: true, includeTestContext: false)
        let response = try await send(
            HTTPRequest(method: .post, url: url, headers: headers, body: body),
            route: "/v1/consent/commands",
            timeoutMs: timeouts.commandsMs
        )
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        return try JSONDecoder().decode(SessionCommandsResponse.self, from: response.body)
    }

    public func sendLegacyRecord(_ body: Data) async throws {
        let url = baseURL.appendingPathComponent("v1/consent/records")
        let headers = baseHeaders(withBody: true, includeTestContext: false)
        let response = try await send(
            HTTPRequest(method: .post, url: url, headers: headers, body: body),
            route: "/v1/consent/records",
            timeoutMs: timeouts.commandsMs
        )
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
    }

    public func sendImpression(_ impression: SessionImpressionRequest) async throws {
        let url = baseURL.appendingPathComponent("v1/consent/impressions")
        let body = try JSONEncoder().encode(impression)
        let headers = baseHeaders(withBody: true, includeTestContext: false)
        let response = try await send(
            HTTPRequest(method: .post, url: url, headers: headers, body: body),
            route: "/v1/consent/impressions",
            timeoutMs: timeouts.impressionMs
        )
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
    }

    public func fetchGVL(vendorIds: [Int]?, url: URL?) async throws -> GlobalVendorList? {
        let base = url ?? Self.defaultGVLEndpoint
        let requestURL: URL
        if let vendorIds {
            let sorted = Array(Set(vendorIds.filter { $0 > 0 })).sorted()
            if !sorted.isEmpty, sorted.count <= Self.maxQueryIdCount,
               var components = URLComponents(url: base, resolvingAgainstBaseURL: false)
            {
                var items = components.queryItems ?? []
                items.append(URLQueryItem(name: "vendorIds", value: sorted.map(String.init).joined(separator: ",")))
                components.queryItems = items
                requestURL = components.url ?? base
            } else {
                requestURL = base
            }
        } else {
            requestURL = base
        }
        let response = try await client.send(HTTPRequest(
            method: .get,
            url: requestURL,
            headers: ["accept": "application/json"],
            body: nil
        ))
        if response.status == 204 { return nil }
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        guard let parsed = InthJSON.parse(response.body) else { return nil }
        return GlobalVendorList.read(from: parsed)
    }

    public func fetchAdTechProviders(providerIds: [Int], url: URL?) async throws -> [AdTechProvider]? {
        let sorted = Array(Set(providerIds.filter { $0 > 0 })).sorted()
        if sorted.isEmpty { return [] }
        let base = url ?? Self.defaultAdTechProvidersEndpoint
        let requestURL: URL
        if sorted.count <= Self.maxQueryIdCount,
           var components = URLComponents(url: base, resolvingAgainstBaseURL: false)
        {
            var items = components.queryItems ?? []
            items.append(URLQueryItem(name: "ids", value: sorted.map(String.init).joined(separator: ",")))
            components.queryItems = items
            requestURL = components.url ?? base
        } else {
            requestURL = base
        }
        let response = try await client.send(HTTPRequest(
            method: .get,
            url: requestURL,
            headers: ["accept": "application/json"],
            body: nil
        ))
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        guard let parsed = InthJSON.parse(response.body) else { return nil }
        if let list = AdditionalConsent.providers(parsed) {
            let allowed = Set(sorted)
            return list.filter { allowed.contains($0.id) }
        }
        if let providersObj = parsed["providers"]?.objectValue {
            let allowed = Set(sorted)
            let items: [JSONValue] = providersObj.values.filter { entry in
                guard let id = entry["id"]?.intValue else { return false }
                return allowed.contains(Int(id))
            }
            return AdditionalConsent.providers(.array(items))
        }
        return nil
    }

    private func baseHeaders(withBody: Bool, includeTestContext: Bool) -> [String: String] {
        var headers: [String: String] = ["accept": "application/json"]
        if withBody {
            headers["content-type"] = "application/json"
        }
        if includeTestContext, let testContext, !testContext.isEmpty {
            headers[Self.testContextHeader] = testContext
        }
        for (name, value) in extraHeaders {
            headers[name] = value
        }
        return headers
    }

    private func buildInitURL(_ query: SessionInitQuery) -> URL {
        let endpoint = baseURL.appendingPathComponent("v1/consent/init")
        guard var components = URLComponents(url: endpoint, resolvingAgainstBaseURL: false) else {
            return endpoint
        }
        var items: [URLQueryItem] = []
        if let b = query.b, !b.isEmpty { items.append(URLQueryItem(name: "b", value: b)) }
        if let age = query.age, !age.isEmpty { items.append(URLQueryItem(name: "age", value: age)) }
        if let lang = query.lang, !lang.isEmpty { items.append(URLQueryItem(name: "lang", value: lang)) }
        if let country = query.country, !country.isEmpty {
            items.append(URLQueryItem(name: "country", value: country))
        }
        if let region = query.region, !region.isEmpty {
            items.append(URLQueryItem(name: "region", value: region))
        }
        if !items.isEmpty { components.queryItems = items }
        return components.url ?? endpoint
    }
}
