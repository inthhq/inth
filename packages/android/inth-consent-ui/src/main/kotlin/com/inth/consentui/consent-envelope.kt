package com.inth.consentui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.inth.core.InthInternalApi
import com.inth.core.fsm.Scheduler
import com.inth.core.fsm.StateMachine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

/**
 * What a host running a policy-packs v2 session in another runtime (React Native) hands the stock
 * screens: the envelope, its words and the view, as `NativeSessionScreen` in
 * `packages/react-native/src/protocol/snapshot.ts`. The session in that runtime records every act;
 * the screens only render the envelope's controls by kind and send back what the person did as a
 * [ConsentEnvelopeIntent]. The twin of `ConsentEnvelopeScreen` in Swift.
 */
class ConsentEnvelopeScreen private constructor(
    val show: Show,
    /** Names what this screen shows; every intent carries it back. */
    val view: String,
    val viewRevision: String,
    val envelope: Envelope,
    /** The first layer on screen: the envelope's, or a notice kept until the person acts on it. Null when none shows. */
    val layer: Envelope?,
    val wording: Wording,
    val rights: Map<String, Right>,
    val staged: Map<String, Boolean>,
    val lifts: List<Lift>,
    val privacyPolicyUrl: String?,
    /** The policy's `appearance` (`policy.presentation.appearance`), when the host sends it. */
    internal val appearance: PolicyAppearance?,
    /** The backend's `branding` for the provider tag, when the host sends it. */
    val branding: String?,
    private val source: JsonObject,
) {
    enum class Show { FIRST_LAYER, SETTINGS }

    /** An envelope switch's initial value: `unanswered` renders unchecked. */
    enum class Value { ON, OFF, UNANSWERED }

    data class Notice(val id: String, val version: String)

    /** One envelope control. Kinds are the envelope's strings, such as `purpose-switch`. */
    data class Control(
        val id: String,
        val kind: String,
        val layer: String,
        val group: String,
        val locked: Boolean,
        val viewRevision: String,
        val value: Value?,
        val disabled: Boolean,
        val parent: String?,
        val operation: String?,
        val actor: String?,
        val rights: List<String>,
        val exercised: List<String>,
        val icon: String?,
        val alternativeGroup: String?,
        val notice: Notice?,
    )

    /**
     * The site's container from the project config: [type] `card`, `banner` or `drawer`, and [place]
     * its position, edge or side. Null from a host that predates it.
     */
    data class Container(val type: String, val place: String?)

    /**
     * [blocking]: the first layer blocks the app until a choice, as the site asks within the
     * policy's `pageBlocking` duty. Null from a host that predates it.
     */
    data class Envelope(val firstLayer: String, val controls: List<Control>, val notices: List<String>, val hash: String, val container: Container? = null,
        val blocking: Boolean? = null)

    /** The × at the top end of the full-page first layer. */
    sealed interface Close {
        /** The site's Close: it sends `dismiss` with `how: close`, and the pack's `onClose` decides what that records. */
        data class Site(val control: Control) : Close
        /** The page closes on this device and records nothing; the prompt stays owed. */
        data object Page : Close
    }

    /**
     * The first layer's ×, or null when it has none. A layer that blocks the app has none. One that
     * does not closes with the site's Close where the envelope offers it, and otherwise closes the
     * page without a choice. A host that predates [Envelope.blocking] keeps the site's Close alone.
     */
    val close: Close? get() {
        val shown = layer ?: return null
        val site = firstLayer?.close
        return when (shown.blocking) {
            true -> null
            false -> site?.let(Close::Site) ?: Close.Page
            null -> site?.let(Close::Site)
        }
    }

    /**
     * [missing]: a locked control without the pack's wording, for which nothing pressable renders.
     * [lines]: the settings link carrying a notice shows that notice's other `settingsLink.*` words.
     */
    data class Text(val label: String, val description: String, val missing: Boolean, val lines: List<String>)

    /** [strings]: every named slot the stock screens render, by slot id (`firstLayer.title`, `control.save`, `dialog.title`, …). */
    data class Wording(val language: String, val controls: Map<String, Text>, val strings: Map<String, String>)

    /** A right's locked title and placement. [held]: a signal exercises it, so no stock screen lifts it. */
    data class Right(val title: String, val icon: String?, val persistent: Boolean, val held: Boolean)

    /** A two-step lift the session holds for `confirm(requestId)`, listed while its window, ending at [expiresAt] on the session clock, is open. */
    data class Lift(val requestId: String, val control: String, val right: String, val expiresAt: String)

    /** One switch row, with the rows nested under it. */
    data class Row(
        val control: Control,
        val label: String,
        val description: String,
        val value: Boolean,
        /** The stock screens cannot act on it: disabled, or a guardian's step. */
        val disabled: Boolean,
        val children: List<Row>,
    )

    data class FirstLayer(
        val objections: List<Row>,
        /**
         * In the envelope's order, which `session/screens.json` pins: acknowledge, or reject beside
         * accept; then the settings link. The stock screens draw the settings link first, as the web
         * banner does.
         */
        val actions: List<Control>,
        /** First-layer links: the links group and right links, with the signal status line. */
        val links: List<Control>,
        /**
         * The site's Close, when the envelope offers it (the site's presentation asks for it): an
         * icon-only × in the top end corner, named by the pack's `control.close`.
         */
        val close: Control? = null,
    )

    /** What is on screen when settings are closed. */
    enum class Surface { NOTICE, CHOICE, PERSISTENT_LINKS, NOTHING }

    val surface: Surface get() = when {
        layer != null -> if (layer.firstLayer == "notice") Surface.NOTICE else Surface.CHOICE
        persistentLinks.isEmpty() -> Surface.NOTHING
        else -> Surface.PERSISTENT_LINKS
    }

    /** Whether a control renders: a locked one without the pack's wording does not. */
    fun shows(control: Control): Boolean = wording.controls[control.id]?.missing != true

    /** The first layer, or null when none shows. A locked control without its words is left out. */
    val firstLayer: FirstLayer? get() {
        val layer = layer ?: return null
        val first = layer.controls.filter { it.layer == "first" && shows(it) }
        fun primary(kind: String) = first.firstOrNull { it.kind == kind && it.group == "primary" }
        val order = if (layer.firstLayer == "notice") listOf("acknowledge", "settings-link") else listOf("reject-all", "accept-all", "settings-link")
        return FirstLayer(
            objections = first.filter { it.kind == "objection-switch" }.map { row(it, layer) },
            actions = order.mapNotNull(::primary),
            links = first.filter { it.group == "links" || it.kind == "right-link" },
            close = primary("close"),
        )
    }

    /** Purpose switches with their nested rows, then objection switches. */
    val settingsRows: List<Row> get() =
        envelope.controls.filter { it.kind == "purpose-switch" && shows(it) }.map { row(it, envelope) } +
            envelope.controls.filter { it.kind == "objection-switch" && shows(it) }.map { row(it, envelope) }

    /** Right links, the notice-at-collection link and the signal status line, under the rows. */
    val settingsLinks: List<Control> get() =
        envelope.controls.filter { (it.kind == "right-link" || it.kind == "notice-at-collection-link" || it.kind == "signal-status") && shows(it) }

    /** Reject all, then accept all, in the settings footer. */
    val decisions: List<Control> get() = listOf("reject-all", "accept-all").flatMap { kind -> envelope.controls.filter { it.kind == kind } }

    /** The links that stay once the first layer is gone: the settings link carrying a notice, the notice at collection and the rights placed as persistent links. */
    val persistentLinks: List<Control> get() = envelope.controls.filter { control ->
        shows(control) && ((control.kind == "settings-link" && control.id == "links:settings") || control.kind == "notice-at-collection-link" ||
            (control.kind == "right-link" && control.rights.any { rights[it]?.persistent == true }))
    }

    /** A control's label as the session words it. */
    fun label(control: Control): String = wording.controls[control.id]?.label.orEmpty()

    /**
     * A persistent link's label: a right link carrying the California privacy options icon
     * reads `link.privacy-choices` when present and non-empty, falling back to [label].
     */
    fun persistentLinkLabel(control: Control): String {
        val resolvedIcon = control.rights.firstOrNull()?.let { rights[it]?.icon } ?: control.icon
        if (control.kind == "right-link" && resolvedIcon == "ca-privacy-options") {
            val privacyChoices = string("link.privacy-choices")
            if (privacyChoices.isNotEmpty()) return privacyChoices
        }
        return label(control)
    }

    /**
     * The Privacy Choices link's title, and which icon follows it: California's CPPA opt-out icon
     * when [icon] is `true`, otherwise the choicemark (https://choicemark.org).
     */
    data class PrivacyChoices(val label: String, val icon: Boolean)

    /**
     * The Privacy Choices link this screen offers, as `sessionPrivacyChoicesLink` on the web
     * derives it: none when settings would hold no right, switch or decision; otherwise the own label
     * of the first right link carrying the California privacy options icon, or the settings label when there is no right. As on the web, the link carries the CPPA icon when a right asks for
     * it and the choicemark otherwise. None when that title is empty. The link opens settings.
     */
    val privacyChoices: PrivacyChoices? get() {
        val rightLinks = settingsLinks.filter { it.kind == "right-link" }
        if (rightLinks.isEmpty() && settingsRows.isEmpty() && decisions.isEmpty()) return null
        val links = persistentLinks.filter { it.kind == "right-link" } + rightLinks
        val marked = links.firstOrNull { control ->
            (control.rights.firstOrNull()?.let { rights[it]?.icon } ?: control.icon) == "ca-privacy-options"
        }
        // The marked right's own label (web `persistentLinkLabelOf` is `labelOf`); the pack's words only without one.
        val link = PrivacyChoices(marked?.let(::label) ?: string(if (links.isEmpty()) "settingsLink.label" else "link.privacy-choices"), icon = marked != null)
        // A pack without the words would leave a button with no name to see or hear; draw none.
        return link.takeIf { it.label.isNotEmpty() }
    }

    /** The words shown under a control's label: the settings link's `settingsLink.*` lines. */
    fun lines(control: Control): List<String> = wording.controls[control.id]?.lines.orEmpty()

    /** A named slot's pack wording, such as `dialog.title`; empty when the pack sent none. No package copy stands in. */
    fun string(slot: String): String = wording.strings[slot].orEmpty()

    /** Whether a switch shows on: the staged edit, else its envelope value. */
    fun shownValue(control: Control): Boolean = staged[control.id] ?: (control.value == Value.ON)

    /** The lift of [right] on [control] the session holds for its confirmation, if any. */
    fun confirming(control: Control, right: String): Lift? = lifts.firstOrNull { it.control == control.id && it.right == right }

    /** The rights showing their lift confirmation in settings, as `control|right`. */
    val confirmations: List<String> get() = lifts.filter { lift ->
        envelope.controls.any { it.id == lift.control && lift.right in it.exercised && !it.disabled && rights[lift.right]?.held != true }
    }.map { "${it.control}|${it.right}" }

    /** Whether a right link is one entry for an alternative group of several rights. */
    fun groups(control: Control): Boolean = control.alternativeGroup != null && control.rights.size > 1

    private fun row(control: Control, envelope: Envelope): Row {
        val actionable = !control.disabled && !(control.kind == "consent-step" && control.actor == "guardian")
        return Row(
            control = control, label = label(control), description = wording.controls[control.id]?.description.orEmpty(),
            value = if (stages(control)) shownValue(control) else control.value == Value.ON,
            disabled = !actionable,
            children = envelope.controls.filter { it.parent == control.id && shows(it) }.map { row(it, envelope) },
        )
    }

    override fun equals(other: Any?): Boolean = other is ConsentEnvelopeScreen && other.source == source

    override fun hashCode(): Int = source.hashCode()

    companion object {
        private val draftKinds = setOf("purpose-switch", "operation-switch", "separate-switch")

        /** Whether a switch stages until Save, rather than recording when pressed. */
        fun stages(control: Control): Boolean = control.kind in draftKinds

        /** The screen [json] encodes, or null when it is not one this build reads. */
        fun parse(json: String): ConsentEnvelopeScreen? =
            try {
                (Json.parseToJsonElement(json) as? JsonObject)?.let(::screen)
            } catch (_: IllegalArgumentException) {
                null
            }

        private fun screen(o: JsonObject): ConsentEnvelopeScreen? {
            if (o["v"].integer() != 1) return null
            val wording = o["wording"] as? JsonObject ?: return null
            if ("layer" !in o) return null
            return ConsentEnvelopeScreen(
                show = when (o["show"].text()) { "first-layer" -> Show.FIRST_LAYER; "settings" -> Show.SETTINGS; else -> return null },
                view = o["view"].text() ?: return null,
                viewRevision = o["viewRevision"].text() ?: return null,
                envelope = envelope(o["envelope"] as? JsonObject ?: return null) ?: return null,
                layer = when (val layer = o["layer"]) {
                    JsonNull -> null
                    else -> envelope(layer as? JsonObject ?: return null) ?: return null
                },
                wording = Wording(
                    language = wording["language"].text() ?: return null,
                    controls = (wording["controls"] as? JsonObject)?.mapValues { (_, value) ->
                        val text = value as? JsonObject ?: return null
                        Text(
                            text["label"].text() ?: return null, text["description"].text() ?: return null, text["missing"].flag() ?: return null,
                            (text["lines"] as? JsonArray)?.map { it.text() ?: return null } ?: return null,
                        )
                    } ?: return null,
                    strings = (wording["strings"] as? JsonObject)?.mapValues { it.value.text() ?: return null } ?: return null,
                ),
                rights = (o["rights"] as? JsonObject)?.mapValues { (_, value) ->
                    val right = value as? JsonObject ?: return null
                    Right(right["title"].text() ?: return null, right["icon"].text(), right["persistent"].flag() ?: return null, right["held"].flag() ?: return null)
                } ?: return null,
                staged = (o["staged"] as? JsonObject)?.mapValues { it.value.flag() ?: return null } ?: return null,
                lifts = (o["lifts"] as? JsonArray)?.map {
                    val lift = it as? JsonObject ?: return null
                    Lift(lift["requestId"].text() ?: return null, lift["control"].text() ?: return null, lift["right"].text() ?: return null,
                        lift["expiresAt"].text() ?: return null)
                } ?: return null,
                privacyPolicyUrl = o["privacyPolicyUrl"].text(),
                appearance = PolicyAppearance.parse(o["appearance"]),
                branding = o["branding"].text(),
                source = o,
            )
        }

        private fun envelope(o: JsonObject): Envelope? {
            return Envelope(
                firstLayer = o["firstLayer"].text() ?: return null,
                controls = (o["controls"] as? JsonArray)?.map { control(it as? JsonObject ?: return null) ?: return null } ?: return null,
                notices = (o["notices"] as? JsonArray)?.map { it.text() ?: return null } ?: return null,
                hash = o["hash"].text() ?: return null,
                container = (o["container"] as? JsonObject)?.let {
                    Container(it["type"].text() ?: return null, it["position"].text() ?: it["edge"].text() ?: it["side"].text())
                },
                blocking = o["blocking"].flag(),
            )
        }

        private fun control(o: JsonObject): Control? {
            val value = o["value"] as? JsonPrimitive
            return Control(
                id = o["id"].text() ?: return null,
                kind = o["kind"].text() ?: return null,
                layer = o["layer"].text() ?: return null,
                group = o["group"].text() ?: return null,
                locked = o["locked"].flag() ?: return null,
                viewRevision = o["viewRevision"].text() ?: return null,
                value = when {
                    value == null || value is JsonNull -> null
                    value.isString -> if (value.content == "unanswered") Value.UNANSWERED else return null
                    else -> when (value.booleanOrNull) { true -> Value.ON; false -> Value.OFF; null -> return null }
                },
                disabled = o["disabled"].flag() == true,
                parent = o["parent"].text(),
                operation = o["operation"].text(),
                actor = o["actor"].text(),
                rights = (o["rights"] as? JsonArray)?.mapNotNull { it.text() }.orEmpty(),
                exercised = (o["exercised"] as? JsonArray)?.mapNotNull { it.text() }.orEmpty(),
                icon = o["icon"].text(),
                alternativeGroup = o["alternativeGroup"].text(),
                notice = (o["notice"] as? JsonObject)?.let { Notice(it["id"].text() ?: return null, it["version"].text() ?: return null) },
            )
        }

        private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

        private fun JsonElement?.flag(): Boolean? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull

        private fun JsonElement?.integer(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
    }
}

/** The surfaces whose body, links and objection rows count as delivered. */
enum class ConsentEnvelopeSurface(val wire: String) { FIRST_LAYER("first-layer"), SETTINGS("settings"), PERSISTENT_LINKS("persistent-links") }

/** How the first layer is dismissed: Close, or a Continue the host app wires. */
enum class ConsentEnvelopeDismissal(val wire: String) { CLOSE("close"), CONTINUE("continue") }

/** Where a press came from, as the session records it. */
enum class ConsentEnvelopeSource(val wire: String) { BANNER("banner"), DIALOG("dialog"), WIDGET("widget") }

/** What the person did on a contract-2 screen, for the session to record. */
sealed interface ConsentEnvelopeIntent {
    data class Press(val control: String, val source: ConsentEnvelopeSource, val value: Boolean? = null, val right: String? = null, val lift: Boolean? = null) : ConsentEnvelopeIntent
    data class Set(val control: String, val value: Boolean) : ConsentEnvelopeIntent
    data object Save : ConsentEnvelopeIntent
    data class Dismiss(val how: ConsentEnvelopeDismissal) : ConsentEnvelopeIntent
    data class ConfirmLift(val requestId: String) : ConsentEnvelopeIntent
    data class CancelLift(val requestId: String) : ConsentEnvelopeIntent
    /** A surface's body, or one of its links or objection rows ([control]), was half on screen. */
    data class Delivered(val surface: ConsentEnvelopeSurface, val control: String? = null) : ConsentEnvelopeIntent
    data object Closed : ConsentEnvelopeIntent

    /** Whether the session answers it. */
    val answered: Boolean get() = this is Press || this == Save || this is Dismiss || this is ConfirmLift

    /** The `NativeSessionIntent` JSON for this intent on [screen]. */
    fun json(id: String, screen: ConsentEnvelopeScreen): String = buildJsonObject {
        put("id", id)
        put("viewRevision", screen.viewRevision)
        put("view", screen.view)
        when (val intent = this@ConsentEnvelopeIntent) {
            is Press -> {
                put("type", "press")
                put("control", intent.control)
                put("source", intent.source.wire)
                intent.value?.let { put("value", it) }
                intent.right?.let { put("right", it) }
                intent.lift?.let { put("lift", it) }
            }
            is Set -> {
                put("type", "set")
                put("control", intent.control)
                put("value", intent.value)
            }
            Save -> put("type", "save")
            is Dismiss -> {
                put("type", "dismiss")
                put("how", intent.how.wire)
            }
            is ConfirmLift -> {
                put("type", "confirm-lift")
                put("requestId", intent.requestId)
            }
            is CancelLift -> {
                put("type", "cancel-lift")
                put("requestId", intent.requestId)
            }
            is Delivered -> {
                put("type", "delivered")
                put("surface", intent.surface.wire)
                intent.control?.let { put("control", it) }
            }
            Closed -> put("type", "closed")
        }
    }.toString()
}

/**
 * One contract-2 presentation: the screen the host's session last handed over, what this side
 * shows of it, and the intents it sent and is waiting on. The stock screens read it. Use it from
 * the main thread. The twin of `ConsentEnvelopeSession` in Swift.
 *
 * @param send Hands the host one `NativeSessionIntent` JSON.
 */
/** The answered-intent exchange of a [ConsentEnvelopeSession]: idle, or waiting on one answer. */
internal sealed interface EnvelopeExchange {
    data object Idle : EnvelopeExchange
    data class Waiting(val id: String) : EnvelopeExchange
}

internal sealed interface EnvelopeExchangeEvent {
    data class Sent(val id: String) : EnvelopeExchangeEvent
    data class Answered(val id: String) : EnvelopeExchangeEvent
    data class TimedOut(val id: String) : EnvelopeExchangeEvent
}

/** One intent waits at a time; only its own answer or timeout ends the wait. */
internal fun EnvelopeExchange.next(event: EnvelopeExchangeEvent): EnvelopeExchange = when (event) {
    is EnvelopeExchangeEvent.Sent -> if (this == EnvelopeExchange.Idle) EnvelopeExchange.Waiting(event.id) else this
    is EnvelopeExchangeEvent.Answered -> if (this is EnvelopeExchange.Waiting && id == event.id) EnvelopeExchange.Idle else this
    is EnvelopeExchangeEvent.TimedOut -> if (this is EnvelopeExchange.Waiting && id == event.id) EnvelopeExchange.Idle else this
}

@OptIn(InthInternalApi::class)
class ConsentEnvelopeSession(
    screen: ConsentEnvelopeScreen,
    private val send: (String) -> Unit,
    /** How long an answered intent waits for the host before it counts as failed (`timeout`). */
    private val answerTimeoutMs: Long = DEFAULT_ANSWER_TIMEOUT_MS,
    scheduler: Scheduler = MainThreadScheduler,
) {
    var screen by mutableStateOf(screen); private set
    /** Settings are open, because the host asked or the person opened them. */
    var settings by mutableStateOf(screen.show == ConsentEnvelopeScreen.Show.SETTINGS); private set
    /** An answered intent is in flight; every control waits for it. */
    var busy by mutableStateOf(false); private set
    /** The last answered intent was refused or failed. */
    var failed by mutableStateOf(false); private set
    /** Why the session refused the last answered intent, such as `stale-view`; null once one is answered ok. */
    var failureReason by mutableStateOf<String?>(null); private set

    /** The line under a refused intent: the pack's `note.stale-view` when the session refused it as `stale-view`; the pack words no other failure, so empty. */
    val failureMessage: String get() = if (failureReason == "stale-view") screen.string("note.stale-view") else ""
    /** The alternative group whose rights are shown. */
    var openGroup by mutableStateOf<String?>(null)
    /** Called after [screen] or [settings] changed, so a presenter can follow [shows]. */
    internal var onChange: (() -> Unit)? = null
    private var count = 0
    private val waiting = mutableMapOf<String, (Boolean) -> Unit>()

    /**
     * The fsm runner, because the wait owns a timer: leaving Waiting cancels it, so an answer
     * and a timeout can never both settle one intent. Every event arrives on the main thread.
     */
    private val exchange = StateMachine<EnvelopeExchange, EnvelopeExchangeEvent>(
        EnvelopeExchange.Idle,
        transition = { state, event -> state.next(event) },
        scheduler = scheduler,
        onEnter = { state, scope ->
            busy = state is EnvelopeExchange.Waiting
            if (state is EnvelopeExchange.Waiting && answerTimeoutMs > 0) {
                scope.schedule(answerTimeoutMs) { if (scope.active) timedOut(state.id) }
            }
        },
    )

    private fun timedOut(id: String) {
        val done = waiting.remove(id) ?: return
        exchange.send(EnvelopeExchangeEvent.TimedOut(id))
        failed = true
        failureReason = TIMEOUT
        done(false)
    }
    private val delivered = mutableSetOf<String>()

    /** Take the host's next screen. */
    fun update(next: ConsentEnvelopeScreen) {
        if (next.show == ConsentEnvelopeScreen.Show.SETTINGS && screen.show != ConsentEnvelopeScreen.Show.SETTINGS) settings = true
        if (next != screen) screen = next
        onChange?.invoke()
    }

    /** The host's answer to an intent, a `NativeSessionIntentResult` JSON. */
    fun answer(id: String, result: String) {
        val done = waiting.remove(id) ?: return
        val answer = try {
            Json.parseToJsonElement(result) as? JsonObject
        } catch (_: IllegalArgumentException) {
            null
        }
        val ok = (answer?.get("ok") as? JsonPrimitive)?.booleanOrNull == true
        exchange.send(EnvelopeExchangeEvent.Answered(id))
        failed = !ok
        failureReason = if (ok) null else (answer?.get("reason") as? JsonPrimitive)?.takeIf { it.isString }?.content
        done(ok)
    }

    private fun intent(intent: ConsentEnvelopeIntent, then: (Boolean) -> Unit = {}) {
        count += 1
        val id = "native-$count"
        if (intent.answered) {
            if (exchange.state != EnvelopeExchange.Idle) return
            failed = false
            failureReason = null
            waiting[id] = then
            exchange.send(EnvelopeExchangeEvent.Sent(id))
        }
        send(intent.json(id, screen))
    }

    /** Press a control that records at once. A decision taken in settings closes them. */
    fun press(control: ConsentEnvelopeScreen.Control, source: ConsentEnvelopeSource, value: Boolean? = null, right: String? = null, lift: Boolean? = null) {
        val closes = source == ConsentEnvelopeSource.DIALOG && (control.kind == "accept-all" || control.kind == "reject-all")
        intent(ConsentEnvelopeIntent.Press(control.id, source, value, right, lift)) { ok -> if (ok && closes) closeLocally() }
    }

    /** Turn a switch: staged until Save for purpose, operation and separate switches, recorded at once for the others. */
    fun toggle(row: ConsentEnvelopeScreen.Row, value: Boolean) {
        if (row.disabled) return
        if (ConsentEnvelopeScreen.stages(row.control)) intent(ConsentEnvelopeIntent.Set(row.control.id, value))
        else press(row.control, if (settings) ConsentEnvelopeSource.DIALOG else ConsentEnvelopeSource.BANNER, value = value)
    }

    /** Save the staged switches. Settings close once the session recorded them. */
    fun save() = intent(ConsentEnvelopeIntent.Save) { ok -> if (ok) closeLocally() }

    /**
     * A Close the host app wires: the session records the first layer closed, refusing only what
     * is unanswered where the pack says Close refuses. The stock screens show none.
     */
    fun dismiss() = intent(ConsentEnvelopeIntent.Dismiss(ConsentEnvelopeDismissal.CLOSE))

    /**
     * A Continue the host app wires: the session records it as a dismissal, refusing only what is
     * unanswered where the pack says Continue refuses. The stock screens show none.
     */
    fun continueFirstLayer() = intent(ConsentEnvelopeIntent.Dismiss(ConsentEnvelopeDismissal.CONTINUE))

    /** Exercise a right from its title. Inert once exercised. */
    fun exercise(control: ConsentEnvelopeScreen.Control, right: String, source: ConsentEnvelopeSource) {
        if (right in control.exercised || control.disabled) return
        press(control, source, right = right)
    }

    /** Lift an exercised right. A two-step right then waits for [confirmOptBackIn]; pressing it again while it waits asks for the same request. */
    fun lift(control: ConsentEnvelopeScreen.Control, right: String) = press(control, ConsentEnvelopeSource.DIALOG, right = right, lift = true)

    /** The second step of the lift the confirmation shows: that request and no other. */
    fun confirmOptBackIn(lift: ConsentEnvelopeScreen.Lift) = intent(ConsentEnvelopeIntent.ConfirmLift(lift.requestId))

    /** Put a lift's confirmation away without lifting; the session drops that request. */
    fun cancelOptBackIn(lift: ConsentEnvelopeScreen.Lift) = intent(ConsentEnvelopeIntent.CancelLift(lift.requestId))

    /** The lift of [right] on [control] waiting for its confirmation, if any. */
    fun confirming(control: ConsentEnvelopeScreen.Control, right: String): ConsentEnvelopeScreen.Lift? = screen.confirming(control, right)

    fun openSettings() {
        settings = true
        onChange?.invoke()
    }

    /** Close settings without saving. Records nothing; the staged switches are dropped. */
    fun closeSettings() {
        if (!settings || busy) return
        closeLocally()
        intent(ConsentEnvelopeIntent.Closed)
    }

    private fun closeLocally() {
        settings = false
        onChange?.invoke()
    }

    internal fun resetSettings() {
        if (settings) settings = false
    }

    /** A surface's body, or the link or objection row [control], was at least half inside its window and scroll container. Sent once per element and view. */
    fun visible(surface: ConsentEnvelopeSurface, control: String? = null) {
        if (delivered.add("${surface.wire}|${control.orEmpty()}|${screen.view}")) intent(ConsentEnvelopeIntent.Delivered(surface, control))
    }

    enum class Shows { NOTICE, CHOICE, SETTINGS, PERSISTENT_LINKS, NOTHING }

    companion object {
        /** An answered intent's wait for the host, before it fails as [TIMEOUT]. */
        const val DEFAULT_ANSWER_TIMEOUT_MS: Long = 15_000

        /** [failureReason] of an intent the host did not answer in time. */
        const val TIMEOUT: String = "timeout"
    }

    /** What is on screen now. */
    val shows: Shows get() = if (settings) Shows.SETTINGS else when (screen.surface) {
        ConsentEnvelopeScreen.Surface.NOTICE -> Shows.NOTICE
        ConsentEnvelopeScreen.Surface.CHOICE -> Shows.CHOICE
        ConsentEnvelopeScreen.Surface.PERSISTENT_LINKS -> Shows.PERSISTENT_LINKS
        ConsentEnvelopeScreen.Surface.NOTHING -> Shows.NOTHING
    }
}
