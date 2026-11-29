import Foundation
@_spi(InthInternal) import InthApple
import InthConsentUI
@_spi(InthInternal) import InthCore
import Security
import SwiftUI

@main
struct Schema3HostApp: App {
    @StateObject private var model = EvidenceHostModel()

    var body: some Scene {
        WindowGroup {
            EvidenceHostRoot(model: model)
                .task { await model.startIfRequested() }
        }
    }
}

@MainActor
final class EvidenceHostModel: ObservableObject {
    @Published var presenter: ConsentPresenter?
    @Published var snapshot = ConsentSnapshot.coldStart
    @Published var serverBatchCount = 0
    @Published var serverActions = ""
    @Published var serverAdapterKinds = ""
    @Published var iabTCString = "none"
    @Published var udTCString = "none"
    @Published var udCmpSdkID = "none"
    @Published var udPurposeConsents = "none"
    @Published var setupError: String?

    private var server: LoopbackSchema3Server?
    private var observer: ConsentSubscription?
    private var pollTimer: Timer?
    private var started = false

    func startIfRequested() async {
        guard !started else { return }
        let env = ProcessInfo.processInfo.environment
        guard let mode = env["INTH_EVIDENCE_MODE"], !mode.isEmpty else { return }
        started = true

        let storageID = env["INTH_EVIDENCE_STORAGE_ID"] ?? "default"
        let reset = env["INTH_EVIDENCE_RESET"] == "1"
        if reset {
            clearIABUserDefaults()
        }

        do {
            let core: ConsentCore
            if mode == "schema3-optin" || mode == "schema3-iab" {
                let srv = try LoopbackSchema3Server(
                    online: true,
                    includeIABAdapter: mode == "schema3-iab"
                )
                self.server = srv

                let service = "com.inth.evidence.ui.\(storageID)"
                if reset { wipeKeychain(service: service) }

                let iabConfig: IABConfiguration? = mode == "schema3-iab"
                    ? IABConfiguration(cmpId: 53, cmpVersion: 1, publisherCountryCode: "GB")
                    : nil
                let appConfig = InthAppleConfiguration(
                    backendURL: "https://evidence.inth.app",
                    dryRun: false,
                    storage: .keychain(service: service),
                    property: "com.inth.evidence.ui",
                    consentCategories: [.necessary, .functionality, .experience, .measurement, .marketing],
                    iab: iabConfig
                )
                let transport = HostedSessionTransport(
                    baseURL: srv.baseURL,
                    property: "com.inth.evidence.ui",
                    extraHeaders: ["x-inth-platform": "apple->\(InthApple.version)"],
                    client: URLSession.shared
                )
                let coreConfig = try appConfig.makeCoreConfiguration(sessionTransport: transport)
                core = try await Task.detached { try InthApple.install(coreConfig) }.value
                await core.waitUntilIdle()
            } else if mode == "legacy-optin" || mode == "legacy-iab" {
                let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                    .appendingPathComponent("evidence-legacy-\(storageID)")
                if reset, FileManager.default.fileExists(atPath: folder.path) {
                    try? FileManager.default.removeItem(at: folder)
                }
                let fixtureName = mode == "legacy-iab" ? "iab-init" : "category-init"
                guard let url = Bundle.main.url(forResource: fixtureName, withExtension: "json") else {
                    throw NSError(domain: "EvidenceHost", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing \(fixtureName).json"])
                }
                let data = try Data(contentsOf: url)
                let peer = LegacyFixturePeer(body: data)
                let config = CoreConfig(
                    store: FileStore(directory: folder),
                    transport: HostedTransport(baseURL: URL(string: "https://fixture.invalid")!, client: peer),
                    consentCategories: [.necessary, .functionality, .experience, .measurement, .marketing],
                    iab: mode == "legacy-iab"
                        ? IABConfiguration(cmpId: 53, cmpVersion: 1, publisherCountryCode: "GB")
                        : nil,
                    initRetry: .disabled,
                    storageBus: UserDefaultsStorageBus()
                )
                core = try await Task.detached { try InthApple.install(config) }.value
                await core.waitUntilIdle()
            } else {
                return
            }

            let presenter = ConsentPresenter(core: core, autoPresent: true)
            self.presenter = presenter
            observer = core.onChange { [weak self] _ in
                Task { @MainActor [weak self] in
                    self?.refresh(core)
                }
            }
            refresh(core)
            pollTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                Task { @MainActor [weak self] in
                    self?.refresh(core)
                }
            }
        } catch {
            setupError = String(describing: error)
        }
    }

