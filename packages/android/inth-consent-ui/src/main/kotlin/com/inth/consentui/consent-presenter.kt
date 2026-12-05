package com.inth.consentui

import androidx.compose.runtime.*
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.inth.consentui.generated.ConsentCopy
import com.inth.consentui.generated.IabCopy
import com.inth.consentui.headless.ConsentWriteAction
import com.inth.consentui.headless.ConsentDraft
import com.inth.consentui.headless.IabDraftHandle
import com.inth.consentui.headless.OptOutLinkVariant
import com.inth.consentui.headless.OptOutReceipt
import com.inth.consentui.headless.PrivacyChoicesLinkAction
import com.inth.consentui.headless.PrivacyChoicesLinkState
import com.inth.consentui.headless.initialIabChoices
import com.inth.core.*
import com.inth.core.iab.*
import com.inth.core.model.*
import com.inth.core.policy.OptOutLock
import com.inth.core.policy.ResolvedOptOutState
import kotlinx.coroutines.*
import java.util.UUID

/** Compact host outcome. DISMISSED always means no decision. */
enum class ConsentPresenterOutcome { SAVED, DISMISSED }

/**
 * One host-owned native session. Retain through activity recreation with ViewModelStore.
 *
 * With [autoPresent] on, the presenter opens an owed prompt by itself once the core is ready,
 * once per owed prompt: a prompt the person answered or dismissed stays closed until the policy,
 * the reason or the requirement changes. With it off, nothing shows until [presentPrompt].
 */
class ConsentPresenter(val core: ConsentCore, autoPresent: Boolean = true) : ViewModel() {
    /** Open an owed prompt by itself. Turning it on presents a prompt that is already owed. */
    var autoPresent: Boolean
        get() = autoPresentState
        set(value) { autoPresentState = value; if (value) presentIfOwed() }
    private var autoPresentState by mutableStateOf(autoPresent)
    /**
     * The draft behind the session: staged choices, the save and its revision check. The stock
     * screens and an app-owned screen built on `com.inth.consentui.headless` run the same one.
     */
    internal val draft = ConsentDraft(core, viewModelScope, Dispatchers.IO, load = false)
    val snapshot get() = draft.snapshot
    /** Everything this presenter has open or remembers, moved only by [PresenterState.next]. */
    internal var state by mutableStateOf(PresenterState()); private set
    private fun send(event: PresenterEvent) { state = state.next(event) }
    private val open: PresenterSession.Open? get() = state.session as? PresenterSession.Open
    /** The open session, by id, or null when none is open. */
    val presentationID: String? get() = open?.id
    /** The open session shows settings. */
    val preferences: Boolean get() = open?.layer.let { it == PresenterSession.Layer.SETTINGS_FROM_FIRST || it == PresenterSession.Layer.STANDING_SETTINGS }
    /** The session that just ended closed from settings with a save. */
    internal val endedInSettings: Boolean get() = state.endedInSettings
    /** A write runs: the envelope waits on an answer, or the draft saves or changes an opt-out. */
    val pending get() = (envelope?.busy == true) || draft.work != com.inth.consentui.headless.DraftWork.Idle
    /**
     * A contract-2 screen driven either by the native [ConsentCore.session] or by another
     * runtime's session (React Native via [show]). While set, the stock screens render its
     * envelope controls, rights links, and server wording slots through one shared set of views.
     */
    var envelope by mutableStateOf<ConsentEnvelopeSession?>(null); private set
    private var externalEnvelope: ConsentEnvelopeSession? = null
    private var nativeEnvelopeSession: ConsentEnvelopeSession? = null
    private lateinit var nativeEnvelope: NativeEnvelopeController
    /** The action being committed while [pending], so only its control shows progress. */
    val pendingAction get() = draft.savingAction?.let(::action)
    /** `true` once a commit has taken long enough to deserve a spinner. */
    val showProgress get() = draft.showProgress
    val errorCode get() = draft.errorCode
    /** The action behind [errorCode], so a page can show the failure beside the control that failed; null whenever there is no error. */
    val failedAction get() = draft.failedAction?.let(::action)
    val stale get() = draft.isStale
    val categories get() = draft.categoryChoices
    val choices get() = draft.choices
    val disclosure get() = draft.disclosure
    /**
     * The disclosure as rows, for the IAB pages. Under a policies session the first layer's partner
     * count opens the partner pages, but Save sends only the session's own controls, so their
     * switches there are read-only rather than dropped on Save.
     */
    internal val iabRows get() = disclosure?.let { IabDraftHandle(draft, it, readOnly = envelope != null) }
    /** The confirmation to discard unsaved changes is on screen. */
    var confirmDiscard: Boolean
        get() = state.overlay == PresenterOverlay.ConfirmDiscard
        set(value) {
            if (value) send(PresenterEvent.ShowOverlay(PresenterOverlay.ConfirmDiscard))
            else if (state.overlay == PresenterOverlay.ConfirmDiscard) send(PresenterEvent.HideOverlay)
        }
    val announcement get() = draft.announcement
    val announcementSequence get() = draft.announcementSequence
    var onOutcome: ((ConsentPresenterOutcome) -> Unit)? = null
    /**
     * The owed prompt the person saw and closed, by its key. The key carries the core's
     * `promptOwedSince`, so a prompt owed again never matches it: nothing has to clear it.
     */
    private val suppressed: String? get() = state.suppressed
    /** The owed notice the host asked for while [autoPresent] is off, by its key; a later notice needs its own request. */
    private val requestedNotice: String? get() = state.requestedNotice
    /** The open session shows the owed prompt (its first layer, or settings opened from it), not standing settings. */
    private val sessionIsPrompt get() = state.session.isPrompt
    private var lastAction: Action? = null

