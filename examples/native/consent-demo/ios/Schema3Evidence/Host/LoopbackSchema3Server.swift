import Darwin
import Foundation
@_spi(InthInternal) import InthCore

/// Minimal in-process loopback HTTP/1.1 server on `127.0.0.1` implementing schema 3
/// `GET /v1/consent/init`, `POST /v1/consent/state`, and `POST /v1/consent/commands`,
/// plus optional `/gvl` for IAB TCF simulator evidence.
final class LoopbackSchema3Server: @unchecked Sendable {
    struct RecordedBatch: Sendable {
        let subjectId: String
        let actions: [String]
        let idempotencyKeys: [String]
        let adapterKinds: [String]
    }

    private let lock = NSLock()
    private let listenFD: Int32
    private let queue = DispatchQueue(label: "com.inth.evidence.loopback-server", attributes: .concurrent)
    private var closed = false

    private var _online: Bool
    private var _initRequestCount = 0
    private var _stateRequestCount = 0
    private var _commandsAttemptCount = 0
    private var _acceptedBatches: [RecordedBatch] = []

    private var seq = 0
    private var grants: [SessionWireState.Grant] = []
    private var refusals: [SessionWireState.Refusal] = []
    private var stateAdapters: [SessionWireStateAdapter] = []

    private let includeIABAdapter: Bool
    /// Merged over the `/init` body, key by key, for screenshots of what a policy carries:
    /// `{"policy":{"presentation":{"appearance":…}},"branding":"none"}`.
    private let initPatch: [String: Any]
    /// A whole `/init` body to serve in place of the built one, such as a bundled fixture, with
    /// ``initPatch`` merged over it and its server time set to now.
    private let initBody: [String: Any]?
    private let iabCmpId: Int
    private let iabVendorIds: [Int]
    /// The `/gvl` body, in place of the two-vendor sample.
    private let vendorList: Data?
    /// Google ad tech providers served at `/atp` and listed in the adapter's `additionalConsent`.
    private let adTechProviders: [[String: Any]]

    let port: UInt16
    var baseURL: URL { URL(string: "http://127.0.0.1:\(port)")! }

    var online: Bool {
        get { lock.withLock { _online } }
        set { lock.withLock { _online = newValue } }
    }

    var initRequestCount: Int { lock.withLock { _initRequestCount } }
    var stateRequestCount: Int { lock.withLock { _stateRequestCount } }
    var commandsAttemptCount: Int { lock.withLock { _commandsAttemptCount } }
    var acceptedBatches: [RecordedBatch] { lock.withLock { _acceptedBatches } }

