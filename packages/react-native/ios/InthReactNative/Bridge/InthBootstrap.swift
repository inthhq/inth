#if canImport(InthApple)
@_spi(InthInternal) import InthApple
#endif
#if canImport(InthCore)
// SwiftPM builds the consent kernel as its own module. CocoaPods compiles the vendored
// copy into this module instead, where the import would fail, so it is conditional
// rather than assumed.
@_spi(InthInternal) import InthCore
#endif
import Foundation

/// Everything the iOS bridge needs from the host app, read from `Info.plist`.
///
/// The consent core needs a store, a project URL, and a language before the first
/// JavaScript frame, which is before any Swift or JavaScript the app writes has run.
/// `Info.plist` is the one place available that early, it is what Expo already
/// surfaces through `app.json`'s `ios.infoPlist`, and it keeps the Android and iOS
/// set-up stories the same shape: declare the project URL, install, rebuild.
///
/// An app that needs more than these keys can install a configured core itself with
/// ``InthReactNativeBootstrap/install(_:)`` and set `com.inth.reactnative.AutoBootstrap`
/// to `false`.
public struct InthBridgeConfiguration: Sendable, Equatable {
    /// Where the snapshot envelope and consent records live.
    public enum StorageMode: String, Sendable {
        /// Keychain generic password items. The contract's requirement, and the default.
        case keychain = "keychain"
        /// Application Support. Development only: consent is readable without the
        /// Keychain's protections, and a device backup carries it.
        case file = "file"
        /// Nothing survives relaunch. Tests and preview builds.
        case memory = "memory"