    enum class Action { ACCEPT, REJECT, SAVE, ACKNOWLEDGE }
    private fun action(action: ConsentWriteAction) = when (action) {
        ConsentWriteAction.ACCEPT_ALL -> Action.ACCEPT; ConsentWriteAction.REJECT_ALL -> Action.REJECT
        ConsentWriteAction.SAVE -> Action.SAVE; ConsentWriteAction.ACKNOWLEDGE -> Action.ACKNOWLEDGE
    }
    init {
        // A clean draft follows the record only while a session shows it: the first layer always,
        // standing settings once an unresolved policy resolves.
        draft.follows = { wasPending, next -> presentationID != null && (!preferences || wasPending && !next.policyPending) }
        // Nothing owed ends the episode: the next owed prompt presents even if it looks like an old one.
        draft.onReceived = ::presentIfOwed
        draft.receive(core.snapshot())
        nativeEnvelope = NativeEnvelopeController(
            session = core.session,
            scope = viewModelScope,
            io = Dispatchers.IO,
            onSession = { next ->
                nativeEnvelopeSession = next
                if (externalEnvelope == null) {
                    bindEnvelope(next)
                }
            },
            onOutcome = ::onNativeEnvelopeSettled,
            onDecisionStarted = { if (externalEnvelope == null) send(PresenterEvent.DecisionStarted(promptKey)) },
            onCloseSettings = {
                if (externalEnvelope == null && preferences) {
                    discard()
                }
            },
        )
    }
    /**
     * Names the owed prompt. `promptOwedSince` moves whenever a prompt becomes owed again, so the
     * same requirement owed again is a new prompt even when the snapshots between were coalesced.
     */
    private val promptKey get() = "${snapshot.resolution.fingerprint}:${snapshot.promptRequirement.acknowledge}:${snapshot.promptRequirement.reason}:${snapshot.promptOwedSince}"
    val iab get() = draft.isIab
    /**
     * Under an IAB TCF policy on the native policies session, the stock screens draw the TCF
     * second layer and take Accept all, Reject all and Save through the draft, so the core saves
     * the TC String and the AC string with each. The session's other controls stay its own.
     */
    internal val tcfDraft: Boolean get() = iab && envelope != null && externalEnvelope == null
    /**
     * The policy's `appearance`: from the contract-2 screen on show, or from the core's policy when
     * no screen does. An external screen that carries none draws the stock look.
     */
    /**
     * The backend's `branding` for the provider tag: the contract-2 screen's, else the core's
     * snapshot's. Null until a backend names one, which shows Inth.
     */
    internal val branding: String? get() = envelope?.screen?.branding ?: snapshot.branding

