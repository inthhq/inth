package com.inth.consentui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/**
 * The fallback look a policy carries (`policy.presentation.appearance`): its palettes, its button
 * style and emphasis, and its radii. The port of `PolicyAppearance` in
 * `packages/sdk/ui/src/theme/policy-appearance.ts`, with the same field names.
 *
 * A policy's appearance never overrides the app: a [ConsentTheme] field the app set in code or in
 * the manifest wins, field by field, as `--inth-*` tokens win over the policy's on the web. The
 * policy fills only the fields left at their stock value, so a field set to exactly its stock value
 * reads as unset and takes the policy's.
 */
internal data class PolicyAppearance(
    /** Corner radius of the buttons, in dp. Web: `--inth-radius-md`. */
    val buttonRadius: Int? = null,
    val buttonStyle: ButtonStyle? = null,
    val dark: Palette? = null,
    val emphasis: Emphasis? = null,
    val light: Palette? = null,
    /** Corner radius of the card, in dp. Web: `--inth-radius-lg`. */
    val radius: Int? = null,
) {
    /** One colour scheme's five colours, each `0xRRGGBB`. */
    data class Palette(val border: Int, val button: Int, val surface: Int, val text: Int, val textMuted: Int)

    enum class ButtonStyle(val wire: String) { FILLED("filled"), OUTLINED("outlined"), GHOST("ghost") }

    /** `accept` makes Reject quiet; `equal` keeps Reject and Accept equally strong. */
    enum class Emphasis(val wire: String) { EQUAL("equal"), ACCEPT("accept") }

    /**
     * The looks the policy asks for, as `policyConsentActions` on the web gives them: Accept, Reject
     * and a notice's acknowledgement wear [buttonStyle]; Customize is quiet, outlined or ghost
     * beside ghost buttons; `emphasis: accept` makes Reject quiet too. A policy that sets only
     * [emphasis] is drawn filled. Null when the policy sets neither.
     */
    val actions: PolicyActions? get() {
        if (buttonStyle == null && emphasis == null) return null
        val style = buttonStyle ?: ButtonStyle.FILLED
        val strong = ActionLook(ButtonLook.of(style), primary = true)
        val quiet = ActionLook(if (style == ButtonStyle.GHOST) ButtonLook.GHOST else ButtonLook.OUTLINED, primary = false)
        return PolicyActions(accept = strong, reject = if (emphasis == Emphasis.ACCEPT) quiet else strong, customize = quiet, dismiss = strong)
    }

    companion object {
        /**
         * The appearance [json] carries, or null when it carries nothing this build reads. A field
         * with a value this build does not know is left out, so it falls back to the stock look.
         */
        fun parse(json: JsonElement?): PolicyAppearance? {
            val o = json as? JsonObject ?: return null
            fun text(key: String) = (o[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
            fun radius(key: String) = (o[key] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.takeIf { it >= 0 }
            fun palette(key: String): Palette? {
                val p = o[key] as? JsonObject ?: return null
                fun hex(field: String): Int? = (p[field] as? JsonPrimitive)?.takeIf { it.isString }?.content
                    ?.takeIf { !it.contains(',') }?.let(ConsentThemeColor::parse)?.light
                return Palette(hex("border") ?: return null, hex("button") ?: return null, hex("surface") ?: return null,
                    hex("text") ?: return null, hex("textMuted") ?: return null)
            }
            val appearance = PolicyAppearance(
                buttonRadius = radius("buttonRadius"),
                buttonStyle = text("buttonStyle")?.let { value -> ButtonStyle.entries.firstOrNull { it.wire == value } },
                dark = palette("dark"),
                emphasis = text("emphasis")?.let { value -> Emphasis.entries.firstOrNull { it.wire == value } },
                light = palette("light"),
                radius = radius("radius"),
            )
            return appearance.takeIf { it != PolicyAppearance() }
        }

        /** Black or white, whichever reads better on [background], as `getContrastColor` on the web picks. */
        internal fun contrastLabel(background: Int): Int =
            if (ConsentTheme.contrastRatio(0x000000, background) >= ConsentTheme.contrastRatio(0xFFFFFF, background)) 0x000000 else 0xFFFFFF
    }
}

/** How a button draws: a fill, an outline, or text alone. */
internal enum class ButtonLook {
    FILLED, OUTLINED, GHOST;

    companion object {
        fun of(style: PolicyAppearance.ButtonStyle) = when (style) {
            PolicyAppearance.ButtonStyle.FILLED -> FILLED
            PolicyAppearance.ButtonStyle.OUTLINED -> OUTLINED
            PolicyAppearance.ButtonStyle.GHOST -> GHOST
        }
    }
}

/** One action's look. [primary] draws it in the button colour; otherwise it is neutral, in the text colour. */
internal data class ActionLook(val look: ButtonLook, val primary: Boolean)

/** The looks of the first layer's actions, from [PolicyAppearance.actions]. */
internal data class PolicyActions(val accept: ActionLook, val reject: ActionLook, val customize: ActionLook, val dismiss: ActionLook) {
    fun of(role: ActionRole): ActionLook = when (role) {
        ActionRole.ACCEPT -> accept
        ActionRole.REJECT -> reject
        ActionRole.CUSTOMIZE -> customize
        ActionRole.DISMISS -> dismiss
    }
}

/** The first-layer action a button is, so a policy's [PolicyActions] can give it its look. */
internal enum class ActionRole { ACCEPT, REJECT, CUSTOMIZE, DISMISS }

/**
 * A per-scheme policy colour (each opaque sRGB `0xRRGGBB`), leaving any scheme the policy did not
 * specify as `null` so stock styling stays intact there.
 */
internal data class PolicySchemeColor(val light: Int? = null, val dark: Int? = null) {
    @Composable @ReadOnlyComposable
    fun color(): Color? = (if (isSystemInDarkTheme()) dark else light)?.let { Color(0xFF000000L or it.toLong()) }
}

/**
 * What the policy changes beyond the theme's tokens: the first layer's button looks, the button
 * and card radii where the app sets none, and the palette's border colour. Every field null draws
 * the stock look.
 */
internal data class PolicyLook(
    val actions: PolicyActions? = null,
    val buttonRadius: Dp? = null,
    val cardRadius: Dp? = null,
    val border: PolicySchemeColor? = null,
)

/** The policy look in scope. Set by [InthConsent]. */
internal val LocalPolicyLook = staticCompositionLocalOf { PolicyLook() }

/** [appearance]'s [PolicyLook] under this theme, the one the app passed before [resolved]. */
internal fun ConsentTheme.policyLook(appearance: PolicyAppearance?): PolicyLook =
    PolicyLook(
        actions = appearance?.actions,
        buttonRadius = policyButtonRadius(appearance),
        cardRadius = policyCardRadius(appearance),
        border = appearance?.takeIf { it.light != null || it.dark != null }?.let { PolicySchemeColor(it.light?.border, it.dark?.border) },
    )

/**
 * This theme as the screens draw it under [appearance]: the system colours where they apply, then
 * the policy's palette and radii in every field this theme leaves at its stock value, then the
 * decision-contrast guard. A field the app set wins, as code-set tokens win on the web. A scheme
 * the policy has no palette for keeps the stock colours, as the web resets them in dark mode.
 *
 * @param accent The app's accent, read only when the system colours are used.
 */
internal fun ConsentTheme.resolved(appearance: PolicyAppearance?, accent: () -> ConsentThemeColor): ConsentTheme {
    val stock = if (usesSystemColours) withSystemAppearance(accent()) else this
    if (appearance == null || (appearance.light == null && appearance.dark == null && appearance.buttonRadius == null && appearance.radius == null)) {
        return stock.withReadableDecisions()
    }
    val host = colors
    val default = ConsentTheme.Colors.default
    val light = appearance.light
    val dark = appearance.dark
    // Scheme by scheme: an app that set only its dark colour leaves the policy's light one.
    fun pick(hostValue: ConsentThemeColor, stockDefault: ConsentThemeColor, fallback: ConsentThemeColor,
        from: (PolicyAppearance.Palette) -> Int): ConsentThemeColor = ConsentThemeColor(
        if (hostValue.light != stockDefault.light) hostValue.light else light?.let(from) ?: fallback.light,
        if (hostValue.dark != stockDefault.dark) hostValue.dark else dark?.let(from) ?: fallback.dark,
    )
    // A label follows its fill: in a scheme where the app set the fill, the policy does not pick its label.
    fun label(hostFill: ConsentThemeColor, stockFill: ConsentThemeColor, hostLabel: ConsentThemeColor, picked: ConsentThemeColor) =
        ConsentThemeColor(
            if (hostFill.light != stockFill.light) hostLabel.light else picked.light,
            if (hostFill.dark != stockFill.dark) hostLabel.dark else picked.dark,
        )
    fun tint(palette: PolicyAppearance.Palette, fraction: Float) =
        ConsentThemeColor(palette.surface).blended(ConsentThemeColor(palette.text), fraction).light
    val s = stock.colors
    // The page under the cards is the policy's surface, a step toward its text so the cards still read.
    val canvas = pick(host.canvas, default.canvas, s.canvas) { tint(it, 0.04f) }
    val surface = pick(host.surface, default.surface, s.surface) { it.surface }
    val merged = ConsentTheme.Colors(
        canvas = canvas,
        surface = surface,
        surfaceMuted = pick(host.surfaceMuted, default.surfaceMuted, s.surfaceMuted) { tint(it, 0.08f) },
        // The app's text stays only where it reads on both the cards and the page under them.
        text = ConsentThemeColor(
            readableHostText(host.text.light, default.text.light, listOf(surface.light, canvas.light), light, s.text.light),
            readableHostText(host.text.dark, default.text.dark, listOf(surface.dark, canvas.dark), dark, s.text.dark),
        ),
        textMuted = pick(host.textMuted, default.textMuted, s.textMuted) { it.textMuted },
        primary = pick(host.primary, default.primary, s.primary) { it.button },
        textOnPrimary = label(host.primary, default.primary, host.textOnPrimary,
            pick(host.textOnPrimary, default.textOnPrimary, s.textOnPrimary) { PolicyAppearance.contrastLabel(it.button) }),
        decision = pick(host.decision, default.decision, s.decision) { it.button },
        textOnDecision = label(host.decision, default.decision, host.textOnDecision,
            pick(host.textOnDecision, default.textOnDecision, s.textOnDecision) { PolicyAppearance.contrastLabel(it.button) }),
    )
    val stockRadius = ConsentTheme.Radius()
    val radius = radius.copy(
        md = if (radius.md == stockRadius.md) appearance.buttonRadius?.dp ?: radius.md else radius.md,
        lg = radius.lg ?: appearance.radius?.dp,
    )
    return stock.copy(colors = merged, radius = radius).withReadableDecisions()
}

/**
 * One scheme's text colour under [palette]. Text sits on the card surface and, on the full-screen
 * first layer and the settings page, straight on the canvas, so [grounds] holds both as drawn.
 * The app's text where it set one and it reads at 4.5:1 on every ground; else the policy's text
 * where that does; else the app's text, as on the web and in Swift, since no one colour reads on
 * both. Without an app text, the policy's text, else the stock text.
 */
private fun readableHostText(hostText: Int, stockText: Int, grounds: List<Int>,
    palette: PolicyAppearance.Palette?, fallback: Int): Int {
    val policyText = palette?.text ?: fallback
    if (hostText == stockText) return policyText
    fun reads(text: Int) = grounds.all { ConsentTheme.contrastRatio(text, it) >= TEXT_CONTRAST_FLOOR }
    return if (palette == null || reads(hostText) || !reads(policyText)) hostText else policyText
}

/** The button corner radius the policy sets and the app's `radius.md` does not; null otherwise. A button's slot radius still wins over it. */
private fun ConsentTheme.policyButtonRadius(appearance: PolicyAppearance?): Dp? =
    appearance?.buttonRadius?.takeIf { radius.md == ConsentTheme.Radius().md }?.dp

/**
 * The colour content in scope is drawn straight on: the canvas of the full-screen first layer and
 * the settings page, or the surface of a card, sheet or dialog. `null` is the surface.
 */
internal val LocalInkGround = staticCompositionLocalOf<ConsentThemeColor?> { null }

/** The ground in scope; see [LocalInkGround]. */
internal val ConsentTheme.inkGround: ConsentThemeColor
    @Composable @ReadOnlyComposable get() = LocalInkGround.current ?: colors.surface

/** Draw [content] straight on [ground], so its bare text is checked against it. */
@Composable internal fun OnInkGround(ground: ConsentThemeColor, content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalInkGround provides ground, content = content)

/**
 * [color], or the text colour in an appearance where [color] reads under [floor] on [ground],
 * or black or white where the text colour does too. An outlined or ghost Accept or Reject draws its
 * label in the fill colour straight on its ground, and those two actions keep the decision floor
 * (5:1) a filled pair keeps.
 */
internal fun ConsentTheme.readableOnSurface(
    color: ConsentThemeColor,
    floor: Double = ConsentTheme.DECISION_CONTRAST_FLOOR,
    ground: ConsentThemeColor = colors.surface,
): ConsentThemeColor {
    fun pick(wanted: Int, text: Int, surface: Int): Int = when {
        ConsentTheme.contrastRatio(wanted, surface) >= floor -> wanted
        ConsentTheme.contrastRatio(text, surface) >= floor -> text
        else -> PolicyAppearance.contrastLabel(surface)
    }
    return ConsentThemeColor(
        pick(color.light, colors.text.light, ground.light),
        pick(color.dark, colors.text.dark, ground.dark),
    )
}

/** WCAG's 4.5:1 for text: what links and other bare text actions keep on the surface. */
internal const val TEXT_CONTRAST_FLOOR = 4.5

/**
 * What links and other bare text actions draw in on [ground]: the accent, or a colour that reads
 * there where the accent does not. A policy's button colour is a fill, and a pale one fails as text.
 */
internal fun ConsentTheme.linkInkOn(ground: ConsentThemeColor): ConsentThemeColor =
    readableOnSurface(colors.primary, TEXT_CONTRAST_FLOOR, ground)

/** [linkInkOn] the ground in scope. */
internal val ConsentTheme.linkInk: ConsentThemeColor
    @Composable @ReadOnlyComposable get() = linkInkOn(inkGround)

/** The card corner radius under a policy that sets one: the app's `radius.lg`, else the policy's; null otherwise. */
private fun ConsentTheme.policyCardRadius(appearance: PolicyAppearance?): Dp? =
    appearance?.radius?.let { radius.lg ?: it.dp }