        /// Read a storage name tolerantly, so a typo becomes the Keychain rather than
        /// a plaintext store.
        public static func parse(_ raw: String) -> StorageMode? {
            switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "keychain": return .keychain
            case "file", "disk": return .file
            case "memory", "in-memory": return .memory
            default: return nil
            }
        }
    }

    /// Build a configuration directly, for a host that wants to start the core from
    /// code rather than from `Info.plist`.
    ///
    /// Every parameter is defaulted so an app that only cares about the backend names
    /// the project URL and inherits the contract's defaults elsewhere.
    public init(
        autoBootstrap: Bool = true,
        backendURL: String? = nil,
        dryRun: Bool = false,
        allowUnclaimedSandbox: Bool = false,
        property: String? = nil,
        storageMode: StorageMode = .keychain,
        keychainService: String = InthBridgeConfiguration.defaultKeychainService,
        overrides: ConsentOverrides = .default(),
        consentCategories: [ConsentCategory]? = nil,
        vendors: [Int]? = nil,
        gpc: Bool? = nil,
        iab: IABConfiguration? = nil,
        gpp: GPPOptions? = nil,
        automaticIntegrations: Set<AutomaticIntegration> = []
    ) {
        self.autoBootstrap = autoBootstrap
        self.backendURL = backendURL
        self.dryRun = dryRun
        self.allowUnclaimedSandbox = allowUnclaimedSandbox
        self.property = property
        self.storageMode = storageMode
        self.keychainService = keychainService
        self.overrides = overrides
        self.consentCategories = consentCategories
        self.vendors = vendors
        self.gpc = gpc
        self.iab = iab
        self.gpp = gpp
        self.automaticIntegrations = automaticIntegrations
    }

    /// Whether the launch hook should start the core.
    public var autoBootstrap: Bool
    /// The Inth project URL, as written in `com.inth.backend.url`. It is checked when
    /// the core starts: a missing or refused value leaves the core uninstalled.
    public var backendURL: String?
    /// `com.inth.dryRun`. Development and CI only: consent records are dropped, not
    /// queued or sent. A release build refuses to start with it.
    public var dryRun: Bool
    /// `com.inth.allowUnclaimedSandbox`. Lets a release build start against an unclaimed
    /// temporary sandbox project (a preview build). Without it, a release build refuses
    /// one and the core is not started. Claim the project before you ship.
    public var allowUnclaimedSandbox: Bool
    /// The `property` each consent record names, from `com.inth.backend.property`.
    /// `nil` names the app's bundle identifier. Sent lowercase.
    public var property: String?
    public var storageMode: StorageMode
    public var keychainService: String
    public var overrides: ConsentOverrides
    /// Categories to offer. `nil` declares none, and the choice controls offer the
    /// categories the policy and the app's integrations call for.
    public var consentCategories: [ConsentCategory]?
    /// The IAB vendor ids the app declares, or `nil` when it declares no scope.
    ///
    /// `com.inth.vendors`, the iOS spelling of the `iab.vendors` array a web host passes to its
    /// provider and of the comma-separated `com.inth.VENDORS` Android meta-data. It goes into
    /// ``makeCoreConfiguration`` as ``CoreConfig/vendors``: the vendor list served to this device
    /// is pruned to these ids, and the declaration travels as `x-inth-vendors` and as the vendor
    /// list request's `vendorIds`. `nil` and an empty declaration both mean "no scope", which
    /// keeps every vendor the producer serves: a host that means no vendors has to say so with a
    /// scope that names none, not by leaving this key out.
    public var vendors: [Int]?
    /// The host app's Global Privacy Control signal, or `nil` when it has none.
    public var gpc: Bool?
    /// Registered CMP identity and publisher settings, or `nil` to leave IAB TCF off.
    ///
    /// Read from the `com.inth.iab.*` keys. The core writes `IABTCF_CmpSdkID` and
    /// `IABTCF_CmpSdkVersion` from it at startup. There is no default CMP ID: a
    /// declaration without one, or with any value out of range, leaves this `nil`
    /// and ``iabIssue(in:)`` explains why.
    public var iab: IABConfiguration?
    /// GPP options, or `nil` to write no GPP signal. Read from the `com.inth.gpp*` keys.
    public var gpp: GPPOptions?
    /// Vendor SDKs the core connects without app code, from `com.inth.integrations`.
    /// Empty by default. See ``AutomaticIntegration``.
    public var automaticIntegrations: Set<AutomaticIntegration>

    /// Keys read out of `Info.plist`. All optional.
    public enum InfoPlistKey {
        public static let autoBootstrap = "com.inth.reactnative.AutoBootstrap"
        /// The Inth project URL, such as `https://your-project.inth.app`.
        public static let backendURL = "com.inth.backend.url"
        /// `true` drops consent records. Development and CI only.
        public static let dryRun = "com.inth.dryRun"
        /// Lets a release build start against an unclaimed temporary sandbox project, for a
        /// preview build. The Expo plugin's `allowUnclaimedSandbox`.
        public static let allowUnclaimedSandbox = "com.inth.allowUnclaimedSandbox"
        public static let property = "com.inth.backend.property"
        public static let storageMode = "com.inth.storage"
        public static let keychainService = "com.inth.keychain.service"
        public static let country = "com.inth.country"
        public static let region = "com.inth.region"
        public static let language = "com.inth.language"
        public static let categories = "com.inth.categories"
        /// Comma-separated IAB vendor ids, the numeric twin of the ``categories`` array.
        ///
        /// A string rather than an array of numbers because that is the shape Android's
        /// `com.inth.VENDORS` meta-data has to take, and one spelling for the same declaration on
        /// both platforms is the reason either key is readable at all.
        public static let vendors = "com.inth.vendors"
        public static let forceGPC = "com.inth.forceGPC"
        /// IAB Europe CMP ID, 2 to 4095. Required when any `com.inth.iab.*` key is present.
        public static let iabCmpId = "com.inth.iab.cmpId"
        /// Your CMP version, 0 to 4095. Required with ``iabCmpId``.
        public static let iabCmpVersion = "com.inth.iab.cmpVersion"
        /// Two-letter publisher country code. Required with ``iabCmpId``.
        public static let iabPublisherCountryCode = "com.inth.iab.publisherCountryCode"
        /// Optional consent screen number, 0 to 63. The core's default is 1.
        public static let iabConsentScreen = "com.inth.iab.consentScreen"
        /// `true` turns on the IAB GPP string and the `IABGPP_*` keys.
        public static let gpp = "com.inth.gpp"
        /// `opt-out-option` or `service-provider`. Only for MSPA signatories.
        public static let gppMspaMode = "com.inth.gpp.mspaMode"
        /// Categories whose refusal reports a GPP opt-out, as an array. Absent means
        /// `["marketing"]`; an empty array, or the string `none`, means no category does.
        public static let gppOptOutCategories = "com.inth.gpp.optOutCategories"
        /// `false` leaves the TCF EU section out of the GPP string.
        public static let gppTCF = "com.inth.gpp.tcf"
        /// Vendor SDKs to connect without app code, as an array of ids such as
        /// `firebaseAnalytics` or `appsFlyer`. See ``AutomaticIntegration``.
        public static let integrations = "com.inth.integrations"
    }

    /// A key a host app may still have in `Info.plist` that this build does not model.
    ///
    /// `replacement` is why the pair exists: the useful answer to a retired key is not
    /// "ignored", it is "here is what to write instead". Dropping the key quietly would
    /// leave a host believing a mode was on that nothing turned on.
    public struct RetiredInfoPlistKey: Sendable, Equatable {
        public let key: String
        public let replacement: String

        public init(key: String, replacement: String) {
            self.key = key
            self.replacement = replacement
        }
    }

    /// The retired keys this build looks for, and the key a host should write instead.
    ///
    /// `com.inth.test` set the publisher test mode the first draft of
    /// `packages/native-protocol/CONTRACT.md` described as an override. It never was one: test mode is a
    /// client option that never reaches a save body, and ``ConsentOverrides`` has no
    /// property for it. ``RetiredEnvelope`` refuses a stored envelope that carries
    /// `overrides.test`; refusing the plist key here is the same rule on the way in.
    /// `com.inth.forceGPC` is offered because it is the key a host reaching for test mode
    /// usually wants, and it is the GPC signal, which is a different thing: it feeds
    /// the core's detection, never ``ConsentOverrides/gpc``.
    ///
    /// `com.inth.backend.mode` and `com.inth.backend.initUrl` went when mobile became
    /// Inth hosted only. `com.inth.policy.rules` and `com.inth.policy.resource` went when
    /// embedded policies were retired: the policy comes from the Inth backend. `com.inth.backend.domain` became `com.inth.backend.property`. `replacement` is a full sentence, because for these the answer
    /// is not always another key. The Expo config plugin writes none of these keys.
    public static let retiredInfoPlistKeys: [RetiredInfoPlistKey] = [
        RetiredInfoPlistKey(
            key: "com.inth.test",
            replacement: "Remove it. There is no test-mode override. Use com.inth.forceGPC "
                + "to report a Global Privacy Control signal."),
        RetiredInfoPlistKey(
            key: "com.inth.backend.mode",
            replacement: "Remove it. Hosted is the only mode, so keep com.inth.backend.url set to "
                + "your Inth project URL. Mobile works only with Inth, so there is no self-hosted "
                + "mode. For development and CI, set com.inth.dryRun to true instead of the "
                + "offline or none mode. A launch without network starts from the last policy "
                + "the device fetched. To install Inth yourself, set "
                + "com.inth.reactnative.AutoBootstrap to false."),
        RetiredInfoPlistKey(
            key: "com.inth.backend.initUrl",
            replacement: "Remove it. Policy is fetched from com.inth.backend.url."),
        RetiredInfoPlistKey(
            key: "com.inth.policy.rules",
            replacement: "Remove it. The in-code policy is retired: policies are resolved by "
                + "the Inth backend at com.inth.backend.url and never compiled on the device."),
        RetiredInfoPlistKey(
            key: "com.inth.policy.resource",
            replacement: "Remove it, and the policy file from the app bundle. The bundled policy "
                + "is retired: policies are resolved by the Inth backend at com.inth.backend.url. "
                + "A launch without network starts from the last policy the device fetched."),
        RetiredInfoPlistKey(
            key: "com.inth.backend.domain",
            replacement: "Rename it to com.inth.backend.property, the property each consent "
                + "record names."),
    ]

    /// The retired keys present in `infoPlist`, in declaration order.
    public static func retiredKeys(in infoPlist: [String: Any]) -> [RetiredInfoPlistKey] {
        retiredInfoPlistKeys.filter { infoPlist[$0.key] != nil }
    }

    /// The reason this build will not start a core from `infoPlist`, or `nil`.
    ///
    /// - Returns: An error naming every retired key found and what replaces it. The
    ///   launch hook logs it.
    public static func retirementIssue(in infoPlist: [String: Any]) -> InthBridgeError? {
        let retired = retiredKeys(in: infoPlist)
        guard !retired.isEmpty else { return nil }
        let named = retired
            .map { "\($0.key): \($0.replacement)" }
            .joined(separator: " ")
        return InthBridgeError(
            code: "INTH_CONFIGURATION_RETIRED",
            message: "Info.plist declares key(s) this build no longer reads. \(named) "
                + "The consent core was not started, so consent reads deny-all until the "
                + "key(s) are removed or the core is installed from code."
        )
    }

    /// The reason this configuration cannot start a core, or `nil`.
    ///
    /// Checked when the core starts: `dryRun` in a release build, then a missing
    /// project URL, then a URL that is not an Inth project URL. With `dryRun` in a
    /// debug build any `https` URL, or `http` on a loopback host, is accepted.
    public func configurationIssue() -> InthBridgeError? {
        let key = InfoPlistKey.backendURL
        if dryRun, !InthBuild.isDebug {
            return InthBridgeError(
                code: "INTH_CONFIGURATION_DRY_RUN",
                message: InthBuild.dryRunRefusal(remove: "\(InfoPlistKey.dryRun) in Info.plist, or dryRun in the Expo plugin options")
                    + " The consent core was not started, so consent reads deny-all."
            )
        }
        do {
            _ = try InthProjectURL.normalize(backendURL ?? "", relaxed: dryRun, option: key)
            return nil
        } catch {
            return InthBridgeError(
                code: "INTH_CONFIGURATION_BACKEND_URL",
                message: "\(error) The consent core was not started, so consent reads deny-all."
            )
        }
    }

    /// The default Keychain service, which matches the core's own default so a core
    /// installed by the app and one installed by the bridge read the same items.
    public static let defaultKeychainService = "com.inth.core"

    /// Read the configuration a host app declared.
    ///
    /// Bad values fall back to the safe option rather than failing the launch: an
    /// unparseable storage mode becomes the Keychain. The project URL is kept as
    /// written and checked when the core starts, see ``configurationIssue()``.
    ///
    /// - Parameter infoPlist: The bundle's `Info.plist`, `Bundle.main.infoDictionary`
    ///   by default.
    public static func from(infoPlist: [String: Any] = Bundle.main.infoDictionary ?? [:]) -> InthBridgeConfiguration {
        // An empty string is a value that parses to nothing, so it stays absent.
        let backendURL = (infoPlist[InfoPlistKey.backendURL] as? String)
            .flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }

        let deviceLanguage = Locale.preferredLanguages.first ?? InthPayload.defaultLanguage
        let language = (infoPlist[InfoPlistKey.language] as? String)
            .flatMap { $0.isEmpty ? nil : $0 } ?? deviceLanguage

        let categories = (infoPlist[InfoPlistKey.categories] as? [String])?
            .compactMap { ConsentCategory(rawValue: $0) }

        return InthBridgeConfiguration(
            autoBootstrap: (infoPlist[InfoPlistKey.autoBootstrap] as? Bool) ?? true,
            backendURL: backendURL,
            dryRun: (infoPlist[InfoPlistKey.dryRun] as? Bool) ?? false,
            allowUnclaimedSandbox: (infoPlist[InfoPlistKey.allowUnclaimedSandbox] as? Bool) ?? false,
            property: infoPlist[InfoPlistKey.property] as? String,
            storageMode: (infoPlist[InfoPlistKey.storageMode] as? String)
                .flatMap(StorageMode.parse(_:)) ?? .keychain,
            keychainService: (infoPlist[InfoPlistKey.keychainService] as? String)
                .flatMap { $0.isEmpty ? nil : $0 } ?? defaultKeychainService,
            overrides: ConsentOverrides(
                country: infoPlist[InfoPlistKey.country] as? String,
                region: infoPlist[InfoPlistKey.region] as? String,
                language: language,
                gpc: nil
            ),
            consentCategories: categories?.isEmpty == true ? nil : categories,
            vendors: declaredVendors(infoPlist[InfoPlistKey.vendors]),
            gpc: infoPlist[InfoPlistKey.forceGPC] as? Bool,
            iab: (try? declaredIAB(in: infoPlist).get()).flatMap { $0 }.map { declared in
                // The backend serves disclosures in `language`; the TC String and the screens
                // declare the same one. Codes TCF can't carry keep the default EN.
                var configuration = declared
                if let code = iabConsentLanguage(language) { configuration.consentLanguage = code }
                return configuration
            },
            gpp: declaredGPP(in: infoPlist),
            automaticIntegrations: declaredIntegrations(infoPlist[InfoPlistKey.integrations]).integrations
        )
    }

    /// Read `com.inth.integrations`: the automatic integrations it names, and the entries
    /// this build does not know.
    ///
    /// An absent key, or a value that is not an array, names none. An unknown id is
    /// dropped rather than failing the launch; the launch hook logs it once.
    public static func declaredIntegrations(
        _ raw: Any?
    ) -> (integrations: Set<AutomaticIntegration>, unknown: [String]) {
        guard let raw else { return ([], []) }
        guard let list = raw as? [Any] else { return ([], ["\(raw)"]) }
        var integrations = Set<AutomaticIntegration>()
        var unknown: [String] = []
        for entry in list {
            let name = (entry as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "\(entry)"
            if let id = AutomaticIntegration(rawValue: name) {
                integrations.insert(id)
            } else {
                unknown.append(name)
            }
        }
        return (integrations, unknown)
    }

    /// The warning for `com.inth.integrations` entries this build ignores, or `nil`.
    public static func integrationsIssue(in infoPlist: [String: Any]) -> InthBridgeError? {
        let unknown = declaredIntegrations(infoPlist[InfoPlistKey.integrations]).unknown
        guard !unknown.isEmpty else { return nil }
        let known = AutomaticIntegration.allCases.map(\.rawValue).joined(separator: ", ")
        return InthBridgeError(
            code: "INTH_CONFIGURATION_INTEGRATIONS_UNKNOWN",
            message: "Info.plist \(InfoPlistKey.integrations) names integration(s) this build does not know: "
                + unknown.joined(separator: ", ") + ". They were ignored. Known ids: \(known). "
                + "\(InfoPlistKey.integrations) must be an array of these ids."
        )
    }

    /// Read the GPP options a host declared: `nil` unless `com.inth.gpp` is `true`.
    ///
    /// An MSPA mode this build does not name reads as no mode, which reports the
    /// transaction as not covered rather than claiming a coverage nobody configured.
    public static func declaredGPP(in infoPlist: [String: Any]) -> GPPOptions? {
        guard infoPlist[InfoPlistKey.gpp] as? Bool == true else { return nil }
        return GPPOptions(
            mspaMode: (infoPlist[InfoPlistKey.gppMspaMode] as? String).flatMap(GPPMspaMode.init(rawValue:)),
            optOutCategories: declaredGPPOptOutCategories(infoPlist[InfoPlistKey.gppOptOutCategories]),
            tcf: infoPlist[InfoPlistKey.gppTCF] as? Bool ?? true
        )
    }

    /// `com.inth.gpp.optOutCategories`, keeping "not set" apart from "set to empty".
    ///
    /// An absent key keeps the default, `marketing`. A present key is the app's list: an
    /// empty array, a blank string or `none` is the empty list, meaning no category drives
    /// the sale, sharing and targeted advertising opt-outs, as `GPPOptions(optOutCategories: [])`
    /// and web's `optOutCategories: []` mean. A string is read as comma-separated ids, the
    /// shape Android's metadata takes. Names this build does not model are dropped.
    public static func declaredGPPOptOutCategories(_ raw: Any?) -> [ConsentCategory] {
        guard let raw else { return [.marketing] }
        let names: [String]
        switch raw {
        case let list as [String]:
            names = list
        case let text as String:
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed.lowercased() == "none" { return [] }
            names = trimmed.components(separatedBy: ",")
        default:
            return [.marketing]
        }
        var seen = Set<ConsentCategory>()
        return names
            .compactMap { ConsentCategory(rawValue: $0.trimmingCharacters(in: .whitespacesAndNewlines)) }
            .filter { seen.insert($0).inserted }
    }

    /// A language tag as a TCF consent language: its primary subtag in two uppercase letters, or
    /// `nil` when it has no two-letter form.
    static func iabConsentLanguage(_ tag: String) -> String? {
        let primary = tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init) ?? ""
        guard primary.count == 2, primary.unicodeScalars.allSatisfy({ ("a"..."z").contains($0) || ("A"..."Z").contains($0) }) else { return nil }
        return primary.uppercased()
    }

    /// Every `com.inth.iab.*` key this build reads.
    static let iabKeys = [
        InfoPlistKey.iabCmpId, InfoPlistKey.iabCmpVersion,
        InfoPlistKey.iabPublisherCountryCode, InfoPlistKey.iabConsentScreen,
    ]

    /// Read the IAB settings a host declared.
    ///
    /// No `com.inth.iab.*` key means IAB stays off. Once any of them is present, CMP ID,
    /// CMP version and publisher country code are all required and must be in range. A
    /// declaration that fails is refused whole, so the core never writes a CMP ID the
    /// publisher did not register.
    ///
    /// - Returns: The configuration, `nil` when nothing is declared, or the reason the
    ///   declaration was refused.
    public static func declaredIAB(in infoPlist: [String: Any]) -> Result<IABConfiguration?, InthBridgeError> {
        guard iabKeys.contains(where: { infoPlist[$0] != nil }) else { return .success(nil) }
        func refuse(_ reason: String) -> Result<IABConfiguration?, InthBridgeError> {
            .failure(InthBridgeError(
                code: "INTH_CONFIGURATION_IAB_INVALID",
                message: "Info.plist IAB settings were refused: \(reason) The consent core starts "
                    + "without IAB TCF, so no IABTCF_CmpSdkID is written and IAB saves fail until "
                    + "the com.inth.iab.* keys are fixed."
            ))
        }
        guard let cmpId = declaredInteger(infoPlist[InfoPlistKey.iabCmpId]) else {
            return refuse("\(InfoPlistKey.iabCmpId) must be your registered CMP ID, a whole number.")
        }
        guard let cmpVersion = declaredInteger(infoPlist[InfoPlistKey.iabCmpVersion]) else {
            return refuse("\(InfoPlistKey.iabCmpVersion) must be a whole number.")
        }
        guard let country = (infoPlist[InfoPlistKey.iabPublisherCountryCode] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines).uppercased(), !country.isEmpty else {
            return refuse("\(InfoPlistKey.iabPublisherCountryCode) must be a two-letter country code.")
        }
        var consentScreen = 1
        if let raw = infoPlist[InfoPlistKey.iabConsentScreen] {
            guard let screen = declaredInteger(raw) else {
                return refuse("\(InfoPlistKey.iabConsentScreen) must be a whole number.")
            }
            consentScreen = screen
        }
        let configuration = IABConfiguration(
            cmpId: cmpId, cmpVersion: cmpVersion,
            publisherCountryCode: country, consentScreen: consentScreen
        )
        if let issue = InthApple.iabIssue(configuration) { return refuse(issue) }
        return .success(configuration)
    }

    /// The reason the declared IAB settings were refused, or `nil`.
    public static func iabIssue(in infoPlist: [String: Any]) -> InthBridgeError? {
        if case let .failure(issue) = declaredIAB(in: infoPlist) { return issue }
        return nil
    }

    /// A whole number from a plist `integer` or a digit string. Booleans and fractions are refused.
    private static func declaredInteger(_ raw: Any?) -> Int? {
        switch raw {
        case let number as NSNumber:
            guard CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
            return Int(exactly: number.doubleValue)
        case let text as String:
            return Int(text.trimmingCharacters(in: .whitespacesAndNewlines))
        default:
            return nil
        }
    }

    /// Parse a declared vendor scope out of an `Info.plist` entry.
    ///
    /// The value is a comma-separated list of ids. Spaces around an id are decoration, and an entry
    /// that is not a positive whole number is dropped rather than trusted -- the same call
    /// ``from(infoPlist:)`` makes about a category name this build does not model, so a typo in an id
    /// cannot install a disclosure the framework never assigned. Duplicates go here rather than being
    /// carried: the request half sorts and dedupes anyway, and a device that stored one id twice would
    /// report a wider partner list than the app has.
    ///
    /// An id the served vendor list does not carry stays in the declaration and costs nothing, because
    /// pruning a served document never adds an entry to satisfy a scope. Reading ids rather than
    /// resolving them is the point: nothing this key declares has to be verifiable at launch.
    ///
    /// A number written as a plist `number` is accepted as one id, since that is the shape a
    /// hand-declared plist is most likely to hold for a single partner.
    ///
    /// - Parameter raw: the raw `Info.plist` entry, typically `infoPlist[key]`.
    /// - Returns: the declared ids in declaration order and without repeats, or `nil` when nothing
    ///   usable is declared, which tells the core to keep every vendor it is served.
    public static func declaredVendors(_ raw: Any?) -> [Int]? {
        let entries: [String]
        switch raw {
        case let text as String:
            entries = text.components(separatedBy: ",")
        case let number as NSNumber:
            entries = [number.stringValue]
        case let numbers as [NSNumber]:
            entries = numbers.map(\.stringValue)
        case let strings as [String]:
            entries = strings.flatMap { $0.components(separatedBy: ",") }
        default:
            return nil
        }
        let ids = entries
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .compactMap { Int($0) }
            .filter { $0 > 0 }
        let deduped = dedupe(ids)
        return deduped.isEmpty ? nil : deduped
    }

    /// The ids in order of first appearance, without repeats.
    private static func dedupe(_ ids: [Int]) -> [Int] {
        var seen = Set<Int>()
        return ids.filter { seen.insert($0).inserted }
    }

    /// Build the core configuration this maps to.
    ///
    /// Every core this installs carries the `IABTCF_*` bus over standard
    /// `NSUserDefaults`, with no `Info.plist` key and no host step to switch it on.
    /// The readers it exists for are ad SDKs linked into the host binary, which read
    /// the bus whether or not the app asked for one, and an empty table reads to them
    /// as "no CMP on this device" -- the claim this exists to make false. Leaving the
    /// bus off stays the host's own option, by installing a configured core directly
    /// (see ``InthReactNativeBootstrap/install(_:)``); the record is unaffected either
    /// way, because the Keychain stays authoritative and nothing here reads the mirror
    /// back.
    ///
    /// - Returns: The config, or `nil` when storage or backend configuration is refused,
    ///   such as a Keychain on a platform without one, or when ``configurationIssue()``
    ///   names a problem. Starting with an unencrypted store because the intended one
    ///   is unavailable is not a fallback this makes quietly.
    public func makeCoreConfiguration(fileStoreDirectory: URL? = nil) -> CoreConfig? {
        guard let apple = appleConfiguration(fileStoreDirectory: fileStoreDirectory) else { return nil }
        return try? apple.makeCoreConfiguration()
    }

    /// The store for this configuration, or `nil` when the requested one is
    /// unavailable.
    public func makeStore(fileStoreDirectory: URL? = nil) -> (any ConsentStore)? {
        try? appleStorage(fileStoreDirectory: fileStoreDirectory).makeStore()
    }

    private func appleStorage(fileStoreDirectory: URL?) -> InthAppleConfiguration.Storage {
        switch storageMode {
        case .memory: return .memory
        case .file: return .file(directory: fileStoreDirectory)
        case .keychain: return .keychain(service: keychainService)
        }
    }

    /// The Apple configuration this maps to, or `nil` with no project URL declared.
    fileprivate func appleConfiguration(fileStoreDirectory: URL?) -> InthAppleConfiguration? {
        guard let backendURL else { return nil }
        var configuration = InthAppleConfiguration(
            backendURL: backendURL, dryRun: dryRun,
            storage: appleStorage(fileStoreDirectory: fileStoreDirectory),
            property: property, consentCategories: consentCategories,
            vendors: vendors, overrides: overrides, gpc: gpc,
            iab: iab,
            gpp: gpp
        )
        // A core this bridge configures serves a React Native app, so requests say `rn`,
        // as the Android binding does.
        configuration.platform = "rn"
        configuration.allowUnclaimedSandbox = allowUnclaimedSandbox
        configuration.automaticIntegrations = automaticIntegrations
        configuration.onIdentityTokenExpired = {
            await InthIdentityTokenRefreshBridge.shared.requestToken()
        }
        return configuration
    }
}

