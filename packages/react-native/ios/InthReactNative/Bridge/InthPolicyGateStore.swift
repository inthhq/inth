#if canImport(InthCore)
import InthCore
#endif
import Foundation

/// What the pre-JS gate last saw: the `ClientPolicy`, the gate's view of the session
/// mirror, and the deliveries, all from the JavaScript session's last write.
public struct InthPolicyGateSnapshot: Sendable {
    public let policy: InthGatePolicy
    public let state: InthGateState
    public let delivered: InthGateDeliveries
    public let semantics: [String]?

    /// The gate at `at`, in the device scope.
    public func gate(at: String) -> InthPolicyGate {
        InthPolicyGate(policy: policy, state: state, delivered: delivered, at: at, semantics: semantics)
    }

    /// Whether `key` is open now. Closed when the stored inputs cannot be evaluated.
    public func isOpen(_ key: String, now: Date = Date()) -> Bool {
        (try? gate(at: InthGateCalendar.instant(now)).gate(key).open) ?? false
    }
}

/// Keeps the last `ClientPolicy` and record v4 in the kernel's protected store, so a
/// native SDK can read a permission before JavaScript starts (impl/sdk.md §4.7).
///
/// Three items, each the JSON the JavaScript session wrote, verbatim:
///
/// - ``Key/clientPolicy``: the `ClientPolicy`.
/// - ``Key/record``: record v4 (`StoredStateV4`, `inth-v4`). Kept whole for the bridge;
///   the gate reads only `v` and `context.policy` from it.
/// - ``Key/gateInput``: `{ v: 1, policy, state, delivered, semantics? }`, where `policy`
///   is the `ClientPolicy` hash, `state` the session mirror's `grants`, `refusals`,
///   `rights`, `objections` and `signals` with their `seq`, and `delivered` the engine's
///   `Deliveries`. Record v4 cannot stand in for it: its decisions carry no order and
///   leave out acts still in the outbox, so a refusal not yet acknowledged would read as
///   an open gate.
///
/// The three are read together and agree on the policy hash, or nothing is read.
public struct InthPolicyGateStore: Sendable {
    public enum Key {
        public static let clientPolicy = "com.inth.v2.client-policy"
        public static let record = "com.inth.v2.record"
        public static let gateInput = "com.inth.v2.gate-input"
    }

    static let gateInputVersion = 1

    private struct GateInput: Decodable {
        let v: Int
        let policy: String
        let state: InthGateState
        let delivered: InthGateDeliveries
        let semantics: [String]?
    }

    private struct RecordHeader: Decodable {
        struct Context: Decodable { let policy: String }
        let v: Int
        let context: Context?
    }

    private let store: any ConsentStore

    public init(store: any ConsentStore) {
        self.store = store
    }

    /// Replaces all three items. The gate input goes first and comes back last, so an
    /// interrupted save leaves nothing a reader accepts rather than a newer policy with
    /// an older state.
    @discardableResult
    public func save(clientPolicy: Data, record: Data, gateInput: Data) -> Bool {
        store.set(nil, for: Key.gateInput)
            && store.set(clientPolicy, for: Key.clientPolicy)
            && store.set(record, for: Key.record)
            && store.set(gateInput, for: Key.gateInput)
    }

    @discardableResult
    public func clear() -> Bool {
        store.set(nil, for: Key.gateInput) && store.set(nil, for: Key.record) && store.set(nil, for: Key.clientPolicy)
    }

    /// The stored snapshot, or `nil` when an item is missing, unreadable, or written
    /// for another policy.
    public func load() -> InthPolicyGateSnapshot? {
        let decoder = JSONDecoder()
        guard let policyData = store.data(for: Key.clientPolicy),
              let recordData = store.data(for: Key.record),
              let inputData = store.data(for: Key.gateInput),
              let policy = try? decoder.decode(InthGatePolicy.self, from: policyData),
              let record = try? decoder.decode(RecordHeader.self, from: recordData),
              let input = try? decoder.decode(GateInput.self, from: inputData),
              record.v == 4, input.v == Self.gateInputVersion, input.policy == policy.hash,
              record.context.map({ $0.policy == policy.hash }) ?? true
        else { return nil }
        return InthPolicyGateSnapshot(
            policy: policy, state: input.state, delivered: input.delivered, semantics: input.semantics)
    }
}
