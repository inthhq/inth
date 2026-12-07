import Foundation

// MARK: - Code-declared vendors (web's `vendors` option and `SessionCodeVendorsController`)

/// A vendor the app declares in code so it gets a switch and a gate, though the
/// policy does not list it. Web's `Vendor` from the `vendors` option, with one
/// category in place of a category condition.
///
/// Unrelated to ``CoreConfig/vendors`` and IAB custom vendors, which speak the TCF
/// vocabulary and only matter under an IAB policy.
public struct CodeVendor: Sendable, Equatable, Codable {
    /// The service id ``ConsentCore/has(_:)`` reads: a lowercase slug of up to 64
    /// characters, `[a-z0-9][a-z0-9-]*`. Any other id gets no switch and a closed gate.
    public let id: String
    /// The category the vendor's processing falls under. Its gate is this category's.
    public let category: ConsentCategory
    /// Name shown to the person.
    public let name: String
    public let description: String?
    public let privacyPolicyUrl: String?
    /// Listed without a switch. A `necessary` vendor never has one either.
    public let disabled: Bool

    public init(
        id: String,
        category: ConsentCategory,
        name: String,
        description: String? = nil,
        privacyPolicyUrl: String? = nil,
        disabled: Bool = false
    ) {
        self.id = id
        self.category = category
        self.name = name
        self.description = description
        self.privacyPolicyUrl = privacyPolicyUrl
        self.disabled = disabled
    }
}

/// A code-declared vendor as a preferences screen lists it. Web's `SessionCodeVendor`.
public struct SessionCodeVendor: Sendable, Equatable {
    public let id: String
    public let name: String
    public let description: String?
    public let privacyPolicyUrl: String?
    public let categories: [ConsentCategory]
    /// No switch: declared `disabled`, or `necessary`.
    public let disabled: Bool
    /// Has a privacy policy URL to show beside the name.
    public let presentable: Bool
    /// Always `config` on mobile: the app declared it.
    public let source: String
    /// The person switched it off on this device.
    public let refused: Bool
}

/// The device-local refusals, stored as web stores `<key>-vendors`.
struct StoredRefusedServices: Codable, Equatable {
    var denied: [String]
    var confirmedAt: Int64
}

extension SessionOptions {
    /// These options with `codeVendors` set.
    func withCodeVendors(_ vendors: [CodeVendor]) -> SessionOptions {
        var copy = self
        copy.codeVendors = vendors
        return copy
    }
}

extension SessionStorageKey {
    /// Code-declared vendors the person switched off on this device.
    static let refusedServices = "com.inth.v4.refused-services"
    /// Test-namespace refusals.
    static let testRefusedServices = "com.inth.v4.test.refused-services"
}

extension ConsentSession {
    /// Web's `ID_PATTERN`: the ids a service gate reads.
    static func isServiceId(_ id: String) -> Bool {
        guard let first = id.unicodeScalars.first, id.unicodeScalars.count <= 64 else { return false }
        func allowed(_ c: Unicode.Scalar, dash: Bool) -> Bool {
            ("a" ... "z").contains(c) || ("0" ... "9").contains(c) || (dash && c == "-")
        }
        return allowed(first, dash: false) && id.unicodeScalars.dropFirst().allSatisfy { allowed($0, dash: true) }
    }

    var refusedServicesKey: String {
        options.testContext != nil ? SessionStorageKey.testRefusedServices : SessionStorageKey.refusedServices
    }

    /// Reads the stored refusals. Called once from `init`.
    func restoreRefusedServicesOnInit() {
        guard let data = options.store?.data(for: refusedServicesKey),
              let stored = try? JSONDecoder().decode(StoredRefusedServices.self, from: data)
        else { return }
        lock.withLock { refusedServices = stored.denied.sorted() }
    }

    /// The code-declared vendors a preferences screen shows a switch for, or an
    /// empty list while no policy is ready or under an IAB policy. A vendor whose
    /// id the policy holds is the policy's, and is left out. Web's `codeVendors.declared`.
    public var currentCodeVendors: [SessionCodeVendor] {
        lock.withLock { codeVendorsLocked() }
    }

