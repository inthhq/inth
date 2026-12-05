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
        // Each setting comes from the environment, or from a launch argument such as
        // `-INTH_EVIDENCE_MODE schema3-optin` for launchers that pass no environment.
        let processEnv = ProcessInfo.processInfo.environment
        let keys = ["INTH_EVIDENCE_MODE", "INTH_EVIDENCE_STORAGE_ID", "INTH_EVIDENCE_RESET", "INTH_EVIDENCE_INIT_PATCH",
            "INTH_EVIDENCE_INIT_FIXTURE", "INTH_EVIDENCE_PRESENTATION", "INTH_EVIDENCE_GVL"]
        let env = Dictionary(uniqueKeysWithValues: keys.compactMap { key in
            (processEnv[key] ?? UserDefaults.standard.string(forKey: key)).map { (key, $0) }
        })
        guard let mode = env["INTH_EVIDENCE_MODE"], !mode.isEmpty else { return }
        // JSON, or base64 JSON: a launch argument that starts with `{` reads as a property list.
        let patch = env["INTH_EVIDENCE_INIT_PATCH"].flatMap { text in
            (Data(base64Encoded: text) ?? Data(text.utf8)).flatMap {
                try? JSONSerialization.jsonObject(with: $0) as? [String: Any]
            }
        } ?? [:]
        started = true

        // `card` draws the first layer and the notice as the card; anything else, the full page.
        if env["INTH_EVIDENCE_PRESENTATION"] == "card" { ConsentTheme.current.presentation = .card }
        let storageID = env["INTH_EVIDENCE_STORAGE_ID"] ?? "default"
        let reset = env["INTH_EVIDENCE_RESET"] == "1"
        if reset {
            clearIABUserDefaults()
        }

        do {
            let core: ConsentCore
            if mode == "schema3-optin" || mode == "schema3-iab" {
                // A bundled `/init` fixture, such as `v3-notice-init.json`, served whole.
                let fixture = env["INTH_EVIDENCE_INIT_FIXTURE"].flatMap { name in
                    Bundle.main.url(forResource: name, withExtension: nil).flatMap { try? Data(contentsOf: $0) }
                }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                // `official`: the official vendor list excerpt (17 vendors, every purpose, stacks and
                // special features) with three Google ad tech providers, in place of the two-vendor sample.
                let official = env["INTH_EVIDENCE_GVL"] == "official" ? Self.officialVendorList() : nil
                let srv = try LoopbackSchema3Server(
                    online: true,
                    includeIABAdapter: mode == "schema3-iab",
                    initPatch: patch,
                    initBody: fixture,
                    iabVendorIds: official?.vendorIds ?? [1, 2],
                    vendorList: official?.list,
                    adTechProviders: official == nil ? [] : Self.googleAdTechProviders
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

    /// The `gvl` of the bundled `official-gvl-excerpt.json` and its vendor ids.
    private static func officialVendorList() -> (list: Data, vendorIds: [Int])? {
        guard let url = Bundle.main.url(forResource: "official-gvl-excerpt", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let gvl = root["gvl"] as? [String: Any], let vendors = gvl["vendors"] as? [String: Any],
              let list = try? JSONSerialization.data(withJSONObject: gvl) else { return nil }
        return (list, vendors.keys.compactMap(Int.init).sorted())
    }

    /// Three sample providers in the shape of Google's ad tech provider list.
    private static let googleAdTechProviders: [[String: Any]] = [
        ["id": 89, "name": "Tradedoubler AB", "policyUrl": "https://www.tradedoubler.com/en/privacy-policy/"],
        ["id": 149, "name": "Adara Media Unlimited", "policyUrl": "https://adara.com/privacy-promise/"],
        ["id": 323, "name": "DigiTrust / IAB Tech Lab", "policyUrl": "https://iabtechlab.com/privacy-policy/"],
    ]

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
                    // Where an app puts the Privacy Choices link: a row in its own settings.
                    Section("Settings") {
                        PrivacyChoicesLink(presenter: presenter)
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
