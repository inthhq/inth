import Foundation
@_spi(InthInternal) import InthCore

// Measures the budgets in `packages/native-protocol/CONTRACT.md` and prints numbers. Nothing here is
// a claim: every line is a measured distribution, and a budget that is not met
// prints OVER rather than being left out.

// MARK: - Canned backend

/// The `/v1/consent/init` answer of the first case in
/// `packages/native-protocol/session/cases.json`: an opt-in policy owing a choice.
func loadInitOutput() -> SessionInitOutput {
    var directory = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    while true {
        let candidate = directory.appendingPathComponent("packages/native-protocol/session/cases.json")
        if FileManager.default.fileExists(atPath: candidate.path) {
            let root = (try? JSONSerialization.jsonObject(with: Data(contentsOf: candidate))) as? [String: Any]
            let first = (root?["cases"] as? [[String: Any]])?.first
            let step = (first?["steps"] as? [[String: Any]])?.first
            let exchange = (step?["exchanges"] as? [[String: Any]])?.first
            let body = (exchange?["response"] as? [String: Any])?["body"]
            guard let body,
                let data = try? JSONSerialization.data(withJSONObject: body),
                let output = try? JSONDecoder().decode(SessionInitOutput.self, from: data)
            else { fatalError("InthCoreBench: \(candidate.path) has no readable first /init answer") }
            return output
        }
        let parent = directory.deletingLastPathComponent()
        if parent.path == directory.path {
            fatalError("InthCoreBench: run from inside the repository, so packages/native-protocol is found")
        }
        directory = parent
    }
}

let initOutput = loadInitOutput()

struct BenchOffline: Error {}

/// Answers `/init` from the fixture. With `online` false it fails every request,
/// which is the case the 50 ms commit budget is about.
struct BenchTransport: SessionTransport {
    let online: Bool
    func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput {
        guard online else { throw BenchOffline() }
        return initOutput
    }
    func fetchState(_ request: SessionStateRequest) async throws -> SessionWireState {
        guard online else { throw BenchOffline() }
        return .empty()
    }
    func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse {
        throw BenchOffline()
    }
}

let clock = TestClock(milliseconds: 1_758_100_000_000)

/// A clock the bench can read without a syscall per call site.
final class TestClock: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Int64

    init(milliseconds: Int64) {
        value = milliseconds
    }

    var now: Int64 {
        lock.lock()
        defer { lock.unlock() }
        return value
    }

    var reading: @Sendable () -> Int64 {
        { self.now }
    }
}

// MARK: - Timing

struct Timing {
    let samples: [Double]

    init(_ samples: [Double]) {
        self.samples = samples
    }

    var count: Int { samples.count }
    var fastest: Double { samples.min() ?? 0 }
    var slowest: Double { samples.max() ?? 0 }
    var mean: Double { samples.isEmpty ? 0 : samples.reduce(0, +) / Double(samples.count) }

    func percentile(_ fraction: Double) -> Double {
        guard !samples.isEmpty else { return 0 }
        let sorted = samples.sorted()
        let index = min(sorted.count - 1, Int((Double(sorted.count) * fraction).rounded(.up)))
        return sorted[max(0, index)]
    }
}

func measure(
    iterations: Int,
    warmup: Int = 0,
    body: (Int) throws -> Void
) rethrows -> Timing {
    var samples: [Double] = []
    samples.reserveCapacity(iterations)
    for index in 0..<(iterations + warmup) {
        let start = DispatchTime.now().uptimeNanoseconds
        try body(index)
        let end = DispatchTime.now().uptimeNanoseconds
        if index >= warmup {
            samples.append(Double(end - start) / 1_000.0)
        }
    }
    return Timing(samples)
}

func report(
    _ label: String,
    _ timing: Timing,
    unit: String,
    budget: Double? = nil,
    use: String? = nil
) {
    var line = String(
        format: "%-46@ n=%-6d mean %@=%8.2f  p50=%8.2f  p95=%8.2f  max=%9.2f",
        label as NSString,
        timing.count,
        unit as NSString,
        timing.mean,
        timing.percentile(0.5),
        timing.percentile(0.95),
        timing.slowest
    )
    if let budget {
        let worst = timing.percentile(0.95)
        line += worst <= budget ? "  (budget \(budget), OK)" : "  (budget \(budget), OVER)"
    }
    print(line)
    if let use {
        print("  \(use)")
    }
}

func section(_ title: String) {
    print("\n\(title)")
    print(String(repeating: "-", count: title.count))
}

// MARK: - Setup

/// Run one real bootstrap against the canned backend so a store holds exactly the
/// record and cached `/init` answer a shipped app would have written.
///
/// Every section that measures a consent action needs this: with an empty store
/// there is no policy, `save` refuses, and the number printed is the cost of a
/// rejection.
@discardableResult
func seed(_ store: any ConsentStore) -> any ConsentStore {
    let seeder = ConsentCore()
    seeder.bootstrap(config(store, online: true))
    // Wait for `/init`, so the store carries a resolved policy.
    wait { !seeder.snapshot().policyPending }
    seeder.dispose()
    return store
}

func config(_ store: any ConsentStore, online: Bool = false) -> CoreConfig {
    CoreConfig(
        store: store, now: clock.reading,
        sessionTransport: BenchTransport(online: online), property: "app.example")
}

func makeStore() -> InMemoryStore {
    let store = InMemoryStore()
    seed(store)
    return store
}

