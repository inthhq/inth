#if canImport(InthCore)
import InthCore
#endif
import Foundation
#if canImport(ObjectiveC)
import ObjectiveC
#endif
#if canImport(UIKit) && !os(watchOS)
import UIKit
#endif

/// A vendor SDK that Inth connects to native consent without app code.
///
/// Add ids to ``InthAppleConfiguration/automaticIntegrations``, or list them in the
/// `com.inth.integrations` Info.plist array in a React Native app. At install, Inth looks
/// for the vendor's SDK in the app at runtime. Inth does not link any vendor SDK, so an
/// app that has not added the SDK gets one warning in the console and nothing else.
///
/// Each id drives the helper of the same vendor with the mapping, order and start and
/// stop rules that helper documents:
///
/// - `firebaseAnalytics`: ``FirebaseAnalyticsIntegration``.
/// - `appsFlyer`: ``AppsFlyerIntegration``, AppsFlyer iOS SDK 6.
/// - `adjust`: ``AdjustIntegration``, Adjust iOS SDK 5.
/// - `branch`: ``BranchIntegration``, Branch iOS SDK 3.
/// - `singular`: ``SingularIntegration``. It needs `com.inth.singular.apiKey` and
///   `com.inth.singular.secret` in Info.plist, because Inth starts Singular.
/// - `posthog`: ``PostHogIntegration``, PostHog iOS SDK (`PostHogSDK.shared`).
///
/// Inth supplies the EEA flag that AppsFlyer, Adjust and Branch take. See
/// ``GoogleDMARegion``.
public enum AutomaticIntegration: String, CaseIterable, Sendable {
    case firebaseAnalytics
    case appsFlyer
    case adjust
    case branch
    case singular
    case posthog
}

/// Whether Google's EU user consent policy covers a user, for the EEA flag that
/// AppsFlyer, Adjust and Branch send with Google's DMA consent signals.
///
/// The automatic integrations use this rule. App code that uses a helper with its own
/// closures can call it too.
public enum GoogleDMARegion {
    /// The 27 EU member states, plus Iceland, Liechtenstein and Norway. The UK and
    /// Switzerland are not in the EEA.
    public static let countries: Set<String> = [
        "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
        "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
        "IS", "LI", "NO",
    ]

    /// The EEA rule.
    ///
    /// - Parameters:
    ///   - gdprApplies: Whether the IAB TCF policy applies, as Inth writes it to
    ///     `IABTCF_gdprApplies`.
    ///   - countryCode: The country the hosted policy was resolved for, such as `DE` or
    ///     `US-CA`. `nil` when it is not known.
    /// - Returns: `true` when TCF applies. Otherwise `true` for an EEA country, `false`
    ///   for any other country, and `true` when the country is not known.
    public static func isEEA(gdprApplies: Bool, countryCode: String?) -> Bool {
        if gdprApplies { return true }
        let code = countryCode?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() ?? ""
        let country = code.split(separator: "-", maxSplits: 1).first.map(String.init) ?? ""
        let known = country.count == 2
            && country.unicodeScalars.allSatisfy { ("A"..."Z").contains($0) }
            && country != "XX" && country != "ZZ"
        guard known else { return true }
        return countries.contains(country)
    }

    /// The EEA rule for the core's current state.
    ///
    /// TCF applies when the current policy is an IAB TCF policy, or when
    /// `IABTCF_gdprApplies` in `defaults` is `1`. The country is the one the backend
    /// resolved the policy for, else the app's country override.
    public static func isEEA(core: ConsentCore, defaults: UserDefaults = .standard) -> Bool {
        let snapshot = core.snapshot()
        let stored = (defaults.object(forKey: "IABTCF_gdprApplies") as? NSNumber)?.intValue == 1
        return isEEA(
            gdprApplies: snapshot.iab != nil || stored,
            countryCode: snapshot.location?.countryCode ?? snapshot.overrides.country
        )
    }
}

extension InthApple {
    /// Connects the listed vendor SDKs to `core`. Each id is connected at most once per
    /// process; later calls skip it. Internal API: ``install(_:)`` and the React Native
    /// bridge call it after the core is installed.
    @_spi(InthInternal) public static func installAutomaticIntegrations(
        _ integrations: Set<AutomaticIntegration>,
        core: ConsentCore
    ) {
        guard !integrations.isEmpty else { return }
        #if canImport(ObjectiveC)
        AutomaticIntegrations.shared.install(integrations, core: core)
        #else
        NSLog("%@", "Inth: automatic integrations need the Objective-C runtime. Nothing was connected.")
        #endif
    }
}

