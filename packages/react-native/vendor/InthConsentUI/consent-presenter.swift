#if canImport(InthCore)
import InthCore
#endif
import Combine
import Foundation

/// The compact outcome delivered to a native host. A dismissal records no decision.
public enum ConsentPresenterOutcome: Sendable { case saved, dismissed }

/// What the presenter has open: nothing, or one session with its page. One value, so a page
/// without a session, settings "from the first layer" without one under them, or a discard
/// confirmation with nothing to discard cannot be represented.
enum PresenterSession: Equatable, Sendable {
    case closed
    case open(Open)

    enum Page: Equatable, Sendable {
        /// The owed prompt's first layer.
        case firstLayer
        /// Privacy settings: opened from the first layer, so closing them returns there, or
        /// standing settings the host asked for.
        case settings(fromFirstLayer: Bool)
    }

    struct Open: Equatable, Sendable {
        let id: UUID
        var page: Page
        /// Auto-present opened it; the host did not ask for it.
        let automatic: Bool
        /// The person tried to leave settings with unsaved edits and is being asked first.
        var confirmDiscard = false

        /// How it is drawn: the first layer and settings opened from it cover the screen; standing
        /// settings are a sheet. The style never changes within one session.
        var style: ConsentPresentationStyle { page == .settings(fromFirstLayer: false) ? .sheet : .fullScreen }
    }

    /// What a contract-2 session's screen shows, as far as the presenter draws it.
    enum EnvelopeSurface: Equatable, Sendable { case choice, settings, none }

    enum Event: Equatable, Sendable {
        /// Open a session. An open session keeps its identity and page.
        case open(id: UUID, page: Page, automatic: Bool)
        /// Settings over the first layer.
        case customize
        /// Back from settings to the first layer they were opened from.
        case returnToFirstLayer
        case confirmDiscard(Bool)
        case close
        /// Follow a contract-2 screen. `newID` names the session it needs when there is none, or
        /// when the open one is drawn in another style.
        case follow(EnvelopeSurface, newID: UUID)
    }

    /// The one transition function.
    static func next(_ state: PresenterSession, _ event: Event) -> PresenterSession {
        switch (state, event) {
        case let (.closed, .open(id, page, automatic)):
            return .open(Open(id: id, page: page, automatic: automatic))
        case (.open, .open):
            return state
        case var (.open(session), .customize) where session.page == .firstLayer:
            session.page = .settings(fromFirstLayer: true)
            session.confirmDiscard = false
            return .open(session)
        case var (.open(session), .returnToFirstLayer) where session.page == .settings(fromFirstLayer: true):
            session.page = .firstLayer
            session.confirmDiscard = false
            return .open(session)
        case (.open(var session), .confirmDiscard(let ask)):
            session.confirmDiscard = ask
            return .open(session)
        case (_, .close):
            return .closed
        case let (.closed, .follow(.choice, id)):
            return .open(Open(id: id, page: .firstLayer, automatic: false))
        case let (.closed, .follow(.settings, id)):
            return .open(Open(id: id, page: .settings(fromFirstLayer: false), automatic: false))
        case let (.open(session), .follow(.choice, id)):
            // Standing settings are a sheet. The first layer that follows them is a session of
            // its own, so one presentation never turns from a sheet into a cover.
            if session.page == .settings(fromFirstLayer: false) {
                return .open(Open(id: id, page: .firstLayer, automatic: false))
            }
            var next = session
            next.page = .firstLayer
            next.confirmDiscard = false
            return .open(next)
        case var (.open(session), .follow(.settings, _)):
            if session.page == .firstLayer { session.page = .settings(fromFirstLayer: true) }
            return .open(session)
        case (_, .follow(.none, _)):
            return .closed
        default:
            return state
        }
    }

    var open: Open? { if case let .open(session) = self { return session } else { return nil } }
}

/// The covers and sheets the views put on screen for the presenter's sessions, each by session and
/// style, from the moment a view asks to show it until UIKit reports it gone. A sheet leaving and
/// the cover after it are two entries, so the sheet's dismissal never clears the cover.
struct CoverTracker: Equatable, Sendable {
    struct Key: Hashable, Sendable {
        let id: UUID
        let style: ConsentPresentationStyle
    }

    enum Phase: Equatable, Sendable {
        /// A view asked to present it and it has not appeared yet.
        case requested
        /// On screen.
        case shown
        /// Its session ended and it is animating away.
        case leaving
    }

