import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// MARK: - Version and header contract

/// Version and request-header constants.
extension Inth {
    /// Version of this native core.
    ///
    /// Source of truth for the native Swift package, including the Apple platform
    /// module and local CocoaPods spec. Independent of the RN npm version.
    public static let version = "3.0.0-alpha.1"

    /// The `x-inth-vendors` header name: the publisher's declared vendor scope.
    ///
    /// A scope declaration, not a filter the client relies on. It is the mobile
    /// spelling of the `vendorIds` parameter that
    /// `gvlRequestUrl` in `packages/backend/src/http/gvl.ts` puts on the upstream
    /// GVL request, which is why it travels as a header: init is a GET the core
    /// builds from the project URL, and a client that invented query parameters on
    /// a route it does not own would break every deployment behind a proxy. It is a
    /// header and not a body field for the same reason as the country and region
    /// overrides beside it: the producer has to read it before it decides what to
    /// build, and init has no body to put it in.
    ///
    /// A hint about bytes, never the answer about disclosure. The vendor list request
    /// carries the same scope as its `vendorIds` parameter.
    @_spi(InthInternal) public static let vendorScopeHeader = "x-inth-vendors"

    /// How many declared ids this build will still put on one request line.
    ///
    /// The same ceiling as `MAX_GVL_QUERY_VENDOR_IDS` in
    /// `packages/sdk/iab/src/tcf/fetch-gvl.api.ts` and `packages/backend/src/http/gvl.ts`,
    /// for the same reason: past it the scope stops fitting comfortably in a
    /// request line, the producer is expected to fetch the list whole, and every
    /// consumer narrows locally. `packages/backend` and `packages/sdk/iab` both keep the
    /// local prune above the cap, so the web answer for a 609-id publisher is "ask
    /// for everything, show your own partners", and this must not be the build that
    /// silently truncates a header into a different scope.
    @_spi(InthInternal) public static let maxVendorScopeHeaderIds = 500

    /// The `x-inth-vendors` value for a declared scope, or `nil` for no header.
    ///
    /// Deduplicated and ascending, so two hosts who declared the same partners in a
    /// different order, or twice in the same list, ask the same question of the
    /// backend. That stability is what makes the value cacheable and comparable on
    /// the producer side, which is exactly what the `vendorIds` parameter is keyed
    /// on upstream -- `fetch-gvl.ts` sorts before it builds its cache key.
    ///
    /// Absent for the cases where a scope would be a lie or a burden: `nil` and
    /// `[]` both mean no declaration, and above ``maxVendorScopeHeaderIds`` the
    /// scope cannot travel on the request line. In all of those the served list is
    /// whatever the producer chooses.
    ///
    /// - Parameter vendorIds: The declared ids, in whatever order the host wrote them.
    /// - Returns: The ids as `1,2,3`, or `nil` when no header should be sent.
    @_spi(InthInternal) public static func vendorScopeHeaderValue(_ vendorIds: [Int]?) -> String? {
        guard let vendorIds, !vendorIds.isEmpty else { return nil }
        guard vendorIds.count <= maxVendorScopeHeaderIds else { return nil }
        let ids = Set(vendorIds).sorted()
        guard !ids.isEmpty else { return nil }
        return ids.map(String.init).joined(separator: ",")
    }

    /// The native protocol revision the JavaScript boundary handshakes against.
    /// A provider that does not recognize it is talking to an embedded native
    /// build from before its own release, which is the Expo Updates failure mode.
    public static let protocolVersion = 1
}

// MARK: - Errors

/// A request that produced no HTTP answer, with a stable machine code.
public enum InthError: Error, Sendable, Equatable {
    case transport(String)

    /// Stable code surfaced on `snapshot.error` and in the `error` event.
    public var code: String { "transport" }

    public var message: String {
        switch self {
        case let .transport(detail): return "Transport failed: \(detail)"
        }
    }
}

// MARK: - HTTP seam

/// A request the core wants to make, in a form a test can assert on without a
/// socket.
@_spi(InthInternal) public struct HTTPRequest: Sendable, Equatable {
    public enum Method: String, Sendable, Equatable {
        case get = "GET"
        case post = "POST"
    }

    public let method: Method
    public let url: URL
    public let headers: [String: String]
    public let body: Data?

    public init(method: Method, url: URL, headers: [String: String], body: Data?) {
        self.method = method
        self.url = url
        self.headers = headers
        self.body = body
    }
}

/// A response, reduced to what the core reads.
@_spi(InthInternal) public struct HTTPResponse: Sendable, Equatable {
    public let status: Int
    public let headers: [String: String]
    public let body: Data

    public init(status: Int, headers: [String: String] = [:], body: Data = Data()) {
        self.status = status
        self.headers = headers
        self.body = body
    }

    /// Case-insensitive header lookup, which is what HTTP promises and what
    /// `URLResponse`'s dictionary is not.
    public func header(_ name: String) -> String? {
        let target = name.lowercased()
        for (key, value) in headers where key.lowercased() == target {
            return value
        }
        return nil
    }
}

/// The one network dependency of the hosted transport.
///
/// `URLSession` conforms. A test substitutes something that returns bytes and
/// records requests, which is how the header contract and the persist-before-send
/// ordering get asserted without a server.
///
/// Internal API for tests and first-party fixtures. Apps configure a project URL.
@_spi(InthInternal) public protocol HTTPTransport: Sendable {
    func send(_ request: HTTPRequest) async throws -> HTTPResponse
}

@_spi(InthInternal) extension URLSession: HTTPTransport {
    public func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        var urlRequest = URLRequest(url: request.url)
        urlRequest.httpMethod = request.method.rawValue
        urlRequest.httpBody = request.body
        // The app's shared cookie store is not the SDK's to send, and `/v1` reads none.
        urlRequest.httpShouldHandleCookies = false
        for (name, value) in request.headers {
            urlRequest.setValue(value, forHTTPHeaderField: name)
        }

        let (data, response) = try await data(for: urlRequest)
        guard let http = response as? HTTPURLResponse else {
            throw InthError.transport("Response was not HTTP")
        }
        var headers: [String: String] = [:]
        for (key, value) in http.allHeaderFields {
            if let name = key as? String, let text = value as? String {
                headers[name] = text
            }
        }
        return HTTPResponse(status: http.statusCode, headers: headers, body: data)
    }
}

extension URL {
    func trimmingTrailingSlash() -> URL {
        guard absoluteString.hasSuffix("/"), var text = absoluteString as String? else {
            return self
        }
        while text.hasSuffix("/") { text.removeLast() }
        return URL(string: text) ?? self
    }
}