    init(
        online: Bool = true,
        includeIABAdapter: Bool = false,
        initPatch: [String: Any] = [:],
        initBody: [String: Any]? = nil,
        iabCmpId: Int = 53,
        iabVendorIds: [Int] = [1, 2],
        vendorList: Data? = nil,
        adTechProviders: [[String: Any]] = []
    ) throws {
        self._online = online
        self.includeIABAdapter = includeIABAdapter
        self.initPatch = initPatch
        self.initBody = initBody
        self.iabCmpId = iabCmpId
        self.iabVendorIds = iabVendorIds
        self.vendorList = vendorList
        self.adTechProviders = adTechProviders

        let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else {
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
        }
        var one: Int32 = 1
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, socklen_t(MemoryLayout<Int32>.size))
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))

        let bindResult = withUnsafePointer(to: &addr) { ptr -> Int32 in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                Darwin.bind(fd, sa, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindResult == 0 else {
            let err = errno
            Darwin.close(fd)
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(err))
        }
        guard Darwin.listen(fd, 32) == 0 else {
            let err = errno
            Darwin.close(fd)
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(err))
        }

        var boundAddr = sockaddr_in()
        var boundLen = socklen_t(MemoryLayout<sockaddr_in>.size)
        let nameResult = withUnsafeMutablePointer(to: &boundAddr) { ptr -> Int32 in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                Darwin.getsockname(fd, sa, &boundLen)
            }
        }
        guard nameResult == 0 else {
            let err = errno
            Darwin.close(fd)
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(err))
        }

        self.listenFD = fd
        self.port = UInt16(bigEndian: boundAddr.sin_port)

        queue.async { [weak self] in
            self?.acceptLoop()
        }
    }

    func stop() {
        let shouldClose: Bool = lock.withLock {
            if closed { return false }
            closed = true
            return true
        }
        if shouldClose {
            Darwin.shutdown(listenFD, SHUT_RDWR)
            Darwin.close(listenFD)
        }
    }

    deinit {
        stop()
    }

    // MARK: - Accept & HTTP/1.1 Handling

    private func acceptLoop() {
        while !lock.withLock({ closed }) {
            var clientAddr = sockaddr_in()
            var clientLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let clientFD = withUnsafeMutablePointer(to: &clientAddr) { ptr -> Int32 in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                    Darwin.accept(listenFD, sa, &clientLen)
                }
            }
            if clientFD < 0 {
                if lock.withLock({ closed }) { break }
                continue
            }
            var one: Int32 = 1
            _ = Darwin.setsockopt(clientFD, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
            queue.async { [weak self] in
                self?.handleClient(clientFD)
            }
        }
    }

    private func handleClient(_ fd: Int32) {
        defer { Darwin.close(fd) }
        var timeout = timeval(tv_sec: 5, tv_usec: 0)
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))

        guard let (method, path, body) = readHTTPRequest(fd: fd) else { return }
        let (status, payload) = route(method: method, path: path, body: body)
        let reason: String
        switch status {
        case 200: reason = "OK"
        case 503: reason = "Service Unavailable"
        default: reason = "Not Found"
        }
        let header = "HTTP/1.1 \(status) \(reason)\r\nContent-Type: application/json\r\nContent-Length: \(payload.count)\r\nConnection: close\r\n\r\n"
        writeAll(fd: fd, data: Data(header.utf8))
        writeAll(fd: fd, data: payload)
    }

    private func readHTTPRequest(fd: Int32) -> (method: String, path: String, body: Data)? {
        var buffer = Data()
        var chunk = [UInt8](repeating: 0, count: 4096)
        let separator = Data([13, 10, 13, 10])
        var headerEnd: Range<Data.Index>?

        while headerEnd == nil {
            let n = Darwin.read(fd, &chunk, chunk.count)
            if n <= 0 { return nil }
            buffer.append(chunk, count: n)
            headerEnd = buffer.range(of: separator)
            if buffer.count > 256 * 1024 { return nil }
        }

        guard let endRange = headerEnd else { return nil }
        let headerData = buffer.subdata(in: buffer.startIndex ..< endRange.lowerBound)
        guard let headerText = String(data: headerData, encoding: .utf8) else { return nil }
        let lines = headerText.components(separatedBy: "\r\n")
        guard let requestLine = lines.first else { return nil }
        let parts = requestLine.split(separator: " ")
        guard parts.count >= 2 else { return nil }
        let method = String(parts[0])
        let fullTarget = String(parts[1])
        let path = fullTarget.split(separator: "?", maxSplits: 1).first.map(String.init) ?? fullTarget

        var contentLength = 0
        for line in lines.dropFirst() {
            if line.lowercased().hasPrefix("content-length:") {
                let raw = line.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)
                contentLength = Int(raw) ?? 0
            }
        }

        var body = buffer.subdata(in: endRange.upperBound ..< buffer.endIndex)
        while body.count < contentLength {
            let remaining = contentLength - body.count
            let n = Darwin.read(fd, &chunk, min(chunk.count, remaining))
            if n <= 0 { break }
            body.append(chunk, count: n)
        }
        if body.count > contentLength {
            body = body.subdata(in: 0 ..< contentLength)
        }
        return (method, path, body)
    }

    private func writeAll(fd: Int32, data: Data) {
        data.withUnsafeBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return }
            var offset = 0
            while offset < rawBuf.count {
                let written = Darwin.write(fd, base.advanced(by: offset), rawBuf.count - offset)
                if written <= 0 { break }
                offset += written
            }
        }
    }

    // MARK: - Schema 3 Routes

    private func route(method: String, path: String, body: Data) -> (Int, Data) {
        let isOnline = lock.withLock { _online }
        if method == "GET" && path == "/v1/consent/init" {
            lock.withLock { _initRequestCount += 1 }
            guard isOnline else { return (503, Data(#"{"error":{"code":"unavailable"}}"#.utf8)) }
            return (200, encodeInitPayload())
        }
        if method == "GET" && path == "/gvl" {
            guard isOnline else { return (503, Data(#"{"error":{"code":"unavailable"}}"#.utf8)) }
            return (200, vendorList ?? Self.sampleGVLJSON())
        }
        if method == "GET" && path == "/atp" {
            guard isOnline else { return (503, Data(#"{"error":{"code":"unavailable"}}"#.utf8)) }
            return (200, (try? JSONSerialization.data(withJSONObject: adTechProviders)) ?? Data("[]".utf8))
        }
        if method == "POST" && path == "/v1/consent/state" {
            lock.withLock { _stateRequestCount += 1 }
            guard isOnline else { return (503, Data(#"{"error":{"code":"unavailable"}}"#.utf8)) }
            let state = lock.withLock { currentStateLocked() }
            let encoded = (try? JSONEncoder().encode(SessionStateResponse(state: state))) ?? Data("{}".utf8)
            return (200, encoded)
        }
        if method == "POST" && path == "/v1/consent/commands" {
            lock.withLock { _commandsAttemptCount += 1 }
            guard isOnline else { return (503, Data(#"{"error":{"code":"unavailable"}}"#.utf8)) }
            return handleCommands(body: body)
        }
        return (404, Data(#"{"error":{"code":"not_found"}}"#.utf8))
    }

    private func handleCommands(body: Data) -> (Int, Data) {
        guard let batch = try? JSONDecoder().decode(SessionCommandBatch.self, from: body) else {
            return (400, Data(#"{"error":{"code":"invalid_body"}}"#.utf8))
        }
        let response: SessionCommandsResponse = lock.withLock {
            var actions: [String] = []
            var keys: [String] = []
            var adapterKinds: [String] = []
            var results: [SessionCommandResult] = []

            for cmd in batch.commands {
                seq += 1
                let eventId = "evt-\(seq)"
                let resultingRevision = "r\(seq)"
                actions.append(cmd.action.rawValue)
                keys.append(cmd.idempotencyKey)

                if let adapters = cmd.adapters {
                    for record in adapters {
                        adapterKinds.append(record.kind.rawValue)
                        stateAdapters.removeAll { $0.kind == record.kind }
                        stateAdapters.append(SessionWireStateAdapter(
                            kind: record.kind,
                            nativeInput: record.nativeInput,
                            output: record.output,
                            version: record.version
                        ))
                    }
                }

                for decision in cmd.decisions ?? [] {
                    let isGrant = cmd.action == .grant || (cmd.action != .refuse && cmd.action != .withdraw && decision.value)
                    if isGrant {
                        grants.removeAll { $0.operation == decision.operation && $0.scope == cmd.scope }
                        grants.append(SessionWireState.Grant(
                            activity: decision.activity,
                            actor: .subject,
                            at: cmd.occurredAt,
                            eventId: eventId,
                            legacy: false,
                            operation: decision.operation,
                            purpose: decision.purpose,
                            requestId: cmd.requestId,
                            scope: cmd.scope,
                            seq: seq
                        ))
                    } else if cmd.action == .refuse || cmd.action == .withdraw {
                        grants.removeAll { $0.operation == decision.operation && $0.scope == cmd.scope }
                        refusals.append(SessionWireState.Refusal(
                            activity: decision.activity,
                            at: cmd.occurredAt,
                            eventId: eventId,
                            migratedVendorDenial: false,
                            operation: decision.operation,
                            purpose: decision.purpose,
                            requestId: cmd.requestId,
                            scope: cmd.scope,
                            seq: seq
                        ))
                    }
                }

                results.append(.acknowledged(
                    status: "recorded",
                    idempotencyKey: cmd.idempotencyKey,
                    eventId: eventId,
                    effective: true,
                    resultingRevision: resultingRevision,
                    receipt: nil,
                    verification: .verified,
                    verificationReason: nil
                ))
            }

            _acceptedBatches.append(RecordedBatch(
                subjectId: batch.subjectId,
                actions: actions,
                idempotencyKeys: keys,
                adapterKinds: adapterKinds
            ))
            return SessionCommandsResponse(results: results, state: currentStateLocked())
        }

        let data = (try? JSONEncoder().encode(response)) ?? Data("{}".utf8)
        return (200, data)
    }

    private func currentStateLocked() -> SessionWireState {
        let rev = seq == 0 ? SessionWire.rootRevision : "r\(seq)"
        return SessionWireState(
            adapters: SessionWireStateAdapters(device: stateAdapters, knownPerson: []),
            grants: grants,
            refusals: refusals,
            revision: rev,
            revisions: Policy.Scoped(device: rev, knownPerson: SessionWire.rootRevision)
        )
    }

    private func encodeInitPayload() -> Data {
        let now = Self.isoNow()
        if var body = initBody {
            body["serverTime"] = now
            return (try? JSONSerialization.data(withJSONObject: Self.merge(body, initPatch))) ?? Data("{}".utf8)
        }
        let optional: [Policy.Purpose] = [.functionality, .experience, .analytics, .marketing]
        var operations: [SessionWireOperation] = [
            SessionWireOperation(id: "purpose:necessary", purpose: .necessary, synthetic: false),
        ]
        operations += optional.map { p in
            SessionWireOperation(id: "purpose:\(p.rawValue)", purpose: p, synthetic: false)
        }

        var constraints: [Policy.Constraint] = [
            Policy.Constraint(
                operation: "purpose:necessary",
                purpose: .necessary,
                activity: .deviceAccess,
                requirement: .exempt,
                grantBy: .person,
                separate: false,
                pack: "xt",
                sources: ["law"]
            ),
        ]
        constraints += optional.map { p in
            Policy.Constraint(
                operation: "purpose:\(p.rawValue)",
                purpose: p,
                activity: .deviceAccess,
                requirement: .consent,
                grantBy: .person,
                separate: false,
                pack: "xt",
                sources: ["law"]
            )
        }

        let adapters: [Policy.ResolvedAdapter]
        if includeIABAdapter {
            adapters = [
                Policy.ResolvedAdapter(kind: .iabTCF, version: "1", options: iabOptions),
            ]
        } else {
            adapters = []
        }

        let output = SessionInitOutput(
            ageBounds: [],
            artifact: SessionArtifactInfo(
                config: "config:ios-evidence",
                digest: "artifact:ios-evidence",
                engine: "0.0.0+e1",
                registration: nil,
                release: "release:ios-evidence"
            ),
            envelopeInputs: SessionEnvelopeInputs(
                adapters: adapters,
                legalLinks: ["privacyPolicy": "https://example.test/privacy"]
            ),
            policy: SessionWirePolicy(
                adapters: adapters,
                constraints: constraints,
                coverage: Policy.CoverageStatus(territory: "XT", status: .active),
                settings: Policy.ResolvedSettings(rejectOnFirstLayer: true),
                hash: includeIABAdapter ? "policy:ios-evidence-iab" : "policy:ios-evidence-opt-in",
                notices: [],
                operations: operations,
                presentation: SessionWirePresentation(
                    close: false,
                    container: .card(position: .start),
                    edgeStyle: .inset
                ),
                rights: [],
                signals: []
            ),
            resolution: SessionResolution(
                age: SessionResolution.Age(input: .unknown, source: .none),
                at: now,
                packs: ["xt"],
                place: SessionResolution.Place(source: .cdn, territory: "XT"),
                registration: .none
            ),
            schema: 3,
            serverTime: now,
            wording: SessionWording(
                default: "en",
                language: "en",
                offer: ["en"],
                slots: [
                    SessionWordingSlot(slot: "firstLayer.title", text: "Privacy choices", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "firstLayer.body", text: "Choose how this app uses your data.", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "control.accept-all", text: "Accept all", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "control.reject-all", text: "Reject all", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "control.settings-link", text: "Customize", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "control.save", text: "Save", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "dialog.title", text: "Privacy settings", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "dialog.intro", text: "Manage your privacy choices.", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "dialog.close", text: "Close", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "link.privacy-policy", text: "Privacy Policy", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "purpose.functionality.title", text: "Functionality", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "purpose.experience.title", text: "Experience", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "purpose.analytics.title", text: "Measurement", locked: false, lang: "en"),
                    SessionWordingSlot(slot: "purpose.marketing.title", text: "Marketing", locked: false, lang: "en"),
                ],
                templateSet: "template-set:ios-evidence"
            )
        )
        let data = (try? JSONEncoder().encode(output)) ?? Data("{}".utf8)
        guard !initPatch.isEmpty, let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let patched = try? JSONSerialization.data(withJSONObject: Self.merge(body, initPatch)) else { return data }
        return patched
    }

    /// The `iab-tcf` adapter's options: the CMP, the vendors and where the lists are served.
    private var iabOptions: [String: Policy.Value] {
        var options: [String: Policy.Value] = [
            "cmpId": .number(Double(iabCmpId)),
            "cmpVersion": .number(1),
            "publisherCountryCode": .string("GB"),
            "vendors": .array(iabVendorIds.map { .number(Double($0)) }),
            "gvlUrl": .string("\(baseURL.absoluteString)/gvl"),
        ]
        let providers = adTechProviders.compactMap { $0["id"] as? Int }
        if !providers.isEmpty {
            options["additionalConsent"] = .object([
                "providers": .array(providers.map { .number(Double($0)) }),
                "url": .string("\(baseURL.absoluteString)/atp"),
            ])
        }
        return options
    }

    /// `patch` over `base`: objects merge key by key, anything else replaces.
    private static func merge(_ base: [String: Any], _ patch: [String: Any]) -> [String: Any] {
        var result = base
        for (key, value) in patch {
            if let inner = value as? [String: Any], let existing = result[key] as? [String: Any] {
                result[key] = merge(existing, inner)
            } else {
                result[key] = value
            }
        }
        return result
    }

    private static func isoNow() -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: Date())
    }

    static func sampleGVLJSON() -> Data {
        let json = """
        {
          "gvlSpecificationVersion": 3,
          "vendorListVersion": 120,
          "tcfPolicyVersion": 5,
          "lastUpdated": "2026-01-01T00:00:00Z",
          "purposes": {
            "1": { "id": 1, "name": "Store and/or access information on a device", "description": "Cookies and device identifiers.", "illustrations": [] },
            "2": { "id": 2, "name": "Use limited data to select advertising", "description": "Basic ads.", "illustrations": [] },
            "3": { "id": 3, "name": "Create profiles for personalised advertising", "description": "Ad profiles.", "illustrations": [] },
            "4": { "id": 4, "name": "Use profiles to select personalised advertising", "description": "Personalised ads.", "illustrations": [] },
            "7": { "id": 7, "name": "Measure advertising performance", "description": "Ad measurement.", "illustrations": [] }
          },
          "specialPurposes": {},
          "features": {},
          "specialFeatures": {},
          "stacks": {},
          "vendors": {
            "1": {
              "id": 1,
              "name": "Example Ad Partner",
              "purposes": [1, 2, 3, 4],
              "legIntPurposes": [7],
              "flexiblePurposes": [],
              "specialPurposes": [],
              "features": [],
              "specialFeatures": [],
              "cookieMaxAgeSeconds": 86400,
              "usesCookies": true,
              "cookieRefresh": false,
              "usesNonCookieAccess": false,
              "urls": [{ "langId": "en", "privacy": "https://partner1.example/privacy" }]
            },
            "2": {
              "id": 2,
              "name": "Example Measurement Partner",
              "purposes": [1, 7],
              "legIntPurposes": [2],
              "flexiblePurposes": [],
              "specialPurposes": [],
              "features": [],
              "specialFeatures": [],
              "cookieMaxAgeSeconds": 86400,
              "usesCookies": true,
              "cookieRefresh": false,
              "usesNonCookieAccess": false,
              "urls": [{ "langId": "en", "privacy": "https://partner2.example/privacy" }]
            }
          }
        }
        """
        return Data(json.utf8)
    }
}
