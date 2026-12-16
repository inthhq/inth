#if canImport(InthCore)
@_spi(InthInternal) import InthCore
#endif
import Combine
import Foundation

/// The compact outcome delivered to a native host. A dismissal records no decision.
public enum ConsentPresenterOutcome: Sendable { case saved, dismissed }

/// What the presenter has open: nothing, or one session with its page. One value, so a page
/// without a session, or settings "from the first layer" without one under them, cannot be
/// represented.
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

        /// How it is drawn as a full page: the first layer and settings opened from it cover the
        /// screen; standing settings are a sheet.
        var style: ConsentPresentationStyle { style(card: false) }

        /// How it is drawn when the app chose the card: the first layer is a card over the app,
        /// and settings opened from it still cover the screen. Only the card's first layer and its
        /// settings trade styles within one session.
        func style(card: Bool) -> ConsentPresentationStyle {
            switch page {
            case .firstLayer: card ? .card : .fullScreen
            case .settings(fromFirstLayer: true): .fullScreen
            case .settings(fromFirstLayer: false): .sheet
            }
        }
    }

    /// What the envelope's screen shows, as far as the presenter draws it.
    enum EnvelopeSurface: Equatable, Sendable { case choice, settings, none }

    enum Event: Equatable, Sendable {
        case close
        /// Follow the envelope. `newID` names the session it needs when there is none, or when
        /// the open one is drawn in another style; `automatic` says nobody asked for it.
        case follow(EnvelopeSurface, newID: UUID, automatic: Bool)
    }

    /// The one transition function.
    static func next(_ state: PresenterSession, _ event: Event) -> PresenterSession {
        switch (state, event) {
        case (_, .close):
            return .closed
        case let (.closed, .follow(.choice, id, automatic)):
            return .open(Open(id: id, page: .firstLayer, automatic: automatic))
        case let (.closed, .follow(.settings, id, _)):
            return .open(Open(id: id, page: .settings(fromFirstLayer: false), automatic: false))
        case let (.open(session), .follow(.choice, id, automatic)):
            // Standing settings are a sheet. The first layer that follows them is a session of
            // its own, so one presentation never turns from a sheet into a cover.
            if session.page == .settings(fromFirstLayer: false) {
                return .open(Open(id: id, page: .firstLayer, automatic: automatic))
            }
            var next = session
            next.page = .firstLayer
            return .open(next)
        case var (.open(session), .follow(.settings, _, _)):
            if session.page == .firstLayer { session.page = .settings(fromFirstLayer: true) }
            return .open(session)
        case (_, .follow(.none, _, _)):
            return .closed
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

/// Owns one native presentation. Keep one instance for the host's lifetime.
///
/// The screens follow the policy envelope: the core's own policy session, through
/// ``NativeConsentEnvelopeController``, or a session another runtime hands over with ``show(_:)``.
/// With ``autoPresent`` on, the presenter opens an owed first layer or notice by itself once the
/// core has a policy. With it off, nothing shows until ``presentPrompt()``. A presenter made
/// before its core started follows the core's session once it starts.
@MainActor
public final class ConsentPresenter: ObservableObject {
    public let core: ConsentCore
    /// The core's snapshot and the copy in its language. Its changes are forwarded through this
    /// presenter's `objectWillChange`.
    let draft: ConsentDraft
    public var snapshot: ConsentSnapshot { draft.snapshot }
    /// The session the presenter has open. See ``PresenterSession``.
    @Published private(set) var session = PresenterSession.closed {
        didSet { if session != oldValue { sessionChanged(from: oldValue) } }
    }
    /// How the app draws the first layer and the notice. The `.inth(...)` modifier sets it from its
    /// theme's ``ConsentTheme/presentation``.
    var presentation: ConsentTheme.Presentation = .fullPage
    private func style(of open: PresenterSession.Open) -> ConsentPresentationStyle { open.style(card: presentation == .card) }
    /// The open session's identity, or `nil` while nothing is open.
    public var presentationID: UUID? { session.open?.id }
    /// The open session shows privacy settings.
    public var preferences: Bool { if case .settings = session.open?.page { return true } else { return false } }
    /// A decision is being sent to the policy session, or the TCF second layer's save runs.
    public var pending: Bool { (envelope?.busy ?? false) || draft.isSaving }
    /// How each session, and each notice, the core's own session drove ended. Sessions handed
    /// over with ``show(_:)`` report through the runtime that drives them.
    public var onOutcome: ((ConsentPresenterOutcome) -> Void)?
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
    /// The policy envelope the screens render: the core's session's, or one another runtime
    /// handed over.
    @Published public private(set) var envelope: ConsentEnvelopeSession?
    /// The opt-out confirmation is on screen: ``optOut(uiSource:)`` recorded an opt-out the
    /// policies session honors. The stock host draws it over the app.
    @Published public internal(set) var optOutConfirmation = false
    private var envelopeChanges: AnyCancellable?
    private var nativeEnvelopeController: NativeConsentEnvelopeController?
    private var fromFirstLayer: Bool { session.open?.page == .settings(fromFirstLayer: true) }
    /// The host asked for the prompt, or for settings, before the core's session had a policy.
    private var promptWhenReady = false
    private var preferencesWhenReady = false
    /// The host asked for the owed first layer; it opens even with ``autoPresent`` off.
    private var promptRequested = false
    /// The host asked for the owed notice; it shows even with ``autoPresent`` off.
    @Published private var noticeRequested = false
    /// The person closed the owed notice, recording nothing. It stays closed until the host asks
    /// for it again, or the notice is settled.
    @Published private var noticeDismissed = false
    /// A decision or acknowledgement was recorded since the open session or notice began.
    private var recorded = false
    /// A decision or acknowledgement from these screens is on its way to the core's session.
    private var deciding = false
    /// The surface last followed, so a notice that goes away reports how it ended.
    private var lastShows: ConsentEnvelopeSession.Shows?
    /// Settings were opened from a notice that is still owed.
    private var settingsOverNotice = false
    /// The next close reports no outcome: the session was withdrawn, not answered or dismissed.
    private var silentClose = false
    /// The person closed a first layer that does not block the app, recording nothing. It stays
    /// closed until the host asks for it again, or the choice it owed is settled.
    private var firstLayerDismissed = false
    /// Open an owed prompt by itself. Turning it on presents a prompt that is already owed.
    @Published public var autoPresent: Bool {
        didSet { if autoPresent { followEnvelope() } }
    }

    /// Attach to a core. The presenter never installs a second engine. A core that has not
    /// started yet is followed once it starts.
    /// - Parameters:
    ///   - core: Native authority shared by the app's SDK gates.
    ///   - autoPresent: Open an owed prompt by itself. `false` waits for ``presentPrompt()``.
    public init(core: ConsentCore, autoPresent: Bool = true) {
        self.autoPresent = autoPresent
        self.core = core
        self.draft = ConsentDraft(core: core, load: false)
        draftChanges = draft.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }
        // Each snapshot reaches the host's own observers (a `ConsentPrompt` holding the prompt
        // for App Tracking Transparency) before the presenter acts on it here.
        draft.onReceived = { [weak self] in
            self?.attachNativeSession()
            self?.followAskAgain()
            self?.followEnvelope()
        }
        draft.receive(core.snapshot())
        attachNativeSession()
        followAskAgain()
    }

    /// The core owes a choice its policy session does not: the saved IAB decision no longer
    /// stands under the policy's publisher restrictions. The first layer shows for it.
    private func followAskAgain() {
        nativeEnvelopeController?.asksAgain = snapshot.promptRequirement == PromptRequirement(kind: .choice, reason: .policyChanged)
    }

    /// Follow the core's policy session, once it has one.
    private func attachNativeSession() {
        guard nativeEnvelopeController == nil, let nativeSession = core.session else { return }
        // Attached once it is held here, so the first envelope it pushes is already its own.
        let controller = NativeConsentEnvelopeController(session: nativeSession)
        nativeEnvelopeController = controller
        controller.attach(self)
        if preferencesWhenReady {
            preferencesWhenReady = false
            presentPreferences()
        }
    }

    /// The envelope comes from the core's own session, not from another runtime.
    private var envelopeIsNative: Bool {
        guard let envelope else { return false }
        return envelope === nativeEnvelopeController?.currentEnvelopeSession
    }

    /// Open an owed prompt now if ``autoPresent`` says so. Idempotent.
    func presentIfOwed() { followEnvelope() }

    /// End a session that opened by itself, because the host now drawing it opted out of
    /// auto-present and never asked for it. Nothing was decided or dismissed, so it reports no
    /// outcome and leaves the owed prompt owed: a host that auto-presents opens it again.
    func withdrawAutomaticSession() {
        // One the person can see is theirs now, whoever opened it.
        guard !pending, let open = session.open, open.automatic, !cover.onScreen(open.id) else { return }
        closeSilently()
    }

    /// End a session a host asked for but could not put on screen. Nothing was decided or
    /// dismissed, so it reports no outcome.
    func withdrawSession() {
        guard !pending else { return }
        closeSilently()
        if noticeRequested { noticeRequested = false }
    }

    private func closeSilently() {
        promptRequested = false
        guard session != .closed else { return }
        silentClose = true
        send(.close)
        silentClose = false
    }

    /// The notice is on screen. Persistent links are not drawn over the app.
    public var noticeVisible: Bool {
        guard let envelope, envelope.shows == .notice, !noticeDismissed else { return false }
        return !envelopeIsNative || autoPresent || noticeRequested
    }
    /// Preferences were opened from the first layer, so closing them returns there.
    public var returnsToFirstLayer: Bool { fromFirstLayer }
    /// How the open session is shown: the first layer, and preferences opened from it, cover
    /// the screen; standing preferences are a sheet. `nil` while nothing is open.
    var presentationStyle: ConsentPresentationStyle? { session.open.map(style(of:)) }
    /// Only clean standing settings may be swiped away. The first layer never can.
    var allowsInteractiveDismiss: Bool {
        guard let envelope else { return false }
        return envelope.settings && !pending && envelope.screen.staged.isEmpty && !(iabSettings != nil && draft.isDirty)
    }
    /// The shared IAB copy in the core's language. See ``ConsentDraft/language``.
    var iabCopy: IABCopy { draft.iabCopy }
    /// Category-mode copy in the core's language.
    var copy: ConsentCopy { draft.copy }
    /// The IAB TCF first layer's required disclosure: what the partners do, how many there are,
    /// the purposes and stacks they use, legitimate interest, scope and withdrawal. The envelope
    /// carries none of it, so the stock first layer draws it from the core's vendor list. `nil`
    /// outside an IAB TCF policy, before a list loads, and on a notice.
    var iabFirstLayer: IABFirstLayerContent? {
        guard envelope?.screen.surface == .choice else { return nil }
        return draft.iab?.firstLayer
    }

    /// The TCF second layer: the IAB side of the draft while the core's own policy session shows
    /// an IAB TCF policy and its vendor list has loaded. The envelope's purpose switches stand for
    /// Inth categories; TCF asks for its purposes, legitimate interest, special features, stacks
    /// and partners instead, so settings draw these and the decisions save through the core's
    /// IAB commit, which writes the TC String and the AC string with the record. `nil` under any
    /// other policy, and for a session another runtime drives.
    var iabSettings: IABDraftHandle? {
        guard envelopeIsNative else { return nil }
        return draft.iab
    }

    /// The partner count on the first layer was pressed: settings open on the vendor list.
    @Published var partnersRequested = false

    /// Open settings on the vendor list, from the first layer's partner count.
    public func openPartners() {
        guard !pending else { return }
        partnersRequested = true
        if let envelope { envelope.openSettings() } else { presentPreferences() }
    }

    /// A decision on the first layer or in settings. Under a TCF second layer, Accept all and
    /// Reject all save through the core's IAB commit; anything else goes to the session as pressed.
    func decide(_ control: ConsentEnvelopeScreen.Control, source: ConsentEnvelopeSource) {
        guard let envelope else { return }
        guard iabSettings != nil, control.kind == "accept-all" || control.kind == "reject-all" else {
            envelope.press(control, source: source)
            return
        }
        commitIAB(control.kind == "accept-all" ? .acceptAll : .rejectAll)
    }

    struct SettingsDecision {
        let kind: String
        let label: String
        let perform: @MainActor () -> Void
    }

    /// Once a choice is recorded the policy drops its first-layer controls. Native TCF
    /// settings can still replace that choice through the same IAB commit as the banner.
    var settingsDecisions: [SettingsDecision] {
        guard let screen = envelope?.screen else { return [] }
        let controls = screen.decisions
        guard controls.isEmpty, screen.firstLayer == nil, iabSettings != nil else {
            return controls.map { control in
                SettingsDecision(kind: control.kind, label: screen.label(control)) { [weak self] in
                    self?.decide(control, source: .dialog)
                }
            }
        }
        let labels = draft.decisionLabels
        func decision(_ kind: String, _ fallback: String, _ action: ConsentWriteAction) -> SettingsDecision {
            let label = screen.string("control.\(kind)")
            return SettingsDecision(kind: kind, label: label.isEmpty ? fallback : label) { [weak self] in
                guard let self, self.iabSettings != nil else { return }
                self.commitIAB(action)
            }
        }
        return [decision("reject-all", labels.rejectAll, .rejectAll), decision("accept-all", labels.acceptAll, .acceptAll)]
    }

    /// Save settings: the staged TCF selection under a TCF second layer, else the envelope's
    /// staged switches.
    func saveSettings() {
        if iabSettings != nil { commitIAB(.save) } else { envelope?.save() }
    }

    /// The last TCF save was refused, and why, for the line above the footer.
    var iabFailure: String? { iabSettings == nil ? nil : draft.errorMessage }

    /// Record a TCF decision through the core, which builds the TC String from the staged
    /// selection (Save), every disclosed partner's bases (Accept all) or none (Reject all), and
    /// sends it with the decision. Settings close once it is stored.
    private func commitIAB(_ action: ConsentWriteAction) {
        guard let envelope, !pending else { return }
        // Another screen recorded a decision: a blanket choice replaces it anyway, a Save waits
        // for the person to look again.
        if draft.isStale, action != .save { draft.reset() }
        guard !draft.isStale else { return }
        draft.savesCategoriesWithIAB = false
        envelopeDeciding()
        draft.save(action) { [weak self, weak envelope] ok in
            guard let self else { return }
            self.envelopeDecided(ok)
            guard ok, let envelope else { return }
            // Read the session now, so settings close onto what it shows after the save, not
            // onto the first layer it showed before.
            self.nativeEnvelopeController?.sync()
            if envelope.settings { envelope.closeSettings() }
        }
    }

    /// Open privacy settings: over the first layer while it is open, else standing settings.
    /// Asked before the core has started, they open once it has.
    public func presentPreferences() {
        if let envelope { envelope.openSettings(); return }
        if let nativeEnvelopeController { nativeEnvelopeController.openSettings(); return }
        preferencesWhenReady = true
    }
    /// Open an owed prompt. An owed notice shows as its full page. Asked before the core has a
    /// policy, it opens once the policy arrives, if a prompt is owed then.
    public func presentPrompt() {
        guard presentationID == nil, !pending else { return }
        guard let envelope else {
            promptWhenReady = true
            return
        }
        promptWhenReady = false
        switch envelope.shows {
        case .choice:
            firstLayerDismissed = false
            promptRequested = true
            followEnvelope()
        case .notice:
            noticeDismissed = false
            noticeRequested = true
        case .settings, .persistentLinks, .nothing:
            break
        }
    }
    /// Close only the session the host opened.
    public func requestClose(sessionID: UUID) {
        guard presentationID == sessionID else { return }
        requestClose()
    }
    /// Settings over the first layer.
    public func customize() { envelope?.openSettings() }
    /// Close settings, or the first layer when its policy lets the person close it (see
    /// ``ConsentEnvelopeScreen/firstLayerClose``). A blocking first layer does not close.
    public func requestClose() {
        guard let envelope else { return }
        if envelope.settings {
            guard !pending else { return }
            // Closing settings drops what was staged in them, the TCF selection too.
            if iabSettings != nil { draft.reset() }
            partnersRequested = false
            envelope.closeSettings()
            return
        }
        switch envelope.screen.firstLayerClose {
        case .control: envelope.dismiss()
        case .dismiss: if noticeVisible { dismissNotice() } else { dismissFirstLayer() }
        case .none: break
        }
    }

    /// Close the owed notice, recording nothing. It reports ``ConsentPresenterOutcome/dismissed``
    /// and does not show again by itself until the host calls ``presentPrompt()``.
    func dismissNotice() {
        guard !pending, noticeVisible, envelope?.screen.firstLayerClose == .dismiss else { return }
        noticeDismissed = true
        noticeRequested = false
        if envelopeIsNative { report(.dismissed) }
    }

    /// Close a first layer that does not block the app, recording nothing. The choice stays owed:
    /// the presenter reports ``ConsentPresenterOutcome/dismissed`` and does not open it again by
    /// itself until the host calls ``presentPrompt()``.
    func dismissFirstLayer() {
        guard !pending, session.open?.page == .firstLayer, envelope?.screen.firstLayerClose == .dismiss else { return }
        firstLayerDismissed = true
        promptRequested = false
        send(.close)
    }

    /// Show the screens for a session another runtime drives, such as React Native, in place of
    /// the core's own. Returns `true` once the presenter has the session.
    @discardableResult
    public func show(_ envelope: ConsentEnvelopeSession) -> Bool {
        // The core's own session does not take the screens back from another runtime's.
        if let current = self.envelope, current !== envelope,
           envelope === nativeEnvelopeController?.currentEnvelopeSession {
            return false
        }
        self.envelope = envelope
        envelopeChanges = envelope.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }
        envelope.onChange = { [weak self, weak envelope] in
            guard let self, let envelope, self.envelope === envelope else { return }
            self.followEnvelope()
        }
        followEnvelope()
        return true
    }

    /// Take another runtime's screens down. The core's own session takes them back.
    public func endEnvelope() {
        guard let envelope, !envelopeIsNative else { return }
        envelope.onChange = nil
        self.envelope = nil
        envelopeChanges = nil
        closeSilently()
        if let native = nativeEnvelopeController?.currentEnvelopeSession { show(native) }
    }

    /// These screens sent the core's session a decision or acknowledgement. A session that closes
    /// while it is on its way closed because of it.
    func envelopeDeciding() { deciding = true }

    /// The decision these screens sent was recorded, or refused. One whose session already closed
    /// was counted then.
    func envelopeDecided(_ recorded: Bool) {
        deciding = false
        if recorded, presentationID != nil || noticeVisible { self.recorded = true }
    }

    /// Open, move or close the session to match what the envelope shows. The first layer the
    /// core's own session owes opens by itself only with ``autoPresent`` on, or once asked for.
    private func followEnvelope() {
        guard let envelope else { return }
        let shows = envelope.shows
        let native = envelopeIsNative
        if promptWhenReady {
            promptWhenReady = false
            if shows == .choice { promptRequested = true }
            if shows == .notice { noticeRequested = true }
        }
        // A notice that goes away was acknowledged or closed. Settings opened from it keep the
        // notice's episode open: closing them unanswered brings the notice back, and the settings
        // session reports how they ended otherwise.
        let previous = lastShows
        let noticeEnded = native && previous == .notice && shows != .notice && shows != .settings
            && session == .closed && (autoPresent || noticeRequested)
        if previous == .notice, shows == .settings { settingsOverNotice = true }
        if shows != .settings, shows != .notice { settingsOverNotice = false }
        if shows != .notice, shows != .settings, noticeRequested { noticeRequested = false }
        // Settled before the outcome callback runs, so a host that presents again from it does not
        // see this transition a second time.
        lastShows = shows
        if noticeEnded { report(recorded || deciding ? .saved : .dismissed) }
        // The choice or notice the person closed is settled or gone; a later one opens as usual.
        if shows != .choice, shows != .settings { firstLayerDismissed = false }
        if shows != .notice, shows != .settings, noticeDismissed { noticeDismissed = false }
        switch shows {
        case .choice:
            // Closed by the person: it stays closed until the host asks for it again.
            if session == .closed, firstLayerDismissed, !promptRequested { return }
            let asked = promptRequested || !native
            // One that opens by itself waits for the snapshot that owes it, so a host that holds the
            // prompt on that snapshot has held it first.
            let owed = snapshot.ready && !snapshot.policyPending && snapshot.promptRequirement.kind == .choice
            guard session != .closed || asked || autoPresent && presentationRetry == nil && owed else { return }
            send(.follow(.choice, newID: UUID(), automatic: !asked))
            promptRequested = false
        case .settings:
            send(.follow(.settings, newID: UUID(), automatic: false))
        case .notice, .persistentLinks, .nothing:
            send(.follow(.none, newID: UUID(), automatic: false))
        }
    }

    private func report(_ outcome: ConsentPresenterOutcome) {
        recorded = false
        deciding = false
        onOutcome?(outcome)
    }

    // MARK: Session and cover machines

    private func send(_ event: PresenterSession.Event) {
        let next = PresenterSession.next(session, event)
        if next != session { session = next }
    }

    /// A presentation whose session closed, or that its session no longer uses, starts leaving.
    /// A session the core's own session drove reports how it ended.
    private func sessionChanged(from old: PresenterSession) {
        guard let was = old.open else { return }
        // A session ends when it closes or another takes its place, as a first layer owed behind
        // standing settings does when they close.
        // Settings closed back onto their unanswered notice end nothing: the notice is still owed.
        let backToNotice = settingsOverNotice && envelope?.shows == .notice
        if session.open?.id != was.id, !silentClose, !backToNotice, envelope == nil || envelopeIsNative {
            report(recorded || deciding ? .saved : .dismissed)
        }
        let key = CoverTracker.Key(id: was.id, style: style(of: was))
        if let now = session.open, now.id == was.id, style(of: now) == style(of: was) { return }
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
        guard let open = session.open, open.id == key.id, style(of: open) == key.style, !pending else { return }
        let automatic = open.automatic
        closeSilently()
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
        coverAppeared(open.id, style: style(of: open))
    }

    /// Everything of ours finished animating away. For a host that draws one presentation at a time.
    func coverDismissed() {
        let wasCovering = cover.covering
        apply(.dismissed(nil))
        // Told even when nothing was tracked, as before: the host's cover is gone.
        if !wasCovering { onCoverDismissed?() }
    }
}
