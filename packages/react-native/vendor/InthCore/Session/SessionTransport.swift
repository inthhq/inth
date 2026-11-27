import Foundation

// MARK: - Request Errors

/// A consent request the backend answered with a non-2xx status (`ConsentRequestError` in transport.ts).
public struct SessionRequestError: Error, Equatable, Sendable, CustomStringConvertible {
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
public struct UnsupportedInitSchemaError: Error, Equatable, Sendable, CustomStringConvertible {
    public init() {}
    public var description: String { "/v1/consent/init answered a body that is not schema 3" }
}

// MARK: - Transport Protocol (Schema 3 Only)

/// Schema-3 consent transport: `GET /v1/consent/init`, `POST /v1/consent/state`,
/// and `POST /v1/consent/commands`.
public protocol SessionTransport: Sendable {
    func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput
    func fetchState(_ request: SessionStateRequest) async throws -> SessionWireState
    func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse
    func invalidate()
}

public extension SessionTransport {
    func invalidate() {}
}

// MARK: - Hosted Schema-3 Transport

/// Talks to an Inth backend's schema-3 routes:
/// `GET /v1/consent/init`, `POST /v1/consent/state`, `POST /v1/consent/commands`.
public struct HostedSessionTransport: SessionTransport, Sendable {
    public static let testContextHeader = "x-inth-test-context"

    public let baseURL: URL
    public let property: String
    public let testContext: String?
    public let extraHeaders: [String: String]
    @_spi(InthInternal) public let client: any HTTPTransport

    @_spi(InthInternal) public init(
        baseURL: URL,
        property: String? = nil,
        testContext: String? = nil,
        extraHeaders: [String: String] = [:],
        client: any HTTPTransport = URLSession.shared
    ) {
        let trimmed = baseURL.trimmingTrailingSlash()
        self.baseURL = trimmed
        let configured = property?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.property = ((configured?.isEmpty == false ? configured : nil) ?? trimmed.host ?? trimmed.absoluteString)
            .lowercased()
        self.testContext = testContext
        self.extraHeaders = extraHeaders
        self.client = client
    }

    public func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput {
        let url = buildInitURL(query)
        var headers = baseHeaders(withBody: false, includeTestContext: true)
        if let lang = query.lang, !lang.isEmpty {
            headers["accept-language"] = lang
        }
        let response = try await client.send(HTTPRequest(method: .get, url: url, headers: headers, body: nil))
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
        let response = try await client.send(HTTPRequest(method: .post, url: url, headers: headers, body: body))
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        return try JSONDecoder().decode(SessionStateResponse.self, from: response.body).state
    }

    public func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse {
        let url = baseURL.appendingPathComponent("v1/consent/commands")
        let body = try JSONEncoder().encode(batch)
        let headers = baseHeaders(withBody: true, includeTestContext: false)
        let response = try await client.send(HTTPRequest(method: .post, url: url, headers: headers, body: body))
        guard (200 ..< 300).contains(response.status) else {
            throw SessionRequestError.from(response: response)
        }
        return try JSONDecoder().decode(SessionCommandsResponse.self, from: response.body)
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
        if !items.isEmpty { components.queryItems = items }
        return components.url ?? endpoint
    }
}