    internal val policyAppearance: PolicyAppearance? get() = envelope?.screen?.appearance
        ?: if (envelope == null) PolicyAppearance.parse(core.session.policy?.appearance) else null
    /**
     * The notice is on screen, as a full page like the first layer. One the person closed with its
     * × stays closed until the host asks again ([presentPrompt]). The links that stay once the first
     * layer is gone are not drawn over the app: the app puts [PrivacyChoicesLink] in its own settings.
     */
    val noticeVisible: Boolean get() = externalEnvelope?.let { env ->
        env.shows == ConsentEnvelopeSession.Shows.NOTICE && externalPromptKey(env).let { it == null || it != suppressed }
    } ?: (snapshot.ready && !snapshot.policyPending && snapshot.promptRequirement.notice && !snapshot.promptRequirement.acknowledge && presentationID == null
        && (autoPresent || requestedNotice == promptKey) && suppressed != promptKey)

    val listUnavailable get() = draft.listUnavailable
    val dirty get() = draft.isDirty
    /** The language every label is shown in; see [ConsentDraft.language]. */
    internal val copyLanguage: String get() = draft.language
    /** IAB copy in [copyLanguage]. Hosts cannot replace it. */
    internal val iabCopy: IabCopy get() = draft.iabCopy
    /** Category-mode copy in [copyLanguage]. Hosts replace only the headline and introduction, through the theme. */
    internal val copy: ConsentCopy get() = draft.copy
    /** "Last changed" with the date in the copy's language, not the device's. */
    internal fun lastChanged(epochMs: Long): String = draft.lastChanged(epochMs)
    /** Preferences were opened from the first layer, so closing them returns there. */
    val returnsToFirstLayer get() = open?.layer == PresenterSession.Layer.SETTINGS_FROM_FIRST
    /** Summary of both permitted legal bases in the current draft. */
    fun partnerStatus(id: Int): String = iabRows?.vendor(id)?.statusLabel ?: iabCopy.appOff
    /** The same summary for a custom (non-IAB) partner. */
    fun customPartnerStatus(id: String): String = iabRows?.customVendors?.firstOrNull { it.id == id }?.statusLabel ?: iabCopy.appOff
    val offeredCategories get() = draft.displayedCategories
    /** Opt-out display state for the current snapshot and active policy. */
    val optOutState: ResolvedOptOutState get() = draft.optOutState
    /** Honored opt-out status line, or `null` when no opt-out is held. */
    val optOutStatus: String? get() = draft.optOutStatus
    /** Opt-out or privacy signal lock reason for [category], or `null`. */
    fun categoryOptOutLock(category: ConsentCategory): OptOutLock? = draft.categoryOptOutLock(category)

    /**
     * The opt-out title the Privacy Choices link, the confirmation and the settings block show.
     * The host's choice, as `presentation.optOutLink` on the web; [openPrivacyChoices] sets it.
     */
    var optOutLinkVariant by mutableStateOf(OptOutLinkVariant.DO_NOT_SELL)
    /** The opt-out confirmation (its receipt) is on screen. */
    val optOutConfirmation: Boolean get() = state.overlay == PresenterOverlay.OptOutReceipt
    /** The "Opt back in?" step is on screen. Nothing changes until [confirmOptIn]. */
    val optInConfirmation: Boolean get() = state.overlay is PresenterOverlay.ConfirmOptIn
    /** An opt-out or an opt-back-in is being recorded. */
    val changingOptOut get() = draft.isChangingOptOut
    /** The held opt-out as a receipt, or `null` when none is held. */
    val optOutReceipt: OptOutReceipt? get() = draft.optOutReceipt(optOutLinkVariant)
    /** Opt-out and Privacy Choices copy in the served language. */
    internal val optOutCopy get() = draft.optOutCopy

