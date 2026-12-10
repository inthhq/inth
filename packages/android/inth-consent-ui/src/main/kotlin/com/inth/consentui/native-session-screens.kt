package com.inth.consentui

import com.inth.core.policies.ActSource
import com.inth.core.policies.Actor
import com.inth.core.policies.Container
import com.inth.core.policies.Control
import com.inth.core.policies.ControlLayer
import com.inth.core.policies.Envelope
import com.inth.core.policies.FirstLayer
import com.inth.core.policies.LockReason
import com.inth.core.policies.RightPlacement
import com.inth.core.policies.SwitchValue
import com.inth.core.session.AcknowledgeOptions
import com.inth.core.session.ConfirmOptions
import com.inth.core.session.ConsentSession
import com.inth.core.session.DismissOptions
import com.inth.core.session.PressOptions
import com.inth.core.session.PressResult
import com.inth.core.session.SaveOptions
import com.inth.core.session.SessionCapture
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Every named UI wording slot rendered by the stock screens, matching
 * `SURFACE_SLOTS` in `packages/react-native/src/session/surface-slots.ts`.
 */
internal val NATIVE_SURFACE_SLOTS: List<String> = listOf(
    "firstLayer.title",
    "firstLayer.body",
    "noticeAtCollection.title",
    "settingsLink.label",
    "control.accept-all",
    "control.reject-all",
    "control.settings-link",
    "control.acknowledge",
    "control.close",
    "control.save",
    "control.signal-status",
    "status.exercised",
    "control.opt-back-in",
    "confirm.opt-back-in",
    "confirm.opt-back-in.yes",
    "control.cancel",
    "note.needs-guardian",
    "note.stale-view",
    "note.signal-active",
    "note.right-exercised",
    "note.prohibited",
    "links.label",
    "link.privacy-policy",
    "link.cookie-policy",
    "link.privacy-choices",
    "trigger.label",
    "dialog.title",
    "dialog.intro",
    "dialog.close",
    "dialog.done",
    "dialog.saved-cue",
    "dialog.heading.rights",
    "dialog.heading.choices",
    "announce.saved",
    "announce.rejected",
    "announce.expanded",
    "necessary.title",
    "necessary.description",
    "status.always-on",
)

private fun controlLabelSlot(control: Control): String =
    when {
        control is Control.NoticeAtCollectionLink -> "noticeAtCollection.title"
        control.id == "links:settings" -> "settingsLink.label"
        else -> "control.${control.id}"
    }

private fun controlDescriptionSlot(control: Control): String? =
    if (control is Control.PurposeSwitch) {
        control.purposes.firstOrNull()?.let { "control.purpose:${it.wire}.description" }
    } else {
        null
    }

private fun controlNoteSlot(control: Control): String? {
    val lockReason = when (control) {
        is Control.OperationSwitch -> control.lockReason
        is Control.SeparateSwitch -> control.lockReason
        is Control.ConsentStep -> control.lockReason
        else -> null
    }
    if ((control is Control.ConsentStep && control.actor == Actor.GUARDIAN) || lockReason == LockReason.NEEDS_GUARDIAN) {
        return "note.needs-guardian"
    }
    return when (lockReason) {
        LockReason.SIGNAL_ACTIVE -> "note.signal-active"
        LockReason.RIGHT_EXERCISED -> "note.right-exercised"
        LockReason.PROHIBITED -> "note.prohibited"
        else -> null
    }
}

private fun rightTitle(session: ConsentSession, control: Control.RightLink, rightId: String): String {
    val wording = session.view?.wording
    val lang = wording?.language
    val defaultLang = wording?.default
    val policyRight = session.policy?.rights?.firstOrNull { it.id == rightId }
    val fromPolicy = policyRight?.titles?.let { t -> (lang?.let(t::get) ?: defaultLang?.let(t::get)) }
    if (!fromPolicy.isNullOrEmpty()) return fromPolicy
    val fromControl = (lang?.let(control.titles::get) ?: defaultLang?.let(control.titles::get))
    if (!fromControl.isNullOrEmpty()) return fromControl
    return session.slotText(controlLabelSlot(control))?.text ?: rightId
}