/// Starts the consent core ahead of React Native, once.
///
/// Hydration is the reason this exists as its own step: ``ConsentCore/bootstrap(_:)``
/// reads the stored envelope synchronously before it puts anything on a worker, so a
/// hook that runs before the runtime initializes means the first JavaScript frame
/// already resolves `getBootstrap()` and `getSnapshot()` against real stored consent
/// instead of an empty deny-all.
///
/// An app that owns its own set-up sets `com.inth.reactnative.AutoBootstrap` to
/// `false`. The bridge then keeps answering reads deny-all until that app calls
/// ``start(configuration:)`` or ``install(_:)``, and works against whatever core is
/// installed afterwards.
public enum InthReactNativeBootstrap {
    /// Stop native lifecycle subscriptions, leaving consent state installed.
    public static func shutdown() { InthApple.shutdown() }

    /// Replay queued decisions before policy refresh on native lifecycle recovery.
    @Sendable static func replayThenRefresh() { Inth.current?.replayThenRefresh() }


    /// Start the core from the values in `Info.plist`.
    ///
    /// - Returns: `true` when a core is installed after the call.
    @discardableResult
    public static func start(
        infoPlist: [String: Any] = Bundle.main.infoDictionary ?? [:],
        fileStoreDirectory: URL? = nil
    ) -> Bool {
        start(infoPlist: infoPlist, fileStoreDirectory: fileStoreDirectory, transport: { try $0.makeSessionTransport() })
    }