    /// Code-declared vendors the person switched off on this device, sorted.
    public var currentRefusedServices: [String] {
        lock.withLock { refusedServices }
    }

    func codeVendorsLocked() -> [SessionCodeVendor] {
        guard let policy = view?.policy, view.flatMap({ _ in envelopeForLocked(scope: .device) }) != nil,
              !isIABPolicyLocked()
        else { return [] }
        let refused = Set(refusedServices)
        return options.codeVendors.compactMap { vendor in
            guard Self.isServiceId(vendor.id), !Self.policyOwns(policy, vendor.id) else { return nil }
            return SessionCodeVendor(
                id: vendor.id,
                name: vendor.name,
                description: vendor.description,
                privacyPolicyUrl: vendor.privacyPolicyUrl,
                categories: [vendor.category],
                disabled: vendor.disabled || vendor.category == .necessary,
                presentable: vendor.privacyPolicyUrl?.isEmpty == false,
                source: "config",
                refused: refused.contains(vendor.id)
            )
        }
    }

    /// Records switch positions for code-declared vendors on this device, as web's
    /// `codeVendors.prepareSave` does. Ids without a switch are ignored. Nothing is
    /// sent to the backend.
    ///
    /// - Returns: `false` when the store refused the write; nothing changed then.
    @discardableResult
    public func saveCodeVendors(_ decisions: [String: Bool], actionAtMs: Int64? = nil) -> Bool {
        // One save or clear at a time, from reading the refusals to publishing them, so two
        // saves cannot both start from the same list and drop each other's refusal. Listeners
        // run after, outside both locks.
        let saved: Bool? = codeVendorWriteLock.withLock {
            let planned: [String]? = lock.withLock {
                let toggleable = Set(codeVendorsLocked().filter { !$0.disabled }.map(\.id))
                var next = Set(refusedServices)
                for (id, allowed) in decisions where toggleable.contains(id) {
                    if allowed { next.remove(id) } else { next.insert(id) }
                }
                let sorted = next.sorted()
                return sorted == refusedServices ? nil : sorted
            }
            guard let planned else { return nil }
            if let store = options.store {
                let data: Data?
                if planned.isEmpty {
                    data = nil
                } else {
                    let stored = StoredRefusedServices(denied: planned, confirmedAt: actionAtMs ?? clock.wallMs())
                    guard let encoded = try? JSONEncoder().encode(stored) else { return false }
                    data = encoded
                }
                guard store.set(data, for: refusedServicesKey) else { return false }
            }
            lock.withLock { refusedServices = planned }
            return true
        }
        guard let saved else { return true }
        if saved { notifyListeners() }
        return saved
    }

    /// Forgets every device-local refusal. Part of `clear()`.
    func clearRefusedServices() {
        codeVendorWriteLock.withLock {
            _ = options.store?.set(nil, for: refusedServicesKey)
            lock.withLock { refusedServices = [] }
        }
    }

    /// The gate of a service or operation the policy does not hold. Web's
    /// `serviceGate` and `operationGate` past the policy's own gates. Caller holds `lock`.
    func codeDeclaredGateLocked(_ target: SessionHasTarget) -> Bool? {
        let service: String
        switch target {
        case .purpose: return nil
        case let .service(id): service = id
        case let .operation(id, _):
            if gates[id] != nil { return nil }
            service = id
        }
        if refusedServices.contains(service) { return false }
        guard let vendor = options.codeVendors.first(where: { $0.id == service }),
              Self.isServiceId(service)
        else { return nil }
        let purpose = vendor.category.policyPurpose.rawValue
        let key = gates["site-\(purpose)"] != nil ? "site-\(purpose)" : "purpose:\(purpose)"
        return gates[key]?.open ?? false
    }

    /// Whether the policy holds `id` as an operation or service. Web's `isPolicyOwnedVendor`.
    static func policyOwns(_ policy: Policy.ResolvedPolicy, _ id: String) -> Bool {
        policy.operations.contains { op in
            op.key == id || op.service == id || op.key.hasPrefix("\(id)/")
        }
    }

    private func isIABPolicyLocked() -> Bool {
        view?.adapters.contains { $0.kind == .iabTCF } == true
    }
}
