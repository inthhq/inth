#if canImport(InthApple)
import InthApple
#endif
#if canImport(InthCore)
// SwiftPM builds the consent kernel as its own module. CocoaPods compiles the vendored
// copy into this module instead, where the import would fail, so it is conditional
// rather than assumed.
import InthCore
#endif
import Foundation

/// What an open native consent host session shows. The twin of
/// `ConsentHostPresentation` in the Kotlin SDK.
public enum ConsentHostPresentation: String, Equatable, Sendable {
    /// The owed prompt: a first layer or a notice.
    case prompt
    /// Standing privacy settings.
    case preferences
}

/// What the native consent host did with a presentation request. The twin of
/// `ConsentHostSession` in the Kotlin SDK.
public enum ConsentHostSession: Equatable, Sendable {
    /// A new session opened. Its outcome arrives once, as a ``ConsentHostOutcome``.
    case presented(sessionID: String, presentation: ConsentHostPresentation)
    /// A session was already open. The request reused it and its draft; `presentation` is
    /// what that session shows.
    case alreadyPresented(sessionID: String, presentation: ConsentHostPresentation)
    /// A prompt request found no prompt owed, so nothing opened.
    case notRequired
}

/// How a native consent host session ended. Delivered once per session. The twin
/// of `ConsentHostOutcome` in the Kotlin SDK.
public enum ConsentHostOutcome: Equatable, Sendable {
    /// A decision was saved durably on the device.
    case committed(sessionID: String, revision: Int)
    /// A notice was acknowledged. No consent decision was recorded.
    case acknowledged(sessionID: String, revision: Int)
    /// The subject closed the session without a decision.
    case dismissed(sessionID: String, revision: Int)
    /// The session closed because the policy was still unresolved.
    case unavailable(sessionID: String, revision: Int)

    /// The session that ended.
    public var sessionID: String {
        switch self {
        case let .committed(id, _), let .acknowledged(id, _), let .dismissed(id, _), let .unavailable(id, _):
            return id
        }
    }

    /// The core's snapshot revision when the session ended.
    public var revision: Int {
        switch self {
        case let .committed(_, revision), let .acknowledged(_, revision),
             let .dismissed(_, revision), let .unavailable(_, revision):
            return revision
        }
    }
}

/// The JSON the iOS bridge speaks, with no React Native types anywhere in it.
///
/// Field names come from `src/protocol` on the JavaScript side, which owns the wire
/// format. Keeping the encoders and decoders free of `React` imports is what lets
/// the whole boundary compile and be tested without Pods, and it keeps one encoding
/// shared by the module and its tests instead of two that can disagree with each
/// other. It is also the iOS twin of `InthPayload.kt`: same fields, same reasons,
/// same fail-closed rules, so a JavaScript package cannot tell which core answered.
public enum InthPayload {
    /// Protocol this native build speaks.
    public static let protocolVersion = Inth.protocolVersion

    /// Oldest protocol this native build accepts from a JavaScript package.
    public static let minSupportedProtocolVersion = 1

    /// Newest protocol this native build accepts from a JavaScript package.
    public static let maxSupportedProtocolVersion = Inth.protocolVersion

    /// Language used when neither the app nor the backend resolved one.
    public static let defaultLanguage = "en"

    /// Reported for an intent this build cannot read.
    public static let reasonInvalidIntent = "invalid-intent"

    /// Reported when the core was never installed, so nothing can be recorded.
    public static let reasonNotBootstrapped = "not-bootstrapped"

    /// Event names, matching `NATIVE_EVENT_NAMES` in `src/protocol`.
    public static let eventSnapshot = "snapshot"
    /// The presenter events, by the names `src/native/presenter.ts` listens for.
    public static let eventPresenterOutcome = "onConsentPresenterOutcome"
    public static let eventPresenterPresented = "onConsentPresenterPresented"
    public static let eventPresenterUnavailable = "onConsentPresenterUnavailable"
    /// What the person did on the contract-2 screens, by the name `src/session/native-screens.ts` listens for.
    public static let eventSessionScreenIntent = "onSessionScreenIntent"
    /// `showSessionScreen` was handed a payload this build cannot read.
    public static let sessionScreenRejectedCode = "INTH_SESSION_SCREEN_REJECTED"
    public static let eventError = "error"
    public static let eventInitialized = "initialized"
    /// The consent events, by web's names camel-cased (`CONSENT_EVENT_NAMES` in `src/protocol`).
    public static let eventChoiceRecorded = "choiceRecorded"
    public static let eventSurfaceShown = "surfaceShown"
    public static let eventPermissionsChanged = "permissionsChanged"
    /// Native asks JavaScript to refresh an expired `identityToken`.
    public static let eventIdentityTokenExpired = "identityTokenExpired"

    /// Keys the protocol declares as `T | null` rather than optional, so an absent
    /// key would read back as `undefined` where the TypeScript says `null`.
    private static let topLevelNullKeys: [String] = [
        "explicitChoice",
        "consentCategories",
        "policySnapshotToken",
        "subject",
        "location",
        "translations",
        "nextDeadline",
        "error",
        "gppString",
        "optOut",
    ]