#if canImport(ObjectiveC)

/// What one automatic integration did at install.
enum AutomaticIntegrationOutcome: Equatable {
    /// The helper is connected and applied the current consent.
    case connected
    /// The SDK is present. The helper connects when the SDK is ready: Firebase once it
    /// is configured, Singular once the app has finished launching.
    case waiting
    /// The vendor SDK is not in the app. One warning was logged.
    case sdkMissing
    /// The SDK is present, but it is a version Inth does not drive, or required settings
    /// are missing. One warning was logged.
    case unsupported
    /// This id was already handled in this process.
    case alreadyInstalled
}

/// Everything automatic integrations read from the process, so tests can replace it.
struct AutomaticIntegrationEnvironment {
    /// Looks up an Objective-C class by name. Tests return fakes.
    var lookupClass: (String) -> AnyClass?
    /// The app's Info.plist.
    var infoPlist: () -> [String: Any]
    /// Where `IABTCF_gdprApplies` is read.
    var defaults: UserDefaults
    /// Receives one warning per integration that cannot connect.
    var warn: (String) -> Void
    /// Runs `body` once the app has finished launching, at once if it has.
    var whenAppLaunched: (@escaping () -> Void) -> Void
    /// Where Firebase posts that it is configured.
    var notificationCenter: NotificationCenter
    /// Runs work after a vendor notification returns.
    var schedule: (@escaping () -> Void) -> Void

    static var live: AutomaticIntegrationEnvironment {
        AutomaticIntegrationEnvironment(
            lookupClass: { NSClassFromString($0) },
            infoPlist: { Bundle.main.infoDictionary ?? [:] },
            defaults: .standard,
            warn: { NSLog("%@", "Inth: \($0)") },
            whenAppLaunched: AppLaunch.whenLaunched,
            notificationCenter: .default,
            schedule: { DispatchQueue.main.async(execute: $0) }
        )
    }
}

/// Runs work once UIKit has finished launching the app.
enum AppLaunch {
    static func whenLaunched(_ body: @escaping () -> Void) {
        #if canImport(UIKit) && !os(watchOS)
        // `sharedApplication` is nil before UIApplicationMain creates the app, which is
        // when the React Native bridge installs the core. Calling it through the runtime
        // keeps this legal in app extensions, where the property is unavailable.
        guard ObjC.singleton(UIApplication.self, "sharedApplication") == nil else { return body() }
        let box = ObserverBox()
        box.token = NotificationCenter.default.addObserver(
            forName: UIApplication.didFinishLaunchingNotification, object: nil, queue: .main
        ) { _ in
            box.remove(from: .default)
            body()
        }
        #else
        body()
        #endif
    }
}

/// Holds a block observer token so the block can remove itself.
final class ObserverBox: @unchecked Sendable {
    private let lock = NSLock()
    var token: NSObjectProtocol? {
        get { lock.lock(); defer { lock.unlock() }; return stored }
        set { lock.lock(); stored = newValue; lock.unlock() }
    }
    private var stored: NSObjectProtocol?

    func remove(from center: NotificationCenter) {
        lock.lock()
        let token = stored
        stored = nil
        lock.unlock()
        if let token { center.removeObserver(token) }
    }
}

/// Connects vendor SDKs found at runtime to the helpers, and keeps them for the
/// process lifetime.
final class AutomaticIntegrations: @unchecked Sendable {
    static let shared = AutomaticIntegrations(environment: .live)

    let environment: AutomaticIntegrationEnvironment
    private let lock = NSLock()
    private var handled: Set<AutomaticIntegration> = []
    private var retained: [AnyObject] = []
    private var region: RegionWatch?

    init(environment: AutomaticIntegrationEnvironment) {
        self.environment = environment
    }

    /// The helpers and subscriptions this object keeps alive.
    var retainedObjects: [AnyObject] { lock.lock(); defer { lock.unlock() }; return retained }

