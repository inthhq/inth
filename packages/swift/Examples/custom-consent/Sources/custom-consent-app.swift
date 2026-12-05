@_spi(InthInternal) import InthApple
import InthConsentUI
@_spi(InthInternal) import InthCore
import SwiftUI

/// What the launch arguments ask for, so a script can put the app on any screen with no taps.
struct LaunchOptions {
    enum Screen: String { case prompt, preferences, iab }
    /// `--screen prompt|preferences|iab`. The first layer by default.
    let screen: Screen
    /// `--iab`, or `--screen iab`: serve the IAB TCF fixture instead of the category one.
    let iab: Bool
    /// `--stock`: show the stock `InthConsentUI` screens instead of the custom ones.
    let stock: Bool

    init(arguments: [String]) {
        let named = arguments.firstIndex(of: "--screen").flatMap { index in
            arguments.indices.contains(index + 1) ? Screen(rawValue: arguments[index + 1]) : nil
        }
        screen = named ?? .prompt
        iab = arguments.contains("--iab") || screen == .iab
        stock = arguments.contains("--stock")
    }
}

@main
@MainActor
struct CustomConsentApp: App {
    private let options: LaunchOptions
    private let core: ConsentCore?
    @StateObject private var state: LedgerConsentState
    private let privacyPolicyURL = URL(string: "https://example.com/privacy")!

    init() {
        let options = LaunchOptions(arguments: ProcessInfo.processInfo.arguments)
        self.options = options
        // Installed before the first frame. The store is in memory, so every launch starts fresh.
        core = try? FixtureBackend.install(iab: options.iab)
        _state = StateObject(wrappedValue: LedgerConsentState(
            preferencesOpen: options.screen != .prompt, tab: options.screen == .iab ? 1 : 0))
    }

    var body: some Scene {
        WindowGroup {
            if let core {
                if options.stock {
                    StockRoot(core: core, screen: options.screen, privacyPolicyURL: privacyPolicyURL)
                } else {
                    Dashboard(core: core, openSettings: { state.preferencesOpen = true })
                        .overlay { LedgerConsent(core: core, privacyPolicyURL: privacyPolicyURL, state: state) }
                }
            }
        }
    }
}

/// The stock screens, for comparison: the public modifier and `ConsentPrompt`, nothing custom.
private struct StockRoot: View {
    let core: ConsentCore
    let screen: LaunchOptions.Screen
    let privacyPolicyURL: URL

    var body: some View {
        Dashboard(core: core, openSettings: { ConsentPrompt.current?.presentPreferences() })
            // No App Tracking Transparency alert: it would cover the screen being captured.
            .inth(privacyPolicyURL: privacyPolicyURL, autoPresent: screen == .prompt, trackingRequest: .manual)
            .task {
                guard screen != .prompt else { return }
                // Settings open on the loaded policy, not on a placeholder.
                await core.waitUntilIdle()
                ConsentPrompt.current?.presentPreferences()
            }
    }
}

/// The app behind the consent UI: what each category may do now, from the committed decision.
private struct Dashboard: View {
    let core: ConsentCore
    let openSettings: () -> Void
    @StateObject private var consent: PublishedConsent
    @Environment(\.colorScheme) private var colorScheme

    init(core: ConsentCore, openSettings: @escaping () -> Void) {
        self.core = core
        self.openSettings = openSettings
        _consent = StateObject(wrappedValue: PublishedConsent(core: core))
    }

    var body: some View {
        let l = Ledger(dark: colorScheme == .dark)
        let copy = ConsentCopy.forLanguage(consent.snapshot.overrides.language)
        let labels = IABCopy.forLanguage(consent.snapshot.overrides.language)
        VStack(alignment: .leading, spacing: 0) {
            // Nothing is listed until the core has a policy.
            ConsentReady(core: core) {
                gate(.functionality, copy.functionalityTitle, labels)
                gate(.experience, copy.experienceTitle, labels)
                gate(.measurement, copy.measurementTitle, labels)
                gate(.marketing, copy.marketingTitle, labels)
            } fallback: {
                ProgressView().tint(l.ink)
            }
            Spacer()
            TextAction(text: copy.privacySettings, id: "ledger.dashboard.settings", action: openSettings)
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(l.paper.ignoresSafeArea())
        .environment(\.ledger, l)
    }

    /// One category, on or off. The gate reads the saved decision and follows every change.
    private func gate(_ category: ConsentCategory, _ title: String, _ labels: IABCopy) -> some View {
        ConsentGate(category, core: core) {
            LedgerRow(index: "●", title: title, state: labels.appOn, id: "ledger.gate.\(category.rawValue)")
        } fallback: {
            LedgerRow(index: "○", title: title, state: labels.appOff, id: "ledger.gate.\(category.rawValue)")
        }
    }
}

/// Serves the consent demo's local schema-3 `/v1/consent/init` answer. The IAB variant turns the
/// TCF adapter on and serves the vendor list from `iab-init.json`. Records are refused, so nothing
/// leaves the device.
enum FixtureBackend {
    struct Missing: Error {}