    private static let overridesNullKeys = ["country", "region", "gpc"]
    private static let resolutionNullKeys = ["policyId", "fingerprint"]
    /// `LocationResponse` declares both as `string | null`, and a synthesized encoder
    /// drops a nil one, so the key is restored as an explicit null.
    private static let locationNullKeys = ["countryCode", "regionCode"]

    /// The keys `NativeOverridesInput` declares. A document that names none of them is
    /// not an override set, and applying it would wipe a language the app relies on.
    private static let overrideInputKeys: Set<String> = ["country", "region", "language", "gpc"]

    /// Field names a host app may still send that this build does not model.
    ///
    /// `packages/native-protocol/CONTRACT.md` first described a `test` override and an `msa` privacy
    /// signal. Neither exists in the kernel: publisher test mode is a client option
    /// that never reaches a save body, and v3 has no `msa` signal. ``ConsentOverrides``
    /// has no property for either, so accepting such a document would drop what the
    /// caller asked for and leave the app believing a mode was on that nothing turned
    /// on. ``RetiredEnvelope`` refuses the same names in a stored envelope; this
    /// refuses them on the way in, and says which one.
    private static let retiredOverrideNames = ["test", "msa"]

    /// Retired keys that must never reach the wire.
    ///
    /// The core cannot produce these, and a stored envelope carrying them is refused
    /// before a snapshot exists. This is the last gate in front of JavaScript, kept
    /// because a retired name on the wire would read back as a real field.
    private static let retiredWireKeys: Set<String> = ["test", "msa"]

    private static let maxEchoCharacters = 200

    /// The `BootstrapPayload` handshake, read once per provider mount.
    ///
    /// - Parameters:
    ///   - snapshot: The snapshot the core already holds, which carries the subject id.
    ///   - hasStoredSnapshot: Whether hydration found a stored envelope.
    ///   - sdkVersion: Native SDK version, the same value sent in the `x-inth-platform` header.
    public static func bootstrap(
        snapshot: ConsentSnapshot,
        hasStoredSnapshot: Bool,
        sdkVersion: String = Inth.version
    ) -> String {
        encode([
            "protocolVersion": .integer(Int64(protocolVersion)),
            "minSupportedProtocolVersion": .integer(Int64(minSupportedProtocolVersion)),
            "maxSupportedProtocolVersion": .integer(Int64(maxSupportedProtocolVersion)),
            "nativeSdkVersion": .string(sdkVersion),
            "subjectId": stringOrNull(snapshot.subject?.id),
            "hasStoredSnapshot": .bool(hasStoredSnapshot),
            // This build passes a commit's `revision` to the core as `expectedRevision`.
            "commitRevision": .bool(true),
            "nativeUI": .bool(nativeUI),
        ])
    }

    /// Whether this build links the stock consent screens. A build with `inth.nativeUI`
    /// false compiles with `INTH_NO_NATIVE_UI` and leaves them out.
    #if INTH_NO_NATIVE_UI
    public static let nativeUI = false
    #else
    public static let nativeUI = true
    #endif

    /// What a presenter call rejects with in a build without the stock consent screens.
    public static let nativeUIExcludedCode = "INTH_NATIVE_UI_EXCLUDED"
    public static let nativeUIExcludedMessage =
        "This build leaves out the stock consent screens (inth.nativeUI is false). Render your own consent UI with the headless hooks."

