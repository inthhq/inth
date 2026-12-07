package com.inth.consentui

/**
 * What a [ConsentPresenter] has open, and what it remembers about owed prompts, as one value
 * moved only by [next].
 *
 * A sealed value in Compose state rather than the fsm runner: it owns no timer, every event
 * arrives on the main thread, and the screens read it as snapshot state.
 */
internal data class PresenterState(
    val session: PresenterSession = PresenterSession.Closed,
    val overlay: PresenterOverlay = PresenterOverlay.None,
    /** The owed prompt the person saw and closed, by its key. */
    val suppressed: String? = null,
    /** The owed notice the host asked for while auto-present is off, by its key. */
    val requestedNotice: String? = null,
    /** The prompt a native-envelope decision acted on, read when it started. */
    val deciding: String? = null,
    /** The last session closed from settings with a save, so its outcome names a decision. */
    val endedInSettings: Boolean = false,
)

/** The open session, if any. */
internal sealed interface PresenterSession {
    data object Closed : PresenterSession

    /** A session on screen. [automatic] when auto-present opened it rather than the app. */
    data class Open(val id: String, val layer: Layer, val automatic: Boolean = false) : PresenterSession

    enum class Layer {
        /** The owed prompt's first layer. */
        FIRST_LAYER,

        /** Settings opened from the first layer; closing them returns there. */
        SETTINGS_FROM_FIRST,

        /** Settings the app asked for on their own. */
        STANDING_SETTINGS,
    }
}

/** A confirmation over the screens. At most one shows. */
internal sealed interface PresenterOverlay {
    data object None : PresenterOverlay

    /** The confirmation to discard unsaved changes, over settings. */
    data object ConfirmDiscard : PresenterOverlay

    /** The opt-out receipt. */
    data object OptOutReceipt : PresenterOverlay

    /** "Opt back in?", holding the save it stopped when [deferred] is set. */
    data class ConfirmOptIn(val deferred: ConsentPresenter.Action?) : PresenterOverlay
}

internal sealed interface PresenterEvent {
    /** Open the owed prompt. */
    data class OpenPrompt(val id: String, val automatic: Boolean) : PresenterEvent

    /** Open standing settings. */
    data class OpenSettings(val id: String) : PresenterEvent

    /** Settings from the first layer of the open session. */
    data object Customize : PresenterEvent

    /** Settings opened from the first layer close back to it. */
    data object BackToFirstLayer : PresenterEvent

    /**
     * The session closed without a commit, or with one. [suppress] names the prompt it settles,
     * or null when it settled none (standing settings).
     */
    data class Closed(val suppress: String?, val endsNoticeRequest: Boolean, val savedFromSettings: Boolean = false) : PresenterEvent

    /** A session nothing was decided in, taken down with no outcome. */
    data class Withdrawn(val onlyAutomatic: Boolean) : PresenterEvent

    /**
     * An external contract-2 session (React Native) now shows [shows]. [prompt] names the first layer
     * it shows, so one the person closed with the page's × stays closed.
     */
    data class ExternalShows(val shows: ConsentEnvelopeSession.Shows, val newId: String, val prompt: String? = null) : PresenterEvent

    /** The host asked for the owed notice [key]; one the person closed shows again. */
    data class NoticeRequested(val key: String) : PresenterEvent

    /**
     * The person closed the notice [key] with its ×, recording nothing: it stays owed but does not
     * show again by itself.
     */
    data class NoticeClosed(val key: String?) : PresenterEvent

    /** A native-envelope decision started on prompt [key]. */
    data class DecisionStarted(val key: String) : PresenterEvent

    /** The native-envelope decision settled; [current] is the prompt key now. */
    data class DecisionSettled(val current: String, val shownPrompt: Boolean) : PresenterEvent

    data class ShowOverlay(val overlay: PresenterOverlay) : PresenterEvent
    data object HideOverlay : PresenterEvent
}