    @discardableResult
    func install(
        _ integrations: Set<AutomaticIntegration>,
        core: ConsentCore
    ) -> [AutomaticIntegration: AutomaticIntegrationOutcome] {
        var outcomes: [AutomaticIntegration: AutomaticIntegrationOutcome] = [:]
        for id in AutomaticIntegration.allCases where integrations.contains(id) {
            lock.lock()
            let fresh = handled.insert(id).inserted
            lock.unlock()
            guard fresh else {
                outcomes[id] = .alreadyInstalled
                continue
            }
            switch id {
            case .firebaseAnalytics: outcomes[id] = installFirebase(core)
            case .appsFlyer: outcomes[id] = installAppsFlyer(core)
            case .adjust: outcomes[id] = installAdjust(core)
            case .branch: outcomes[id] = installBranch(core)
            case .singular: outcomes[id] = installSingular(core)
            case .posthog: outcomes[id] = installPostHog(core)
            }
        }
        return outcomes
    }

    private func keep(_ object: AnyObject) {
        lock.lock()
        retained.append(object)
        lock.unlock()
    }

    /// Reapplies the helpers that send the EEA flag when the flag changes, such as when
    /// the backend resolves the country after launch.
    private func watchRegion(_ core: ConsentCore, sync: @escaping () -> Void) {
        lock.lock()
        let watch: RegionWatch
        if let region {
            watch = region
        } else {
            watch = RegionWatch(core: core, defaults: environment.defaults)
            region = watch
        }
        lock.unlock()
        watch.add(sync)
    }

    private func eea(_ core: ConsentCore) -> () -> Bool {
        let defaults = environment.defaults
        return { [weak core] in
            guard let core else { return true }
            return GoogleDMARegion.isEEA(core: core, defaults: defaults)
        }
    }

    private func missing(_ id: AutomaticIntegration, sdk: String, classes: String) -> AutomaticIntegrationOutcome {
        environment.warn(
            "automatic integration \(id.rawValue) is on, but the \(sdk) (\(classes)) is not in this app. "
                + "Nothing was connected. Add the SDK, or remove \(id.rawValue) from the automatic integrations."
        )
        return .sdkMissing
    }

    private func unsupported(_ id: AutomaticIntegration, _ reason: String) -> AutomaticIntegrationOutcome {
        environment.warn("automatic integration \(id.rawValue) was not connected: \(reason)")
        return .unsupported
    }

    // MARK: Firebase Analytics

    private func installFirebase(_ core: ConsentCore) -> AutomaticIntegrationOutcome {
        let id = AutomaticIntegration.firebaseAnalytics
        guard let analytics = environment.lookupClass("FIRAnalytics") else {
            return missing(id, sdk: "Firebase Analytics SDK", classes: "FIRAnalytics")
        }
        guard let setConsent = ObjC.classMethod(analytics, "setConsent:", ObjC.SendObject.self),
              let setEnabled = ObjC.classMethod(analytics, "setAnalyticsCollectionEnabled:", ObjC.SendBool.self)
        else {
            return unsupported(id, "this Firebase Analytics SDK has no +[FIRAnalytics setConsent:] or +[FIRAnalytics setAnalyticsCollectionEnabled:]. Update Firebase.")
        }
        let target = ObjC.Ref(analytics)
        let connect = { [weak self, weak core] in
            guard let self, let core else { return }
            self.keep(FirebaseAnalyticsIntegration(
                core: core,
                setConsent: { consent in
                    setConsent.call(target.object, setConsent.selector, FirebaseConsentValues.dictionary(consent))
                },
                setCollectionEnabled: { setEnabled.call(target.object, setEnabled.selector, ObjCBool($0)) }
            ))
        }
        // Call Firebase only after `FirebaseApp.configure()`. The React Native bridge
        // installs Inth before the app delegate runs; until Firebase is configured, the
        // GOOGLE_ANALYTICS_DEFAULT_ALLOW_* Info.plist keys hold the default.
        if firebaseConfigured() {
            connect()
            return .connected
        }
        let box = ObserverBox()
        let center = environment.notificationCenter
        let schedule = environment.schedule
        box.token = center.addObserver(
            forName: Notification.Name("FIRAppReadyToConfigureSDKNotification"), object: nil, queue: nil
        ) { [weak self] _ in
            // Leave Firebase's configure call before calling into Firebase.
            schedule {
                guard let self, self.firebaseConfigured(), box.token != nil else { return }
                box.remove(from: center)
                connect()
            }
        }
        keep(box)
        return .waiting
    }