    /// The `ConsentSnapshot` wire form.
    ///
    /// The core's own `Codable` conformance produces the body, so the wire and the
    /// stored envelope cannot drift apart. Two conformations then happen here, both
    /// because the protocol declares keys the core's encoder omits: nullable fields
    /// are re-inserted as explicit `null`, and `overrides.language` never goes out
    /// empty, since translations resolve to exactly one bundle.
    ///
    /// `privacySignals.gpc` goes out untouched as the `detected` / `override` /
    /// `active` triple the core computes. It is what makes a GPC denial explainable
    /// from the payload alone: `active` is what the evaluator honored, and `override`
    /// says whether the app or the device caused it.
    public static func snapshot(
        _ snapshot: ConsentSnapshot,
        fallbackLanguage: String = defaultLanguage,
        iabConsent: IABCommittedConsent? = nil,
        iabAcceptAll: IABChoices? = nil,
        iabPresentation: IABPresentation? = nil,
        iabMarketingPurposes: Bool? = nil,
        iabCustomVendors: [IABCustomVendor] = [],
        unclaimed: SessionUnclaimed? = nil
    ) -> String {
        guard var wire = value(of: snapshot) else {
            // Encoding the core's own snapshot cannot fail in practice, and a silent
            // empty string would be read as an unparseable payload by JavaScript,
            // which is the fail-closed path. Say so rather than guess a snapshot.
            return "{}"
        }
        guard case var .object(fields) = wire else { return "{}" }

        for key in topLevelNullKeys where fields[key] == nil {
            fields[key] = .null
        }

        if case let .object(overrides)? = fields["overrides"] {
            var patched = overrides.filter { !retiredWireKeys.contains($0.key) }
            for key in overridesNullKeys where patched[key] == nil {
                patched[key] = .null
            }
            let language = patched["language"]?.stringValue ?? ""
            patched["language"] = .string(
                language.isEmpty ? fallbackLanguage : language
            )
            fields["overrides"] = .object(patched)
        }

        if case let .object(resolution)? = fields["resolution"] {
            var patched = resolution
            for key in resolutionNullKeys where patched[key] == nil {
                patched[key] = .null
            }
            fields["resolution"] = .object(patched)
        }

        if case let .object(location)? = fields["location"] {
            var patched = location
            for key in locationNullKeys where patched[key] == nil {
                patched[key] = .null
            }
            fields["location"] = .object(patched)
        }

        // Not kernel state, so the core's encoding leaves it out; JavaScript reads it to tell a
        // new owed prompt from one it already presented, even when it skipped snapshots between.
        fields["promptOwedSince"] = snapshot.promptOwedSince.map { .integer(Int64($0)) } ?? .null
        // Also off the kernel wire: an unclaimed temporary sandbox project's expiry, web's `unclaimed`.
        fields["unclaimed"] = unclaimed.map { .object(["expiresAt": .string($0.expiresAt)]) } ?? .null
        // Also off the kernel wire: the code-declared vendors switched off on this device.
        fields["refusedServices"] = .array(snapshot.refusedServices.map { .string($0) })
        // Also off the kernel wire: when each prompt surface was first shown, web's `surfaceShownAt`.
        fields["surfaceShownAt"] = .object([
            "banner": snapshot.surfaceShownAt.banner.map { .integer($0) } ?? .null,
            "dialog": snapshot.surfaceShownAt.dialog.map { .integer($0) } ?? .null,
        ])
        // Also not kernel state: whether the committed TC String grants `marketing`, which the
        // ATT sequence reads under an IAB policy. Purpose vectors stay in native authority.
        fields["iabMarketingPurposes"] = iabMarketingPurposes.map { .bool($0) } ?? .null

        // The headless TCF state rides inside `iab`: the committed decision a screen shows
        // and reopens with (`null` while none is current), whether a draft can be edited and
        // saved now, what Accept all saves under the publisher's disclosure, and `disclosure`,
        // the core's own projection the stock screens draw (legal bases after publisher
        // restrictions, Additional Consent providers, partner counts, the first-layer summary).
        // `acceptAll` is `null` exactly when `editable` is false, and editing needs the
        // disclosure, so no custom screen saves choices it was not given the means to show.
        // `headlessUnsupported` is always empty from this build: older builds listed
        // `publisher-restrictions` and `additional-consent-providers` there, before
        // `disclosure` carried both.
        // `customVendors` is the core's `iabCustomVendors()`: the non-IAB partners a screen
        // lists and decides on.
        if case var .object(iab)? = fields["iab"] {
            let acceptAll = iabPresentation == nil ? nil : iabAcceptAll
            iab["committed"] = iabConsent.map(committedIAB) ?? .null
            iab["editable"] = .bool(acceptAll != nil)
            iab["acceptAll"] = acceptAll.flatMap { value(of: $0) } ?? .null
            iab["headlessUnsupported"] = .array([])
            iab["disclosure"] = iabPresentation.map(iabDisclosure) ?? .null
            iab["customVendors"] = value(of: iabCustomVendors) ?? .array([])
            fields["iab"] = .object(iab)
        }

        wire = .object(fields)
        return encodeValue(wire) ?? "{}"
    }

    /// Read the snapshot and the bridge's additions to it as one revision.
    ///
    /// The core locks each accessor on its own, so a commit between `snapshot()` and
    /// `iabConsent()` would pair one revision's snapshot with the next one's TCF decision,
    /// and JavaScript caches a payload by its revision. The additions are read between two
    /// snapshot reads and kept only when both name the same revision; otherwise the read
    /// starts again, up to `attempts` times, and the last read is returned.
    public static func consistently<Additions>(
        snapshot: () -> ConsentSnapshot, attempts: Int = 4, additions: () -> Additions
    ) -> (ConsentSnapshot, Additions) {
        var before = snapshot()
        var read = additions()
        for _ in 1..<max(attempts, 1) {
            let after = snapshot()
            if after.revision == before.revision { return (before, read) }
            before = after
            read = additions()
        }
        return (before, read)
    }

    /// The `iab.disclosure` object: what ``IABPresentation`` gives the stock screens, so a
    /// headless screen shows the same legal bases, providers and counts without computing them.
    static func iabDisclosure(_ presentation: IABPresentation) -> JSONValue {
        func ids(_ values: [Int]) -> JSONValue { .array(values.map { .integer(Int64($0)) }) }
        let vendors = presentation.vendors.map { id, disclosure in
            (String(id), JSONValue.object([
                "consentPurposes": ids(disclosure.consentPurposes),
                "consentRequiredPurposes": ids(disclosure.consentRequiredPurposes),
                "legitimateInterestPurposes": ids(disclosure.legitimateInterestPurposes),
                "legitimateInterestRequiredPurposes": ids(disclosure.legitimateInterestRequiredPurposes),
                "notAllowedPurposes": ids(disclosure.notAllowedPurposes),
            ]))
        }
        let purposes = presentation.declaredPurposeIds.map { id in
            let counts = presentation.partnerCounts(purposeId: id)
            return (String(id), JSONValue.object([
                "consentPartnerCount": .integer(Int64(counts.consent)),
                "legitimateInterestPartnerCount": .integer(Int64(counts.legitimateInterest)),
            ]))
        }
        let summary = presentation.bannerSummary
        return .object([
            "adTechProviderPurposeIds": ids(presentation.adTechProviderPurposeIds),
            "adTechProviders": presentation.adTechProviders.map { providers in
                .array(providers.map { provider in
                    .object([
                        "id": .integer(Int64(provider.id)),
                        "name": .string(provider.name),
                        "policyUrl": .string(provider.policyUrl),
                    ])
                })
            } ?? .null,
            "bannerSummary": .object([
                "displayItems": .array(summary.displayItems.map { .string($0) }),
                "remainingCount": .integer(Int64(summary.remainingCount)),
                "vendorCount": .integer(Int64(summary.vendorCount)),
            ]),
            "consentStorageMaxDays": presentation.consentStorageMaxDays.map { .integer(Int64($0)) } ?? .null,
            "declaredPurposeIds": ids(presentation.declaredPurposeIds),
            "declaredSpecialFeatureIds": ids(presentation.declaredSpecialFeatureIds),
            "language": .string(presentation.language),
            "purposes": .object(Dictionary(uniqueKeysWithValues: purposes)),
            "vendors": .object(Dictionary(uniqueKeysWithValues: vendors)),
        ])
    }