    enum Event: Equatable, Sendable {
        case requested(Key)
        case appeared(Key)
        /// Its session closed, or now needs another presentation.
        case ended(Key)
        /// UIKit finished taking it away. `nil` clears every presentation that reached the screen.
        case dismissed(Key?)
        /// It never appeared.
        case failed(Key)
        /// The view that drew them went away.
        case hostGone
    }

    private(set) var phases: [Key: Phase] = [:]

    /// The one transition function.
    static func next(_ state: CoverTracker, _ event: Event) -> CoverTracker {
        var next = state
        switch event {
        case let .requested(key):
            if next.phases[key] == nil { next.phases[key] = .requested }
        case let .appeared(key):
            if next.phases[key] != .leaving { next.phases[key] = .shown }
        case let .ended(key):
            switch next.phases[key] {
            case .shown: next.phases[key] = .leaving
            case .requested: next.phases[key] = nil
            case .leaving, nil: break
            }
        case let .dismissed(key?):
            next.phases[key] = nil
        case .dismissed(nil):
            next.phases = next.phases.filter { $0.value == .requested }
        case let .failed(key):
            if next.phases[key] == .requested { next.phases[key] = nil }
        case .hostGone:
            next.phases = [:]
        }
        return next
    }

    /// Something of ours is on screen or animating away.
    var covering: Bool { phases.values.contains { $0 != .requested } }
    /// The session's presentation is on screen now.
    func onScreen(_ id: UUID) -> Bool { phases.contains { $0.key.id == id && $0.value == .shown } }
    /// Another presentation is still on screen or leaving, so `key` waits for it: UIKit drops a
    /// presentation started while another is being dismissed.
    func blocks(_ key: Key) -> Bool { phases.contains { $0.key != key && $0.value != .requested } }
}