    /// ``start(infoPlist:fileStoreDirectory:)`` with the transport replaced. Internal API for tests.
    @_spi(InthInternal) @discardableResult
    public static func start(
        infoPlist: [String: Any],
        fileStoreDirectory: URL?,
        transport: (InthAppleConfiguration) throws -> (any SessionTransport)?
    ) -> Bool {
        let configuration = InthBridgeConfiguration.from(infoPlist: infoPlist)
        guard configuration.autoBootstrap else { return Inth.current != nil }

        // A core the app installed itself outranks `Info.plist`, so the retired-key
        // check belongs to the only path that would build a core from that plist.
        // Refusing rather than starting with the recognised keys is the same call the
        // store makes about a retired stored envelope: a configuration this build
        // cannot read completely is not a configuration to start from, and deny-all
        // with one clear console line beats a consent state whose cause nobody can say.
        if Inth.current == nil, let issue = InthBridgeConfiguration.retirementIssue(in: infoPlist) {
            NSLog("%@", "Inth: \(issue.message)")
            return false
        }

        // Refuse IAB, not the whole core: category consent still works, and no CMP ID
        // reaches the IABTCF_* keys that the publisher did not declare correctly.
        if Inth.current == nil, let issue = InthBridgeConfiguration.iabIssue(in: infoPlist) {
            NSLog("%@", "Inth: \(issue.message)")
        }

        // Unknown integration ids are ignored, not fatal: the known ones still connect.
        if Inth.current == nil, let issue = InthBridgeConfiguration.integrationsIssue(in: infoPlist) {
            NSLog("%@", "Inth: \(issue.message)")
        }

        return start(configuration: configuration, fileStoreDirectory: fileStoreDirectory, transport: transport)
    }