    /// The committed IAB decision as JavaScript reads it.
    static func committedIAB(_ consent: IABCommittedConsent) -> JSONValue {
        .object([
            "addtlConsent": stringOrNull(consent.addtlConsent),
            "choices": value(of: consent.choices) ?? .null,
            "tcString": .string(consent.tcString),
        ])
    }

    /// The `CommitResult` for `result`.
    ///
    /// `confirmed` is a list of category names on the wire, so the core's map becomes
    /// its keys: a recorded denial is a receipt in the same way an acceptance is, and
    /// JavaScript reads only the names.
    ///
    /// `queued` is `true` for a committed action because the core persists the
    /// payload before it returns and delivers afterwards. That matches Kotlin, which
    /// reports `queued = true, delivered = false` for the same commit. Under `dryRun`
    /// the record is dropped, so `queued` is `false`.
    public static func commitResult(
        _ result: CommitResult,
        snapshot: ConsentSnapshot
    ) -> String {
        let rejected = result.status == .rejected
        var fields: [String: JSONValue] = [
            "ok": .bool(!rejected),
            "revision": rejected ? .null : .integer(Int64(result.revision)),
            "confirmed": .array(result.confirmed.keys.sorted(by: { $0.rawValue < $1.rawValue })
                .map { .string($0.rawValue) }),
            "subjectId": stringOrNull(snapshot.subject?.id),
            "queued": .bool(!rejected && result.queued),
            "delivered": .bool(false),
        ]
        if let error = result.error {
            fields["reason"] = .string(error.code)
        }
        return encode(fields)
    }

    /// The failure shape for an intent that could not be read.
    public static func invalidIntent(raw: String?) -> String {
        encode([
            "ok": .bool(false),
            "revision": .null,
            "confirmed": .array([]),
            "subjectId": .null,
            "queued": .bool(false),
            "reason": .string(reasonInvalidIntent),
            "detail": .string(String((raw ?? "").prefix(maxEchoCharacters))),
        ])
    }

    /// The failure shape for a core that was never installed.
    public static func notBootstrapped() -> String {
        encode([
            "ok": .bool(false),
            "revision": .null,
            "confirmed": .array([]),
            "subjectId": .null,
            "queued": .bool(false),
            "reason": .string(reasonNotBootstrapped),
        ])
    }

    /// The `TrackingAuthorizationPayload` both tracking calls resolve with.
    ///
    /// One field, because the arm is the whole answer. There is no consent field here and
    /// there never will be: the payload describes what the platform said, and a host that
    /// wants to know whether it may track has to ask Inth as well.
    ///
    /// `answeredAt` is when this SDK last saw an `authorized` or `denied` answer, in epoch
    /// milliseconds. It is platform bookkeeping for the yearly re-ask, not consent, and it is
    /// absent while Apple has no such answer on file.
    public static func trackingAuthorization(
        _ status: InthTrackingAuthorization,
        answeredAt: Date? = nil
    ) -> String {
        var fields: [String: JSONValue] = ["status": .string(status.rawValue)]
        if let answeredAt { fields["answeredAt"] = .integer(Int64((answeredAt.timeIntervalSince1970 * 1000).rounded())) }
        return encode(fields)
    }

    /// Read `requestTrackingAuthorizationWithOptions`'s JSON options. Anything unreadable
    /// asks for no Additional Information button.
    public static func trackingRequestOffersAdditionalInformation(_ options: String) -> Bool {
        guard let data = options.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return object["additionalInformation"] as? Bool == true
    }

    /// The `TrackingRequestPayload` a tracking request resolves with.
    ///
    /// `status` always travels, and it is Apple's arm unchanged. The two extra fields tell a
    /// caller how to read it, and both stay absent rather than wearing a placeholder:
    ///
    /// - `stage` is `additional-information` when the subject tapped Apple's button, which
    ///   is the one case where `notDetermined` does not mean "nothing happened yet" but
    ///   "the subject is partway through deciding".
    /// - `presentation` names the call this SDK made. It is missing when no call was made,
    ///   and it is never a claim about which sheet Apple rendered, because Apple decides
    ///   that by region and this process cannot see the region.
    ///
    /// Both fields are additions to a payload older Swift builds already send, so a reader
    /// that predates them still finds the one field it knows.
    public static func trackingRequestResult(
        _ result: InthTrackingRequestResult
    ) -> String {
        var fields: [String: JSONValue] = [
            "stage": .string(result.stage.rawValue),
            "status": .string(result.status.rawValue),
        ]
        if let presentation = result.presentation {
            fields["presentation"] = .string(presentation.rawValue)
        }
        return encode(fields)
    }