    /// Whether the default Firebase app is configured. `true` when this Firebase has no
    /// way to say, so the integration is not left waiting forever.
    private func firebaseConfigured() -> Bool {
        guard let app = environment.lookupClass("FIRApp"),
              let configured = ObjC.classMethod(app, "isDefaultAppConfigured", ObjC.ReturnBool.self)
        else { return true }
        return configured.call(app as AnyObject, configured.selector).boolValue
    }

    // MARK: AppsFlyer

    private func installAppsFlyer(_ core: ConsentCore) -> AutomaticIntegrationOutcome {
        let id = AutomaticIntegration.appsFlyer
        guard let libClass = environment.lookupClass("AppsFlyerLib"),
              let consentClass = environment.lookupClass("AppsFlyerConsent")
        else {
            return missing(id, sdk: "AppsFlyer iOS SDK", classes: "AppsFlyerLib, AppsFlyerConsent")
        }
        guard let lib = ObjC.singleton(libClass, "shared") else {
            return unsupported(id, "+[AppsFlyerLib shared] returned no instance.")
        }
        if ObjC.responds(lib, "registerSessionReadyListener:") {
            return unsupported(
                id,
                "AppsFlyer iOS SDK 7 is not supported. "
                    + "The manual helper does not wait for the session-ready listener before calling start. "
                    + "Use AppsFlyer iOS SDK 6.16 to 6.x."
            )
        }
        guard let setStopped = ObjC.instanceMethod(lib, "setIsStopped:", ObjC.SendBool.self),
              let start = ObjC.instanceMethod(lib, "start", ObjC.Send.self),
              let setConsentData = ObjC.instanceMethod(lib, "setConsentData:", ObjC.SendObject.self),
              let makeConsent = ObjC.Initializer<ObjC.Init4>(
                consentClass,
                "initWithIsUserSubjectToGDPR:hasConsentForDataUsage:hasConsentForAdsPersonalization:hasConsentForAdStorage:"
              )
        else {
            return unsupported(id, "this AppsFlyer iOS SDK has no consent API Inth drives. Use AppsFlyer iOS SDK 6.16 or later 6.x.")
        }
        let target = ObjC.Ref(lib)
        let eea = eea(core)
        let integration = AppsFlyerIntegration(
            core: core,
            setConsentData: { ads in
                let consent = makeConsent.make {
                    $0($1, $2, NSNumber(value: eea()), NSNumber(value: ads.adUserData),
                       NSNumber(value: ads.adPersonalization), NSNumber(value: ads.adStorage))
                }
                guard let consent else { return }
                setConsentData.call(target.object, setConsentData.selector, consent)
            },
            setStopped: { setStopped.call(target.object, setStopped.selector, ObjCBool($0)) },
            start: { start.call(target.object, start.selector) }
        )
        keep(integration)
        watchRegion(core) { [weak integration] in integration?.sync() }
        return .connected
    }

    // MARK: Adjust

    private func installAdjust(_ core: ConsentCore) -> AutomaticIntegrationOutcome {
        let id = AutomaticIntegration.adjust
        guard let adjust = environment.lookupClass("Adjust"),
              let sharingClass = environment.lookupClass("ADJThirdPartySharing")
        else {
            return missing(id, sdk: "Adjust iOS SDK", classes: "Adjust, ADJThirdPartySharing")
        }
        guard let enable = ObjC.classMethod(adjust, "enable", ObjC.Send.self),
              let disable = ObjC.classMethod(adjust, "disable", ObjC.Send.self),
              let track = ObjC.classMethod(adjust, "trackThirdPartySharing:", ObjC.SendObject.self),
              let makeSharing = ObjC.Initializer<ObjC.Init1>(sharingClass, "initWithIsEnabled:"),
              ObjC.instancesRespond(sharingClass, "addGranularOption:key:value:")
        else {
            return unsupported(id, "Inth drives Adjust iOS SDK 5 (+[Adjust enable], -[ADJThirdPartySharing initWithIsEnabled:]). Update Adjust to v5.")
        }
        let target = ObjC.Ref(adjust as AnyObject)
        let eea = eea(core)
        let integration = AdjustIntegration(
            core: core,
            enable: { enable.call(target.object, enable.selector) },
            disable: { disable.call(target.object, disable.selector) },
            trackThirdPartySharing: { ads in
                guard let sharing = makeSharing.make({ $0($1, $2, NSNumber(value: ads.adUserData)) }),
                      let add = ObjC.instanceMethod(sharing, "addGranularOption:key:value:", ObjC.SendObject3.self)
                else { return }
                for (key, value) in [
                    ("eea", eea()), ("ad_personalization", ads.adPersonalization), ("ad_user_data", ads.adUserData),
                ] {
                    add.call(sharing, add.selector, "google_dma" as NSString, key as NSString, (value ? "1" : "0") as NSString)
                }
                track.call(target.object, track.selector, sharing)
            }
        )
        keep(integration)
        watchRegion(core) { [weak integration] in integration?.sync() }
        return .connected
    }