private fun signalHoldsRight(session: ConsentSession, rightId: String): Boolean {
    val policy = session.policy ?: return false
    return session.state.signals.any { s ->
        s.right == rightId && s.optedBackInAt == null &&
            policy.signals.any { b -> b.activity == s.activity && b.right == s.right }
    }
}

private fun encodeEnvelopeForScreen(env: Envelope): JsonObject =
    buildJsonObject {
        put("firstLayer", env.firstLayer.wire)
        put("hash", env.hash)
        put("notices", JsonArray(env.notices.map(::JsonPrimitive)))
        put("blocking", env.blocking)
        put(
            "container",
            buildJsonObject {
                when (val c = env.container) {
                    is Container.Card -> {
                        put("type", "card")
                        put("position", c.position.wire)
                    }
                    is Container.Banner -> {
                        put("type", "banner")
                        put("edge", c.edge.wire)
                    }
                    is Container.Drawer -> {
                        put("type", "drawer")
                        put("side", c.side.wire)
                    }
                }
            },
        )
        put(
            "controls",
            JsonArray(
                env.controls.map { c ->
                    buildJsonObject {
                        put("id", c.id)
                        put("kind", c.kind)
                        put("layer", c.layer.wire)
                        put("group", c.group)
                        put("locked", c.locked)
                        put("viewRevision", c.viewRevision)
                        when (c) {
                            is Control.PurposeSwitch -> {
                                put("value", encodeSwitch(c.value))
                            }
                            is Control.OperationSwitch -> {
                                put("value", encodeSwitch(c.value))
                                put("disabled", c.disabled)
                                put("parent", c.parent)
                                put("operation", c.operation)
                            }
                            is Control.SeparateSwitch -> {
                                put("value", encodeSwitch(c.value))
                                put("disabled", c.disabled)
                                put("parent", c.parent)
                                put("operation", c.operation)
                                put("actor", c.actor.wire)
                            }
                            is Control.ConsentStep -> {
                                put("value", encodeSwitch(c.value))
                                put("disabled", c.disabled)
                                put("parent", c.parent)
                                put("operation", c.operation)
                                put("actor", c.actor.wire)
                            }
                            is Control.ObjectionSwitch -> {
                                put("value", c.value)
                                put("operation", c.operation)
                            }
                            is Control.RightLink -> {
                                put("rights", JsonArray(c.rights.map(::JsonPrimitive)))
                                put("exercised", JsonArray(c.exercised.map(::JsonPrimitive)))
                                c.icon?.let { put("icon", it.wire) }
                                c.alternativeGroup?.let { put("alternativeGroup", it) }
                            }
                            is Control.SettingsLink -> {
                                c.notice?.let { n ->
                                    put("notice", buildJsonObject { put("id", n.id); put("version", n.version) })
                                }
                            }
                            is Control.Acknowledge -> {
                                put("notice", buildJsonObject { put("id", c.notice.id); put("version", c.notice.version) })
                            }
                            else -> Unit
                        }
                    }
                },
            ),
        )
    }

private fun encodeSwitch(v: SwitchValue): JsonPrimitive =
    when (v) {
        SwitchValue.On -> JsonPrimitive(true)
        SwitchValue.Off -> JsonPrimitive(false)
        SwitchValue.Unanswered -> JsonPrimitive("unanswered")
    }

/**
 * Builds the exact same [ConsentEnvelopeScreen] from a native [ConsentSession]
 * that React Native passes across the bridge, so both platforms share one set of Compose views.
 */