    /// A `snapshot` event: the new revision and the dirty flag, nothing else.
    public static func snapshotEvent(revision: Int) -> String {
        encode([
            "revision": .integer(Int64(revision)),
            "dirty": .bool(true),
        ])
    }

    /// An `initialized` event, emitted once when the first policy resolves.
    public static func initializedEvent(revision: Int) -> String {
        encode([
            "revision": .integer(Int64(revision)),
            "dirty": .bool(true),
            "ready": .bool(true),
            "policyPending": .bool(false),
        ])
    }

    /// The answer to `presentConsentPrompt` and `presentPreferences`, in the
    /// `ConsentPresenterSession` shape `src/native/presenter.ts` reads.
    public static func consentHostSession(_ session: ConsentHostSession) -> String {
        switch session {
        case let .presented(id, presentation):
            return encode([
                "sessionId": .string(id), "status": .string("presented"),
                "presentation": .string(presentation.rawValue),
            ])
        case let .alreadyPresented(id, presentation):
            return encode([
                "sessionId": .string(id), "status": .string("already-presented"),
                "presentation": .string(presentation.rawValue),
            ])
        case .notRequired:
            return encode(["sessionId": .null, "status": .string("not-required")])
        }
    }

    /// An `onConsentPresenterOutcome` event, in the `ConsentPresenterOutcome` shape.
    public static func consentHostOutcome(_ outcome: ConsentHostOutcome) -> String {
        let kind: String
        switch outcome {
        case .committed: kind = "committed"
        case .acknowledged: kind = "acknowledged"
        case .dismissed: kind = "dismissed"
        case .unavailable: kind = "unavailable"
        }
        return encode([
            "sessionId": .string(outcome.sessionID),
            "kind": .string(kind),
            "revision": .integer(Int64(outcome.revision)),
        ])
    }

    /// An `onConsentPresenterPresented` event: a session is on screen.
    public static func consentHostPresented(sessionID: String, presentation: ConsentHostPresentation, automatic: Bool) -> String {
        encode([
            "sessionId": .string(sessionID),
            "presentation": .string(presentation.rawValue),
            "automatic": .bool(automatic),
        ])
    }

    /// An `onConsentPresenterUnavailable` event: an owed prompt has nowhere to show yet.
    public static func presenterUnavailable(code: String, message: String) -> String {
        encode(["code": .string(code), "message": .string(message)])
    }

    /// Read a `configureAutoPresent` body, the `NativeAutoPresentSettings` shape.
    /// - Returns: The settings, or `nil` when `autoPresent` is not a boolean.
    public static func autoPresentSettings(_ raw: String) -> (autoPresent: Bool, privacyPolicyURL: String?, presentation: String?, theme: String?)? {
        guard let data = raw.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let autoPresent = object["autoPresent"] as? Bool else { return nil }
        return (autoPresent, object["privacyPolicyURL"] as? String, presentation(object), themeJSON(object))
    }