    /** The Privacy Choices link with the [variant] title, or `null` when it shows nothing. */
    fun privacyChoicesLink(variant: OptOutLinkVariant = optOutLinkVariant): PrivacyChoicesLinkState? =
        draft.privacyChoicesLink(variant)

    /**
     * What a tap on the Privacy Choices link does.
     *
     * Under an `opt-out` rule it records the opt-out of sale and sharing in one tap and then shows
     * the confirmation with its receipt; a person already opted out sees the receipt. Under an
     * `opt-in` rule it opens privacy settings. It never waits on the network.
     */
    fun openPrivacyChoices(variant: OptOutLinkVariant = optOutLinkVariant) {
        optOutLinkVariant = variant
        // A contract-2 session records rights itself; its settings carry them.
        envelope?.let { it.openSettings(); return }
        draft.sync()
        val link = privacyChoicesLink(variant) ?: return
        when (link.action) {
            PrivacyChoicesLinkAction.OPEN_PREFERENCES -> presentPreferences()
            PrivacyChoicesLinkAction.OPT_OUT -> {
                if (pending || changingOptOut || presentationID != null) return
                if (snapshot.optOut != null) { send(PresenterEvent.ShowOverlay(PresenterOverlay.OptOutReceipt)); return }
                draft.optOut { ok -> if (ok) send(PresenterEvent.ShowOverlay(PresenterOverlay.OptOutReceipt)) }
            }
        }
    }

    /** Close the opt-out confirmation. */
    fun closeOptOutConfirmation() { if (optOutConfirmation) send(PresenterEvent.HideOverlay) }

    /** Close the opt-out confirmation and open privacy settings, where the opt-out can be reviewed. */
    fun preferencesFromOptOutConfirmation() { closeOptOutConfirmation(); presentPreferences() }

    /**
     * Ask to opt back in to sale and sharing: shows the "Opt back in?" step. Nothing changes until
     * [confirmOptIn]. Does nothing while no opt-out is held or Global Privacy Control holds it.
     */
    fun requestOptIn() {
        if (envelope != null || pending || changingOptOut || optOutReceipt?.canOptBackIn != true) return
        send(PresenterEvent.ShowOverlay(PresenterOverlay.ConfirmOptIn(deferred = null)))
    }

    /** The second step: opt back in, or record the save the step held. */
    fun confirmOptIn() {
        val step = state.overlay as? PresenterOverlay.ConfirmOptIn ?: return
        send(PresenterEvent.HideOverlay)
        if (step.deferred != null) commitNow(step.deferred) else draft.optIn()
    }

    /** Stay opted out: close the "Opt back in?" step. A save it held is not recorded. */
    fun cancelOptIn() { if (optInConfirmation) send(PresenterEvent.HideOverlay) }