    // MARK: Branch

    private func installBranch(_ core: ConsentCore) -> AutomaticIntegrationOutcome {
        let id = AutomaticIntegration.branch
        guard let branchClass = environment.lookupClass("Branch") else {
            return missing(id, sdk: "Branch iOS SDK", classes: "Branch")
        }
        guard let setDMA = ObjC.classMethod(
            branchClass, "setDMAParamsForEEA:AdPersonalizationConsent:AdUserDataUsageConsent:", ObjC.SendBool3.self
        ), ObjC.instancesRespond(branchClass, "setConsumerProtectionAttributionLevel:")
        else {
            return unsupported(id, "this Branch iOS SDK has no setConsumerProtectionAttributionLevel: or setDMAParamsForEEA:. Use Branch iOS SDK 3.x.")
        }
        guard let branch = ObjC.singleton(branchClass, "getInstance"),
              let setLevel = ObjC.instanceMethod(branch, "setConsumerProtectionAttributionLevel:", ObjC.SendObject.self)
        else {
            return unsupported(id, "+[Branch getInstance] returned no instance. Check branch_key in Info.plist.")
        }
        let classTarget = ObjC.Ref(branchClass as AnyObject)
        let instance = ObjC.Ref(branch)
        let eea = eea(core)
        let integration = BranchIntegration(
            core: core,
            setConsumerProtectionAttributionLevel: { level in
                setLevel.call(instance.object, setLevel.selector, level.rawValue as NSString)
            },
            setDMAParamsForEEA: { ads in
                setDMA.call(classTarget.object, setDMA.selector,
                            ObjCBool(eea()), ObjCBool(ads.adPersonalization), ObjCBool(ads.adUserData))
            }
        )
        keep(integration)
        watchRegion(core) { [weak integration] in integration?.sync() }
        return .connected
    }

    // MARK: Singular

    /// Info.plist keys for the Singular SDK key and secret Inth starts Singular with.
    enum SingularKey {
        static let apiKey = "com.inth.singular.apiKey"
        static let secret = "com.inth.singular.secret"
    }

    private func installSingular(_ core: ConsentCore) -> AutomaticIntegrationOutcome {
        let id = AutomaticIntegration.singular
        guard let singular = environment.lookupClass("Singular"),
              let configClass = environment.lookupClass("SingularConfig")
        else {
            return missing(id, sdk: "Singular iOS SDK", classes: "Singular, SingularConfig")
        }
        guard let start = ObjC.classMethod(singular, "start:", ObjC.ObjectReturnBool.self),
              let limit = ObjC.classMethod(singular, "limitDataSharing:", ObjC.SendBool.self),
              let stop = ObjC.classMethod(singular, "stopAllTracking", ObjC.Send.self),
              let resume = ObjC.classMethod(singular, "resumeAllTracking", ObjC.Send.self),
              let optIn = ObjC.classMethod(singular, "trackingOptIn", ObjC.Send.self),
              let makeConfig = ObjC.Initializer<ObjC.Init2>(configClass, "initWithApiKey:andSecret:")
        else {
            return unsupported(id, "this Singular iOS SDK lacks +[Singular start:] returning BOOL, or one of limitDataSharing:, stopAllTracking, resumeAllTracking and trackingOptIn.")
        }
        let plist = environment.infoPlist()
        func value(_ key: String) -> String? {
            (plist[key] as? String).flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        }
        guard let apiKey = value(SingularKey.apiKey), let secret = value(SingularKey.secret) else {
            return unsupported(
                id,
                "Inth starts Singular, so it needs your Singular SDK key and secret in Info.plist as "
                    + "\(SingularKey.apiKey) and \(SingularKey.secret)."
            )
        }
        let target = ObjC.Ref(singular as AnyObject)
        let connect = { [weak self, weak core] in
            guard let self, let core else { return }
            guard let config = makeConfig.make({ $0($1, $2, apiKey as NSString, secret as NSString) }) else {
                self.environment.warn("automatic integration singular was not connected: SingularConfig could not be created.")
                return
            }
            let configRef = ObjC.Ref(config)
            self.keep(SingularIntegration(
                core: core,
                start: { limited in
                    limit.call(target.object, limit.selector, ObjCBool(limited))
                    return start.call(target.object, start.selector, configRef.object).boolValue
                },
                limitDataSharing: { limit.call(target.object, limit.selector, ObjCBool($0)) },
                stopAllTracking: { stop.call(target.object, stop.selector) },
                resumeAllTracking: { resume.call(target.object, resume.selector) },
                trackingOptIn: { optIn.call(target.object, optIn.selector) }
            ))
        }
        // Singular starts a session at once, so wait until the app exists. Until a grant
        // the helper makes no Singular call, so waiting changes nothing before it.
        var ran = false
        environment.whenAppLaunched {
            ran = true
            connect()
        }
        return ran ? .connected : .waiting
    }