/** The open session shows the owed prompt (its first layer, or settings opened from it), not standing settings. */
internal val PresenterSession.isPrompt: Boolean
    get() = this is PresenterSession.Open && layer != PresenterSession.Layer.STANDING_SETTINGS

/** The one transition function of [PresenterState]. */
internal fun PresenterState.next(event: PresenterEvent): PresenterState = when (event) {
    is PresenterEvent.OpenPrompt ->
        if (session != PresenterSession.Closed) this
        else copy(session = PresenterSession.Open(event.id, PresenterSession.Layer.FIRST_LAYER, event.automatic), endedInSettings = false)
    is PresenterEvent.OpenSettings ->
        if (session != PresenterSession.Closed) this
        else copy(session = PresenterSession.Open(event.id, PresenterSession.Layer.STANDING_SETTINGS), endedInSettings = false)
    PresenterEvent.Customize -> when (val s = session) {
        is PresenterSession.Open ->
            if (s.layer == PresenterSession.Layer.FIRST_LAYER) copy(session = s.copy(layer = PresenterSession.Layer.SETTINGS_FROM_FIRST)) else this
        PresenterSession.Closed -> this
    }
    PresenterEvent.BackToFirstLayer -> when (val s = session) {
        is PresenterSession.Open ->
            if (s.layer == PresenterSession.Layer.SETTINGS_FROM_FIRST) copy(session = s.copy(layer = PresenterSession.Layer.FIRST_LAYER), overlay = PresenterOverlay.None) else this
        PresenterSession.Closed -> this
    }
    is PresenterEvent.Closed -> copy(
        session = PresenterSession.Closed,
        overlay = if (overlay == PresenterOverlay.ConfirmDiscard) PresenterOverlay.None else overlay,
        suppressed = event.suppress ?: suppressed,
        requestedNotice = if (event.endsNoticeRequest) null else requestedNotice,
        deciding = null,
        endedInSettings = event.savedFromSettings,
    )
    is PresenterEvent.Withdrawn -> when (val s = session) {
        is PresenterSession.Open -> if (event.onlyAutomatic && !s.automatic) this else copy(session = PresenterSession.Closed, requestedNotice = if (event.onlyAutomatic) requestedNotice else null)
        PresenterSession.Closed -> if (event.onlyAutomatic) this else copy(requestedNotice = null)
    }
    is PresenterEvent.ExternalShows -> when (event.shows) {
        ConsentEnvelopeSession.Shows.CHOICE ->
            if (session == PresenterSession.Closed && event.prompt != null && event.prompt == suppressed) this
            else copy(session = PresenterSession.Open((session as? PresenterSession.Open)?.id ?: event.newId, PresenterSession.Layer.FIRST_LAYER))
        ConsentEnvelopeSession.Shows.SETTINGS -> when (val s = session) {
            PresenterSession.Closed -> copy(session = PresenterSession.Open(event.newId, PresenterSession.Layer.STANDING_SETTINGS))
            is PresenterSession.Open -> if (s.layer == PresenterSession.Layer.FIRST_LAYER) copy(session = s.copy(layer = PresenterSession.Layer.SETTINGS_FROM_FIRST)) else this
        }
        else -> copy(session = PresenterSession.Closed)
    }
    is PresenterEvent.NoticeRequested -> copy(requestedNotice = event.key, suppressed = if (suppressed == event.key) null else suppressed)
    is PresenterEvent.NoticeClosed -> copy(suppressed = event.key ?: suppressed, requestedNotice = null)
    is PresenterEvent.DecisionStarted -> copy(deciding = event.key)
    is PresenterEvent.DecisionSettled -> copy(
        session = PresenterSession.Closed,
        // The prompt the person acted on, read when the decision started: one owed since is new.
        suppressed = if (event.shownPrompt) deciding ?: event.current else suppressed,
        requestedNotice = if (session == PresenterSession.Closed) null else requestedNotice,
        deciding = null,
        endedInSettings = false,
    )
    is PresenterEvent.ShowOverlay -> copy(overlay = event.overlay)
    PresenterEvent.HideOverlay -> copy(overlay = PresenterOverlay.None)
}