    /**
     * A save from the stock screens that would lift the held opt-out under an `opt-out` rule waits
     * for the "Opt back in?" step, as on the web (`saveConsentSurfaceWithOptInCheck`).
     */
    private fun commitWouldLiftOptOut(action: Action): Boolean {
        val state = optOutState
        if (iab || !state.available || !state.honored || state.lock == OptOutLock.GPC_ACTIVE) return false
        val deciding = state.decidingCategory ?: return false
        return when (action) {
            Action.ACCEPT -> deciding in offeredCategories
            Action.SAVE -> categories[deciding] == true
            else -> false
        }
    }
    /**
     * What the last refused commit means for the person; the retry is offered beside it. Stays set
     * while a retry is in flight, so the footer does not reflow under the thumb, and clears only on
     * success or a reload.
     */
    val errorMessage get() = draft.errorMessage
    /**
     * Google's Additional Consent only takes effect while TCF purposes 1, 3 and 4 are consented; the
     * core records every provider as off otherwise. The provider page says so in those purposes' own
     * names, which is how the person saw them one page back.
     */
    val providerPrerequisitesMet get() = choices.purposeConsents.containsAll(listOf(1, 3, 4))
    val providerPrerequisiteNames get() = listOf(1, 3, 4).mapNotNull { disclosure?.list?.purposes?.get(it)?.name }
    /** Open an owed prompt now if [autoPresent] says so. Idempotent; a host calls it before it reports an outcome, so the prompt that follows is on screen first. */
    internal fun presentIfOwed() {
        if (externalEnvelope != null) {
            followExternalEnvelope()
            return
        }
        if (autoPresent && snapshot.ready && !snapshot.policyPending && snapshot.promptRequirement.acknowledge && presentationID == null && !pending && suppressed != promptKey) {
            send(PresenterEvent.OpenPrompt(UUID.randomUUID().toString(), automatic = true)); loadDraft()
            if (::nativeEnvelope.isInitialized) nativeEnvelope.showFirstLayer()
        }
    }
    /**
     * End a session that opened by itself, because the host now drawing it opted out of
     * auto-present and never asked for it. Nothing was decided or dismissed, so it reports no
     * outcome and leaves the owed prompt owed: a host that auto-presents opens it again.
     */
    internal fun withdrawAutomaticSession() {
        if (!pending) send(PresenterEvent.Withdrawn(onlyAutomatic = true))
    }
    /** End a session a host asked for but could not put on screen. Nothing was decided or dismissed, so it reports no outcome. */
    internal fun withdrawSession() {
        if (!pending) send(PresenterEvent.Withdrawn(onlyAutomatic = false))
    }
    /** Open standing privacy settings without replacing an in-flight presentation. */
    fun presentPreferences() {
        externalEnvelope?.let { it.openSettings(); return }
        if (pending || presentationID != null) return
        send(PresenterEvent.OpenSettings(UUID.randomUUID().toString())); loadDraft()
        if (::nativeEnvelope.isInitialized) nativeEnvelope.openSettings()
    }
    /** Open an owed prompt without replacing an existing draft. An owed notice shows as the notice card. */
    fun presentPrompt() {
        // Another runtime's session decides what shows; asking again only reopens a first layer closed with the page's ×.
        externalEnvelope?.let { session ->
            if (presentationID == null && session.shows == ConsentEnvelopeSession.Shows.CHOICE) send(PresenterEvent.ExternalShows(session.shows, UUID.randomUUID().toString()))
            if (session.shows == ConsentEnvelopeSession.Shows.NOTICE) externalPromptKey(session)?.let { send(PresenterEvent.NoticeRequested(it)) }
            return
        }
        if (pending || presentationID != null) return
        draft.sync()
        if (snapshot.policyPending) return
        if (snapshot.promptRequirement.notice && !snapshot.promptRequirement.acknowledge) { send(PresenterEvent.NoticeRequested(promptKey)); return }
        if (!snapshot.promptRequirement.acknowledge) return
        send(PresenterEvent.OpenPrompt(UUID.randomUUID().toString(), automatic = false)); loadDraft()
        if (::nativeEnvelope.isInitialized) nativeEnvelope.showFirstLayer()
    }
    /** An obsolete host close must never dismiss a newer presentation. */
    fun requestClose(sessionID: String) { if (presentationID == sessionID) requestClose() }
    fun customize() {
        externalEnvelope?.let { it.openSettings(); return }
        if (!pending) {
            send(PresenterEvent.Customize); loadDraft()
            if (::nativeEnvelope.isInitialized) nativeEnvelope.openSettings()
        }
    }
    fun loadDraft() = draft.reset()
    internal fun initialChoices(presentation: IabPresentation, firstTime: Boolean): IabChoices = initialIabChoices(presentation, firstTime)
    fun restricted(category: ConsentCategory): Boolean = draft.isRestricted(category)
    fun setCategory(category: ConsentCategory, enabled: Boolean) = draft.setCategory(category, enabled)
    fun edit(transform: (IabChoices) -> IabChoices) = draft.edit(transform)
    fun requestClose() {
        externalEnvelope?.let { it.closeSettings(); return }
        if (!pending) { if (dirty) confirmDiscard = true else discard() }
    }
    fun discard() {
        if (pending) return
        confirmDiscard = false
        if (returnsToFirstLayer) {
            send(PresenterEvent.BackToFirstLayer); loadDraft()
            if (externalEnvelope == null && ::nativeEnvelope.isInitialized) nativeEnvelope.showFirstLayer()
        } else {
            if (externalEnvelope == null && ::nativeEnvelope.isInitialized) nativeEnvelope.showFirstLayer()
            closeSession(ConsentPresenterOutcome.DISMISSED)
        }
    }
    /**
     * System Back from the first layer. An IAB first layer, and one whose policy blocks the app,
     * wait for a decision, so Back does nothing there; otherwise it dismisses this SDK window, never
     * the activity, and records nothing.
     */
    fun backFromFirstLayer() {
        if (externalEnvelope != null || pending || iab) return
        if (envelope != null && envelope?.screen?.close == null) return
        closeSession(ConsentPresenterOutcome.DISMISSED)
    }