/// Owns one native presentation and its draft. Keep one instance for the host's lifetime.
/// Storage work runs on a worker; observing and editing are confined to the main actor.
///
/// With ``autoPresent`` on, the presenter opens an owed prompt by itself once the core is ready,
/// once per owed prompt: a prompt the person answered or dismissed stays closed until the policy,
/// the reason or the requirement changes. With it off, nothing shows until ``presentPrompt()``.
@MainActor
public final class ConsentPresenter: ObservableObject {
    public let core: ConsentCore
    /// The draft behind the session: staged choices, the save and its revision check. The stock
    /// screens and an app-owned screen built on the headless blocks run the same one. Its changes
    /// are forwarded through this presenter's `objectWillChange`.
    let draft: ConsentDraft
    public var snapshot: ConsentSnapshot { draft.snapshot }
    /// The session the presenter has open. See ``PresenterSession``.
    @Published private(set) var session = PresenterSession.closed {
        didSet { if session != oldValue { sessionChanged(from: oldValue) } }
    }
    /// The open session's identity, or `nil` while nothing is open.
    public var presentationID: UUID? { session.open?.id }
    /// The open session shows privacy settings.
    public var preferences: Bool { if case .settings = session.open?.page { return true } else { return false } }
    public var pending: Bool { envelope?.busy ?? draft.isSaving }
    /// The action being committed while `pending`, so only its control shows progress.
    public var pendingAction: Action? { draft.savingAction.map(Action.init) }
    /// `true` once a commit has taken long enough to deserve a spinner.
    public var showProgress: Bool { draft.showProgress }
    public var errorCode: String? { draft.errorCode }
    /// The action behind `errorCode`, so a page can show the failure beside the control that
    /// failed; `nil` whenever there is no error.
    public var failedAction: Action? { draft.failedAction.map(Action.init) }
    public var stale: Bool { draft.isStale }
    public var categories: [OptionalConsentCategory: Bool] { draft.categoryChoices }
    public var choices: IABChoices { draft.choices }
    public var disclosure: IABPresentation? { draft.disclosure }
    /// The disclosure as rows, for the IAB pages.
    var iabRows: IABDraftHandle? { draft.iab }
    /// The person tried to leave settings with unsaved edits and is asked first.
    public var confirmDiscard: Bool {
        get { session.open?.confirmDiscard ?? false }
        set { send(.confirmDiscard(newValue)) }
    }
    public var onOutcome: ((ConsentPresenterOutcome) -> Void)?
    public var onAnnouncement: ((String) -> Void)?
    /// The covers and sheets on screen. See ``CoverTracker``.
    @Published private(set) var cover = CoverTracker()
    /// A cover or sheet is on screen, including while it animates away after ``onOutcome``.
    public var covering: Bool { cover.covering }
    /// How long a view's cover may take to appear before the presenter counts it as not shown.
    var presentTimeout: Duration = .seconds(6)
    /// How long a leaving cover may take to report its dismissal before it is counted as gone.
    var leaveTimeout: Duration = .seconds(3)
    private var coverTimers: [CoverTracker.Key: Task<Void, Never>] = [:]
    /// The wait before a prompt that could not be shown opens again; it doubles with each failure
    /// in a row, up to a minute.
    var retryBackoff: Duration = .seconds(2)
    /// Presentations in a row that never reached the screen, for the backoff before the next try.
    private var failedPresentations = 0
    /// While set, a prompt that opens by itself waits: the last one could not be shown.
    private var presentationRetry: Task<Void, Never>?
    /// Called once the cover or sheet has finished animating away. iOS will not show a system
    /// alert, such as App Tracking Transparency, over a presentation that is still leaving.
    public var onCoverDismissed: (() -> Void)?
    private var draftChanges: AnyCancellable?
    /// A contract-2 screen another runtime's session drives (React Native), or driven by the
    /// native policies session when `core.session != nil`. While set, the stock screens render
    /// its envelope instead of the legacy prompt.
    @Published public private(set) var envelope: ConsentEnvelopeSession?
    private var envelopeChanges: AnyCancellable?
    private var nativeEnvelopeController: NativeConsentEnvelopeController?
    /// A contract-2 session handed over while a commit ran. It shows once the commit settles.
    private var deferredEnvelope: ConsentEnvelopeSession?
    /// The host asked for the prompt before the core had a resolved policy. It opens once one is.
    private var promptWhenReady = false
    private var fromFirstLayer: Bool { session.open?.page == .settings(fromFirstLayer: true) }
    /// The owed prompt the person saw and closed, by its key. The key carries the core's
    /// `promptOwedSince`, so a prompt owed again never matches it: nothing has to clear it.
    private var suppressedPrompt: String?
    /// The open session shows the owed prompt (its first layer, or settings opened from it), not
    /// standing settings.
    private var sessionIsPrompt: Bool { presentationID != nil && (!preferences || fromFirstLayer) }
    private var lastIntent: Action?
    /// The owed notice the host asked for while ``autoPresent`` is off, by its key. A later notice
    /// needs its own request.
    @Published private var requestedNotice: String? = nil
    /// Open an owed prompt by itself. Turning it on presents a prompt that is already owed.
    @Published public var autoPresent: Bool {
        didSet { if autoPresent { presentIfOwed() } }
    }

    public enum Action {
        case accept, reject, save, acknowledge

        init(_ action: ConsentWriteAction) {
            switch action {
            case .acceptAll: self = .accept
            case .rejectAll: self = .reject
            case .save: self = .save
            case .acknowledge: self = .acknowledge
            }
        }

        var write: ConsentWriteAction {
            switch self {
            case .accept: return .acceptAll
            case .reject: return .rejectAll
            case .save: return .save
            case .acknowledge: return .acknowledge
            }
        }
    }

