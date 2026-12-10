package com.inth.consentui

import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Bundle
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.floatOrNull
import kotlin.math.max
import kotlin.math.min

/** One colour with a light and a dark value, each an sRGB `0xRRGGBB`. */
data class ConsentThemeColor(val light: Int, val dark: Int = light) {
    /** The value for the current appearance. */
    @Composable @ReadOnlyComposable
    fun color(): Color = Color(0xFF000000L or (if (isSystemInDarkTheme()) dark else light).toLong())

    /** The opaque sRGB `0xRRGGBB` value for [isDark] appearance. */
    internal fun rgb(isDark: Boolean): Int = if (isDark) dark else light

    /**
     * This colour moved [fraction] of the way toward [other] in each appearance, in sRGB.
     * `0f` keeps this colour and `1f` is [other]; values outside `0f..1f` are clamped.
     */
    fun blended(toward: ConsentThemeColor, fraction: Float): ConsentThemeColor =
        ConsentThemeColor(mix(light, toward.light, fraction), mix(dark, toward.dark, fraction))

    companion object {
        private fun mix(from: Int, to: Int, fraction: Float): Int {
            val amount = fraction.coerceIn(0f, 1f)
            fun channel(shift: Int): Int {
                val start = (from shr shift) and 255
                val end = (to shr shift) and 255
                return Math.round(start + (end - start) * amount) shl shift
            }
            return channel(16) or channel(8) or channel(0)
        }

        /** Parse `#RRGGBB`, `RRGGBB`, or `#RRGGBB,#RRGGBB` (light, dark); `null` for anything else. */
        fun parse(text: String): ConsentThemeColor? {
            val parts = text.split(",").map { part ->
                val hex = part.trim().removePrefix("#")
                if (hex.length == 6) hex.toIntOrNull(16) else null
            }
            if (parts.isEmpty() || parts.size > 2 || parts.any { it == null }) return null
            return ConsentThemeColor(parts[0]!!, parts.getOrNull(1) ?: parts[0]!!)
        }
    }
}

/**
 * Appearance of the native consent screens. Every value has a c15t default.
 *
 * Pass one to [InthConsent], set [current] once in `Application.onCreate`, or declare the
 * same values as `<meta-data>` under the [Meta] names. Manifest values override [current];
 * an explicit theme passed to [InthConsent] takes precedence over both.
 */