    /// Start the core with an explicit configuration.
    ///
    /// A missing or refused project URL, or `dryRun` in a release build, is logged
    /// and leaves the core uninstalled, so consent reads deny-all.
    ///
    /// - Returns: `true` when a core is installed after the call.
    @discardableResult
    public static func start(
        configuration: InthBridgeConfiguration,
        fileStoreDirectory: URL? = nil
    ) -> Bool {
        start(configuration: configuration, fileStoreDirectory: fileStoreDirectory, transport: { try $0.makeSessionTransport() })
    }

    /// ``start(configuration:fileStoreDirectory:)`` with the transport replaced. Internal
    /// API for tests, which return `nil` to start a core that opens no socket. Every
    /// configuration check still runs.
    @_spi(InthInternal) @discardableResult
    public static func start(
        configuration: InthBridgeConfiguration,
        fileStoreDirectory: URL?,
        transport: (InthAppleConfiguration) throws -> (any SessionTransport)?
    ) -> Bool {
        // The opt-out is honoured here as well as in the `Info.plist` entry point, so
        // `autoBootstrap == false` means "the app starts it" whichever door is used.
        guard configuration.autoBootstrap else { return observeInstalledCore() }
        if Inth.current == nil {
            if let issue = configuration.configurationIssue() {
                NSLog("%@", "Inth: \(issue.message)")
                return false
            }
            guard let apple = configuration.appleConfiguration(fileStoreDirectory: fileStoreDirectory) else {
                return false
            }
            do {
                let core = try InthApple.install(apple.makeCoreConfiguration(sessionTransport: try transport(apple)))
                InthApple.installAutomaticIntegrations(apple.automaticIntegrations, core: core)
            } catch {
                NSLog("%@", "Inth: Apple installation failed: \(error)")
                return false
            }
        }
        return observeInstalledCore()
    }