    // MARK: PostHog

    private func installPostHog(_ core: ConsentCore) -> AutomaticIntegrationOutcome {
        let id = AutomaticIntegration.posthog
        guard let sdkClass = environment.lookupClass("PostHogSDK")
            ?? environment.lookupClass("PostHog.PostHogSDK")
        else {
            return missing(id, sdk: "PostHog iOS SDK", classes: "PostHogSDK")
        }
        guard let sdk = ObjC.singleton(sdkClass, "shared") else {
            return unsupported(id, "+[PostHogSDK shared] returned no instance.")
        }
        guard let optIn = ObjC.instanceMethod(sdk, "optIn", ObjC.Send.self),
              let optOut = ObjC.instanceMethod(sdk, "optOut", ObjC.Send.self)
        else {
            return unsupported(id, "this PostHog iOS SDK has no -[PostHogSDK optIn] or -[PostHogSDK optOut]. Update PostHog.")
        }
        let target = ObjC.Ref(sdk)
        keep(PostHogIntegration(
            core: core,
            optIn: { optIn.call(target.object, optIn.selector) },
            optOut: { optOut.call(target.object, optOut.selector) }
        ))
        return .connected
    }
}

/// Firebase's `FIRConsentType` and `FIRConsentStatus` string values.
///
/// Read from `FirebaseAnalytics.framework` 13.2.0: the constants are these strings, and
/// they are Google's Consent Mode type names.
enum FirebaseConsentValues {
    static let granted = "granted"
    static let denied = "denied"

    static func dictionary(_ consent: FirebaseAnalyticsConsent) -> NSDictionary {
        func status(_ value: Bool) -> String { value ? granted : denied }
        return [
            GoogleConsentType.adStorage.rawValue: status(consent.adStorage),
            GoogleConsentType.analyticsStorage.rawValue: status(consent.analyticsStorage),
            GoogleConsentType.adUserData.rawValue: status(consent.adUserData),
            GoogleConsentType.adPersonalization.rawValue: status(consent.adPersonalization),
        ] as NSDictionary
    }
}

/// Calls `sync` on each dependent helper when the EEA flag changes.
final class RegionWatch: @unchecked Sendable {
    private let lock = NSLock()
    private var last: Bool
    private var dependents: [() -> Void] = []
    private var subscription: ConsentSubscription?

    init(core: ConsentCore, defaults: UserDefaults) {
        last = GoogleDMARegion.isEEA(core: core, defaults: defaults)
        let store = ObjC.Ref(defaults)
        subscription = core.onChange { [weak self, weak core] _ in
            guard let self, let core, let defaults = store.object as? UserDefaults else { return }
            self.check(GoogleDMARegion.isEEA(core: core, defaults: defaults))
        }
    }

    func add(_ sync: @escaping () -> Void) {
        lock.lock()
        dependents.append(sync)
        lock.unlock()
    }

    private func check(_ now: Bool) {
        lock.lock()
        guard now != last else { lock.unlock(); return }
        last = now
        let run = dependents
        lock.unlock()
        for sync in run { sync() }
    }
}