    /**
     * The × at the top end of the first layer, which a policy that does not block the app gives it
     * ([ConsentEnvelopeScreen.close]). The site's Close goes to the session, whose pack decides what
     * closing records. Otherwise the page closes and records nothing: the outcome is
     * [ConsentPresenterOutcome.DISMISSED], and the prompt stays owed but does not open by itself
     * again until the policy or the requirement changes or the host asks with [presentPrompt].
     */
    fun closeFirstLayer() {
        val session = envelope ?: return
        if (pending || presentationID == null || preferences) return
        when (val close = session.screen.close) {
            is ConsentEnvelopeScreen.Close.Site -> session.dismiss()
            ConsentEnvelopeScreen.Close.Page -> closeSession(ConsentPresenterOutcome.DISMISSED)
            null -> Unit
        }
    }

    /**
     * The notice page's ×. A notice never blocks the app, so it always has one: the site's Close
     * where the envelope offers it, which the session records as the pack's `onClose` says; else
     * the page closes and records nothing. The outcome is [ConsentPresenterOutcome.DISMISSED], and
     * the notice stays owed but does not show again by itself until the host asks ([presentPrompt]).
     */
    fun closeNotice() {
        if (pending || !noticeVisible) return
        val session = envelope
        val site = session?.screen?.firstLayer?.close
        if (session != null && site != null) { session.dismiss(); return }
        send(PresenterEvent.NoticeClosed(externalEnvelope?.let(::externalPromptKey) ?: promptKey))
        onOutcome?.invoke(ConsentPresenterOutcome.DISMISSED)
    }

    /** The prompt the open session shows: the core's owed prompt, or the first layer another runtime's session shows. */
    private val shownPromptKey: String? get() = externalEnvelope?.let(::externalPromptKey) ?: promptKey
    private fun externalPromptKey(session: ConsentEnvelopeSession): String? = session.screen.layer?.hash?.let { "external:$it" }
    /**
     * Close the open session without a commit. Closing the prompt settles it; closing standing
     * settings does not, so an owed prompt they covered is presented now.
     */
    private fun closeSession(outcome: ConsentPresenterOutcome) {
        // Closing a notice the host asked for ends that request; it stays owed for the next one.
        send(PresenterEvent.Closed(suppress = shownPromptKey.takeIf { sessionIsPrompt }, endsNoticeRequest = presentationID == null))
        onOutcome?.invoke(outcome)
        presentIfOwed()
    }

    private fun onNativeEnvelopeSettled(outcome: ConsentPresenterOutcome) {
        if (externalEnvelope != null) return
        send(PresenterEvent.DecisionSettled(current = promptKey, shownPrompt = presentationID == null || sessionIsPrompt))
        draft.sync()
        onOutcome?.invoke(outcome)
        presentIfOwed()
    }