internal fun buildNativeEnvelopeScreen(
    session: ConsentSession,
    layer: Envelope?,
    staged: Map<String, Boolean>,
    show: ConsentEnvelopeScreen.Show,
    viewId: String,
    privacyPolicyUrl: String?,
): ConsentEnvelopeScreen? {
    val envelope = session.envelope ?: return null
    val view = session.view
    val wording = view?.wording
    val viewRevision = envelope.controls.firstOrNull()?.viewRevision ?: envelope.hash

    val strings = buildJsonObject {
        for (slot in NATIVE_SURFACE_SLOTS) {
            put(slot, session.slotText(slot)?.text.orEmpty())
        }
    }

    val settingsLinkSlots = wording?.slots.orEmpty()
        .filter { it.slot.startsWith("settingsLink.") }
        .mapNotNull { row -> session.slotText(row.slot)?.let { row.slot to it.text } }

    val allControls = buildList {
        addAll(envelope.controls)
        if (layer != null) addAll(layer.controls)
    }
    val seenControls = LinkedHashSet<String>()
    val controlsWording = buildJsonObject {
        for (control in allControls) {
            if (!seenControls.add(control.id)) continue
            val showsNoticeWords = control is Control.SettingsLink && control.notice != null && control.group != "primary"
            val words = if (showsNoticeWords) settingsLinkSlots else emptyList()
            val labelFromRight = (control as? Control.RightLink)?.let { rl ->
                rl.rights.firstOrNull()?.let { rightTitle(session, rl, it) }
            }
            val slotLabel = session.slotText(controlLabelSlot(control))?.text
            val label = words.firstOrNull { it.first == "settingsLink.label" }?.second
                ?: slotLabel
                ?: labelFromRight
                ?: ""
            val noteText = controlNoteSlot(control)?.let { session.slotText(it)?.text }
            val descText = controlDescriptionSlot(control)?.let { session.slotText(it)?.text }
            val description = noteText?.takeIf { it.isNotEmpty() } ?: descText.orEmpty()
            val lines = words.filter { it.first != "settingsLink.label" }.map { it.second }
            val missing = control.locked && label.isEmpty()
            put(
                control.id,
                buildJsonObject {
                    put("label", label)
                    put("description", description)
                    put("missing", missing)
                    put("lines", JsonArray(lines.map(::JsonPrimitive)))
                },
            )
        }
    }

    val seenRights = LinkedHashSet<String>()
    val rightsJson = buildJsonObject {
        for (control in allControls.filterIsInstance<Control.RightLink>()) {
            for (rightId in control.rights) {
                if (!seenRights.add(rightId)) continue
                val policyRight = session.policy?.rights?.firstOrNull { it.id == rightId }
                put(
                    rightId,
                    buildJsonObject {
                        put("title", rightTitle(session, control, rightId))
                        put("icon", (policyRight?.icon ?: control.icon)?.wire?.let(::JsonPrimitive) ?: JsonNull)
                        put("persistent", policyRight?.placement?.contains(RightPlacement.PERSISTENT_LINK) == true)
                        put("held", signalHoldsRight(session, rightId))
                    },
                )
            }
        }
    }

    val liftsJson = JsonArray(
        session.pendingOptBackIns.mapNotNull { lift ->
            val ctrl = lift.control ?: return@mapNotNull null
            buildJsonObject {
                put("requestId", lift.requestId)
                put("control", ctrl)
                put("right", lift.right)
                put("expiresAt", lift.expiresAt)
            }
        },
    )

    val stagedJson = buildJsonObject {
        for ((k, v) in staged) put(k, v)
    }

    val effectivePrivacyUrl = view?.legalLinks?.get("privacyPolicy") ?: privacyPolicyUrl

    val payload = buildJsonObject {
        put("v", 1)
        put("show", if (show == ConsentEnvelopeScreen.Show.SETTINGS) "settings" else "first-layer")
        put("view", viewId)
        put("viewRevision", viewRevision)
        put("envelope", encodeEnvelopeForScreen(envelope))
        put("layer", layer?.let(::encodeEnvelopeForScreen) ?: JsonNull)
        put(
            "wording",
            buildJsonObject {
                put("language", wording?.language.orEmpty())
                put("controls", controlsWording)
                put("strings", strings)
            },
        )
        put("rights", rightsJson)
        put("staged", stagedJson)
        put("lifts", liftsJson)
        put("privacyPolicyUrl", effectivePrivacyUrl?.let(::JsonPrimitive) ?: JsonNull)
        // The policy's fallback look, under the web's name; the screens apply it under the app's theme.
        session.policy?.appearance?.let { put("appearance", it) }
        // Who the provider tag credits; only the backend decides it.
        view?.rawInit?.branding?.let { put("branding", it) }
    }
    return ConsentEnvelopeScreen.parse(payload.toString())
}

/**
 * Which first layer a [NativeEnvelopeController] shows, as one value moved by [observe],
 * [actedOn] and [lost]. [L] is the layer the controller shows; tests use any type.
 *
 * [held] keeps a notice on screen after the engine stops offering it, until the person acts or
 * the policy or state moves on. [closedFor] hides a layer of one policy and kind once the person
 * acted on it, while the engine may still offer it; it ends when the engine offers no first
 * layer, so the next one owed under the same policy (an expired grant, a sign-out) shows.
 */