/// The record and the cached `/init` answer a launch reads.
func storedBytes(_ store: InMemoryStore) -> Int {
    [SessionStorageKey.recordV4, SessionStorageKey.cachedInit]
        .reduce(0) { $0 + (store.data(for: $1)?.count ?? 0) }
}

func wait(
    until condition: () -> Bool,
    timeoutMs: Int = 2_000
) {
    let deadline = Date().addingTimeInterval(Double(timeoutMs) / 1_000)
    while !condition(), Date() < deadline {}
}

print("InthCore benchmarks")
print("reference: Apple silicon, in-process; budgets from packages/native-protocol/CONTRACT.md")

let seedStore = makeStore()
print("stored envelope: \(storedBytes(seedStore)) bytes")

// MARK: - hydrate-from-store

section("hydrate-from-store  (budget 3 ms for a realistic payload)")
let hydrateTiming = measure(iterations: 300, warmup: 20) { _ in
    let core = ConsentCore()
    core.bootstrap(config(seedStore))
    blackHole(core.snapshot().policyPending)
    core.dispose()
}
report("bootstrap + hydrate, stored envelope", hydrateTiming, unit: "µs", budget: 3_000)

section("bootstrap() to first synchronous snapshot()")
let cold = ConsentCore()
let coldStore = makeStore()
let coldTiming = measure(iterations: 1) { _ in
    cold.bootstrap(config(coldStore))
    _ = cold.snapshot()
}
report("cold (first touch this process)", coldTiming, unit: "µs", budget: 15_000)
report(
    "warm (repeat hydrate)",
    hydrateTiming,
    unit: "µs",
    budget: 5_000,
    use: "same measurement as above, against the 5 ms warm budget"
)
let coldSnapshot = cold.snapshot()
print(
    "  first snapshot after cold bootstrap: ready=\(coldSnapshot.ready) "
        + "policyPending=\(coldSnapshot.policyPending) "
        + "marketing=\(coldSnapshot.effectivePermissions.marketing)"
)

// MARK: - snapshot() / isAllowed() / gates

section("snapshot(), isAllowed() and policy gates  (must be synchronous reads)")
let readCore = ConsentCore()
readCore.bootstrap(config(seedStore))
let purposes = Policy.Purpose.allCases.map { SessionHasTarget.purpose($0) }
let gateTiming = measure(iterations: 20_000, warmup: 500) { _ in
    for target in purposes { blackHole(readCore.policyGate(target).open) }
}
report(
    "gate every purpose, stored policy",
    gateTiming,
    unit: "µs",
    budget: 50,
    use: "\(purposes.count) purposes against the policy in force; no network"
)
let snapshotTiming = measure(iterations: 500_000, warmup: 10_000) { _ in
    blackHole(readCore.snapshot().effectivePermissions.marketing)
}
report(
    "snapshot()",
    snapshotTiming,
    unit: "µs",
    use: "no new snapshot is built per call: the stored value is read under a lock"
)
let allowedTiming = measure(iterations: 500_000, warmup: 10_000) { _ in
    blackHole(readCore.isAllowed(.marketing))
}
report("isAllowed(.marketing)", allowedTiming, unit: "µs")

// MARK: - save acknowledge, no network

section("consent action to native commit acknowledged, no network  (budget 50 ms)")
let memorySaveCore = ConsentCore()
memorySaveCore.bootstrap(config(seedStore))
var memoryCommits = 0
let memorySaveTiming = measure(iterations: 500, warmup: 25) { index in
    // Alternate, so every save is a change and none is a no-op.
    let result = memorySaveCore.save(.custom([.measurement: index % 2 == 0]))
    if result.status == .committed { memoryCommits += 1 }
}
report("save(.custom), in-memory store", memorySaveTiming, unit: "µs", budget: 50_000)
print("  committed: \(memoryCommits) of 525, the rest no-ops; every act stays queued, so later saves write a longer outbox")

let directory = FileManager.default.temporaryDirectory
    .appendingPathComponent("inth-bench-\(UUID().uuidString)", isDirectory: true)
let fileStore = FileStore(directory: directory)
seed(fileStore)
let fileSaveCore = ConsentCore()
fileSaveCore.bootstrap(config(fileStore))
var fileCommits = 0
let fileSaveTiming = measure(iterations: 200, warmup: 10) { index in
    let result = fileSaveCore.save(.custom([.measurement: index % 2 == 0]))
    if result.status == .committed { fileCommits += 1 }
}
report(
    "save(.custom), FileStore + dead transport",
    fileSaveTiming,
    unit: "µs",
    budget: 50_000,
    use: "includes the durable write before any send, which is the cost being budgeted"
)
print("  committed: \(fileCommits) of 210; queued acts: \(fileSaveCore.pendingSaveCount()), waiting on the dead transport")
try? FileManager.default.removeItem(at: directory)

// MARK: - queue read

section("pending queue, transport already failed")
let queueCore = ConsentCore()
queueCore.bootstrap(config(makeStore()))
for index in 0..<10 {
    queueCore.save(.custom([.measurement: index % 2 == 0]))
}
let replayTiming = measure(iterations: 200, warmup: 10) { _ in
    blackHole(queueCore.pendingSaveCount())
}
report(
    "read queued acts",
    replayTiming,
    unit: "µs",
    use: "replay sends the stored acts; nothing is rebuilt"
)
print("  acts held: \(queueCore.pendingSaveCount())")

print("\nDone.")

/// Keeps a measured value from being optimized away.
func blackHole<T>(_ value: T) {
    withExtendedLifetime(value) {}
}