    private static func themeJSON(_ object: [String: Any]) -> String? {
        guard let theme = object["theme"] as? [String: Any],
              let data = try? JSONSerialization.data(withJSONObject: theme, options: [.sortedKeys]) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    /// A session screen's `presentation`: the provider's, or `nil` when it set none.
    public static func screenPresentation(_ raw: String) -> String? {
        guard let data = raw.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return presentation(object)
    }

    /// `fullPage` or `card`; any other value reads as none.
    private static func presentation(_ object: [String: Any]) -> String? {
        (object["presentation"] as? String).flatMap { ["fullPage", "card"].contains($0) ? $0 : nil }
    }

    /// An `error` event, in the `NativeSnapshotError` shape.
    /// A `choiceRecorded` event: web's `choice:recorded` without its snapshot, which
    /// JavaScript pulls, and with the revision it follows.
    public static func choiceRecordedEvent(_ event: ChoiceRecordedEvent) -> String {
        var fields: [String: JSONValue] = [
            "revision": .integer(Int64(event.snapshot.revision)),
            "confirmed": .array(event.confirmed.map { .string($0.rawValue) }),
            "actionAt": .integer(event.actionAt),
            "uiSource": .string(event.uiSource.rawValue),
            "consentAction": .string(event.consentAction.rawValue),
        ]
        if let ms = event.timeToDecisionMs { fields["timeToDecisionMs"] = .integer(ms) }
        if let experiment = event.experiment { fields["experiment"] = experimentValue(experiment) }
        return encode(fields)
    }

    /// A `surfaceShown` event: web's `surface:shown` without its snapshot.
    public static func surfaceShownEvent(_ event: SurfaceShownEvent) -> String {
        var fields: [String: JSONValue] = [
            "revision": .integer(Int64(event.snapshot.revision)),
            "surface": .string(event.surface.rawValue),
            "shownAt": .integer(event.shownAt),
        ]
        if let experiment = event.experiment { fields["experiment"] = experimentValue(experiment) }
        return encode(fields)
    }

    /// A `permissionsChanged` event: web's `permissions:changed` without its snapshot.
    public static func permissionsChangedEvent(_ event: PermissionsChangedEvent) -> String {
        encode([
            "revision": .integer(Int64(event.snapshot.revision)),
            "previous": value(of: event.previous) ?? .object([:]),
        ])
    }

    private static func experimentValue(_ experiment: SessionExperimentAssignment) -> JSONValue {
        .object([
            "id": .string(experiment.id),
            "arm": .string(experiment.arm),
            "assignedBy": .string(experiment.assignedBy.rawValue),
        ])
    }

    /// The `getOptOutState()` payload: web's `OptOutState`.
    public static func optOutState(_ state: ResolvedOptOutState) -> String {
        encode([
            "available": .bool(state.available),
            "honored": .bool(state.honored),
            "via": state.via.map { .string($0.rawValue) } ?? .null,
            "lock": state.lock.map { .string($0.rawValue) } ?? .null,
            "categories": .array(state.categories.map { .string($0.rawValue) }),
            "decidingCategory": state.decidingCategory.map { .string($0.rawValue) } ?? .null,
            "optInPromptAllowedAt": state.optInPromptAllowedAt.map { .integer($0) } ?? .null,
            "optedOut": .bool(state.optedOut),
            "scope": state.scope.map { .string($0.rawValue) } ?? .null,
            "source": state.source.map { .string($0.rawValue) } ?? .null,
            "at": state.at.map { .integer($0) } ?? .null,
            "reference": state.reference.map { .string($0) } ?? .null,
            "rights": .array(state.rights.map { .string($0.rawValue) }),
        ])
    }

    /// The `optOut()` result: web's `OptOutResult`.
    public static func optOutResult(_ result: OptOutResult) -> String {
        guard result.ok else {
            return optOutRefused(result.reason?.rawValue ?? OptOutResult.Reason.notAvailable.rawValue)
        }
        var fields: [String: JSONValue] = ["ok": .bool(true), "changed": .bool(result.changed)]
        fields["optOut"] = result.optOut.map { record in
            .object([
                "rights": .array(record.rights.map { .string($0.rawValue) }),
                "method": .string(record.method.rawValue),
                "recordedAt": .integer(record.recordedAt),
                "heldBy": .string(record.heldBy.rawValue),
            ])
        } ?? .null
        return encode(fields)
    }

    /// An `optOut()` that recorded nothing, with `reason`.
    public static func optOutRefused(_ reason: String) -> String {
        encode(["ok": .bool(false), "reason": .string(reason)])
    }

    /// The `optIn()` result: web's `OptInResult`, without its `optOut: null`.
    public static func optInResult(ok: Bool, reason: String?) -> String {
        var fields: [String: JSONValue] = ["ok": .bool(ok)]
        if !ok { fields["reason"] = .string(reason ?? OptInResult.Reason.notOptedOut.rawValue) }
        return encode(fields)
    }

    /// A gate read's answer, `{ allowed }`.
    public static func gateAnswer(_ allowed: Bool) -> String {
        encode(["allowed": .bool(allowed)])
    }

    /// A `has()` target: `{ purpose }`, `{ service }` or `{ service, operation }`. `nil` for anything else.
    public static func parseHasTarget(_ raw: String?) -> SessionHasTarget? {
        guard let body = parseObject(raw) else { return nil }
        if let purpose = body["purpose"]?.stringValue {
            return Policy.Purpose(rawValue: purpose).map { .purpose($0) }
        }
        guard let service = body["service"]?.stringValue, !service.isEmpty else { return nil }
        if let operation = body["operation"]?.stringValue {
            return .operation(service: service, operation: operation)
        }
        return .service(service)
    }

    /// An `ageInput`: `{}` is unknown, otherwise a range of whole years. `nil` for anything else.
    public static func parseAgeInput(_ raw: String?) -> Policy.AgeInput? {
        guard let body = parseObject(raw) else { return nil }
        func bound(_ key: String) -> Int?? {
            guard let value = body[key] else { return .some(nil) }
            switch value {
            case let .integer(number): return number >= 0 ? .some(Int(number)) : nil
            case let .number(number) where number >= 0 && number.rounded() == number: return .some(Int(number))
            default: return nil
            }
        }
        guard let atLeast = bound("atLeast"), let below = bound("below") else { return nil }
        if atLeast == nil, below == nil { return .unknown }
        return .range(Policy.AgeRange(atLeast: atLeast, below: below))
    }

    /// The `getCodeVendors()` payload.
    public static func codeVendors(_ vendors: [SessionCodeVendor]) -> String {
        encode([
            "vendors": .array(vendors.map { vendor in
                .object([
                    "id": .string(vendor.id),
                    "name": .string(vendor.name),
                    "category": .string(vendor.categories.first?.rawValue ?? ConsentCategory.necessary.rawValue),
                    "description": vendor.description.map { .string($0) } ?? .null,
                    "privacyPolicyUrl": vendor.privacyPolicyUrl.map { .string($0) } ?? .null,
                    "disabled": .bool(vendor.disabled),
                ])
            }),
        ])
    }

    /// A `codeVendorDecisions` body: on or off by vendor id. `nil` when it is not one.
    public static func parseCodeVendorDecisions(_ raw: String?) -> [String: Bool]? {
        guard case let .object(vendors)? = parseObject(raw)?["vendors"] else { return nil }
        var decisions: [String: Bool] = [:]
        for (id, value) in vendors {
            guard case let .bool(allowed) = value else { return nil }
            decisions[id] = allowed
        }
        return decisions
    }

    /// The `saveCodeVendors()` result, `{ ok }`.
    public static func codeVendorsSaved(_ ok: Bool) -> String {
        encode(["ok": .bool(ok)])
    }

    /// The surface an `optOut` or `optIn` request names, or `nil` for the default.
    public static func parseOptOutRequest(_ raw: String?) -> SaveUISource? {
        guard let body = parseObject(raw), let source = body["uiSource"]?.stringValue else { return nil }
        return SaveUISource(rawValue: source)
    }

    public static func errorEvent(code: String, message: String) -> String {
        encode([
            "code": .string(code),
            "message": .string(message),
        ])
    }

    /// An `identityTokenExpired` event: native needs a fresh token for `requestId`.
    public static func identityTokenExpiredEvent(requestId: String) -> String {
        encode([
            "requestId": .string(requestId),
        ])
    }

    /// Read a `setIdentityTokenRefresh` body (`{"enabled": boolean}`).
    public static func identityTokenRefreshSettings(_ raw: String) -> Bool? {
        guard let body = parseObject(raw),
              Set(body.keys) == ["enabled"],
              let enabled = body["enabled"]?.boolValue
        else { return nil }
        return enabled
    }

    /// Read a `CommitIntent`.
    ///
    /// Anything unreadable, or outside the three actions, returns `nil` and the caller
    /// answers `invalid-intent`. A commit is evidence, so a malformed one is refused
    /// rather than rounded to the nearest action.
    /// Apply a `commit(intent)` body to `core` and encode the result.
    ///
    /// A draft names the snapshot revision it was built on, and the core refuses the
    /// commit with `concurrent-change` if the record moved since: JavaScript reads a
    /// cached snapshot, so only this check can see a decision recorded in between. A
    /// `revision` that is not a whole number is refused as `invalid-intent` rather than
    /// saved unchecked.
    public static func commit(_ raw: String?, core: ConsentCore) -> String {
        guard let parsed = parseCommitIntent(raw) else { return invalidIntent(raw: raw) }
        var revision: Int?
        if let value = parseObject(raw)?["revision"] {
            guard let whole = value.intValue.flatMap({ Int(exactly: $0) }) else {
                return invalidIntent(raw: raw)
            }
            revision = whole
        }
        // A headless draft may not carry a vendor signal the publisher's restrictions rule out.
        // The stock screens never offer one, and the TC encoder would keep its bit. Read against
        // the disclosure the draft was opened on; a newer one fails `concurrent-change` anyway.
        if case let .iab(choices, _) = parsed, let presentation = core.iabPresentation(),
           presentation.draft.revision == revision, !presentation.restrictionConflicts(choices).isEmpty {
            return refused(reasonInvalidIABChoices, snapshot: core.snapshot())
        }
        return commitResult(core.save(parsed, expectedRevision: revision), snapshot: core.snapshot())
    }

    /// Reported for a headless TCF draft that contradicts a publisher restriction, the same code
    /// the core uses for IDs and legal bases the list does not allow.
    public static let reasonInvalidIABChoices = "invalid-iab-choices"

    /// The failure shape for a commit the bridge refused before it reached the core.
    static func refused(_ reason: String, snapshot: ConsentSnapshot) -> String {
        encode([
            "ok": .bool(false),
            "revision": .null,
            "confirmed": .array([]),
            "subjectId": stringOrNull(snapshot.subject?.id),
            "queued": .bool(false),
            "delivered": .bool(false),
            "reason": .string(reason),
        ])
    }

    /// A JSON array of category names, such as `["marketing"]`. Unknown names are
    /// skipped; a body that is not a list of strings is `nil`.
    public static func parseCategoryList(_ raw: String?) -> [ConsentCategory]? {
        guard let data = raw?.data(using: .utf8),
              let names = try? JSONDecoder().decode([String].self, from: data)
        else { return nil }
        return names.compactMap(ConsentCategory.init(rawValue:))
    }

    public static func parseCommitIntent(_ raw: String?) -> CommitIntent? {
        guard let body = parseObject(raw) else { return nil }
        // `explicit` is `action`, `consents` and an optional `revision`; `iab` adds
        // `choices`; `all` and `necessary` are `action` alone. Any other key, such as a
        // `categories` scope or `consents` on a bulk action, is refused rather than
        // dropped: dropping it would apply the action to the whole choice scope, which is
        // not what the caller sent. `commit` reads `revision`.
        let allowed: Set<String>
        switch body["action"]?.stringValue {
        case "explicit": allowed = ["action", "consents", "revision"]
        case "iab": allowed = ["action", "choices", "consents", "revision"]
        default: allowed = ["action"]
        }
        guard Set(body.keys).isSubset(of: allowed) else { return nil }
        switch body["action"]?.stringValue {
        case "all":
            return .all
        case "necessary":
            return .necessary
        case "explicit":
            guard let consents = body["consents"]?.objectValue,
                  let parsed = parseCategories(consents)
            else { return nil }
            return .custom(parsed)
        case "iab":
            // A complete TCF draft from a headless screen. The core validates every ID
            // and legal basis against the served list; this only refuses a body that is
            // not the documented shape.
            guard let raw = body["choices"], raw.objectValue != nil,
                  let text = encodeValue(raw), let data = text.data(using: .utf8),
                  let choices = try? JSONDecoder().decode(IABChoices.self, from: data),
                  let consents = body["consents"]?.objectValue,
                  let categories = parseCategories(consents)
            else { return nil }
            return .iab(choices, categories: categories)
        default:
            return nil
        }
    }

    private static func parseCategories(_ consents: [String: JSONValue]) -> [OptionalConsentCategory: Bool]? {
        var parsed: [OptionalConsentCategory: Bool] = [:]
        for (name, value) in consents {
            guard let category = OptionalConsentCategory(rawValue: name),
                  let granted = value.boolValue
            else {
                // `necessary` is nobody's choice, and an unknown category is not
                // one this build should invent a permission for.
                return nil
            }
            parsed[category] = granted
        }
        return parsed
    }

    /// Read a `NativeOverridesInput` into a complete override record.
    ///
    /// JavaScript distinguishes an omitted field from an explicit null: omitted keeps
    /// the current value, null clears it. ``ConsentOverrides`` cannot express the
    /// difference, so the merge happens here and the caller applies the result as a
    /// replacement.
    ///
    /// Two documents are refused rather than approximated. One that names no override
    /// at all is not an override document. One that names a retired field is a host
    /// still on the old protocol, and guessing past it would leave that app believing
    /// an override is in force when nothing applied it.
    ///
    /// - Parameters:
    ///   - raw: The JSON document from `setOverrides`.
    ///   - current: The overrides in effect, normally from the live snapshot.
    /// - Returns: The record to apply, or the failure naming what the host has to
    ///   change. Both carry the code JavaScript sees in the rejection.
    public static func parseOverrides(
        _ raw: String?,
        current: ConsentOverrides
    ) -> Result<ConsentOverrides, InthBridgeError> {
        guard let body = parseObject(raw) else { return .failure(.unreadableOverrides) }

        let retired = retiredOverrideNames.filter { body.keys.contains($0) }
        if !retired.isEmpty { return .failure(.retiredOverrides(retired)) }
        guard body.keys.contains(where: { overrideInputKeys.contains($0) }) else {
            return .failure(.unreadableOverrides)
        }

        // A key that is absent keeps what is in force. A key that is present but not
        // a usable string, including an explicit null, clears it. `language` is the
        // exception on both counts: the protocol never allows an empty language, so
        // it can only be replaced by another non-empty string.
        var country = current.country
        var region = current.region
        var language = current.language
        var gpc = current.gpc

        if let value = body["country"] { country = value.stringValue }
        if let value = body["region"] { region = value.stringValue }
        if let value = body["language"], let parsed = value.stringValue, !parsed.isEmpty {
            language = parsed
        }
        if let value = body["gpc"] {
            if case .null = value {
                gpc = nil
            } else if let parsed = value.boolValue {
                gpc = parsed
            } else {
                // The override decides whether the GPC restriction applies, so a value
                // this build cannot read is refused rather than turned into either
                // answer.
                return .failure(.unreadableGpcOverride)
            }
        }

        return .success(
            ConsentOverrides(
                country: country,
                region: region,
                language: language,
                gpc: gpc
            )
        )
    }

    // MARK: - JSON plumbing

    private static func encode(_ fields: [String: JSONValue]) -> String {
        encodeValue(.object(fields)) ?? "{}"
    }

    private static func encodeValue(_ value: JSONValue) -> String? {
        // Sorted keys, so the same state always produces the same text and a test can
        // assert on the payload instead of on a dictionary's mood.
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(value) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    private static func value<T: Encodable>(of value: T) -> JSONValue? {
        let decoder = JSONDecoder()
        guard let data = try? JSONEncoder().encode(value) else { return nil }
        return try? decoder.decode(JSONValue.self, from: data)
    }

    private static func parseObject(_ raw: String?) -> [String: JSONValue]? {
        guard let raw, !raw.isEmpty, let data = raw.data(using: .utf8) else { return nil }
        let decoder = JSONDecoder()
        guard case let .object(fields)? = try? decoder.decode(JSONValue.self, from: data) else {
            return nil
        }
        return fields
    }

    private static func stringOrNull(_ value: String?) -> JSONValue {
        value.map { JSONValue.string($0) } ?? .null
    }
}

/// The provider's `presentation` laid over the app's own theme value. The first override keeps
/// the value the theme held, such as a `.card` the app set at launch, and taking the override
/// back restores it rather than a hard-coded full page.
public struct InthPresentationOverride<Value: Equatable> {
    /// The provider's value now on the theme, or `nil` when it set none.
    public private(set) var applied: Value?
    /// What the theme held before the provider's first override.
    private var base: Value?

    public init() {}

    /// What to put on the theme for the provider's `next`, given the value it holds now.
    /// - Returns: The value to set, or `nil` when nothing changes.
    public mutating func apply(_ next: Value?, current: Value) -> Value? {
        guard next != applied else { return nil }
        if applied == nil { base = current }
        let value = next ?? base ?? current
        if next == nil { base = nil }
        applied = next
        return value
    }
}