    /** Show the screens for a contract-2 session in place of the core's prompt. */
    fun show(session: ConsentEnvelopeSession) {
        if (draft.isSaving) return
        externalEnvelope = session
        bindEnvelope(session)
    }

    /** Take the external contract-2 screens down, falling back to the native session if active. */
    fun endEnvelope() {
        externalEnvelope = null
        bindEnvelope(nativeEnvelopeSession)
    }

    private fun bindEnvelope(session: ConsentEnvelopeSession?) {
        envelope?.onChange = null
        envelope = session
        if (externalEnvelope != null) {
            if (session == null) {
                send(PresenterEvent.ExternalShows(ConsentEnvelopeSession.Shows.NOTHING, ""))
                presentIfOwed()
                return
            }
            session.onChange = { if (externalEnvelope === session) followExternalEnvelope() }
            confirmDiscard = false
            followExternalEnvelope()
            return
        }
        // Native mode: ConsentPresenter owns presentationID/preferences/autoPresent, while
        // ConsentEnvelopeSession notifies us when the user opens customize inside the Compose screen.
        session?.onChange = {
            if (externalEnvelope == null && envelope === session && session.shows == ConsentEnvelopeSession.Shows.SETTINGS) {
                send(PresenterEvent.Customize)
            }
        }
    }

    /**
     * For an external contract-2 session (React Native), the first layer and settings opened from it
     * cover the screen; settings the host asked for on their own are standing settings.
     */
    private fun followExternalEnvelope() {
        val session = externalEnvelope ?: return
        send(PresenterEvent.ExternalShows(session.shows, UUID.randomUUID().toString(), externalPromptKey(session)))
    }

    fun retry() { lastAction?.let(::commitNow) }
    fun refresh() = draft.refresh()
    /**
     * All/necessary go to the core's accepting/withdrawing authority unchanged. A save that would
     * lift a held opt-out first asks "Opt back in?" ([optInConfirmation]).
     */
    fun commit(action: Action) {
        if (pending || stale) return
        // A contract-2 session lifts an opt-out with its own two-step confirmation.
        if (envelope == null && commitWouldLiftOptOut(action)) { send(PresenterEvent.ShowOverlay(PresenterOverlay.ConfirmOptIn(deferred = action))); return }
        commitNow(action)
    }

    private fun commitNow(action: Action) {
        if (pending || stale) return
        val tcf = tcfDraft
        if (action == Action.SAVE && !dirty && !snapshot.promptRequirement.acknowledge && !snapshot.promptRequirement.notice) {
            if (tcf) nativeEnvelope.showFirstLayer()
            closeSession(ConsentPresenterOutcome.DISMISSED); return
        }
        val session = presentationID
        // The prompt the person acted on. A requirement that changes while the commit runs is a new one.
        val handled = promptKey
        // A notice is shown without a session; a session shows the prompt or standing settings.
        val shownPrompt = session == null || sessionIsPrompt
        lastAction = action
        val intent = when (action) {
            Action.ACCEPT -> ConsentWriteAction.ACCEPT_ALL; Action.REJECT -> ConsentWriteAction.REJECT_ALL
            Action.SAVE -> ConsentWriteAction.SAVE; Action.ACKNOWLEDGE -> ConsentWriteAction.ACKNOWLEDGE
        }
        draft.commit(intent, categoriesFromPurposes = tcf) { ok ->
            // The session's settings close with the decision, as they do on its own save.
            if (ok && tcf) nativeEnvelope.showFirstLayer()
            if (presentationID != session) presentIfOwed()
            else if (ok) {
                send(PresenterEvent.Closed(suppress = handled.takeIf { shownPrompt }, endsNoticeRequest = false,
                    savedFromSettings = preferences))
                onOutcome?.invoke(ConsentPresenterOutcome.SAVED)
                // Snapshots that arrived while the commit ran were not acted on; the current one is.
                presentIfOwed()
            }
        }
    }
    override fun onCleared() {
        nativeEnvelope.close()
        draft.close()
    }
}