    static func install(iab: Bool) throws -> ConsentCore {
        guard let resource = Bundle.main.url(forResource: "v3-choice-init", withExtension: "json"),
              let list = Bundle.main.url(forResource: "iab-init", withExtension: "json") else {
            throw Missing()
        }
        let session = try LocalSession(initBody: Data(contentsOf: resource), vendorList: iab ? Data(contentsOf: list) : nil)
        return try InthApple.install(CoreConfig(
            store: InMemoryStore(),
            consentCategories: ConsentCategory.allCases,
            iab: iab ? IABConfiguration(cmpId: 53, cmpVersion: 7, publisherCountryCode: "GB") : nil,
            sessionTransport: session,
            property: "custom-consent-demo",
            adTechProviders: session.providers,
            customVendors: iab ? [try houseAds()] : []))
    }

    /// The fixture lists no partner outside the vendor list, so the app declares one of its own
    /// to show that section.
    private static func houseAds() throws -> IABCustomVendor {
        let partner: [String: Any] = [
            "id": "house-ads", "name": "House Ads", "privacyPolicyUrl": "https://example.com/house-ads/privacy",
            "purposes": [1, 7], "legIntPurposes": [7], "specialFeatures": [], "features": [1], "dataCategories": [],
            "dataRetentionDays": 30, "usesCookies": false, "usesNonCookieAccess": false,
        ]
        return try JSONDecoder().decode(IABCustomVendor.self, from: JSONSerialization.data(withJSONObject: partner))
    }

    private final class LocalSession: SessionTransport, @unchecked Sendable {
        struct Offline: Error {}
        let output: SessionInitOutput
        let gvl: GlobalVendorList?
        let providers: [AdTechProvider]?

        init(initBody: Data, vendorList: Data?) throws {
            guard var body = try JSONSerialization.jsonObject(with: initBody) as? [String: Any] else { throw Missing() }
            if let vendorList, let list = try JSONSerialization.jsonObject(with: vendorList) as? [String: Any] {
                let gvl = try JSONDecoder().decode(GlobalVendorList.self, from: JSONSerialization.data(withJSONObject: list["gvl"] ?? [:]))
                self.gvl = gvl
                providers = try JSONDecoder().decode([AdTechProvider].self, from: JSONSerialization.data(withJSONObject: list["adTechProviders"] ?? []))
                body = Self.servingTCF(body, vendors: gvl.vendors.keys.sorted())
            } else {
                gvl = nil
                providers = nil
            }
            output = try JSONDecoder().decode(SessionInitOutput.self, from: JSONSerialization.data(withJSONObject: body))
        }

        /// The answer an IAB project serves: the TCF adapter on, storage the app needs exempt,
        /// and a switch for every category.
        private static func servingTCF(_ body: [String: Any], vendors: [Int]) -> [String: Any] {
            var body = body
            let adapter: [String: Any] = [
                "kind": "iab-tcf", "version": "1",
                "options": ["cmpId": 53, "cmpVersion": 7, "publisherCountryCode": "GB", "vendors": vendors],
            ]
            var policy = body["policy"] as? [String: Any] ?? [:]
            policy["adapters"] = [adapter]
            policy["operations"] = (policy["operations"] as? [[String: Any]] ?? []).map { operation in
                var operation = operation
                if (operation["id"] as? String)?.hasPrefix("purpose:") == true { operation["synthetic"] = false }
                return operation
            }
            policy["constraints"] = (policy["constraints"] as? [[String: Any]] ?? []).map { constraint in
                var constraint = constraint
                if constraint["operation"] as? String == "purpose:necessary" { constraint["requirement"] = "exempt" }
                return constraint
            }
            body["policy"] = policy
            var inputs = body["envelopeInputs"] as? [String: Any] ?? [:]
            inputs["adapters"] = [adapter]
            body["envelopeInputs"] = inputs
            return body
        }

        func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput { output }
        func fetchState(_ request: SessionStateRequest) async throws -> SessionWireState { .empty() }
        func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse { throw Offline() }
        func fetchGVL(vendorIds: [Int]?, url: URL?) async throws -> GlobalVendorList? { gvl }
        func fetchAdTechProviders(providerIds: [Int], url: URL?) async throws -> [AdTechProvider]? { providers }
    }
}