    /// Attach to a bootstrapped core. The presenter never installs a second engine.
    /// - Parameters:
    ///   - core: Native authority shared by the app's SDK gates.
    ///   - autoPresent: Open an owed prompt by itself. `false` waits for ``presentPrompt()``.
    public init(core: ConsentCore, autoPresent: Bool = true) {
        self.autoPresent = autoPresent
        self.core = core
        self.draft = ConsentDraft(core: core, load: false)
        // Views observe the presenter, so every change of the draft is announced as its own.
        draftChanges = draft.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }
        // A clean draft follows the record only while a session shows it: the first layer always,
        // standing settings once an unresolved policy resolves.
        draft.follows = { [weak self] wasPending, next in
            guard let self, self.presentationID != nil else { return false }
            return !self.preferences || wasPending && !next.policyPending
        }
        draft.onReceived = { [weak self] in
            guard let self else { return }
            // A request made before the policy resolved is answered once, by the first resolved policy.
            if self.promptWhenReady, self.snapshot.ready, !self.snapshot.policyPending {
                self.promptWhenReady = false
                self.presentPrompt()
            }
            self.presentIfOwed()
        }
        receive(core.snapshot())
        if let nativeSession = core.session {
            self.nativeEnvelopeController = NativeConsentEnvelopeController(
                session: nativeSession,
                presenter: self
            )
        }
    }

    /// Names the owed prompt. `promptOwedSince` moves whenever a prompt becomes owed again, so the
    /// same requirement owed again is a new prompt even when the snapshots between were coalesced.
    private var promptKey: String {
        "\(snapshot.resolution.fingerprint ?? ""):\(snapshot.promptRequirement.kind.rawValue):\(snapshot.promptRequirement.reason?.rawValue ?? ""):\(snapshot.promptOwedSince.map { String($0) } ?? "")"
    }

    /// Apply a published snapshot. Internal so a test can hand it a snapshot directly. The draft
    /// assigns state only when it differs: `@Published` announces every assignment, equal or not,
    /// and each announcement re-renders every observing view.
    func receive(_ next: ConsentSnapshot) { draft.receive(next) }

    /// Open an owed prompt now if ``autoPresent`` says so. Idempotent. A host calls it before it
    /// reports an outcome, so the prompt that follows is on screen first.
    func presentIfOwed() {
        guard envelope == nil, autoPresent, snapshot.ready, !snapshot.policyPending, snapshot.promptRequirement.kind == .choice,
              presentationID == nil, !pending, suppressedPrompt != promptKey, presentationRetry == nil else { return }
        send(.open(id: UUID(), page: .firstLayer, automatic: true))
        loadDraft()
    }

    /// End a session that opened by itself, because the host now drawing it opted out of
    /// auto-present and never asked for it. Nothing was decided or dismissed, so it reports no
    /// outcome and leaves the owed prompt owed: a host that auto-presents opens it again.
    func withdrawAutomaticSession() {
        // One the person can see is theirs now, whoever opened it.
        guard !pending, let open = session.open, open.automatic, !cover.onScreen(open.id) else { return }
        send(.close)
    }

    /// End a session a host asked for but could not put on screen. Nothing was decided or
    /// dismissed, so it reports no outcome.
    func withdrawSession() {
        guard !pending else { return }
        send(.close)
        if requestedNotice != nil { requestedNotice = nil }
    }

    /// Close the open session without a commit. Closing the prompt settles it; closing standing
    /// settings does not, so an owed prompt they covered is presented now.
    private func closeSession() {
        if sessionIsPrompt { suppressedPrompt = promptKey }
        // Closing a notice the host asked for ends that request; it stays owed for the next one.
        if presentationID == nil, requestedNotice != nil { requestedNotice = nil }
        send(.close)
        onOutcome?(.dismissed)
        presentIfOwed()
    }

    public var noticeVisible: Bool {
        if let envelope { return envelope.shows == .notice || envelope.shows == .persistentLinks }
        return snapshot.ready && !snapshot.policyPending && snapshot.promptRequirement.kind == .notice && presentationID == nil
            && (autoPresent || requestedNotice == promptKey)
    }
    public var isDirty: Bool { draft.isDirty }
    /// Preferences were opened from the first layer, so closing them returns there.
    public var returnsToFirstLayer: Bool { fromFirstLayer }
    public var iab: Bool { draft.isIAB }
    public var listUnavailable: Bool { draft.listUnavailable }
    /// Whether a partner's permitted legal bases are off, partly on or on in the current draft.
    public func partnerSelection(_ id: Int) -> IABVendorSelectionStatus {
        disclosure?.vendors[id]?.selectionStatus(vendorId: id, choices: choices) ?? .off
    }
    /// Human-readable summary of both permitted legal bases in the current draft, from the shared copy.
    public func partnerStatus(_ id: Int) -> String { statusText(partnerSelection(id)) }
    /// Whether a custom (non-IAB) partner's legal bases are off, partly on or on in the current draft.
    public func customPartnerSelection(_ id: String) -> IABVendorSelectionStatus {
        disclosure?.customVendors.first { $0.id == id }?.selectionStatus(choices: choices) ?? .off
    }
    /// The same summary for a custom partner.
    public func customPartnerStatus(_ id: String) -> String { statusText(customPartnerSelection(id)) }
    private func statusText(_ selection: IABVendorSelectionStatus) -> String { iabCopy.statusLabel(selection) }
    /// One custom partner's page, or `nil` when it is not in the current disclosure.
    func customVendor(_ id: String) -> IABCustomVendorContent? {
        disclosure.flatMap { IABCustomVendorContent($0, id: id) }
    }
    /// How the open session is shown: the first layer, and preferences opened from it, cover
    /// the screen; standing preferences are a sheet. `nil` while nothing is open.
    var presentationStyle: ConsentPresentationStyle? {
        guard presentationID != nil else { return nil }
        return preferences && !fromFirstLayer ? .sheet : .fullScreen
    }
    /// Only a clean standing preferences sheet may be swiped away. The first layer never can.
    var allowsInteractiveDismiss: Bool {
        if let envelope { return envelope.settings && !envelope.busy && envelope.screen.staged.isEmpty }
        return preferences && !isDirty && !pending
    }
    /// The IAB first layer's required sentences. `nil` outside IAB mode or before a list loads.
    var iabFirstLayer: IABFirstLayerContent? { iabRows?.firstLayer }
    /// The IAB preferences content. `nil` outside IAB mode or before a list loads.
    var iabPreferences: IABPreferencesContent? { iabRows?.preferences }
    /// One partner's page, or `nil` when the partner is not in the current disclosure.
    func iabVendor(_ id: Int) -> IABVendorContent? { iabRows?.details(vendorId: id) }
    /// The language every label is shown in. See ``ConsentDraft/language``.
    var copyLanguage: String { draft.language }
    /// The shared IAB copy in ``copyLanguage``.
    var iabCopy: IABCopy { draft.iabCopy }
    /// Category-mode copy in ``copyLanguage``. Hosts replace only the headline and introduction,
    /// through the theme.
    var copy: ConsentCopy { draft.copy }
    /// "Last changed" with the date in the copy's language, not the device's.
    func lastChanged(at epochMs: Int64) -> String { draft.lastChanged(at: epochMs) }
    /// Button labels: the IAB copy in IAB mode, the category-mode copy otherwise.
    var decisionLabels: DecisionLabels { draft.decisionLabels }
    public var offeredCategories: [ConsentCategory] { draft.displayedCategories }
    /// What the last refused commit means for the person; the retry is offered beside it. It stays
    /// set while a retry is in flight, so the footer does not reflow under the thumb, and clears
    /// only on success or a reload.
    public var errorMessage: String? { draft.errorMessage }
    /// Google's Additional Consent only takes effect while TCF purposes 1, 3 and 4 are consented;
    /// the core records every provider as off otherwise. The provider page says so in those
    /// purposes' own names, which is how the person saw them one page back.
    public var providerPrerequisitesMet: Bool { adTechProviderPurposeIds.isSubset(of: Set(choices.purposeConsents)) }
    public var providerPrerequisiteNames: [String] { adTechProviderPurposeIds.sorted().compactMap { disclosure?.list.purposes[$0]?.name } }

    /// Open standing privacy settings. A pending action keeps its original presentation.
    public func presentPreferences() {
        if let envelope { envelope.openSettings(); return }
        if let nativeEnvelopeController { nativeEnvelopeController.openSettings(); return }
        guard !pending, presentationID == nil else { return }
        send(.open(id: UUID(), page: .settings(fromFirstLayer: false), automatic: false))
        loadDraft()
    }
    /// Open an owed prompt. An owed notice shows as the notice card. Existing sessions keep
    /// their identity and draft. Asked before the core has a resolved policy, it opens once the
    /// policy resolves, if a prompt is owed then.
    public func presentPrompt() {
        guard envelope == nil, presentationID == nil, !pending else { return }
        draft.sync()
        guard snapshot.ready, !snapshot.policyPending else {
            promptWhenReady = true
            return
        }
        promptWhenReady = false
        if snapshot.promptRequirement.kind == .notice { requestedNotice = promptKey; return }
        guard snapshot.promptRequirement.kind == .choice else { return }
        send(.open(id: UUID(), page: .firstLayer, automatic: false))
        loadDraft()
    }
    /// Close only the session the host opened. Dirty drafts still require confirmation.
    public func requestClose(sessionID: UUID) {
        guard presentationID == sessionID else { return }
        requestClose()
    }
    public func customize() {
        if let envelope { envelope.openSettings(); return }
        guard !pending else { return }
        // Settings over the first layer. The draft is read either way, as it always was.
        send(.customize)
        loadDraft()
    }
    public func loadDraft() { draft.reset() }
    public func setCategory(_ category: OptionalConsentCategory, _ value: Bool) { draft.setCategory(category, value) }
    public func isRestricted(_ category: OptionalConsentCategory) -> Bool { draft.isRestricted(category) }
    public func edit(_ key: WritableKeyPath<IABChoices, [Int]>, id: Int, enabled: Bool) {
        draft.select(key, id: id, enabled: enabled)
    }
    public func editLI(purpose: Bool, id: Int, enabled: Bool) {
        draft.setLegitimateInterest(purpose: purpose, id: id, enabled: enabled)
    }
    /// Grant or withdraw a custom partner's consent or legitimate interest. Turning legitimate
    /// interest off is the objection; custom partners have no separate objection list.
    public func editCustom(_ key: WritableKeyPath<IABChoices, [String]>, id: String, enabled: Bool) {
        draft.select(key, id: id, enabled: enabled)
    }
    public func editProvider(id: Int, enabled: Bool) { draft.selectProvider(id: id, enabled: enabled) }
    public func requestClose() {
        if let envelope { envelope.closeSettings(); return }
        guard !pending else { return }
        if isDirty { confirmDiscard = true } else { discard() }
    }
    public func discard() {
        guard !pending else { return }
        if fromFirstLayer {
            send(.returnToFirstLayer)
            loadDraft()
        } else {
            closeSession()
        }
    }
    /// Show the screens for a contract-2 session in place of the core's prompt. Handed over while
    /// a commit runs, it shows once that commit settles.
    /// - Returns: `true` once the presenter has the session, now or after the commit; `false` is
    ///   never returned today, and a caller that gets it should hand the session over again.
    @discardableResult
    public func show(_ envelope: ConsentEnvelopeSession) -> Bool {
        guard !draft.isSaving else {
            deferredEnvelope = envelope
            return true
        }
        deferredEnvelope = nil
        self.envelope = envelope
        envelopeChanges = envelope.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }
        envelope.onChange = { [weak self, weak envelope] in
            guard let self, let envelope, self.envelope === envelope else { return }
            self.followEnvelope()
        }
        send(.confirmDiscard(false))
        followEnvelope()
        return true
    }

    /// Take the contract-2 screens down. The core's prompt shows again when it is owed.
    public func endEnvelope() {
        deferredEnvelope = nil
        guard envelope != nil else { return }
        envelope?.onChange = nil
        envelope = nil
        envelopeChanges = nil
        send(.close)
        presentIfOwed()
    }

    /// The first layer and settings opened from it cover the screen; settings the host asked
    /// for on their own are a sheet, as standing preferences are.
    private func followEnvelope() {
        guard let envelope else { return }
        switch envelope.shows {
        case .choice: send(.follow(.choice, newID: UUID()))
        case .settings: send(.follow(.settings, newID: UUID()))
        case .notice, .persistentLinks, .nothing: send(.follow(.none, newID: UUID()))
        }
    }

    // MARK: Session and cover machines

    private func send(_ event: PresenterSession.Event) {
        let next = PresenterSession.next(session, event)
        if next != session { session = next }
    }

    /// A presentation whose session closed, or that its session no longer uses, starts leaving.
    private func sessionChanged(from old: PresenterSession) {
        guard let was = old.open else { return }
        let key = CoverTracker.Key(id: was.id, style: was.style)
        if let now = session.open, now.id == was.id, now.style == was.style { return }
        apply(.ended(key))
    }

    private func apply(_ event: CoverTracker.Event) {
        let wasCovering = cover.covering
        let next = CoverTracker.next(cover, event)
        guard next != cover else { return }
        cover = next
        armCoverTimers()
        if wasCovering, !cover.covering { onCoverDismissed?() }
    }

    /// A requested presentation that may start has `presentTimeout` to appear; a leaving one has
    /// `leaveTimeout` to report its dismissal. Each timer ends with its phase.
    private func armCoverTimers() {
        var wanted: [CoverTracker.Key: CoverTracker.Phase] = [:]
        for (key, phase) in cover.phases {
            if phase == .leaving || phase == .requested && !cover.blocks(key) { wanted[key] = phase }
        }
        for (key, timer) in coverTimers where wanted[key] == nil {
            timer.cancel()
            coverTimers[key] = nil
        }
        for (key, phase) in wanted where coverTimers[key] == nil {
            let delay = phase == .leaving ? leaveTimeout : presentTimeout
            coverTimers[key] = Task { @MainActor [weak self] in
                try? await Task.sleep(for: delay)
                guard let self, !Task.isCancelled else { return }
                self.coverTimers[key] = nil
                if phase == .leaving { self.apply(.dismissed(key)) } else { self.presentationFailed(key) }
            }
        }
    }

    /// The cover or sheet for the open session never appeared: the app is already presenting
    /// something, or the view is not in a window. Nothing reached the person, so the session closes
    /// with no outcome and the prompt stays owed; one that opened by itself tries again after a
    /// backoff that doubles up to a minute.
    private func presentationFailed(_ key: CoverTracker.Key) {
        apply(.failed(key))
        guard let open = session.open, open.id == key.id, open.style == key.style, !pending else { return }
        let automatic = open.automatic
        send(.close)
        guard automatic else { return }
        failedPresentations += 1
        let delay = min(retryBackoff * (1 << min(failedPresentations - 1, 6)), .seconds(60))
        presentationRetry?.cancel()
        presentationRetry = Task { @MainActor [weak self] in
            try? await Task.sleep(for: delay)
            guard let self, !Task.isCancelled else { return }
            self.presentationRetry = nil
            self.presentIfOwed()
        }
    }

    /// Whether a view may put the open session's presentation in `style` on screen now: not while
    /// another of ours is still on screen or leaving.
    func mayPresent(_ id: UUID, style: ConsentPresentationStyle) -> Bool {
        !cover.blocks(CoverTracker.Key(id: id, style: style))
    }

    /// A view is about to present the open session. Called only while its scene is active.
    func coverRequested(_ id: UUID, style: ConsentPresentationStyle) {
        guard session.open?.id == id else { return }
        apply(.requested(CoverTracker.Key(id: id, style: style)))
    }

    /// The presentation of `id` in `style` appeared.
    func coverAppeared(_ id: UUID, style: ConsentPresentationStyle) {
        failedPresentations = 0
        apply(.appeared(CoverTracker.Key(id: id, style: style)))
        // A late appearance of a session that has since closed is still on screen until dismissed.
        if session.open?.id != id { apply(.ended(CoverTracker.Key(id: id, style: style))) }
    }

    /// The presentation of `id` in `style` finished animating away.
    func coverDismissed(_ id: UUID, style: ConsentPresentationStyle) {
        apply(.dismissed(CoverTracker.Key(id: id, style: style)))
    }

    /// The view drawing the presentations went away; nothing of it is on screen.
    func coverHostGone() { apply(.hostGone) }

    /// The open session's presentation appeared. For a host that draws one presentation at a time.
    func coverAppeared() {
        guard let open = session.open else { return }
        coverAppeared(open.id, style: open.style)
    }

    /// Everything of ours finished animating away. For a host that draws one presentation at a time.
    func coverDismissed() {
        let wasCovering = cover.covering
        apply(.dismissed(nil))
        // Told even when nothing was tracked, as before: the host's cover is gone.
        if !wasCovering { onCoverDismissed?() }
    }
    public func retry() {
        guard let lastIntent else { return }
        commit(lastIntent)
    }
    public func refresh() { draft.refresh() }
    /// Commit through native intents. Accept and Reject never build selection loops in UI.
    public func commit(_ action: Action) {
        guard !pending, !stale else { return }
        if case .save = action, !isDirty, snapshot.promptRequirement.kind == .none {
            closeSession()
            return
        }
        let session = presentationID
        // The prompt the person acted on. A requirement that changes while the commit runs is a new one.
        let handled = promptKey
        // A notice is shown without a session; a session shows the prompt or standing settings.
        let shownPrompt = session == nil || sessionIsPrompt
        lastIntent = action
        draft.commit(action.write) { [self] ok, message in
            // A contract-2 session handed over meanwhile takes over now.
            defer { if let deferred = deferredEnvelope { show(deferred) } }
            guard presentationID == session else { presentIfOwed(); return }
            if ok {
                if shownPrompt { suppressedPrompt = handled }
                send(.close)
                onAnnouncement?(message)
                onOutcome?(.saved)
                // Snapshots that arrived while the commit ran were not acted on; the current one is.
                presentIfOwed()
            } else {
                onAnnouncement?(message)
            }
        }
    }
}