data class ConsentTheme(
    val colors: Colors = Colors.default,
    val radius: Radius = Radius(),
    val spacing: Spacing = Spacing(),
    val typography: Typography = Typography(),
    /** Per-part overrides on top of the tokens. */
    val slots: Map<Slot, SlotStyle> = emptyMap(),
    val brand: Brand = Brand(),
    val copy: Copy = Copy.default,
    /**
     * No effect. The backend decides whether the provider tag shows (`branding: none` hides
     * it), as on the web, where `hideBranding` was removed.
     */
    @Deprecated("The backend decides the provider tag; this field has no effect.")
    val showsBranding: Boolean = true,
    /**
     * No effect. The provider tag and the stock identity's placeholder mark show the Inth mark
     * unless the backend's `branding: none` hides the tag.
     */
    @Deprecated("The backend decides the provider tag; this field has no effect.")
    val branding: Branding = Branding.Inth,
    /**
     * How the stock screens show the first layer and the notice. The app chooses it; the policy's
     * container, position and edge style do not apply on mobile, but its blocking rule does.
     */
    val presentation: Presentation = Presentation.FullPage,
    /** Source of the stock colours. */
    val appearance: Appearance = Appearance.System,
    /** Position of Save Settings in Privacy Settings. */
    val savePlacement: SavePlacement = SavePlacement.Top,
) {
    /** The overrides for [slot], or an empty style. */
    fun slot(slot: Slot): SlotStyle = slots[slot] ?: SlotStyle()

    /**
     * Semantic colours. Components never use a raw value outside this set. A name that has a web
     * token is that token's name: [primary] is `--inth-primary`, [textMuted] is `--inth-text-muted`.
     */
    data class Colors(
        /** Page background behind every consent screen. No web token. */
        val canvas: ConsentThemeColor,
        /** Cards and list rows that sit on the canvas. Web: `--inth-surface`. */
        val surface: ConsentThemeColor,
        /** A quieter surface for subordinate content such as the partner purposes list. No web token. */
        val surfaceMuted: ConsentThemeColor,
        /** Primary text. Web: `--inth-text`. */
        val text: ConsentThemeColor,
        /** Supporting text and section labels. Web: `--inth-text-muted`. */
        val textMuted: ConsentThemeColor,
        /** Links, switches, the Save button, and the brand eyebrow. Web: `--inth-primary`. */
        val primary: ConsentThemeColor,
        /** Text on [primary]. Web: `--inth-text-on-primary`. */
        val textOnPrimary: ConsentThemeColor,
        /**
         * Fill of the two decision buttons. Accept all and Reject all always share it. In an
         * appearance where it and [textOnDecision] are below 5:1 contrast, the stock pair is used.
         * No web token.
         */
        val decision: ConsentThemeColor,
        /** Text on [decision]. Needs at least 5:1 contrast with it; see [decision]. No web token. */
        val textOnDecision: ConsentThemeColor,
    ) {
        /**
         * Text of an On or Partly on status tag. The tag sits on a 14% tint of [primary], and the
         * primary alone does not reach 4.5:1 on its own tint at label size, so the label is the
         * primary pulled toward [text]. Derived, so a host theme gets the same floor for free.
         */
        internal val statusTagText: ConsentThemeColor get() = primary.blended(toward = text, fraction = 0.3f)

        companion object {
            /**
             * Warm paper, ink decisions, and the web's blue for links and switches. [primary] is the
             * web's `--inth-primary` (`#2563EB`) in light. In dark it is the web's dark
             * `--inth-primary-text` (`#8AB4FF`), not the dark `--inth-primary` fill (`#2F66DF`):
             * native draws links in [primary], and the fill is only about 3.3:1 on the dark surface.
             */
            val default = Colors(
                canvas = ConsentThemeColor(0xF8F4EE, 0x171411),
                surface = ConsentThemeColor(0xFFFFFF, 0x211D18),
                surfaceMuted = ConsentThemeColor(0xEFE9DF, 0x2B2620),
                text = ConsentThemeColor(0x1E1B17, 0xF3EEE6),
                textMuted = ConsentThemeColor(0x6B655D, 0xA49D93),
                primary = ConsentThemeColor(0x2563EB, 0x8AB4FF),
                textOnPrimary = ConsentThemeColor(0xFFFFFF, 0x0A1033),
                decision = ConsentThemeColor(0x1E1B17, 0xF3EEE6),
                textOnDecision = ConsentThemeColor(0xF8F4EE, 0x171411),
            )
        }
    }

    /** Corner radii, named after `--inth-radius-*`. */
    data class Radius(
        /** Status callouts. `null` follows [md] minus 2dp. */
        val sm: Dp? = null,
        /** Buttons and cards. Web: `--inth-radius-md`. */
        val md: Dp = 14.dp,
        /** The notice card and the dialogs. `null` follows [md] plus 6dp. */
        val lg: Dp? = null,
    ) {
        internal val resolvedSm: Dp get() = sm ?: (md - 2.dp).coerceAtLeast(0.dp)
        internal val resolvedLg: Dp get() = lg ?: (md + 6.dp)
    }

    /**
     * Spacing scale, named after `--inth-space-*`. Page gutters, stack gaps and section padding
     * read it; a control's own inset stays fixed so its tap target keeps its size.
     */
    data class Spacing(
        val xs: Dp = 4.dp,
        val sm: Dp = 8.dp,
        val md: Dp = 16.dp,
        val lg: Dp = 24.dp,
        val xl: Dp = 32.dp,
    )

    /** Type settings, named after the web `typography` tokens. */
    data class Typography(
        /** Face for every text role except the headline. `null` is the platform face. Web: `--inth-font-family`. */
        val fontFamily: FontFamily? = null,
        /** Typeface of the first-layer headline. No web token. */
        val headlineFont: HeadlineFont = HeadlineFont.SansSerif,
        val fontSize: FontSize = FontSize(),
    )

    /**
     * Sizes in sp, named after `--inth-font-size-*`. `null` keeps the Material size. Every text
     * role in a group scales with its token, so the hierarchy inside the group holds, and the
     * system font scale still applies on top.
     */
    data class FontSize(
        /** Supporting text, footnotes and captions. The Material default is 14sp (bodyMedium). */
        val sm: TextUnit? = null,
        /** Body text, row titles and buttons. The Material default is 16sp (bodyLarge). */
        val base: TextUnit? = null,
        /** The first-layer headline and screen titles. The stock headline is 34sp. */
        val lg: TextUnit? = null,
    )

    /** Parts a theme can restyle one at a time, named after the web `slots`. */
    enum class Slot(
        /** Name in the web theme and in `Info.plist`. */
        val key: String,
        internal val meta: String,
    ) {
        /** The first-layer headline. */
        ConsentBannerTitle("consentBannerTitle", "CONSENT_BANNER_TITLE"),
        /** The sentence under the first-layer headline. */
        ConsentBannerDescription("consentBannerDescription", "CONSENT_BANNER_DESCRIPTION"),
        /** Accept all and Reject all, and the other filled decisions. Both always share it. */
        ButtonPrimary("buttonPrimary", "BUTTON_PRIMARY"),
        /** Outlined actions such as Customize and Privacy settings. */
        ButtonSecondary("buttonSecondary", "BUTTON_SECONDARY"),
    }

    /**
     * One part's overrides. Each field names the CSS property a web slot's `style` would set, and
     * `null` keeps the theme value. A field the part does not draw is ignored.
     */
    data class SlotStyle(
        val color: ConsentThemeColor? = null,
        /** Fill of a button. */
        val backgroundColor: ConsentThemeColor? = null,
        /** Corner radius of a button. */
        val borderRadius: Dp? = null,
        val fontSize: TextUnit? = null,
    )

    /** Typeface of the first-layer headline. Body text always uses the system face. */
    sealed interface HeadlineFont {
        /** The device serif, Noto Serif on stock Android. */
        data object Serif : HeadlineFont
        /** The platform default face. Android has no rounded system face, so `rounded` resolves here too. */
        data object SansSerif : HeadlineFont
        /** A font the app bundles. */
        data class Custom(val fontFamily: FontFamily) : HeadlineFont

        val family: FontFamily get() = when (this) {
            Serif -> FontFamily.Serif
            SansSerif -> FontFamily.Default
            is Custom -> fontFamily
        }
    }

    /**
     * The replaceable app identity above the headline. The stock header uses the selected
     * provider logo and a placeholder name until the host supplies its own name or mark.
     */
    data class Brand(
        /** Short name shown as an eyebrow. `null` shows a placeholder in the policy's language. */
        val name: String? = null,
        /** Drawable resource for the mark. `null` uses the selected provider logo. An unreadable
         * explicit mark gets the name's initial. Rendered in a 56dp square tile. */
        val markResId: Int? = null,
        /** `true` shows no identity at all: the headline starts the page. */
        val hidden: Boolean = false,
    ) {
        companion object {
            /** No app mark or name above the headline. */
            val Hidden = Brand(hidden = true)
        }
    }

    /** Provider identity displayed in the provider tag. Built-in marks are bundled vectors. */
    sealed interface Branding {
        val name: String
        /** No effect: the mobile screens draw only the Inth mark. */
        @Deprecated("The mobile screens draw only the Inth mark.")
        data object C15t : Branding { override val name = "c15t" }
        data object Inth : Branding { override val name = "Inth" }
        /** An app-bundled logo. A missing logo renders the provider name alone. */
        data class Custom(override val name: String, val markResId: Int? = null) : Branding
    }

    /**
     * How the first layer and the notice are shown. Under both, a policy that blocks the app waits
     * for a choice, and one that does not gives a close button that records nothing.
     */
    enum class Presentation {
        /** A full page: the default. */
        FullPage,
        /**
         * A rounded card at the bottom of the screen. Under a policy that does not block, the app
         * stays usable around it; under one that blocks, a scrim covers the app and the card waits
         * for a choice.
         */
        Card;

        internal companion object {
            /** A `PRESENTATION` value (`fullPage` or `card`). */
            fun of(value: String): Presentation? = entries.firstOrNull { it.name.equals(value.trim(), ignoreCase = true) }

            /** The retired `FIRST_LAYER` value: `page` is the full page, `sheet` and `prompt` the card. */
            fun ofFirstLayer(value: String): Presentation? = when (value.trim().lowercase()) {
                "page" -> FullPage
                "sheet", "prompt" -> Card
                else -> null
            }
        }
    }

    /**
     * Where Save Settings sits in Privacy Settings. Reject All and Accept All stay together at the
     * bottom either way. At font scale 1.5 and above Save is always at the bottom.
     */
    enum class SavePlacement {
        /** A full-width button under Reject All and Accept All. */
        Bottom,
        /** A text button at the end of the top app bar. */
        Top,
    }

    /** Where the stock colours come from. A theme whose [colors] a host has set keeps them. */
    enum class Appearance {
        /** Warm paper and ink. */
        Paper,
        /**
         * The platform's own backgrounds and text colours with the app's accent colour, and a
         * centred first-layer page.
         */
        System;

        internal companion object {
            /** Parses `paper`, `system`, or the legacy `c15t` alias for [Paper]. */
            fun of(value: String): Appearance? = when (value.trim().lowercase()) {
                "paper", "c15t" -> Paper
                "system" -> System
                else -> null
            }
        }
    }

    /**
     * First-layer copy a host may replace. Decision labels are not here on purpose. A `null` field
     * shows the stock copy from `@inth/sdk-translations` in the policy's language; a host string is
     * shown as given in every language.
     */
    data class Copy(
        /** The headline. Keep it short: it is set in display type. */
        val headline: String? = null,
        /** The sentence under the headline. Partner and category details stay native. */
        val introduction: String? = null,
    ) {
        companion object {
            /** The stock copy, translated. */
            val default = Copy()
        }
    }

    /**
     * `<meta-data>` names. Each colour is `#RRGGBB` or `#RRGGBB,#RRGGBB` (light, dark), or a colour
     * resource. Radii and spacing are numbers of dp; font sizes are numbers of sp.
     */
    object Meta {
        const val META_PRIMARY = "com.inth.consent.PRIMARY"
        const val META_TEXT_ON_PRIMARY = "com.inth.consent.TEXT_ON_PRIMARY"
        const val META_CANVAS = "com.inth.consent.CANVAS"
        const val META_SURFACE = "com.inth.consent.SURFACE"
        const val META_SURFACE_MUTED = "com.inth.consent.SURFACE_MUTED"
        const val META_TEXT = "com.inth.consent.TEXT"
        const val META_TEXT_MUTED = "com.inth.consent.TEXT_MUTED"
        const val META_DECISION = "com.inth.consent.DECISION"
        const val META_TEXT_ON_DECISION = "com.inth.consent.TEXT_ON_DECISION"
        const val META_RADIUS_SM = "com.inth.consent.RADIUS_SM"
        const val META_RADIUS_MD = "com.inth.consent.RADIUS_MD"
        const val META_RADIUS_LG = "com.inth.consent.RADIUS_LG"
        const val META_SPACE_XS = "com.inth.consent.SPACE_XS"
        const val META_SPACE_SM = "com.inth.consent.SPACE_SM"
        const val META_SPACE_MD = "com.inth.consent.SPACE_MD"
        const val META_SPACE_LG = "com.inth.consent.SPACE_LG"
        const val META_SPACE_XL = "com.inth.consent.SPACE_XL"
        /** A font resource. */
        const val META_FONT_FAMILY = "com.inth.consent.FONT_FAMILY"
        const val META_FONT_SIZE_SM = "com.inth.consent.FONT_SIZE_SM"
        const val META_FONT_SIZE_BASE = "com.inth.consent.FONT_SIZE_BASE"
        const val META_FONT_SIZE_LG = "com.inth.consent.FONT_SIZE_LG"
        /** `serif`, `sans`, or a font resource. */
        const val META_HEADLINE_FONT = "com.inth.consent.HEADLINE_FONT"
        /**
         * One slot field, such as `com.inth.consent.BUTTON_PRIMARY_BACKGROUND_COLOR`. [field] is
         * `COLOR`, `BACKGROUND_COLOR`, `BORDER_RADIUS` or `FONT_SIZE`.
         */
        fun slot(slot: Slot, field: String): String = "com.inth.consent.${slot.meta}_$field"
        /** A Boolean. `false` hides the app mark and name above the headline. */
        const val META_BRAND = "com.inth.consent.BRAND"
        const val META_BRAND_NAME = "com.inth.consent.BRAND_NAME"
        /** A drawable resource. */
        const val META_BRAND_MARK = "com.inth.consent.BRAND_MARK"
        const val META_HEADLINE = "com.inth.consent.HEADLINE"
        const val META_INTRODUCTION = "com.inth.consent.INTRODUCTION"
        /** `fullPage` or `card`: [presentation]. */
        const val META_PRESENTATION = "com.inth.consent.PRESENTATION"
        /**
         * The retired layout key, read when [META_PRESENTATION] is absent so manifests written for it
         * keep a meaning: `page` is the full page, `sheet` and `prompt` the card.
         */
        const val META_FIRST_LAYER = "com.inth.consent.FIRST_LAYER"
        /** `paper` or `system`. */
        const val META_APPEARANCE = "com.inth.consent.APPEARANCE"
        /** `bottom` or `top`. */
        const val META_SAVE_PLACEMENT = "com.inth.consent.SAVE_PLACEMENT"
        /** Read into [showsBranding], which has no effect: the backend decides the provider tag. */
        const val META_BRANDING = "com.inth.consent.BRANDING"
        /** Read into [branding], which has no effect: the backend decides the provider tag. */
        const val META_BRANDING_PROVIDER = "com.inth.consent.BRANDING_PROVIDER"
        /** Read into [branding], which has no effect. */
        const val META_BRANDING_NAME = "com.inth.consent.BRANDING_NAME"
        /** Read into [branding], which has no effect. */
        const val META_BRANDING_MARK = "com.inth.consent.BRANDING_MARK"
    }

    /**
     * Apply any [Meta] values in [bundle] over this theme. Unreadable values keep the existing
     * value; a theme never half-applies. Resources are resolved against [context].
     */
    fun applying(bundle: Bundle?, context: Context): ConsentTheme {
        if (bundle == null) return this
        @Suppress("DEPRECATION") fun raw(key: String): Any? = bundle.get(key)
        fun text(key: String): String? = raw(key)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
        fun readColor(key: String): ConsentThemeColor? = when (val value = raw(key)) {
            // AAPT stores a literal #RRGGBB as an opaque ARGB integer, not a string.
            is Int -> if (value ushr 24 == 0xFF) ConsentThemeColor(value and 0xFFFFFF)
                else runCatching { ConsentThemeColor(context.getColor(value) and 0xFFFFFF) }.getOrNull()
            is String -> ConsentThemeColor.parse(value)
            else -> null
        }
        fun color(key: String, current: ConsentThemeColor): ConsentThemeColor = readColor(key) ?: current
        fun resource(key: String, type: String): Int? = when (val value = raw(key)) {
            is Int -> value.takeIf { it != 0 }
            is String -> context.resources.getIdentifier(value.trim().removePrefix("@$type/"), type, context.packageName).takeIf { it != 0 }
            else -> null
        }
        val c = colors
        /** A finite number at least 0, or above 0 when [positive]; `null` when unreadable. */
        fun number(key: String, positive: Boolean = false): Float? = when (val value = raw(key)) {
            is Number -> value.toFloat()
            is String -> value.trim().toFloatOrNull()
            else -> null
        }?.takeIf { it.isFinite() && if (positive) it > 0 else it >= 0 }
        fun dp(key: String): Dp? = number(key)?.dp
        fun sp(key: String): TextUnit? = number(key, positive = true)?.sp
        val font = when (val name = text(Meta.META_HEADLINE_FONT)?.lowercase()) {
            null -> typography.headlineFont
            "serif" -> HeadlineFont.Serif
            "sans", "sans-serif", "sansserif", "system", "rounded" -> HeadlineFont.SansSerif
            else -> resource(Meta.META_HEADLINE_FONT, "font")?.let { HeadlineFont.Custom(FontFamily(Font(it))) } ?: typography.headlineFont
        }
        val family = resource(Meta.META_FONT_FAMILY, "font")?.let { FontFamily(Font(it)) } ?: typography.fontFamily
        val slotStyles = slots.toMutableMap()
        for (slot in Slot.entries) {
            val current = slot(slot)
            val next = current.copy(
                color = readColor(Meta.slot(slot, "COLOR")) ?: current.color,
                backgroundColor = readColor(Meta.slot(slot, "BACKGROUND_COLOR")) ?: current.backgroundColor,
                borderRadius = dp(Meta.slot(slot, "BORDER_RADIUS")) ?: current.borderRadius,
                fontSize = sp(Meta.slot(slot, "FONT_SIZE")) ?: current.fontSize,
            )
            if (next != SlotStyle()) slotStyles[slot] = next
        }
        fun flag(key: String): Boolean? = when (val value = raw(key)) {
            is Boolean -> value
            is Number -> value.toLong() != 0L
            is String -> when (value.trim().lowercase()) { "true", "1", "yes" -> true; "false", "0", "no" -> false; else -> null }
            else -> null
        }
        val visible = flag(Meta.META_BRANDING) ?: showsBranding
        val identityHidden = flag(Meta.META_BRAND)?.let { !it } ?: brand.hidden
        var provider = when (text(Meta.META_BRANDING_PROVIDER)?.lowercase()) {
            "c15t" -> Branding.C15t
            "inth", "consent" -> Branding.Inth
            else -> branding
        }
        val providerName = (raw(Meta.META_BRANDING_NAME) as? String)?.trim()?.takeIf { it.isNotEmpty() }
        val providerMark = resource(Meta.META_BRANDING_MARK, "drawable")?.takeIf { id ->
            runCatching { context.resources.getResourceTypeName(id) in listOf("drawable", "mipmap") }.getOrDefault(false)
        }
        if (providerName != null) provider = Branding.Custom(providerName, providerMark)
        else if (providerMark != null && provider is Branding.Custom) provider = provider.copy(markResId = providerMark)
        return copy(
            colors = Colors(
                canvas = color(Meta.META_CANVAS, c.canvas), surface = color(Meta.META_SURFACE, c.surface),
                surfaceMuted = color(Meta.META_SURFACE_MUTED, c.surfaceMuted), text = color(Meta.META_TEXT, c.text),
                textMuted = color(Meta.META_TEXT_MUTED, c.textMuted), primary = color(Meta.META_PRIMARY, c.primary),
                textOnPrimary = color(Meta.META_TEXT_ON_PRIMARY, c.textOnPrimary), decision = color(Meta.META_DECISION, c.decision),
                textOnDecision = color(Meta.META_TEXT_ON_DECISION, c.textOnDecision),
            ),
            radius = Radius(
                sm = dp(Meta.META_RADIUS_SM) ?: radius.sm, md = dp(Meta.META_RADIUS_MD) ?: radius.md, lg = dp(Meta.META_RADIUS_LG) ?: radius.lg,
            ),
            spacing = Spacing(
                xs = dp(Meta.META_SPACE_XS) ?: spacing.xs, sm = dp(Meta.META_SPACE_SM) ?: spacing.sm, md = dp(Meta.META_SPACE_MD) ?: spacing.md,
                lg = dp(Meta.META_SPACE_LG) ?: spacing.lg, xl = dp(Meta.META_SPACE_XL) ?: spacing.xl,
            ),
            typography = Typography(
                fontFamily = family, headlineFont = font,
                fontSize = FontSize(
                    sm = sp(Meta.META_FONT_SIZE_SM) ?: typography.fontSize.sm, base = sp(Meta.META_FONT_SIZE_BASE) ?: typography.fontSize.base,
                    lg = sp(Meta.META_FONT_SIZE_LG) ?: typography.fontSize.lg,
                ),
            ),
            slots = slotStyles,
            brand = Brand(name = text(Meta.META_BRAND_NAME) ?: brand.name, markResId = resource(Meta.META_BRAND_MARK, "drawable") ?: brand.markResId, hidden = identityHidden),
            copy = Copy(headline = text(Meta.META_HEADLINE) ?: copy.headline, introduction = text(Meta.META_INTRODUCTION) ?: copy.introduction),
            showsBranding = visible,
            branding = provider,
            appearance = text(Meta.META_APPEARANCE)?.let(Appearance::of) ?: appearance,
            savePlacement = text(Meta.META_SAVE_PLACEMENT)?.let { value -> SavePlacement.entries.firstOrNull { it.name.equals(value, ignoreCase = true) } } ?: savePlacement,
            presentation = text(Meta.META_PRESENTATION)?.let(Presentation::of)
                ?: text(Meta.META_FIRST_LAYER)?.let(Presentation::ofFirstLayer) ?: presentation,
        )
    }

    /**
     * Apply a runtime `ConsentThemeOptions` JSON payload over this theme. Unreadable fields keep
     * the existing value; a theme never half-applies. Resources are resolved against [context].
     */
    fun applyingRuntimeTheme(json: String?, context: Context): ConsentTheme {
        if (json.isNullOrBlank()) return this
        val root = runCatching { Json.parseToJsonElement(json) as? JsonObject }.getOrNull() ?: return this
        return applyingRuntimeTheme(root, context)
    }

    internal fun applyingRuntimeTheme(root: JsonObject, context: Context): ConsentTheme {
        fun stringOf(element: JsonElement?): String? =
            (element as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }

        fun singleHex(element: JsonElement?): Int? {
            val text = stringOf(element)?.takeIf { !it.contains(",") } ?: return null
            return ConsentThemeColor.parse(text)?.light
        }

        fun numberOf(element: JsonElement?, positive: Boolean = false): Float? {
            val primitive = element as? JsonPrimitive ?: return null
            val number = if (primitive.isString) primitive.content.trim().toFloatOrNull()
            else primitive.takeIf { it.booleanOrNull == null }?.floatOrNull
            return number?.takeIf { it.isFinite() && if (positive) it > 0f else it >= 0f }
        }

        fun dpOf(element: JsonElement?): Dp? = numberOf(element)?.dp
        fun spOf(element: JsonElement?): TextUnit? = numberOf(element, positive = true)?.sp

        fun resourceId(name: String?, type: String): Int? =
            name?.let { context.resources.getIdentifier(it.removePrefix("@$type/"), type, context.packageName) }
                ?.takeIf { it != 0 }

        fun fontName(element: JsonElement?): String? =
            stringOf(element) ?: (element as? JsonObject)?.let { stringOf(it["android"]) }

        fun slotColor(element: JsonElement?, existing: ConsentThemeColor?): ConsentThemeColor? {
            stringOf(element)?.let { return ConsentThemeColor.parse(it) }
            val pair = element as? JsonObject ?: return null
            val light = singleHex(pair["light"])
            val dark = singleHex(pair["dark"])
            return when {
                light != null -> ConsentThemeColor(light, dark ?: light)
                dark != null && existing != null -> ConsentThemeColor(existing.light, dark)
                else -> null
            }
        }

        val lightMap = root["colors"] as? JsonObject
        val darkMap = root["dark"] as? JsonObject
        fun applyColor(key: String, current: ConsentThemeColor): ConsentThemeColor {
            val light = singleHex(lightMap?.get(key))
            val dark = singleHex(darkMap?.get(key))
            return when {
                light != null -> ConsentThemeColor(light, dark ?: light)
                dark != null -> ConsentThemeColor(current.light, dark)
                else -> current
            }
        }

        val c = colors
        val radiusObj = root["radius"] as? JsonObject
        val spacingObj = root["spacing"] as? JsonObject
        val typoObj = root["typography"] as? JsonObject
        val fontSizeObj = typoObj?.get("fontSize") as? JsonObject

        val headlineFont = when (val name = fontName(typoObj?.get("headlineFont"))) {
            null -> typography.headlineFont
            else -> when (name.lowercase()) {
                "serif" -> HeadlineFont.Serif
                "sans", "sans-serif", "sansserif", "system", "rounded" -> HeadlineFont.SansSerif
                else -> resourceId(name, "font")?.let { HeadlineFont.Custom(FontFamily(Font(it))) } ?: typography.headlineFont
            }
        }
        val bodyFont = resourceId(fontName(typoObj?.get("fontFamily")), "font")?.let { FontFamily(Font(it)) } ?: typography.fontFamily

        val slotsObj = root["slots"] as? JsonObject
        val nextSlots = slots.toMutableMap()
        if (slotsObj != null) {
            for (slot in Slot.entries) {
                val spec = slotsObj[slot.key] as? JsonObject ?: continue
                val currentSlot = slot(slot)
                val updated = currentSlot.copy(
                    color = slotColor(spec["color"], currentSlot.color) ?: currentSlot.color,
                    backgroundColor = slotColor(spec["backgroundColor"], currentSlot.backgroundColor) ?: currentSlot.backgroundColor,
                    borderRadius = dpOf(spec["borderRadius"]) ?: currentSlot.borderRadius,
                    fontSize = spOf(spec["fontSize"]) ?: currentSlot.fontSize,
                )
                if (updated != SlotStyle()) nextSlots[slot] = updated
            }
        }

        val brandObj = root["brand"] as? JsonObject
        val brandName = stringOf(brandObj?.get("name")) ?: brand.name
        val brandMark = resourceId(stringOf(brandObj?.get("mark")), "drawable") ?: brand.markResId
        val brandHidden = (brandObj?.get("hidden") as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: brand.hidden

        val nextPresentation = stringOf(root["presentation"])?.let(Presentation::of)
            ?: stringOf(root["firstLayer"])?.let(Presentation::ofFirstLayer)
            ?: presentation
        val nextAppearance = stringOf(root["appearance"])?.let(Appearance::of) ?: appearance
        val nextSavePlacement = stringOf(root["savePlacement"])?.let { value ->
            SavePlacement.entries.firstOrNull { it.name.equals(value, ignoreCase = true) }
        } ?: savePlacement

        return copy(
            colors = Colors(
                canvas = applyColor("canvas", c.canvas),
                surface = applyColor("surface", c.surface),
                surfaceMuted = applyColor("surfaceMuted", c.surfaceMuted),
                text = applyColor("text", c.text),
                textMuted = applyColor("textMuted", c.textMuted),
                primary = applyColor("primary", c.primary),
                textOnPrimary = applyColor("textOnPrimary", c.textOnPrimary),
                decision = applyColor("decision", c.decision),
                textOnDecision = applyColor("textOnDecision", c.textOnDecision),
            ),
            radius = Radius(
                sm = dpOf(radiusObj?.get("sm")) ?: radius.sm,
                md = dpOf(radiusObj?.get("md")) ?: radius.md,
                lg = dpOf(radiusObj?.get("lg")) ?: radius.lg,
            ),
            spacing = Spacing(
                xs = dpOf(spacingObj?.get("xs")) ?: spacing.xs,
                sm = dpOf(spacingObj?.get("sm")) ?: spacing.sm,
                md = dpOf(spacingObj?.get("md")) ?: spacing.md,
                lg = dpOf(spacingObj?.get("lg")) ?: spacing.lg,
                xl = dpOf(spacingObj?.get("xl")) ?: spacing.xl,
            ),
            typography = Typography(
                fontFamily = bodyFont,
                headlineFont = headlineFont,
                fontSize = FontSize(
                    sm = spOf(fontSizeObj?.get("sm")) ?: typography.fontSize.sm,
                    base = spOf(fontSizeObj?.get("base")) ?: typography.fontSize.base,
                    lg = spOf(fontSizeObj?.get("lg")) ?: typography.fontSize.lg,
                ),
            ),
            slots = nextSlots,
            brand = Brand(name = brandName, markResId = brandMark, hidden = brandHidden),
            presentation = nextPresentation,
            appearance = nextAppearance,
            savePlacement = nextSavePlacement,
        )
    }

    /** The Material scheme the screens are built on. Anything Material draws takes these. */
    @Composable @ReadOnlyComposable
    fun colorScheme(): ColorScheme = colorScheme(border = null)

    @Composable @ReadOnlyComposable
    internal fun colorScheme(border: Color?): ColorScheme {
        val dark = isSystemInDarkTheme()
        val base = if (dark) darkColorScheme() else lightColorScheme()
        return base.copy(
            primary = colors.primary.color(), onPrimary = colors.textOnPrimary.color(),
            background = colors.canvas.color(), onBackground = colors.text.color(),
            surface = colors.canvas.color(), onSurface = colors.text.color(),
            surfaceContainer = colors.surface.color(), surfaceContainerLow = colors.surface.color(),
            surfaceContainerHigh = colors.surface.color(), surfaceContainerHighest = colors.surfaceMuted.color(),
            surfaceVariant = colors.surfaceMuted.color(), onSurfaceVariant = colors.textMuted.color(),
            outline = colors.textMuted.color(), outlineVariant = border ?: colors.text.color().copy(alpha = 0.1f),
            error = Color(if (dark) 0xFFFF9C8F else 0xFFB42318), errorContainer = Color(if (dark) 0xFF3A1D1A else 0xFFFBEAE7),
            onErrorContainer = Color(if (dark) 0xFFFF9C8F else 0xFFB42318),
        )
    }

    /**
     * This theme with decision colours that keep Accept all and Reject all readable. IAB TCF
     * policy asks for at least 5:1 text contrast on the first layer's two primary actions, so an
     * appearance whose [Colors.decision] and [Colors.onDecision] fall below that gets the stock
     * pair for that appearance instead. The first fallback in a process is logged once.
     */
    internal fun withReadableDecisions(): ConsentTheme {
        val stock = Colors.default
        val fill = decisionFill
        val label = decisionLabel
        val light = contrastRatio(fill.light, label.light) >= DECISION_CONTRAST_FLOOR
        val dark = contrastRatio(fill.dark, label.dark) >= DECISION_CONTRAST_FLOOR
        if (light && dark) return this
        if (decisionContrastWarned.compareAndSet(false, true)) {
            android.util.Log.w(LOG_TAG, "Decision colours are below $DECISION_CONTRAST_FLOOR:1 contrast in " +
                listOfNotNull(if (light) null else "light", if (dark) null else "dark").joinToString(" and ") +
                " appearance; using the stock decision colours there.")
        }
        fun pick(host: ConsentThemeColor, fallback: ConsentThemeColor) =
            ConsentThemeColor(if (light) host.light else fallback.light, if (dark) host.dark else fallback.dark)
        val primarySlot = slots[Slot.ButtonPrimary]
        return copy(
            colors = colors.copy(decision = pick(fill, stock.decision), textOnDecision = pick(label, stock.textOnDecision)),
            slots = if (primarySlot == null) slots else slots + (Slot.ButtonPrimary to primarySlot.copy(color = null, backgroundColor = null)),
        )
    }

    /**
     * This theme with [Appearance.System] applied: the platform's grouped backgrounds and label
     * colours, links and switches in [tint], and decisions filled with [tint] darkened until
     * white text on it reaches the 5:1 IAB TCF minimum. A `Paper` page, or a theme whose colours a
     * host has set, is returned unchanged.
     *
     * @param tint The app's accent colour as light and dark sRGB values.
     */
    internal fun withSystemAppearance(tint: ConsentThemeColor): ConsentTheme {
        if (!usesSystemColours) return this
        return copy(colors = Colors(
            canvas = ConsentThemeColor(0xF2F2F7, 0x000000),
            surface = ConsentThemeColor(0xFFFFFF, 0x1C1C1E),
            surfaceMuted = ConsentThemeColor(0xFFFFFF, 0x1C1C1E),
            text = ConsentThemeColor(0x000000, 0xFFFFFF),
            textMuted = ConsentThemeColor(0x6C6C70, 0xAEAEB2),
            primary = ConsentThemeColor(
                adjusted(tint.light, against = 0xF2F2F7, ratio = 4.5, lighten = false),
                adjusted(tint.dark, against = 0x1C1C1E, ratio = 4.5, lighten = true)),
            textOnPrimary = ConsentThemeColor(0xFFFFFF, 0x000000),
            decision = ConsentThemeColor(
                adjusted(tint.light, against = 0xFFFFFF, ratio = DECISION_CONTRAST_FLOOR, lighten = false),
                adjusted(tint.dark, against = 0xFFFFFF, ratio = DECISION_CONTRAST_FLOOR, lighten = false)),
            textOnDecision = ConsentThemeColor(0xFFFFFF),
        ))
    }

    /** Whether [withSystemAppearance] replaces the colours: a system appearance on stock colours. */
    internal val usesSystemColours: Boolean
        get() = appearance == Appearance.System && colors == Colors.default

    /** The fill the decision buttons draw: the [Slot.ButtonPrimary] colour over [Colors.decision]. */
    internal val decisionFill: ConsentThemeColor get() = slot(Slot.ButtonPrimary).backgroundColor ?: colors.decision
    /** The label the decision buttons draw: the [Slot.ButtonPrimary] colour over [Colors.textOnDecision]. */
    internal val decisionLabel: ConsentThemeColor get() = slot(Slot.ButtonPrimary).color ?: colors.textOnDecision

    /**
     * The Material type scale the screens are built on, with [Typography.fontFamily] on every style
     * and each [FontSize] token scaling its group. A role keeps its ratio to the group's lead
     * size, so with `sm` at 15sp a 12sp bodySmall becomes 15 × 12 / 14.
     */
    internal fun materialTypography(): androidx.compose.material3.Typography {
        val base = androidx.compose.material3.Typography()
        val family = typography.fontFamily
        val size = typography.fontSize
        fun TextStyle.themed(token: TextUnit?, lead: Float): TextStyle {
            val styled = if (family != null) copy(fontFamily = family) else this
            if (token == null) return styled
            val ratio = token.value / lead
            return styled.copy(
                fontSize = (fontSize.value * ratio).sp,
                lineHeight = if (lineHeight.isSp) (lineHeight.value * ratio).sp else lineHeight,
            )
        }
        return base.copy(
            displayLarge = base.displayLarge.themed(size.lg, HEADLINE_SIZE), displayMedium = base.displayMedium.themed(size.lg, HEADLINE_SIZE),
            displaySmall = base.displaySmall.themed(size.lg, HEADLINE_SIZE), headlineLarge = base.headlineLarge.themed(size.lg, HEADLINE_SIZE),
            headlineMedium = base.headlineMedium.themed(size.lg, HEADLINE_SIZE), headlineSmall = base.headlineSmall.themed(size.lg, HEADLINE_SIZE),
            titleLarge = base.titleLarge.themed(size.lg, HEADLINE_SIZE),
            titleMedium = base.titleMedium.themed(size.base, BODY_SIZE), titleSmall = base.titleSmall.themed(size.base, BODY_SIZE),
            bodyLarge = base.bodyLarge.themed(size.base, BODY_SIZE), labelLarge = base.labelLarge.themed(size.base, BODY_SIZE),
            bodyMedium = base.bodyMedium.themed(size.sm, SUPPORTING_SIZE), bodySmall = base.bodySmall.themed(size.sm, SUPPORTING_SIZE),
            labelMedium = base.labelMedium.themed(size.sm, SUPPORTING_SIZE), labelSmall = base.labelSmall.themed(size.sm, SUPPORTING_SIZE),
        )
    }

    /** The first-layer headline: [Typography.headlineFont] at `lg`, or the [Slot.ConsentBannerTitle] size. */
    internal fun headlineStyle(material: TextStyle): TextStyle {
        val size = slot(Slot.ConsentBannerTitle).fontSize ?: typography.fontSize.lg ?: HEADLINE_SIZE.sp
        return material.copy(
            fontFamily = typography.headlineFont.family, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold,
            fontSize = size, lineHeight = (size.value * HEADLINE_LINE_HEIGHT / HEADLINE_SIZE).sp, letterSpacing = (-0.25).sp,
        )
    }

    companion object {
        /** IAB TCF policy's minimum text contrast for the first layer's two primary actions. */
        internal const val DECISION_CONTRAST_FLOOR = 5.0
        /** Lead sizes of the three type groups, in sp: the stock headline, bodyLarge and bodyMedium. */
        internal const val HEADLINE_SIZE = 34f
        internal const val HEADLINE_LINE_HEIGHT = 40f
        internal const val BODY_SIZE = 16f
        internal const val SUPPORTING_SIZE = 14f
        internal const val LOG_TAG = "InthConsent"
        /** Set after the first decision-colour fallback is logged; tests reset it. */
        internal val decisionContrastWarned = java.util.concurrent.atomic.AtomicBoolean(false)

        /** WCAG 2 relative luminance of an opaque sRGB `0xRRGGBB` colour, from 0 (black) to 1 (white). */
        internal fun relativeLuminance(rgb: Int): Double {
            fun channel(shift: Int): Double {
                val value = ((rgb shr shift) and 255) / 255.0
                return if (value <= 0.03928) value / 12.92 else Math.pow((value + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
        }

        /** Whether dark system bar icons (light-bar appearance) read better on [rgb] than white ones. */
        internal fun usesLightSystemBars(rgb: Int): Boolean = relativeLuminance(rgb) >= 0.179

        /** WCAG 2 contrast ratio between two opaque sRGB `0xRRGGBB` colours, from 1 to 21. */
        internal fun contrastRatio(first: Int, second: Int): Double {
            val a = relativeLuminance(first)
            val b = relativeLuminance(second)
            return (max(a, b) + 0.05) / (min(a, b) + 0.05)
        }

        /**
         * [colour] moved toward black, or toward white when [lighten], until it reaches [ratio]
         * against [against]. A colour that already reaches it is returned unchanged.
         */
        internal fun adjusted(colour: Int, against: Int, ratio: Double, lighten: Boolean): Int {
            var result = colour
            var step = 0.0
            while (contrastRatio(result, against) < ratio && step < 1) {
                step += 0.04
                fun channel(shift: Int): Int {
                    val start = ((colour shr shift) and 255).toDouble()
                    return Math.round(start + ((if (lighten) 255 else 0) - start) * step).toInt().coerceIn(0, 255) shl shift
                }
                result = channel(16) or channel(8) or channel(0)
            }
            return result
        }

        /**
         * The app's accent colour for [Appearance.System]: `colorPrimary` of the application's
         * theme where the app has that attribute, as AppCompat and Material themes do, otherwise
         * the platform `colorAccent`, otherwise `0x007AFF`. Read in the light and the dark
         * configuration. An application with no theme of its own gets [context]'s theme for both.
         */
        internal fun appAccent(context: Context): ConsentThemeColor {
            val application = context.applicationContext ?: context
            val attributes = intArrayOf(application.resources.getIdentifier("colorPrimary", "attr", application.packageName), android.R.attr.colorAccent)
            fun read(themed: Context): Int {
                for (attribute in attributes) {
                    if (attribute == 0) continue
                    val values = themed.obtainStyledAttributes(intArrayOf(attribute))
                    try {
                        if (values.hasValue(0)) runCatching { values.getColor(0, 0) }.getOrNull()?.let { return it and 0xFFFFFF }
                    } finally { values.recycle() }
                }
                return 0x007AFF
            }
            val theme = application.applicationInfo.theme
            if (theme == 0) return ConsentThemeColor(read(context))
            fun appearance(night: Int): Int {
                val configuration = Configuration(application.resources.configuration)
                configuration.uiMode = (configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or night
                return read(application.createConfigurationContext(configuration).apply { setTheme(theme) })
            }
            return ConsentThemeColor(appearance(Configuration.UI_MODE_NIGHT_NO), appearance(Configuration.UI_MODE_NIGHT_YES))
        }

        /** The stock c15t appearance. */
        val default = ConsentTheme()

        /** The theme hosts that present without passing one get. Set it once at launch. */
        @Volatile var current: ConsentTheme? = null

        /**
         * Live runtime theme overlay JSON applied on top of manifest `<meta-data>` (such as from
         * React Native or NitroUI `<InthProvider theme={...}>`), so Fast Refresh updates native
         * Compose screens immediately without rebuilding. `null` restores the build-time theme.
         */
        @Volatile private var runtimeOverlayJson: String? = null
        @Volatile private var runtimeOverlayObject: JsonObject? = null
        internal var runtimeOverlayVersion by mutableIntStateOf(0)
            private set

        /** Set or clear (`null`) the live runtime theme overlay. */
        fun setRuntimeOverlay(json: String?) {
            if (json == runtimeOverlayJson) return
            runtimeOverlayJson = json
            runtimeOverlayObject = json?.let {
                runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull()
            }
            runtimeOverlayVersion += 1
        }

        /** [current] with manifest `<meta-data>` and any runtime overlay applied over it. */
        fun resolve(context: Context): ConsentTheme {
            val application = context.applicationContext ?: context
            val bundle = runCatching {
                application.packageManager.getApplicationInfo(application.packageName, PackageManager.GET_META_DATA).metaData
            }.getOrNull()
            val buildTime = (current ?: default).applying(bundle, application)
            val overlay = runtimeOverlayObject ?: return buildTime
            return buildTime.applyingRuntimeTheme(overlay, application)
        }
    }
}

/** The theme in scope. Set by [InthConsent]; defaults to the stock appearance. */
val LocalConsentTheme = staticCompositionLocalOf { ConsentTheme.default }

