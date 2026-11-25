#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// The contract-2 session's gate state as the JavaScript session last wrote it through
/// `setSessionGateState`: `NativeSessionGateState` in
/// `packages/react-native/src/protocol/snapshot.ts`, "Contract 2" in
/// `packages/native-protocol/CONTRACT.md`.
public struct InthPolicyGateSnapshot: Sendable {
    public let status: String
    /// Server clock minus device clock, in milliseconds.
    public let clockOffsetMs: Double
    /// The server-clock instant JavaScript computed `gates` at.
    public let writtenAt: String
    public let subjectId: String
    /// `nil` before the session's first `/init`.
    public let policy: InthGatePolicy?
    public let state: InthGateState
    public let delivered: InthGateDeliveries
    public let scope: String
    public let semantics: [String]
    /// What closes gates the input would open: `gateInput.hold` in core.
    public let hold: InthGateHold?
    /// The operation keys the payload lists in `gates`. Any other key reads closed.
    public let operations: Set<String>

    /// The gate at `at`, or `nil` before any policy.
    public func gate(at: String) -> InthPolicyGate? {
        policy.map {
            InthPolicyGate(policy: $0, state: state, delivered: delivered, at: at, scope: scope, semantics: semantics)
        }
    }

    /// Whether `hold` closes `key`: every gate for `age`; for `failed`, the gate of an
    /// operation with any constraint whose requirement is not `exempt`.
    public func holds(_ key: String) -> Bool {
        switch hold {
        case .age: return true
        case .failed: return policy?.constraintsByOperation[key]?.contains { $0.requirement != "exempt" } ?? false
        case nil: return false
        }
    }

    /// The session's result for `key` at `at`: the gate's, closed with `policy-pending`
    /// added when `hold` closes it. `nil` before any policy or for an unlisted key.
    public func result(_ key: String, at: String) throws -> InthGateResult? {
        guard operations.contains(key), let gate = gate(at: at) else { return nil }
        let result = try gate.gate(key)
        guard holds(key) else { return result }
        return InthGateResult(open: false, reasons: result.reasons + [.policyPending], nextChangeAt: result.nextChangeAt)
    }

    /// The session's result for every operation of the policy at `at`, as JavaScript
    /// computes `gates`. Empty before any policy.
    public func results(at: String) throws -> [String: InthGateResult] {
        guard let policy, let gate = gate(at: at) else { return [:] }
        var results: [String: InthGateResult] = [:]
        for operation in policy.operations {
            let result = try gate.gate(operation.key)
            results[operation.key] = holds(operation.key)
                ? InthGateResult(open: false, reasons: result.reasons + [.policyPending], nextChangeAt: result.nextChangeAt)
                : result
        }
        return results
    }

    /// Whether `key` is open at the server-clock instant `at`.
    ///
    /// Closed before any policy, for a key the payload does not list, when the inputs
    /// cannot be evaluated, and while `hold` closes it. `status` alone closes nothing.
    public func isOpen(_ key: String, at: String) -> Bool {
        (try? result(key, at: at))??.open == true
    }

    /// Whether `key` is open now, on the device clock moved by `clockOffsetMs`.
    public func isOpen(_ key: String, now: Date = Date()) -> Bool {
        isOpen(key, at: InthGateCalendar.instant(now.addingTimeInterval(clockOffsetMs / 1000)))
    }
}

/// `NativeSessionGateState.hold`.
public enum InthGateHold: String, Sendable, Decodable {
    /// An age change is being read: every gate is closed.
    case age
    /// `/init` failed: every gate of an operation with a constraint that is not `exempt`
    /// is closed.
    case failed
}

/// Keeps the contract-2 session's last gate state in the kernel's protected store, so a
/// native SDK can read a permission before JavaScript starts (impl/sdk.md §4.7).
///
/// One item, ``Key/sessionGateState``, holding the `NativeSessionGateState` JSON the
/// session wrote, verbatim. It carries the last `ClientPolicy` and record v4 alongside
/// the session mirror and deliveries the gate needs: record v4 cannot stand in for the
/// mirror, because its decisions carry no order and leave out acts still in the outbox,
/// so a refusal not yet acknowledged would read as an open gate.
public struct InthPolicyGateStore: Sendable {
    public enum Key {
        public static let sessionGateState = "com.inth.v2.session-gate-state"
    }

    /// The store the `Info.plist` configuration names, which is the one the bridge
    /// writes to. `nil` when that store is unavailable.
    public static let shared: InthPolicyGateStore? = InthBridgeConfiguration
        .from(infoPlist: Bundle.main.infoDictionary ?? [:])
        .makeStore()
        .map(InthPolicyGateStore.init(store:))

    private struct Payload: Decodable {
        struct RecordHeader: Decodable {
            struct Context: Decodable { let policy: String? }
            let v: Int
            let context: Context?
        }

        struct Gate: Decodable {
            let open: Bool
        }

        let v: Int
        let contract: Int
        let status: String
        let clockOffsetMs: Double
        let writtenAt: String
        let subjectId: String
        let policy: InthGatePolicy?
        let record: RecordHeader
        let state: InthGateState
        let delivered: InthGateDeliveries
        let scope: String
        let semantics: [String]
        let hold: Hold
        let gates: [String: Gate]
    }

    /// `hold` is required and may be null; the synthesized decoder would read a missing
    /// key as null.
    private struct Hold: Decodable {
        let value: InthGateHold?

        init(from decoder: any Decoder) throws {
            let container = try decoder.singleValueContainer()
            value = container.decodeNil() ? nil : try container.decode(InthGateHold.self)
        }
    }

    private let store: any ConsentStore
    private let lock = NSLock()

    public init(store: any ConsentStore) {
        self.store = store
    }

    /// The snapshot `data` describes, or `nil` when it is not a `NativeSessionGateState`
    /// this build reads, or its record v4 was written for another policy.
    public static func parse(_ data: Data) -> InthPolicyGateSnapshot? {
        guard let payload = try? JSONDecoder().decode(Payload.self, from: data),
              payload.v == 1, payload.contract == 2, payload.record.v == 4
        else { return nil }
        if let policy = payload.policy, let written = payload.record.context?.policy, written != policy.hash {
            return nil
        }
        return InthPolicyGateSnapshot(
            status: payload.status, clockOffsetMs: payload.clockOffsetMs, writtenAt: payload.writtenAt,
            subjectId: payload.subjectId, policy: payload.policy, state: payload.state,
            delivered: payload.delivered, scope: payload.scope, semantics: payload.semantics,
            hold: payload.hold.value, operations: Set(payload.gates.keys))
    }

    /// Replaces the stored state with `data`, the JSON `setSessionGateState` received.
    /// Writes and clears apply one at a time, in the order they are called.
    ///
    /// - Returns: `false` when `data` does not parse, after removing the stored state so
    ///   every gate reads closed, or when the write did not reach storage.
    @discardableResult
    public func save(_ data: Data) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard Self.parse(data) != nil else {
            store.set(nil, for: Key.sessionGateState)
            return false
        }
        return store.set(data, for: Key.sessionGateState)
    }

    /// Removes the stored state, so the pre-JS gate reads contract-1 state again.
    ///
    /// - Returns: `true` once nothing is stored, including when nothing was.
    @discardableResult
    public func clear() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return store.set(nil, for: Key.sessionGateState)
    }

    /// The stored snapshot, or `nil` when nothing readable is stored.
    public func load() -> InthPolicyGateSnapshot? {
        store.data(for: Key.sessionGateState).flatMap(Self.parse)
    }
}