    /// Adopt a core the app already built and started.
    ///
    /// This is for a host that installs Inth itself, with
    /// `InthApple.install(InthAppleConfiguration(backendURL:))`, and sets
    /// `com.inth.reactnative.AutoBootstrap` to `false`. Call it before the first
    /// JavaScript frame; the bridge attaches to this core and never builds its own.
    ///
    /// - Returns: `true` when `core` is the instance the bridge will use.
    @discardableResult
    public static func install(_ core: ConsentCore) -> Bool {
        InthApple.attach(core)
    }

    /// Whether a core is installed and started.
    public static var isRunning: Bool {
        guard let core = Inth.current else { return false }
        return core.isBootstrapped
    }

    /// Arm the lifecycle legs against the installed core and report whether it is running.
    ///
    /// Every exit from a start that found or made a core goes through here, so the legs
    /// follow the core rather than one particular way of starting it. That includes the
    /// host that set `AutoBootstrap` to `false`, bootstrapped a core itself before React
    /// Native, and reaches this enum only through the module's `ensureCore()`: it gets the
    /// foreground leg like everyone else, because launch and foreground are the two legs
    /// the contract says are never optional.
    private static func observeInstalledCore() -> Bool {
        guard let core = Inth.current else { return false }
        _ = InthApple.attach(core)
        return core.isBootstrapped
    }
}