    func refresh(_ core: ConsentCore) {
        snapshot = core.snapshot()
        if let server {
            let batches = server.acceptedBatches
            serverBatchCount = batches.count
            serverActions = batches.flatMap(\.actions).joined(separator: ",")
            serverAdapterKinds = batches.flatMap(\.adapterKinds).joined(separator: ",")
        }
        iabTCString = core.iabConsent()?.tcString ?? "none"
        let defaults = UserDefaults.standard
        udTCString = defaults.string(forKey: "IABTCF_TCString") ?? "none"
        udCmpSdkID = defaults.object(forKey: "IABTCF_CmpSdkID").map { "\($0)" } ?? "none"
        udPurposeConsents = defaults.string(forKey: "IABTCF_PurposeConsents") ?? "none"
    }

    private func wipeKeychain(service: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
        ]
        SecItemDelete(query as CFDictionary)
    }

    private func clearIABUserDefaults() {
        for key in TcStorageBusKeys.allNames {
            UserDefaults.standard.removeObject(forKey: key)
        }
    }
}

private struct EvidenceHostRoot: View {
    @ObservedObject var model: EvidenceHostModel

    var body: some View {
        if let presenter = model.presenter {
            NavigationStack {
                List {
                    Section("Controls") {
                        Button("Open preferences") {
                            presenter.presentPreferences()
                        }
                        .frame(minHeight: 44)
                        .accessibilityIdentifier("evidence.open-preferences")
                    }
                    Section("State") {
                        Text("necessary: \(model.snapshot.effectivePermissions.necessary ? "true" : "false")")
                            .accessibilityIdentifier("evidence.permission.necessary")
                        Text("measurement: \(model.snapshot.effectivePermissions.measurement ? "true" : "false")")
                            .accessibilityIdentifier("evidence.permission.measurement")
                        Text("marketing: \(model.snapshot.effectivePermissions.marketing ? "true" : "false")")
                            .accessibilityIdentifier("evidence.permission.marketing")
                        Text("batches: \(model.serverBatchCount)")
                            .accessibilityIdentifier("evidence.server.batches")
                        Text("actions: \(model.serverActions)")
                            .accessibilityIdentifier("evidence.server.actions")
                        Text("adapters: \(model.serverAdapterKinds)")
                            .accessibilityIdentifier("evidence.server.adapters")
                        Text("core-tc: \(model.iabTCString)")
                            .accessibilityIdentifier("evidence.iab.tcstring")
                        Text("ud-tc: \(model.udTCString)")
                            .accessibilityIdentifier("evidence.iab.ud.tcstring")
                        Text("ud-cmp: \(model.udCmpSdkID)")
                            .accessibilityIdentifier("evidence.iab.ud.cmpsdkid")
                        Text("ud-purposes: \(model.udPurposeConsents)")
                            .accessibilityIdentifier("evidence.iab.ud.purposes")
                    }
                }
                .navigationTitle("Evidence host")
            }
            .inth(
                presenter: presenter,
                privacyPolicyURL: URL(string: "https://example.test/privacy")!
            )
        } else if let error = model.setupError {
            Text(error).accessibilityIdentifier("evidence.setup-error")
        } else {
            Text("Schema 3 Test Host").accessibilityIdentifier("evidence.idle")
        }
    }
}

private final class LegacyFixturePeer: HTTPTransport, @unchecked Sendable {
    let body: Data
    init(body: Data) { self.body = body }
    func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        if request.method == .get {
            return HTTPResponse(status: 200, body: body)
        }
        return HTTPResponse(status: 200, body: Data("{}".utf8))
    }
}