internal data class LayerGate<L>(val held: Held<L>? = null, val closedFor: String? = null) {
    data class Held<L>(val layer: L, val identity: Any?, val kind: FirstLayer, val policy: String?, val seq: Int)

    /** The engine offers [live] (or nothing) of [kind]; returns the new gate and the layer to show. */
    fun observe(live: L?, identity: Any?, kind: FirstLayer, policy: String?, seq: Int): Pair<LayerGate<L>, L?> {
        var next = this
        if (live != null) {
            val h = held
            if (h == null || h.identity != identity || h.policy != policy || h.seq != seq) {
                next = next.copy(held = Held(live, identity, kind, policy, seq))
            }
        }
        val kept = next.held?.takeIf { it.kind == FirstLayer.NOTICE && it.policy == policy && it.seq == seq }
        val chosen = if (live != null) live to kind else kept?.let { it.layer to it.kind }
        if (chosen == null) {
            // Nothing is offered or kept: what was acted on is gone, and the next owed layer is new.
            return next.copy(closedFor = null) to null
        }
        val key = "${policy.orEmpty()}|${chosen.second.wire}"
        return next to chosen.first.takeIf { next.closedFor != key }
    }

    /** The person acted on a layer of [kind] under [policy]. */
    fun actedOn(kind: FirstLayer?, policy: String?): LayerGate<L> =
        LayerGate(held = null, closedFor = kind?.let { "${policy.orEmpty()}|${it.wire}" } ?: closedFor)

    /** The session has no envelope at all. */
    fun lost(): LayerGate<L> = LayerGate()
}

/**
 * Connects a native [ConsentSession] to [ConsentEnvelopeSession], driving the exact same
 * Compose screens used by React Native.
 */