/// Calls into vendor SDKs through the Objective-C runtime, so Inth needs no link-time
/// dependency on them. Each method is looked up once, and a missing one is reported
/// instead of sent.
enum ObjC {
    typealias Send = @convention(c) (AnyObject, Selector) -> Void
    typealias SendBool = @convention(c) (AnyObject, Selector, ObjCBool) -> Void
    typealias SendBool3 = @convention(c) (AnyObject, Selector, ObjCBool, ObjCBool, ObjCBool) -> Void
    typealias SendObject = @convention(c) (AnyObject, Selector, AnyObject) -> Void
    typealias SendObject3 = @convention(c) (AnyObject, Selector, AnyObject, AnyObject, AnyObject) -> Void
    typealias ReturnBool = @convention(c) (AnyObject, Selector) -> ObjCBool
    typealias ObjectReturnBool = @convention(c) (AnyObject, Selector, AnyObject) -> ObjCBool
    typealias ReturnObject = @convention(c) (AnyObject, Selector) -> Unmanaged<AnyObject>?
    typealias Alloc = @convention(c) (AnyObject, Selector) -> UnsafeMutableRawPointer?
    // Initializers take the allocated object without retaining it: `init` consumes it
    // and returns a retained result.
    typealias Init1 = @convention(c) (UnsafeMutableRawPointer, Selector, AnyObject?) -> Unmanaged<AnyObject>?
    typealias Init2 = @convention(c) (UnsafeMutableRawPointer, Selector, AnyObject?, AnyObject?) -> Unmanaged<AnyObject>?
    typealias Init4 = @convention(c) (
        UnsafeMutableRawPointer, Selector, AnyObject?, AnyObject?, AnyObject?, AnyObject?
    ) -> Unmanaged<AnyObject>?

    /// A vendor object or class shared with the helpers' callbacks.
    struct Ref: @unchecked Sendable {
        let object: AnyObject
        init(_ object: AnyObject) { self.object = object }
    }

    /// A method implementation and its selector.
    struct Method<F>: @unchecked Sendable {
        let selector: Selector
        let call: F
    }

    static func classMethod<F>(_ cls: AnyClass, _ name: String, _ type: F.Type) -> Method<F>? {
        let selector = NSSelectorFromString(name)
        guard let method = class_getClassMethod(cls, selector) else { return nil }
        return Method(selector: selector, call: unsafeBitCast(method_getImplementation(method), to: type))
    }

    static func instanceMethod<F>(_ object: AnyObject, _ name: String, _ type: F.Type) -> Method<F>? {
        let selector = NSSelectorFromString(name)
        guard let cls = object_getClass(object), let method = class_getInstanceMethod(cls, selector) else { return nil }
        return Method(selector: selector, call: unsafeBitCast(method_getImplementation(method), to: type))
    }

    static func responds(_ object: AnyObject, _ name: String) -> Bool {
        guard let cls = object_getClass(object) else { return false }
        return class_getInstanceMethod(cls, NSSelectorFromString(name)) != nil
    }

    static func instancesRespond(_ cls: AnyClass, _ name: String) -> Bool {
        class_getInstanceMethod(cls, NSSelectorFromString(name)) != nil
    }

    /// The object a class method such as `+shared` returns.
    static func singleton(_ cls: AnyClass, _ name: String) -> AnyObject? {
        guard let getter = classMethod(cls, name, ReturnObject.self) else { return nil }
        return getter.call(cls as AnyObject, getter.selector)?.takeUnretainedValue()
    }

    /// `[[cls alloc] init…]` for one initializer.
    struct Initializer<F>: @unchecked Sendable {
        private let cls: AnyClass
        private let alloc: Method<Alloc>
        private let initializer: Method<F>

        init?(_ cls: AnyClass, _ name: String) {
            let selector = NSSelectorFromString(name)
            guard let alloc = ObjC.classMethod(cls, "alloc", Alloc.self),
                  let method = class_getInstanceMethod(cls, selector)
            else { return nil }
            self.cls = cls
            self.alloc = alloc
            initializer = Method(selector: selector, call: unsafeBitCast(method_getImplementation(method), to: F.self))
        }

        /// Allocates an instance and passes it, the initializer and its selector to `call`.
        func make(
            _ call: (F, UnsafeMutableRawPointer, Selector) -> Unmanaged<AnyObject>?
        ) -> AnyObject? {
            guard let instance = alloc.call(cls as AnyObject, alloc.selector) else { return nil }
            return call(initializer.call, instance, initializer.selector)?.takeRetainedValue()
        }
    }
}

#endif