internal class NativeEnvelopeController(
    private val session: ConsentSession,
    private val scope: CoroutineScope,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private var privacyPolicyUrl: String? = null,
    private val onSession: (ConsentEnvelopeSession?) -> Unit,
    private val onOutcome: (ConsentPresenterOutcome) -> Unit = {},
    private val onCloseSettings: () -> Unit = {},
    /** A decision (accept, reject, save or dismiss) is about to be recorded. */
    private val onDecisionStarted: () -> Unit = {},
) {
    private data class SentView(
        val capture: SessionCapture,
        val envelope: Envelope,
        val layer: Envelope?,
        val layerCapture: SessionCapture?,
    )

    private val staged = LinkedHashMap<String, Boolean>()
    private val stagedViews = LinkedHashMap<String, SessionCapture>()
    private val views = LinkedHashMap<String, SentView>()
    private var show = ConsentEnvelopeScreen.Show.FIRST_LAYER
    private var gate = LayerGate<Pair<SessionCapture, Envelope>>()
    private var viewCount = 0
    private var lastViewKey: String? = null
    private var activeSession: ConsentEnvelopeSession? = null
    private val subscription = session.subscribe { scope.launch { push() } }

    init {
        push()
    }

    fun close() {
        subscription.close()
    }

    fun openSettings() {
        show = ConsentEnvelopeScreen.Show.SETTINGS
        activeSession?.openSettings()
        push()
    }

    fun showFirstLayer() {
        staged.clear()
        stagedViews.clear()
        show = ConsentEnvelopeScreen.Show.FIRST_LAYER
        activeSession?.resetSettings()
        push()
    }

    fun push() {
        val capture = session.capture()
        if (capture == null) {
            gate = gate.lost()
            staged.clear()
            stagedViews.clear()
            if (activeSession != null) {
                activeSession = null
                onSession(null)
            }
            return
        }
        val layerEntry = currentLayer(capture)
        val layer = layerEntry?.second
        val key = "${capture.envelope.hash}|${capture.expected}|${capture.restrictions}|${layer?.hash}"
        if (key != lastViewKey) {
            lastViewKey = key
            viewCount += 1
        }
        val viewId = "native-view-$viewCount"
        views.remove(viewId)
        views[viewId] = SentView(capture, capture.envelope, layer, layerEntry?.first)
        while (views.size > 8) {
            views.remove(views.keys.first())
        }
        val screen = buildNativeEnvelopeScreen(
            session = session,
            layer = layer,
            staged = staged.toMap(),
            show = show,
            viewId = viewId,
            privacyPolicyUrl = privacyPolicyUrl,
        ) ?: return

        val existing = activeSession
        if (existing != null) {
            existing.update(screen)
        } else {
            val created = ConsentEnvelopeSession(screen, send = ::handleIntentJson)
            activeSession = created
            onSession(created)
        }
    }

    private fun currentLayer(capture: SessionCapture): Pair<SessionCapture, Envelope>? {
        val kind = capture.envelope.firstLayer
        val live = if (kind != FirstLayer.NONE) capture to capture.envelope else null
        val (next, shown) = gate.observe(live, capture.envelope, kind, session.policy?.hash, session.state.seq)
        gate = next
        return shown
    }

    private fun actedOn(layer: Envelope?) {
        gate = gate.actedOn(layer?.firstLayer, session.policy?.hash)
    }

    private fun handleIntentJson(raw: String) {
        val obj = try {
            Json.parseToJsonElement(raw) as? JsonObject
        } catch (_: Exception) {
            null
        } ?: return
        val id = (obj["id"] as? JsonPrimitive)?.content ?: return
        val type = (obj["type"] as? JsonPrimitive)?.content ?: return
        val viewId = (obj["view"] as? JsonPrimitive)?.content.orEmpty()
        val viewRevision = (obj["viewRevision"] as? JsonPrimitive)?.content
        val shown = views[viewId]

        when (type) {
            "set" -> {
                val ctrl = (obj["control"] as? JsonPrimitive)?.content ?: return
                val value = (obj["value"] as? JsonPrimitive)?.booleanOrNull ?: return
                staged[ctrl] = value
                if (shown != null) stagedViews[ctrl] = shown.capture
                push()
            }
            "cancel-lift" -> {
                val reqId = (obj["requestId"] as? JsonPrimitive)?.content ?: return
                session.cancel(reqId)
                push()
            }
            "delivered" -> {
                val surface = (obj["surface"] as? JsonPrimitive)?.content ?: return
                val ctrl = (obj["control"] as? JsonPrimitive)?.takeIf { it.isString }?.content
                deliverElement(shown, surface, ctrl)
                push()
            }
            "closed" -> {
                staged.clear()
                stagedViews.clear()
                show = ConsentEnvelopeScreen.Show.FIRST_LAYER
                push()
                onCloseSettings()
            }
            "press" -> {
                val ctrlId = (obj["control"] as? JsonPrimitive)?.content ?: return
                val sourceStr = (obj["source"] as? JsonPrimitive)?.content ?: "custom-ui"
                val source = ActSource.entries.firstOrNull { it.wire == sourceStr } ?: ActSource.CUSTOM_UI
                val value = (obj["value"] as? JsonPrimitive)?.booleanOrNull
                val right = (obj["right"] as? JsonPrimitive)?.takeIf { it.isString }?.content
                val lift = (obj["lift"] as? JsonPrimitive)?.booleanOrNull == true
                onDecisionStarted()
                scope.launch {
                    val layerCtrl = if (source == ActSource.BANNER) {
                        shown?.layer?.controls?.firstOrNull { it.id == ctrlId && it.layer == ControlLayer.FIRST }
                    } else null
                    val result = recorded(id) {
                        if (layerCtrl is Control.Acknowledge && shown != null) {
                            session.acknowledge(
                                AcknowledgeOptions(
                                    source = source,
                                    view = shown.layerCapture ?: shown.capture,
                                ),
                            )
                        } else {
                            val opts = if (shown != null) {
                                val kept = layerCtrl != null && shown.layer?.hash != shown.capture.envelope.hash
                                PressOptions(
                                    source = source,
                                    value = value,
                                    right = right,
                                    lift = lift,
                                    view = if (kept) shown.layerCapture else shown.capture,
                                )
                            } else {
                                PressOptions(
                                    source = source,
                                    value = value,
                                    right = right,
                                    lift = lift,
                                    viewRevision = viewRevision,
                                )
                            }
                            session.press(ctrlId, opts)
                        }
                    }
                    if (result == null) return@launch
                    val decides = layerCtrl is Control.AcceptAll || layerCtrl is Control.RejectAll || layerCtrl is Control.Acknowledge
                    val accepted = result.ok || (decides && result is PressResult.Failed &&
                        result.reason.wire == "not-in-envelope" && session.firstLayer == FirstLayer.NONE)
                    answer(id, result, accepted)
                    if (accepted) {
                        if (decides) {
                            actedOn(shown?.layer)
                            onOutcome(ConsentPresenterOutcome.SAVED)
                        }
                        val kind = (shown?.envelope ?: session.envelope)?.controls?.firstOrNull { it.id == ctrlId }?.kind
                        if (source == ActSource.DIALOG && (kind == "accept-all" || kind == "reject-all")) {
                            staged.clear()
                            stagedViews.clear()
                            show = ConsentEnvelopeScreen.Show.FIRST_LAYER
                            onOutcome(ConsentPresenterOutcome.SAVED)
                        }
                    }
                    push()
                }
            }
            "save" -> {
                val draftCopy = staged.toMap()
                val viewsCopy = stagedViews.toMap()
                val shownCapture = shown?.capture
                onDecisionStarted()
                scope.launch {
                    val result = recorded(id) {
                        session.save(
                            SaveOptions(
                                source = ActSource.DIALOG,
                                view = shownCapture,
                                draft = draftCopy,
                                views = viewsCopy,
                            ),
                        )
                    }
                    if (result == null) return@launch
                    answer(id, result, result.ok)
                    if (result.ok) {
                        staged.clear()
                        stagedViews.clear()
                        show = ConsentEnvelopeScreen.Show.FIRST_LAYER
                        onOutcome(ConsentPresenterOutcome.SAVED)
                    }
                    push()
                }
            }
            "dismiss" -> {
                val how = (obj["how"] as? JsonPrimitive)?.content ?: "close"
                onDecisionStarted()
                scope.launch {
                    val result = recorded(id) {
                        session.dismiss(how, DismissOptions(source = ActSource.BANNER))
                    }
                    if (result == null) return@launch
                    answer(id, result, result.ok)
                    if (result.ok) {
                        actedOn(shown?.layer ?: session.envelope)
                        onOutcome(ConsentPresenterOutcome.DISMISSED)
                    }
                    push()
                }
            }
            "confirm-lift" -> {
                val reqId = (obj["requestId"] as? JsonPrimitive)?.content ?: return
                scope.launch {
                    val result = recorded(id) {
                        session.confirm(reqId, ConfirmOptions(source = ActSource.DIALOG))
                    }
                    if (result == null) return@launch
                    answer(id, result, result.ok)
                    push()
                }
            }
        }
    }

    private fun deliverElement(shown: SentView?, surface: String, controlId: String?) {
        val env = if (surface == "first-layer") shown?.layer else shown?.envelope
        if (env == null) return
        if (controlId == null) {
            if (surface != "persistent-links") {
                for (version in env.notices) {
                    session.markDelivered(version)
                }
            }
            return
        }
        val control = env.controls.firstOrNull { it.id == controlId } ?: return
        when (control) {
            is Control.ObjectionSwitch -> session.markDelivered("operation:${control.operation}")
            is Control.SettingsLink -> control.notice?.let { session.markDelivered(it.version) }
            is Control.NoticeAtCollectionLink -> {
                for (n in session.policy?.notices.orEmpty()) {
                    if (n.placement == com.inth.core.policies.NoticePlacement.PERSISTENT_LINK &&
                        n.id != "@settings-link"
                    ) {
                        session.markDelivered(n.version)
                    }
                }
            }
            else -> Unit
        }
    }

    /**
     * Run [record] on [io]. A session that throws answers the intent as failed (`error`) and
     * returns null, so the screens are never left waiting and nothing escapes [scope].
     */
    private suspend fun recorded(id: String, record: () -> PressResult): PressResult? =
        try {
            withContext(io) { record() }
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (_: Exception) {
            activeSession?.answer(id, """{"ok":false,"reason":"error"}""")
            push()
            null
        }

    private fun answer(id: String, result: PressResult, accepted: Boolean) {
        val json = buildJsonObject {
            put("ok", accepted)
            if (result is PressResult.Ok && result.confirmationRequired != null) {
                put("confirmationRequired", true)
            } else if (!accepted && result is PressResult.Failed) {
                put("reason", result.reason.wire)
            }
        }.toString()
        activeSession?.answer(id, json)
    }
}
