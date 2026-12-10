@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.ui.ExperimentalComposeUiApi::class)
package com.inth.consentui

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.interaction.FocusInteraction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFontFamilyResolver
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextIndent
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.runtime.withFrameNanos
import androidx.core.view.WindowCompat
import androidx.core.widget.TextViewCompat
import com.inth.consentui.generated.ConsentCopy
import com.inth.consentui.generated.IabCopy
import com.inth.consentui.headless.ConsentActions
import com.inth.consentui.headless.ConsentAnnouncements
import com.inth.consentui.headless.consentUsesLargeText
import com.inth.consentui.headless.IabDefinition
import com.inth.consentui.headless.IabFact
import com.inth.consentui.headless.IabPurposeRow
import com.inth.consentui.headless.IabStackRow
import com.inth.consentui.headless.IabVendorDetail
import com.inth.core.iab.*
import com.inth.core.model.*
import com.inth.core.tc.*
import java.text.Collator
import java.text.Normalizer
import java.util.Locale
import kotlinx.coroutines.launch
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Widest a consent column gets; wider screens centre it. */
private val ContentWidth = 560.dp

/** Status colours no theme overrides: a stale draft looks the same in every app. */
private val InfoText = ConsentThemeColor(0x1F3A99, 0xC4D0FF)
private val InfoBackground = ConsentThemeColor(0xE8ECFA, 0x1E2440)

/** What the first layer in scope is drawn on. Only the first layer provides it. */

/**
 * Native optional presenter. Put it beside the app's content and retain [presenter] in a ViewModelStore.
 * [privacyPolicyUrl] must point to the host's privacy policy. Links open the system browser.
 * [theme] defaults to [ConsentTheme.current] with the manifest's `<meta-data>` applied.
 */
@Composable
fun InthConsent(presenter: ConsentPresenter, privacyPolicyUrl: String, noticeModifier: Modifier = Modifier.fillMaxSize(), theme: ConsentTheme? = null) {
    val context = LocalContext.current
    val appearance = presenter.policyAppearance
    val overlayVersion = ConsentTheme.runtimeOverlayVersion
    val base = remember(theme, overlayVersion) { theme ?: ConsentTheme.resolve(context) }
    // The policy's look fills what the app's theme leaves stock; the accent is read from the app's
    // theme only when the system colours are used.
    val resolved = remember(base, appearance) { base.resolved(appearance) { ConsentTheme.appAccent(context) } }
    val look = remember(base, appearance) { base.policyLook(appearance) }
    // The same announcer the headless blocks use: spoken once, when the commit settles.
    ConsentAnnouncements(presenter.draft)
    CompositionLocalProvider(LocalConsentTheme provides resolved, LocalPolicyLook provides look, LocalBranding provides presenter.branding) {
        MaterialTheme(colorScheme = resolved.colorScheme(border = look.border?.color()), typography = resolved.materialTypography()) {
            // The app picks the presentation; the card needs a policies session to draw from.
            val card = resolved.presentation == ConsentTheme.Presentation.Card && presenter.envelope != null
            // A card's partners link opens the partner list in the settings it unfolds into.
            var partnersFromCard by remember(presenter.presentationID) { mutableStateOf(false) }
            if (!presenter.preferences) partnersFromCard = false
            if (presenter.noticeVisible) {
                if (card) ConsentCard(presenter, privacyPolicyUrl, notice = true, noticeModifier) {}
                else NoticePage(presenter, privacyPolicyUrl, noticeModifier)
            }
            if (presenter.presentationID != null) {
                if (card && !presenter.preferences) ConsentCard(presenter, privacyPolicyUrl, notice = false, noticeModifier) {
                    partnersFromCard = true; presenter.customize()
                }
                else ConsentDialog(presenter, privacyPolicyUrl, startPage = if (partnersFromCard) "vendors" else "root")
            }
            if (presenter.optOutConfirmation) OptOutConfirmation(presenter)
            if (presenter.optInConfirmation) OptInConfirmation(presenter)
        }
    }
}

/**
 * The first layer is a full page under every policy, and what it opens takes the whole screen too;
 * standing settings do, with Close. Customize unfolds settings in place under every policy, as the
 * web's folding banner does: the first layer's title stays at the top and settings open under it.
 */
@Composable
private fun ConsentDialog(presenter: ConsentPresenter, privacyPolicyUrl: String, startPage: String = "root") {
    val theme = LocalConsentTheme.current
    var page by rememberSaveable(presenter.presentationID) { mutableStateOf(startPage) }
    var purposeFilter by rememberSaveable(presenter.presentationID) { mutableStateOf<Int?>(null) }
    fun back() {
        if (presenter.pending) return
        when {
            page.startsWith("vendor:") -> page = "vendors"
            page.startsWith("custom-vendor:") -> page = "custom-vendors"
            page != "root" -> page = "root"
            presenter.preferences -> presenter.requestClose()
            else -> presenter.backFromFirstLayer()
        }
    }
    val layoutDirection = LocalLayoutDirection.current
    Dialog(onDismissRequest = ::back, properties = DialogProperties(usePlatformDefaultWidth = false,
        decorFitsSystemWindows = false, dismissOnClickOutside = false, dismissOnBackPress = true)) {
        CompositionLocalProvider(LocalLayoutDirection provides layoutDirection) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        val lightBars = ConsentTheme.usesLightSystemBars(theme.colors.canvas.rgb(isSystemInDarkTheme()))
        SideEffect {
            window?.let {
                WindowCompat.getInsetsController(it, it.decorView).apply {
                    isAppearanceLightStatusBars = lightBars
                    isAppearanceLightNavigationBars = lightBars
                }
            }
        }
        BackHandler { back() }
        Box(Modifier.fillMaxSize().background(theme.colors.canvas.color()).semantics {
            testTagsAsResourceId = true
            paneTitle = presenter.envelope?.screen?.let { if (presenter.preferences) it.string("dialog.title") else it.string("firstLayer.title") }
                ?: if (presenter.preferences) presenter.iabCopy.preferenceCenterTitle else theme.copy.headline ?: presenter.copy.headline
        }) {
            // Customize unfolds settings in place under every policy, as the web's folding banner does:
            // the first layer's title stays and settings open downward under it.
            AnimatedContent(targetState = presenter.preferences, label = "consent-layer", transitionSpec = {
                if (targetState) fadeIn() + expandVertically(expandFrom = Alignment.Top) togetherWith fadeOut()
                else fadeIn() togetherWith fadeOut() + shrinkVertically(shrinkTowards = Alignment.Top)
            }) { settings ->
                if (settings) SettingsScaffold(presenter, privacyPolicyUrl, page, purposeFilter, ::back,
                    openPartners = { purpose -> purposeFilter = purpose; page = "vendors" },
                    openVendor = { page = "vendor:$it" }, openProviders = { page = "providers" }, clearFilter = { purposeFilter = null },
                    openCustomVendors = { purpose -> purposeFilter = purpose; page = "custom-vendors" }, openCustomVendor = { page = "custom-vendor:$it" })
                else FirstLayerScreen(presenter, privacyPolicyUrl) { presenter.customize(); page = "vendors" }
            }
            if (presenter.confirmDiscard) {
                val dialogButtonColors = ButtonDefaults.textButtonColors(contentColor = theme.linkInkOn(theme.colors.surface).color())
                AlertDialog(onDismissRequest = { presenter.confirmDiscard = false },
                    modifier = Modifier.semantics { testTagsAsResourceId = true }.testTag("inth.prefs.discard"),
                    containerColor = theme.colors.surface.color(), shape = RoundedCornerShape(theme.radius.resolvedLg),
                    title = { Text(presenter.iabCopy.appDiscardChangesTitle) }, text = { Text(presenter.iabCopy.appDiscardChangesDetail) },
                    confirmButton = { TextButton(onClick = { presenter.discard() }, colors = dialogButtonColors, modifier = Modifier.testTag("inth.prefs.discard.confirm")) { Text(presenter.iabCopy.appDiscardChanges) } },
                    dismissButton = { TextButton(onClick = { presenter.confirmDiscard = false }, colors = dialogButtonColors, modifier = Modifier.testTag("inth.prefs.discard.keep")) { Text(presenter.iabCopy.appKeepEditing) } })
            }
        }
        }
    }
}

@Composable
private fun SettingsScaffold(p: ConsentPresenter, policyUrl: String, page: String, purposeFilter: Int?, back: () -> Unit,
    openPartners: (Int?) -> Unit, openVendor: (Int) -> Unit, openProviders: () -> Unit, clearFilter: () -> Unit,
    openCustomVendors: (Int?) -> Unit, openCustomVendor: (String) -> Unit) {
    val theme = LocalConsentTheme.current
    val title = when {
        page == "root" && p.envelope != null -> p.envelope?.screen?.string("dialog.title").orEmpty()
        page == "vendors" -> p.iabCopy.appIabPartners
        page == "providers" -> p.iabCopy.preferenceCenterVendorListAdTechProvidersHeading
        page == "custom-vendors" -> p.iabCopy.preferenceCenterVendorListCustomVendorsHeading
        page.startsWith("custom-vendor:") -> p.disclosure?.customVendors?.firstOrNull { it.id == page.substringAfter(':') }?.name ?: p.iabCopy.appPartner
        page.startsWith("vendor:") -> p.disclosure?.list?.vendors?.get(page.substringAfter(':').toInt())?.name ?: p.iabCopy.appPartner
        else -> p.iabCopy.preferenceCenterTitle
    }
    val backTag = when {
        page == "root" -> "inth.prefs.cancel"
        page.startsWith("vendor:") -> "inth.iab.vendor.back"
        page == "providers" -> "inth.ac.back"
        page == "custom-vendors" -> "inth.iab.custom-vendors.back"
        page.startsWith("custom-vendor:") -> "inth.iab.custom-vendor.back"
        else -> "inth.iab.vendors.back"
    }
    val close = page == "root" && !p.returnsToFirstLayer
    // Settings unfolded from the first layer keep its title at the top of the page, not in the bar.
    val keptTitle = if (page == "root" && p.returnsToFirstLayer) p.envelope?.screen?.string("firstLayer.title") ?: (theme.copy.headline ?: p.copy.headline) else null
    // The settings page is drawn on the canvas; its grouped rows draw their own surface.
    OnInkGround(theme.colors.canvas) {
    Scaffold(modifier = Modifier.fillMaxSize().imePadding(), containerColor = theme.colors.canvas.color(),
        topBar = {
            SettingsTopBar(
                title = if (keptTitle == null) title else null,
                close = close,
                backTag = backTag,
                backDescription = p.envelope?.screen?.takeIf { page == "root" }?.string("dialog.close") ?: if (close) p.iabCopy.appClose else p.iabCopy.appBack,
                backEnabled = !p.pending,
                onBack = back,
                action = if (page == "root" && saveInBar(p)) { { SaveInBar(p) } } else null,
            )
        },
        bottomBar = { if (page == "root" && (!p.snapshot.policyPending || p.envelope != null)) DecisionFooter(p, first = false) },
    ) { padding ->
        val depth = { name: String -> when { name == "root" -> 0; name.startsWith("vendor:") || name.startsWith("custom-vendor:") -> 2; else -> 1 } }
        AnimatedContent(targetState = page, modifier = Modifier.padding(padding), label = "consent-page", transitionSpec = {
            val forward = depth(targetState) >= depth(initialState)
            if (forward) slideInHorizontally { it / 3 } + fadeIn() togetherWith slideOutHorizontally { -it / 3 } + fadeOut()
            else slideInHorizontally { -it / 3 } + fadeIn() togetherWith slideOutHorizontally { it / 3 } + fadeOut()
        }) { current ->
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                Box(Modifier.widthIn(max = ContentWidth).fillMaxSize()) {
                    when {
                        current == "vendors" -> Vendors(p, purposeFilter, clearFilter, openVendor, openProviders, openCustomVendors)
                        current.startsWith("vendor:") -> Vendor(p, current.substringAfter(':').toInt())
                        current == "providers" -> Providers(p)
                        current == "custom-vendors" -> CustomVendors(p, purposeFilter, openCustomVendor)
                        current.startsWith("custom-vendor:") -> CustomVendor(p, current.substringAfter(':'))
                        else -> Preferences(p, policyUrl, keptTitle, openPartners, openProviders) { openCustomVendors(null) }
                    }
                    // The Consent-by tag floats over the list, just above the footer, at the end.
                    if (current == "root") ConsentTag(p.copy.securedBy, "inth.prefs.branding",
                        Modifier.align(Alignment.BottomEnd).padding(end = theme.spacing.md))
                }
            }
        }
    }
    }
}

// MARK: Shared pieces

/**
 * Expanding top bar for settings pages: holds at least the 64dp Material bar height for single-line
 * titles and grows vertically so wrapped long or 200%-scaled titles never clip.
 */
@Composable private fun SettingsTopBar(
    title: String?,
    close: Boolean,
    backTag: String,
    backDescription: String,
    backEnabled: Boolean,
    onBack: () -> Unit,
    action: (@Composable () -> Unit)?,
) {
    val theme = LocalConsentTheme.current
    Surface(color = theme.colors.canvas.color(), contentColor = theme.colors.text.color(), modifier = Modifier.testTag("inth.prefs.topbar")) {
        Row(
            Modifier.fillMaxWidth().windowInsetsPadding(TopAppBarDefaults.windowInsets)
                .defaultMinSize(minHeight = 64.dp).padding(horizontal = 4.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack, enabled = backEnabled, modifier = Modifier.testTag(backTag)) {
                Icon(if (close) ConsentIcons.Close else ConsentIcons.ArrowBack, contentDescription = backDescription, tint = theme.colors.text.color())
            }
            if (title != null) {
                Box(Modifier.weight(1f).padding(horizontal = 4.dp)) {
                    Heading(title, "inth.prefs.title", MaterialTheme.typography.titleLarge)
                }
            } else {
                Spacer(Modifier.weight(1f))
            }
            action?.invoke()
        }
    }
}

@Composable private fun Heading(text: String, id: String, style: TextStyle = MaterialTheme.typography.titleLarge,
    color: ConsentThemeColor = LocalConsentTheme.current.colors.text, textAlign: TextAlign? = null) {
    Text(text, style = style, color = color.color(), textAlign = textAlign, modifier = Modifier.semantics { heading() }.testTag(id))
}
@Composable private fun Body(text: String, modifier: Modifier = Modifier, textAlign: TextAlign? = null, style: TextStyle = MaterialTheme.typography.bodyMedium) {
    Text(text, style = style, color = LocalConsentTheme.current.colors.textMuted.color(), textAlign = textAlign, modifier = modifier)
}
@Composable private fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = LocalConsentTheme.current.colors.textMuted.color(),
        modifier = modifier.padding(start = 16.dp, top = 20.dp, bottom = 8.dp).semantics { heading() })
}
/** Between Material's 14sp supporting text and its 12sp caption, as the iOS footnote is. */
@Composable private fun footnoteStyle(): TextStyle = MaterialTheme.typography.bodyMedium.let { it.copy(fontSize = it.fontSize * (13f / 14f), lineHeight = it.lineHeight * (13f / 14f)) }
@Composable private fun PolicyLink(url: String, copy: IabCopy, style: TextStyle = MaterialTheme.typography.bodyMedium) =
    ExternalLink(copy.preferenceCenterVendorListPrivacyPolicy, url, "inth.privacy-policy", style)
/** The privacy policy link on a contract-2 screen, labelled with the pack's `link.privacy-policy`. */
@Composable private fun EnvelopePolicyLink(screen: ConsentEnvelopeScreen, url: String, style: TextStyle = MaterialTheme.typography.bodyMedium) =
    ExternalLink(screen.string("link.privacy-policy"), url, "inth.privacy-policy", style)
@Composable private fun ExternalLink(text: String, url: String, id: String, style: TextStyle = MaterialTheme.typography.bodyMedium) {
    val context = LocalContext.current
    TextButton(onClick = { val uri = Uri.parse(url); if (uri.scheme in listOf("https", "http")) context.startActivity(Intent(Intent.ACTION_VIEW, uri)) },
        modifier = Modifier.defaultMinSize(minHeight = 48.dp).testTag(id), contentPadding = PaddingValues(horizontal = 4.dp)) {
        Text(text, style = style, fontWeight = FontWeight.Medium, color = LocalConsentTheme.current.linkInk.color())
    }
}

private enum class ButtonVariant(val slot: ConsentTheme.Slot?) {
    DECISION(ConsentTheme.Slot.ButtonPrimary), ACCENT(null), QUIET(ConsentTheme.Slot.ButtonSecondary)
}

/**
 * The one button shape. [ButtonVariant.DECISION] is Accept all and Reject all, which always share it;
 * [ButtonVariant.ACCENT] is Save; [ButtonVariant.QUIET] is everything that is not a decision.
 *
 * [progress] marks the one action being committed: it keeps its label and full strength and shows
 * a spinner at its leading edge, while the other, disabled actions fade. The spinner is laid over
 * the label's row so the label never moves and the equal-width layout never reflows mid-save.
 *
 * A quiet button, such as Customize, is outlined in every page style: never filled, never a bare
 * text action.
 *
 * [settings] marks a button in the Privacy Settings footer other than Reject all and Accept all,
 * which keep their first-layer look there. A quiet one, such as Try again, is a tonal tint of the
 * text colour with no outline, and takes less height than Save; a host's
 * [ConsentTheme.Slot.ButtonSecondary] background replaces the tint and keeps the outline.
 */
@Composable private fun ConsentButton(text: String, id: String, enabled: Boolean, variant: ButtonVariant = ButtonVariant.DECISION,
    progress: Boolean = false, progressLabel: String = "", settings: Boolean = false, role: ActionRole? = null, onClick: () -> Unit) {
    val theme = LocalConsentTheme.current
    val policy = LocalPolicyLook.current
    // A first-layer action whose look the policy sets (`buttonStyle`, `emphasis`) draws that look.
    val policyLook = role?.let { policy.actions?.of(it) }
    val tonal = policyLook == null && settings && variant == ButtonVariant.QUIET
    val slot = variant.slot?.let(theme::slot)
    // Under a policy look the role picks the slot: Primary for a primary look, Secondary for a quiet one.
    val policySlot = policyLook?.let { theme.slot(if (it.primary) ConsentTheme.Slot.ButtonPrimary else ConsentTheme.Slot.ButtonSecondary) }
    // The policy's button radius applies where the app set none: a button's own slot radius still wins.
    val shape = policy.buttonRadius?.let { RoundedCornerShape((policySlot ?: slot)?.borderRadius ?: it) }
        ?: RoundedCornerShape(slot?.borderRadius ?: theme.radius.md)
    val minHeight = if (settings && variant != ButtonVariant.ACCENT && policyLook == null) 46.dp else 52.dp
    val modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = minHeight).testTag(id).semantics {
        contentDescription = text
        if (progress) stateDescription = progressLabel
    }
    val label: @Composable () -> Unit = {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            if (progress) CircularProgressIndicator(Modifier.size(20.dp).align(Alignment.CenterStart).testTag("inth.status.progress"),
                color = LocalContentColor.current, strokeWidth = 2.dp)
            val style = MaterialTheme.typography.bodyLarge
            Text(text, style = slot?.fontSize?.let { style.copy(fontSize = it, lineHeight = (style.lineHeight.value * it.value / style.fontSize.value).sp) } ?: style,
                fontWeight = FontWeight.SemiBold)
        }
    }
    if (policyLook != null) {
        // Primary looks take the decision fill, which carries the policy's button colour; neutral
        // ones the text colour, or the Secondary slot's. An outline or bare label in the fill colour
        // falls back to the text colour where it would read under 4.5:1 on the surface. A quiet
        // Reject is still a decision and keeps the 5:1 floor on what it is drawn on. Reject and
        // Accept keep the same height and width either way.
        val neutral = policySlot?.color ?: theme.colors.text
        val ink = when {
            !policyLook.primary && role == ActionRole.REJECT ->
                theme.readableOnSurface(neutral, ground = policySlot?.backgroundColor ?: theme.inkGround).color()
            !policyLook.primary -> neutral.color()
            policyLook.look == ButtonLook.FILLED -> theme.decisionFill.color()
            else -> theme.readableOnSurface(theme.decisionFill, ground = theme.inkGround).color()
        }
        val faded = ink.copy(alpha = if (enabled || progress) 1f else 0.5f)
        val padding = PaddingValues(horizontal = 16.dp, vertical = 14.dp)
        when (policyLook.look) {
            ButtonLook.FILLED -> {
                val onFill = if (policyLook.primary) theme.decisionLabel.color() else theme.colors.surface.color()
                Button(onClick, modifier, enabled = enabled, shape = shape, contentPadding = padding,
                    colors = ButtonDefaults.buttonColors(containerColor = ink, contentColor = onFill,
                        disabledContainerColor = if (progress) ink else ink.copy(alpha = 0.55f), disabledContentColor = onFill)) { label() }
            }
            ButtonLook.OUTLINED -> {
                val neutralBorder = policy.border?.color()?.let { if (enabled || progress) it else it.copy(alpha = 0.5f) }
                    ?: theme.colors.text.color().copy(alpha = if (enabled || progress) 0.18f else 0.1f)
                OutlinedButton(onClick, modifier, enabled = enabled, shape = shape, contentPadding = padding,
                    border = BorderStroke(1.dp, if (policyLook.primary) faded else neutralBorder),
                    colors = ButtonDefaults.outlinedButtonColors(containerColor = (if (policyLook.primary) null else policySlot?.backgroundColor)?.color() ?: Color.Transparent,
                        contentColor = ink, disabledContentColor = faded)) { label() }
            }
            ButtonLook.GHOST -> TextButton(onClick, modifier, enabled = enabled, shape = shape, contentPadding = padding,
                colors = ButtonDefaults.textButtonColors(contentColor = ink, disabledContentColor = faded)) { label() }
        }
        return
    }
    when (variant) {
        ButtonVariant.DECISION, ButtonVariant.ACCENT -> {
            val decision = variant == ButtonVariant.DECISION
            // The tonal fills carry the text colour, or black or white where that would fall under 5:1.
            val container = if (decision) theme.decisionFill.color() else theme.colors.primary.color()
            val content = if (decision) theme.decisionLabel.color() else theme.colors.textOnPrimary.color()
            Button(onClick, modifier, enabled = enabled, shape = shape, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = container, contentColor = content,
                    disabledContainerColor = if (progress) container else container.copy(alpha = container.alpha * 0.55f), disabledContentColor = content)) { label() }
        }
        ButtonVariant.QUIET -> {
            // The settings twins are a tint of the text colour, so they hold on any canvas a host sets.
            val fill = slot?.backgroundColor?.color() ?: if (tonal) theme.colors.text.color().copy(alpha = 0.08f) else Color.Transparent
            val quietBorder = policy.border?.color()?.let { if (enabled || progress) it else it.copy(alpha = 0.5f) }
                ?: theme.colors.text.color().copy(alpha = if (enabled || progress) 0.18f else 0.1f)
            OutlinedButton(onClick, modifier, enabled = enabled, shape = shape, contentPadding = PaddingValues(horizontal = 16.dp, vertical = if (tonal) 11.dp else 14.dp),
                border = if (tonal && slot?.backgroundColor == null) null else BorderStroke(1.dp, quietBorder),
                colors = ButtonDefaults.outlinedButtonColors(containerColor = fill,
                    contentColor = (slot?.color ?: theme.colors.text).color(),
                    disabledContainerColor = if (!tonal) Color.Unspecified else if (progress) fill else fill.copy(alpha = fill.alpha * 0.55f),
                    disabledContentColor = if (progress) (slot?.color ?: theme.colors.text).color() else theme.colors.textMuted.color())) { label() }
        }
    }
}

/** Equal columns when both labels fit at the current font scale; a stack otherwise. */
@Composable private fun EqualDecisions(content: @Composable () -> Unit) = ConsentActions(content = content)

/**
 * A commit that did not reach durable storage. One red glyph carries the status; the message is
 * ink and Try again follows it in the same text run, in the accent, wrapping like any other word
 * instead of taking a row of its own. The text reports where the link landed, so an invisible
 * 48dp control sits over exactly that span: the paragraph never retries, the link always does,
 * and TalkBack meets the message and the button as two nodes. The presenter announces the
 * failure, so the row is not also a live region.
 */
@Composable private fun FailureRow(message: String, id: String, enabled: Boolean, retryLabel: String, retry: () -> Unit) {
    val theme = LocalConsentTheme.current
    val density = LocalDensity.current
    val style = MaterialTheme.typography.bodyMedium
    // The glyph follows the font scale like the text beside it.
    val glyph = with(density) { style.lineHeight.toDp() }
    // A no-break space keeps the label whole; it wraps as one word or not at all.
    val link = retryLabel.replace(' ', '\u00A0')
    val accent = theme.linkInk.color().copy(alpha = if (enabled) 1f else 0.5f)
    val text = remember(message, accent, link) {
        buildAnnotatedString { append(message); append(' '); withStyle(SpanStyle(color = accent, fontWeight = FontWeight.SemiBold)) { append(link) } }
    }
    // Inside a scrolling page the row brings itself into view when it arrives; a pinned footer ignores this.
    val requester = remember { BringIntoViewRequester() }
    LaunchedEffect(Unit) { requester.bringIntoView() }
    // The 48dp hit area reaches 14dp past the line; the extra bottom padding keeps it out of the next action.
    Row(Modifier.fillMaxWidth().bringIntoViewRequester(requester).padding(bottom = 4.dp).testTag(id), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        // The core icon set has no exclamation glyph; its filled Info turned over is one.
        Icon(ConsentIcons.Info, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(glyph).rotate(180f))
        InlineActionText(text, message.length + 1 until text.length, retryLabel, "$id.retry", enabled, theme.colors.text.color(), style,
            Modifier.weight(1f), paragraphDescription = message, onClick = retry)
    }
}

/**
 * A paragraph with one tappable span. The text reports where the span landed, so an invisible
 * control of at least 48dp sits over each line of that span: the paragraph never acts, the span
 * always does, and TalkBack meets the paragraph and the control ([label], tagged [id]) as two
 * nodes. A span that wraps gets one hit region per line; only the first is announced.
 */
@Composable private fun InlineActionText(text: androidx.compose.ui.text.AnnotatedString, span: IntRange, label: String, id: String, enabled: Boolean,
    color: Color, style: TextStyle, modifier: Modifier = Modifier, textModifier: Modifier = Modifier, paragraphDescription: String? = null, onClick: () -> Unit) {
    val density = LocalDensity.current
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    Box(modifier) {
        Text(text, color = color, style = style, onTextLayout = { layout = it },
            modifier = textModifier.fillMaxWidth().semantics { if (paragraphDescription != null) contentDescription = paragraphDescription })
        layout?.let { result ->
            val floor = with(density) { 48.dp.toPx() }
            val slop = with(density) { 8.dp.toPx() }
            inlineSpanLineBounds(result, span).forEachIndexed { line, bounds ->
                val width = max(floor, bounds.width + 2 * slop)
                val height = max(floor, bounds.height)
                val announced = if (line == 0) Modifier.semantics { contentDescription = label }.testTag(id)
                    else Modifier.clearAndSetSemantics { testTag = "$id.line.$line" }
                Box(Modifier.align(AbsoluteAlignment.TopLeft)
                    .absoluteOffset { IntOffset((bounds.center.x - width / 2).roundToInt(), (bounds.center.y - height / 2).roundToInt()) }
                    .size(with(density) { width.toDp() }, with(density) { height.toDp() })
                    .then(announced)
                    .clickable(enabled = enabled, role = Role.Button, onClick = onClick))
            }
        }
    }
}

/**
 * The glyph bounds of [span] on each line it occupies, so a wrapped span never claims the
 * paragraph text between its first and last glyph.
 */
internal fun inlineSpanLineBounds(layout: TextLayoutResult, span: IntRange): List<Rect> {
    if (span.isEmpty()) return emptyList()
    return (layout.getLineForOffset(span.first)..layout.getLineForOffset(span.last)).mapNotNull { line ->
        val start = max(span.first, layout.getLineStart(line))
        val end = min(span.last, layout.getLineEnd(line, visibleEnd = true) - 1)
        if (end < start) return@mapNotNull null
        (start..end).map(layout::getBoundingBox).reduce { a, b ->
            Rect(min(a.left, b.left), min(a.top, b.top), max(a.right, b.right), max(a.bottom, b.bottom))
        }
    }
}

/** A short status line on a tinted background: why the prompt is back, or that the draft is stale. */
@Composable private fun InfoCallout(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val theme = LocalConsentTheme.current
    Surface(color = InfoBackground.color(), shape = RoundedCornerShape(theme.radius.resolvedSm), modifier = modifier.fillMaxWidth()) {
        CompositionLocalProvider(LocalContentColor provides InfoText.color()) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                ProvideTextStyle(MaterialTheme.typography.bodyMedium) { content() }
            }
        }
    }
}

@Composable private fun Hairline(modifier: Modifier = Modifier) {
    val color = LocalPolicyLook.current.border?.color() ?: LocalConsentTheme.current.colors.text.color().copy(alpha = 0.1f)
    HorizontalDivider(modifier, color = color)
}

/**
 * Where the decisions live. Below font scale 1.5 they are a pinned footer. From there on, three
 * stacked buttons and a failure row would take most of a short window and need a scroll of their
 * own, so the first layer puts the whole group in the page after the text, and preferences keep
 * one compact pinned action while Reject all and Accept all sit in the page after the
 * introduction. The trigger is the font scale, not a measured height: a layout that changed
 * structure the moment a failure row appeared would move the actions under the thumb.
 */
@Composable private fun actionsInPage(): Boolean = consentUsesLargeText()

/**
 * [ALL] is the whole group: the pinned footer below accessibility sizes, the end of the first
 * layer's page at them. The other three are the accessibility-size cuts of preferences:
 * [SHORTCUTS] after the introduction, [PINNED] in the compact footer, [PINNED_STATUS] as the
 * page's last row, so a failure sits beside the control that failed rather than in a tray that
 * grows past the window.
 */
private enum class DecisionPart { ALL, SHORTCUTS, PINNED, PINNED_STATUS }

/** The one action a compact footer keeps at accessibility sizes, if any. */
private fun pinnedAction(p: ConsentPresenter): ConsentPresenter.Action? =
    if (p.stale) null else if (p.snapshot.policyPending) ConsentPresenter.Action.REJECT else if (p.listUnavailable) null else ConsentPresenter.Action.SAVE
private fun showsPinned(p: ConsentPresenter) = p.stale || pinnedAction(p) != null
private fun showsShortcuts(p: ConsentPresenter) = !p.stale && !p.snapshot.policyPending
private fun showsPinnedStatus(p: ConsentPresenter) = !p.stale && p.failedAction != null && p.failedAction == pinnedAction(p)

/**
 * Each decision's test tag, spelled out whole: E2E suites tap these, and
 * `scripts/native-consent-selectors.test.ts` looks for every one in the source.
 */
private fun decisionTag(first: Boolean, iab: Boolean, action: ConsentPresenter.Action): String = when (action) {
    ConsentPresenter.Action.ACCEPT -> if (first) "inth.first-layer.accept-all" else if (iab) "inth.iab.accept-all" else "inth.prefs.accept-all"
    ConsentPresenter.Action.REJECT -> if (first) "inth.first-layer.reject-all" else if (iab) "inth.iab.reject-all" else "inth.prefs.reject-all"
    ConsentPresenter.Action.SAVE -> if (first) "inth.first-layer.save" else if (iab) "inth.iab.save" else "inth.prefs.save"
    ConsentPresenter.Action.ACKNOWLEDGE -> if (first) "inth.first-layer.acknowledge" else if (iab) "inth.iab.acknowledge" else "inth.prefs.acknowledge"
}

/** The decision controls and the failure row beside them, in one of the [DecisionPart] cuts. */
@Composable private fun DecisionGroup(p: ConsentPresenter, first: Boolean, part: DecisionPart, modifier: Modifier = Modifier) {
    val theme = LocalConsentTheme.current
    val prefix = if (first) "inth.first-layer" else if (p.iab) "inth.iab" else "inth.prefs"
    val errorId = (if (first) "inth.first-layer" else "inth.prefs") + ".error"
    // Both modes take their labels from the generated translations, as on the web.
    val rejectAll = if (p.iab) p.iabCopy.commonRejectAll else p.copy.rejectAll
    val acceptAll = if (p.iab) p.iabCopy.commonAcceptAll else p.copy.acceptAll
    val save = if (p.iab) p.iabCopy.commonSaveSettings else p.copy.save
    // Only the pressed action shows progress; the rest are disabled with their labels intact.
    fun busy(action: ConsentPresenter.Action) = p.showProgress && p.pendingAction == action
    // Save leaves the group when the theme puts it in the top app bar.
    val saveAtTop = saveInBar(p)
    @Composable fun reload() = ConsentButton(p.iabCopy.appLoadCurrentSettings, "inth.prefs.stale.reload", !p.pending, ButtonVariant.ACCENT, settings = !first) { p.loadDraft() }
    @Composable fun failure() { p.errorMessage?.let { FailureRow(it, errorId, !p.pending, p.iabCopy.appTryAgain, p::retry) } }
    /** Labels stay put while a commit runs: the pressed action shows progress beside its own label. */
    @Composable fun decision(label: String, action: ConsentPresenter.Action) {
        val save = action == ConsentPresenter.Action.SAVE
        val variant = if (save) ButtonVariant.ACCENT else ButtonVariant.DECISION
        // Reject and Accept look the same on the first layer and in settings, the policy's look included.
        val role = when (action) { ConsentPresenter.Action.ACCEPT -> ActionRole.ACCEPT; ConsentPresenter.Action.REJECT -> ActionRole.REJECT; else -> null }
        ConsentButton(label, decisionTag(first, p.iab, action), !p.pending, variant, progress = busy(action), progressLabel = p.copy.saving, settings = !first && save, role = role) { p.commit(action) }
    }
    @Composable fun decisions() {
        if (p.snapshot.policyPending) {
            decision(rejectAll, ConsentPresenter.Action.REJECT)
        } else if (p.listUnavailable) {
            Body(p.iabCopy.appListOutdated, Modifier.testTag(if (first) "inth.first-layer.list-stale" else "inth.iab.list-stale"))
            EqualDecisions {
                decision(rejectAll, ConsentPresenter.Action.REJECT)
                ConsentButton(p.iabCopy.appTryAgain, "$prefix.retry", !p.pending, ButtonVariant.QUIET, settings = !first) { p.refresh() }
            }
        } else {
            // As on the web banner on a phone: Reject and Accept at equal weight, then Customize on its own below.
            EqualDecisions {
                decision(rejectAll, ConsentPresenter.Action.REJECT)
                decision(acceptAll, ConsentPresenter.Action.ACCEPT)
            }
            if (first) ConsentButton(if (p.iab) p.iabCopy.commonCustomize else p.copy.customize, "inth.first-layer.customize", !p.pending, ButtonVariant.QUIET,
                role = ActionRole.CUSTOMIZE) { p.customize() }
            if (!first && part == DecisionPart.ALL && !saveAtTop) decision(save, ConsentPresenter.Action.SAVE)
        }
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        when (part) {
            DecisionPart.ALL -> if (p.stale) reload() else { failure(); decisions() }
            DecisionPart.PINNED -> if (p.stale) reload() else pinnedAction(p)?.let { decision(if (it == ConsentPresenter.Action.SAVE) save else rejectAll, it) }
            DecisionPart.SHORTCUTS -> if (showsShortcuts(p)) { if (p.failedAction != pinnedAction(p)) failure(); decisions() }
            DecisionPart.PINNED_STATUS -> if (showsPinnedStatus(p)) failure()
        }
    }
}

/**
 * Whether Save Settings is the top app bar's action: the theme asks for it, text is below the
 * accessibility threshold, and there is a draft or staged choice to save.
 */
@Composable private fun saveInBar(p: ConsentPresenter): Boolean {
    if (LocalConsentTheme.current.savePlacement != ConsentTheme.SavePlacement.Top || actionsInPage() || !p.preferences) return false
    if (p.envelope == null) return !p.stale && !p.snapshot.policyPending && !p.listUnavailable
    if (p.tcfDraft) return !p.stale && !p.listUnavailable
    return true
}

/**
 * Save Settings in the top app bar, for themes that place it at the top. It carries the footer
 * button's test tag, so a suite that taps Save finds it in either place.
 */
@Composable private fun SaveInBar(p: ConsentPresenter) {
    val theme = LocalConsentTheme.current
    val session = p.envelope
    val usesEnvelope = session != null && !p.tcfDraft
    val label = session?.screen?.string("control.save")?.takeIf { it.isNotEmpty() } ?: p.iabCopy.appSave
    val busy = !usesEnvelope && p.showProgress && p.pendingAction == ConsentPresenter.Action.SAVE
    val accent = theme.linkInk.color()
    val tag = if (session != null) "inth.prefs.save" else decisionTag(first = false, p.iab, ConsentPresenter.Action.SAVE)
    TextButton(
        onClick = { if (usesEnvelope) session!!.save() else p.commit(ConsentPresenter.Action.SAVE) },
        enabled = !p.pending,
        modifier = Modifier.testTag(tag).semantics {
            contentDescription = label
            if (busy) stateDescription = p.copy.saving
        },
        colors = ButtonDefaults.textButtonColors(contentColor = accent, disabledContentColor = if (busy) accent else theme.colors.textMuted.color()),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(20.dp).testTag("inth.status.progress"), color = LocalContentColor.current, strokeWidth = 2.dp)
        else Text(label, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
    }
}

/**
 * Pinned actions. Accept all and Reject all are twins; Save is the accent; nothing else is filled.
 * At accessibility sizes the first layer has no footer and preferences keep one compact action,
 * so the bar never needs a scroll of its own.
 */
@Composable private fun DecisionFooter(p: ConsentPresenter, first: Boolean) {
    val theme = LocalConsentTheme.current
    val page = actionsInPage()
    val session = p.envelope
    if (session == null && page && (first || !showsPinned(p))) return
    if (session != null && !first && !p.tcfDraft && saveInBar(p) && session.screen.decisions.isEmpty() && !(session.failed && session.failureMessage.isNotEmpty())) return
    Surface(color = theme.colors.canvas.color()) {
      OnInkGround(theme.colors.canvas) {
        Column(Modifier.fillMaxWidth()) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                // The row's arrival eases the actions down to make room instead of jumping them under the thumb.
                // Edges follow the page: 24dp on the first layer, 16dp on preferences to meet the cards.
                Column(Modifier.widthIn(max = ContentWidth).fillMaxWidth().navigationBarsPadding().testTag("inth.footer").animateContentSize()
                    .padding(horizontal = if (first) theme.spacing.lg else theme.spacing.md, vertical = theme.spacing.sm + theme.spacing.xs),
                    verticalArrangement = Arrangement.spacedBy(theme.spacing.sm)) {
                    if (session != null) { if (first) EnvelopeFirstLayerActions(p, session) else EnvelopeSettingsActions(p, session) }
                    else DecisionGroup(p, first, if (page) DecisionPart.PINNED else DecisionPart.ALL)
                }
            }
        }
      }
    }
}

// MARK: First layer

/**
 * The first choice, a full page under every policy: brand, headline, one sentence (in IAB mode, the
 * full IAB disclosure), the first layer's switches and links, then the pinned decisions: Reject and
 * Accept at equal weight, then Customize on its own row. The Consent-by tag floats just above them at
 * the end, and a policy that does not block the app gives the page a × at its top end.
 */
@Composable private fun FirstLayerScreen(p: ConsentPresenter, policyUrl: String, partners: () -> Unit) {
    val theme = LocalConsentTheme.current
    Scaffold(containerColor = theme.colors.canvas.color(), bottomBar = { DecisionFooter(p, first = true) }) { padding ->
      OnInkGround(theme.colors.canvas) {
        Box(Modifier.fillMaxSize().padding(padding)) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("inth.first-layer"), horizontalAlignment = Alignment.CenterHorizontally) {
                FirstLayerContent(p, policyUrl, partners)
                // Room for the tag, so the last line can scroll clear of it.
                if (brandingProvider(LocalBranding.current) != null) Spacer(Modifier.height(ConsentTagRoom))
            }
            Box(Modifier.align(Alignment.BottomCenter).widthIn(max = ContentWidth).fillMaxWidth()) {
                ConsentTag(p.copy.securedBy, "inth.first-layer.branding", Modifier.align(Alignment.BottomEnd).padding(end = theme.spacing.lg))
            }
            p.envelope?.screen?.close?.let { FirstLayerCloseButton(p, it, Modifier.align(Alignment.TopEnd).padding(theme.spacing.xs)) }
        }
      }
    }
}

/** Top padding for full-page first-layer and notice content; collapses in compact-height windows so the headline stays visible in landscape. */
@Composable private fun firstLayerTopPadding(iab: Boolean = false): Dp {
    val theme = LocalConsentTheme.current
    val compactHeight = LocalConfiguration.current.screenHeightDp < 480
    return when {
        compactHeight -> theme.spacing.lg
        iab -> theme.spacing.xl * 2
        else -> theme.spacing.xl * 3 + theme.spacing.lg
    }
}

/**
 * What the first layer says. The system page centres its identity, headline and introduction; the
 * IAB disclosure stays at the start edge.
 */
@Composable private fun FirstLayerContent(p: ConsentPresenter, policyUrl: String, partners: () -> Unit) {
    p.envelope?.let { EnvelopeFirstLayer(p, it, policyUrl, partners = partners); return }
    val theme = LocalConsentTheme.current
    val alignment = Alignment.CenterHorizontally
    val textAlign = TextAlign.Center
    val gutter = theme.spacing.lg
    // The page starts lower when there is no disclosure to fill it, collapsing in compact height.
    val top = firstLayerTopPadding(iab = p.iab)
    Column(Modifier.widthIn(max = ContentWidth).fillMaxWidth().padding(start = gutter, end = gutter, top = top, bottom = theme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(theme.spacing.md + theme.spacing.xs), horizontalAlignment = alignment) {
        if (!theme.brand.hidden) IdentityHeader(p.copy.brandPlaceholder)
        when (p.snapshot.promptRequirement.reason?.wireName) {
            "expired" -> InfoCallout(Modifier.testTag("inth.first-layer.reason")) { Text(p.copy.choiceExpired) }
            "policy-changed" -> InfoCallout(Modifier.testTag("inth.first-layer.reason")) { Text(p.copy.policyChanged) }
        }
        Heading(theme.copy.headline ?: p.copy.headline, "inth.first-layer.title", headlineStyle(theme).copy(fontWeight = FontWeight.Bold),
            color = theme.slot(ConsentTheme.Slot.ConsentBannerTitle).color ?: theme.colors.text, textAlign = textAlign)
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(theme.spacing.sm + theme.spacing.xs), horizontalAlignment = alignment) {
            val description = theme.slot(ConsentTheme.Slot.ConsentBannerDescription)
            val body = MaterialTheme.typography.bodyLarge
            Text(theme.copy.introduction ?: p.copy.introduction, style = description.fontSize?.let { body.copy(fontSize = it, lineHeight = (body.lineHeight.value * it.value / body.fontSize.value).sp) } ?: body,
                color = (description.color ?: theme.colors.textMuted).color(), textAlign = textAlign, modifier = Modifier.testTag("inth.first-layer.body"))
            if (!p.iab) Body(p.copy.firstLayerDescription, textAlign = textAlign, style = footnoteStyle())
        }
        if (p.iab) IabFirstLayer(p, partners)
        PolicyLink(policyUrl, p.iabCopy, footnoteStyle())
        // At accessibility sizes the decisions follow the text they decide on.
        if (actionsInPage()) DecisionGroup(p, first = true, DecisionPart.ALL, Modifier.padding(top = 4.dp))
    }
}

/** Display type breaks balanced, so a two-line headline never leaves one word on its last line. */
@Composable private fun headlineStyle(theme: ConsentTheme): TextStyle =
    theme.headlineStyle(MaterialTheme.typography.headlineLarge).copy(lineBreak = LineBreak.Heading)

/**
 * The IAB disclosure, as the web prompt gives it: what partners store, access and process with
 * the partner count as the way into the list, the purposes and stacks they use, then legitimate
 * interest, scope and withdrawal. Always shown in IAB mode, under any host copy. The purposes sit
 * in a grouped list ending in the partners row.
 */
@Composable private fun IabFirstLayer(p: ConsentPresenter, partners: () -> Unit) {
    val theme = LocalConsentTheme.current
    val copy = p.iabCopy
    val text = p.iabRows?.firstLayer
    Column(Modifier.fillMaxWidth().testTag("inth.first-layer.iab"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (text != null) {
            val accent = theme.linkInk.color()
            val description = remember(text, accent) {
                buildAnnotatedString {
                    append(text.description)
                    addStyle(SpanStyle(color = accent, fontWeight = FontWeight.SemiBold, textDecoration = TextDecoration.Underline),
                        text.partnersLink.first, text.partnersLink.last + 1)
                }
            }
            // The partners row under the summary carries the partner-count tag, so the inline link takes another.
            InlineActionText(description, text.partnersLink, text.partnersLabel, "inth.first-layer.description.partners", !p.pending,
                theme.colors.textMuted.color(), MaterialTheme.typography.bodyMedium, Modifier.fillMaxWidth(),
                textModifier = Modifier.testTag("inth.first-layer.description"), onClick = partners)
            val more = (p.disclosure?.bannerSummary?.remainingCount ?: 0) > 0
            // Every summary line: the names, then "and N more" when the list was cut.
            val lines = text.summary.mapIndexed { index, name ->
                val cut = more && index == text.summary.lastIndex
                SummaryLine(if (cut) "inth.first-layer.summary.more" else "inth.first-layer.summary.item.$index", name, cut)
            }
            SummaryRows(lines, remember(p.disclosure?.list) { SummaryIcons(p.disclosure?.list) }, text.partnersLabel, !p.pending, partners)
        }
        val notices = listOf(copy.bannerLegitimateInterestNotice to "inth.first-layer.legitimate-interest", copy.appScopeServiceSpecific to "inth.first-layer.scope",
            copy.appWithdraw to "inth.first-layer.withdraw")
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            notices.forEach { (notice, tag) -> Body(notice, Modifier.testTag(tag), style = footnoteStyle()) }
        }
    }
}

private class SummaryLine(val tag: String, val text: String, val more: Boolean)

/** The summary: a grouped list, each line under its icon, ending in the partners row. */
@Composable private fun SummaryRows(lines: List<SummaryLine>, icons: SummaryIcons, partnersLabel: String, enabled: Boolean, partners: () -> Unit) {
    val theme = LocalConsentTheme.current
    val accent = theme.colors.primary.color()
    Surface(color = theme.colors.surface.color(), shape = RoundedCornerShape(theme.radius.md), modifier = Modifier.fillMaxWidth().testTag("inth.first-layer.summary")) {
        Column {
            lines.forEach { line ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Box(Modifier.width(28.dp), contentAlignment = Alignment.Center) {
                        Icon(if (line.more) SummaryIcons.MORE else icons.icon(line.text), contentDescription = null, tint = accent,
                            modifier = Modifier.size(22.dp))
                    }
                    Text(line.text, style = MaterialTheme.typography.bodyMedium, color = theme.colors.text.color(), modifier = Modifier.weight(1f).testTag(line.tag))
                }
                Hairline(Modifier.padding(start = 58.dp))
            }
            Row(Modifier.fillMaxWidth().defaultMinSize(minHeight = 46.dp).clickable(enabled = enabled, role = Role.Button, onClick = partners)
                .semantics { contentDescription = partnersLabel }.testTag("inth.first-layer.partner-count").padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.width(28.dp), contentAlignment = Alignment.Center) { Icon(SummaryIcons.PARTNERS, contentDescription = null, tint = accent, modifier = Modifier.size(22.dp)) }
                Text(partnersLabel, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = theme.colors.text.color(),
                    modifier = Modifier.weight(1f).clearAndSetSemantics {})
                Icon(ConsentIcons.KeyboardArrowRight, contentDescription = null, tint = theme.colors.textMuted.color().copy(alpha = 0.6f), modifier = Modifier.size(18.dp))
            }
        }
    }
}

// MARK: Notice

/**
 * The notice, a full page like the first layer: the mark, the notice's title and text, its
 * switches and links, then the pinned footer with Customize, outlined, over the acknowledgement,
 * filled and full width. The Consent-by pill floats above the footer, and the × at the top end
 * closes it: a notice never blocks the app.
 */
@Composable private fun NoticePage(p: ConsentPresenter, privacyPolicyUrl: String, modifier: Modifier) {
    val theme = LocalConsentTheme.current
    val session = p.envelope
    val layoutDirection = LocalLayoutDirection.current
    Dialog(onDismissRequest = { p.closeNotice() }, properties = DialogProperties(usePlatformDefaultWidth = false,
        decorFitsSystemWindows = false, dismissOnClickOutside = false, dismissOnBackPress = true)) {
        CompositionLocalProvider(LocalLayoutDirection provides layoutDirection) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        val lightBars = ConsentTheme.usesLightSystemBars(theme.colors.canvas.rgb(isSystemInDarkTheme()))
        SideEffect {
            window?.let {
                WindowCompat.getInsetsController(it, it.decorView).apply {
                    isAppearanceLightStatusBars = lightBars
                    isAppearanceLightNavigationBars = lightBars
                }
            }
        }
        Box(modifier.fillMaxSize().background(theme.colors.canvas.color()).semantics {
            testTagsAsResourceId = true
            paneTitle = session?.screen?.string("firstLayer.title") ?: p.copy.noticeTitle
        }.testTag("inth.notice")) {
            Scaffold(containerColor = theme.colors.canvas.color(), bottomBar = { NoticeFooter(p) }) { padding ->
                Box(Modifier.fillMaxSize().padding(padding)) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("inth.notice.page"), horizontalAlignment = Alignment.CenterHorizontally) {
                        if (session != null) EnvelopeFirstLayer(p, session, privacyPolicyUrl, titleTag = "inth.notice.title")
                        else NoticeContent(p, privacyPolicyUrl)
                        // Room for the tag, so the last line can scroll clear of it.
                        if (brandingProvider(LocalBranding.current) != null) Spacer(Modifier.height(ConsentTagRoom))
                    }
                    Box(Modifier.align(Alignment.BottomCenter).widthIn(max = ContentWidth).fillMaxWidth()) {
                        ConsentTag(p.copy.securedBy, "inth.notice.branding", Modifier.align(Alignment.BottomEnd).padding(end = theme.spacing.lg))
                    }
                    NoticeCloseButton(p, Modifier.align(Alignment.TopEnd).padding(theme.spacing.xs))
                }
            }
        }
        }
    }
}

/** A notice from a core without a policies session: the stock notice copy, centred. */
@Composable private fun NoticeContent(p: ConsentPresenter, privacyPolicyUrl: String) {
    val theme = LocalConsentTheme.current
    Column(Modifier.widthIn(max = ContentWidth).fillMaxWidth().padding(start = theme.spacing.lg, end = theme.spacing.lg,
        top = firstLayerTopPadding(), bottom = theme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(theme.spacing.md + theme.spacing.xs), horizontalAlignment = Alignment.CenterHorizontally) {
        if (!theme.brand.hidden) IdentityHeader(p.copy.brandPlaceholder)
        Box(Modifier.padding(horizontal = CloseRoom)) {
            Heading(p.copy.noticeTitle, "inth.notice.title", headlineStyle(theme).copy(fontWeight = FontWeight.Bold), textAlign = TextAlign.Center)
        }
        Text(p.copy.noticeDescription, style = MaterialTheme.typography.bodyLarge, color = theme.colors.textMuted.color(), textAlign = TextAlign.Center,
            modifier = Modifier.testTag("inth.first-layer.body"))
        PolicyLink(privacyPolicyUrl, p.iabCopy, footnoteStyle())
    }
}

/** The notice's pinned actions: Customize as a text link beside the acknowledgement. */
@Composable private fun NoticeFooter(p: ConsentPresenter) {
    val theme = LocalConsentTheme.current
    Surface(color = theme.colors.canvas.color()) {
      OnInkGround(theme.colors.canvas) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = ContentWidth).fillMaxWidth().navigationBarsPadding().testTag("inth.footer").animateContentSize()
                .padding(horizontal = theme.spacing.lg, vertical = theme.spacing.sm + theme.spacing.xs),
                verticalArrangement = Arrangement.spacedBy(theme.spacing.sm)) { NoticeActions(p) }
        }
      }
    }
}

/** Customize on a notice first layer: a text link beside the acknowledgement, matching web, RN, and NitroUI. */
@Composable private fun NoticeCustomizeLink(text: String, id: String, enabled: Boolean, onClick: () -> Unit) {
    val theme = LocalConsentTheme.current
    val slot = theme.slot(ConsentTheme.Slot.ButtonSecondary)
    val ink = (slot.color ?: theme.linkInk).color()
    val style = MaterialTheme.typography.bodyLarge
    val textStyle = slot.fontSize?.let { style.copy(fontSize = it, lineHeight = (style.lineHeight.value * it.value / style.fontSize.value).sp) } ?: style
    val radius = slot.borderRadius ?: LocalPolicyLook.current.buttonRadius ?: theme.radius.md
    TextButton(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(radius),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        colors = ButtonDefaults.textButtonColors(contentColor = ink, disabledContentColor = ink.copy(alpha = 0.5f)),
        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 52.dp).testTag(id).semantics { contentDescription = text },
    ) {
        Text(text, style = textStyle, fontWeight = FontWeight.SemiBold)
    }
}

/** The notice's actions: Customize as a text link beside the acknowledgement (stacking at large text or narrow width). */
@Composable private fun NoticeActions(p: ConsentPresenter) {
    val session = p.envelope
    if (session != null) {
        val screen = session.screen
        EnvelopeFailure(session)
        val actions = drawOrder(screen.firstLayer?.actions.orEmpty())
        val settings = actions.firstOrNull { it.kind == "settings-link" }
        val others = actions.filter { it.kind != "settings-link" }
        if (settings != null && others.isNotEmpty()) {
            EqualDecisions {
                NoticeCustomizeLink(screen.label(settings), "inth.first-layer.customize", !session.busy) { session.openSettings() }
                others.forEach { action ->
                    ConsentButton(screen.label(action), "inth.first-layer.${action.kind}", !session.busy,
                        role = envelopeRole(action)) { session.press(action, ConsentEnvelopeSource.BANNER) }
                }
            }
        } else {
            actions.forEach { action ->
                if (action.kind == "settings-link") NoticeCustomizeLink(screen.label(action), "inth.first-layer.customize", !session.busy) { session.openSettings() }
                else ConsentButton(screen.label(action), "inth.first-layer.${action.kind}", !session.busy,
                    role = envelopeRole(action)) { session.press(action, ConsentEnvelopeSource.BANNER) }
            }
        }
    } else {
        p.errorMessage?.let { FailureRow(it, "inth.notice.error", !p.pending, p.iabCopy.appTryAgain, p::retry) }
        EqualDecisions {
            NoticeCustomizeLink(p.copy.privacySettings, "inth.notice.settings", !p.pending) { p.presentPreferences() }
            ConsentButton(p.copy.acknowledge, "inth.notice.acknowledge", !p.pending,
                progress = p.showProgress && p.pendingAction == ConsentPresenter.Action.ACKNOWLEDGE, progressLabel = p.copy.saving,
                role = ActionRole.DISMISS) { p.commit(ConsentPresenter.Action.ACKNOWLEDGE) }
        }
    }
}

// MARK: Card

/**
 * The first layer or the notice as a rounded card at the bottom of the screen, which the app
 * chooses with [ConsentTheme.Presentation.Card]: the header with the mark and name, the title and
 * text, under an IAB TCF policy the TCF disclosure, the layer's switches and links, the privacy
 * policy link, then the same actions as the full page. The Consent-by pill floats 8dp above the
 * card's top edge at the end side.
 *
 * The policy still decides blocking. A card that does not block leaves the app usable around it,
 * with no scrim, and has a close button at its top end. One that blocks covers the app with a
 * scrim and waits for a choice: no close button, and Back does nothing. A notice never blocks.
 */
@Composable private fun ConsentCard(p: ConsentPresenter, privacyPolicyUrl: String, notice: Boolean, modifier: Modifier, partners: () -> Unit) {
    val session = p.envelope ?: return
    val close = session.screen.close
    val blocking = !notice && close == null
    if (blocking) {
        val layoutDirection = LocalLayoutDirection.current
        Dialog(onDismissRequest = {}, properties = DialogProperties(usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false, dismissOnClickOutside = false, dismissOnBackPress = false)) {
            CompositionLocalProvider(LocalLayoutDirection provides layoutDirection) {
            BackHandler {}
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.4f)).testTag("inth.card.scrim").semantics { testTagsAsResourceId = true },
                contentAlignment = Alignment.BottomCenter) {
                CardBody(p, session, privacyPolicyUrl, notice, partners)
            }
            }
        }
    } else {
        // The app stays usable: Back closes the card as its × does, recording nothing.
        BackHandler { if (notice) p.closeNotice() else p.closeFirstLayer() }
        Box(modifier, contentAlignment = Alignment.BottomCenter) { CardBody(p, session, privacyPolicyUrl, notice, partners) }
    }
}

@Composable private fun CardBody(p: ConsentPresenter, session: ConsentEnvelopeSession, privacyPolicyUrl: String, notice: Boolean, partners: () -> Unit) {
    val theme = LocalConsentTheme.current
    val screen = session.screen
    val close = screen.close
    val closes = notice || close != null
    val shape = RoundedCornerShape(theme.radius.resolvedLg)
    val cardBorder = LocalPolicyLook.current.border?.color() ?: theme.colors.text.color().copy(alpha = 0.08f)
    val height = LocalConfiguration.current.screenHeightDp.dp
    val actionsInScroll = actionsInPage()
    Column(Modifier.widthIn(max = ContentWidth).fillMaxWidth().navigationBarsPadding()
        .padding(horizontal = theme.spacing.sm + theme.spacing.xs, vertical = theme.spacing.sm)
        .semantics { testTagsAsResourceId = true; paneTitle = screen.string("firstLayer.title") }) {
        // The pill, its lower edge 8dp above the card's top edge, at the end side.
        Box(Modifier.fillMaxWidth()) {
            ConsentTag(p.copy.securedBy, if (notice) "inth.notice.branding" else "inth.first-layer.branding", Modifier.align(Alignment.BottomEnd).padding(end = theme.spacing.xs))
        }
        Surface(Modifier.fillMaxWidth().testTag(if (notice) "inth.notice.card" else "inth.first-layer.card"), shape = shape,
            color = theme.colors.surface.color(), shadowElevation = 8.dp, border = BorderStroke(1.dp, cardBorder)) {
            Box {
                Column(Modifier.heightIn(max = height * 0.85f)) {
                    Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())
                        .padding(start = theme.spacing.lg, end = theme.spacing.lg, top = theme.spacing.lg,
                            bottom = if (actionsInScroll) theme.spacing.md else 0.dp),
                        verticalArrangement = Arrangement.spacedBy(theme.spacing.sm + theme.spacing.xs)) {
                        if (!theme.brand.hidden) Box(Modifier.padding(end = if (closes) CloseRoom else 0.dp)) { CardIdentityHeader(p.copy.brandPlaceholder) }
                        Box(Modifier.padding(end = if (closes && theme.brand.hidden) CloseRoom else 0.dp)) {
                            Heading(screen.string("firstLayer.title"), if (notice) "inth.notice.title" else "inth.first-layer.title",
                                MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                                color = theme.slot(ConsentTheme.Slot.ConsentBannerTitle).color ?: theme.colors.text)
                        }
                        Text(screen.string("firstLayer.body"), style = MaterialTheme.typography.bodyMedium,
                            color = (theme.slot(ConsentTheme.Slot.ConsentBannerDescription).color ?: theme.colors.textMuted).color(),
                            modifier = deliveredWhenVisible(session, ConsentEnvelopeSurface.FIRST_LAYER).testTag("inth.first-layer.body"))
                        if (!notice && p.iab) IabFirstLayer(p, partners)
                        screen.firstLayer?.let { layer ->
                            layer.objections.forEach { EnvelopeRow(session, it, ConsentEnvelopeSurface.FIRST_LAYER) }
                            Column(Modifier.testTag("inth.first-layer.links")) {
                                layer.links.forEach { EnvelopeLink(session, it, ConsentEnvelopeSource.BANNER, ConsentEnvelopeSurface.FIRST_LAYER, showsStatus = true) }
                            }
                        }
                        EnvelopePolicyLink(screen, screen.privacyPolicyUrl ?: privacyPolicyUrl, footnoteStyle())
                        if (actionsInScroll) {
                            Column(Modifier.fillMaxWidth().testTag("inth.footer").padding(top = theme.spacing.xs),
                                verticalArrangement = Arrangement.spacedBy(theme.spacing.sm)) {
                                if (notice) NoticeActions(p) else EnvelopeFirstLayerActions(p, session)
                            }
                        }
                    }
                    if (!actionsInScroll) {
                        Column(Modifier.fillMaxWidth().testTag("inth.footer").padding(horizontal = theme.spacing.lg, vertical = theme.spacing.md),
                            verticalArrangement = Arrangement.spacedBy(theme.spacing.sm)) {
                            if (notice) NoticeActions(p) else EnvelopeFirstLayerActions(p, session)
                        }
                    }
                }
                if (notice) NoticeCloseButton(p, Modifier.align(Alignment.TopEnd).padding(theme.spacing.xs))
                else close?.let { FirstLayerCloseButton(p, it, Modifier.align(Alignment.TopEnd).padding(theme.spacing.xs)) }
            }
        }
    }
}

/**
 * The notice page's ×, in its top end corner (mirrored in a right-to-left layout). It is the
 * site's Close, named by the pack's `control.close`, where the envelope offers one; otherwise it
 * closes the page and records nothing. See [ConsentPresenter.closeNotice].
 */
@Composable private fun NoticeCloseButton(p: ConsentPresenter, modifier: Modifier = Modifier) {
    val screen = p.envelope?.screen
    val site = screen?.firstLayer?.close
    val label = when {
        screen != null && site != null -> screen.label(site)
        screen != null -> screen.string("dialog.close").ifEmpty { p.iabCopy.appClose }
        else -> p.iabCopy.appClose
    }
    CloseIcon(label, !p.pending, modifier, "inth.notice.close") { p.closeNotice() }
}

// MARK: Grouped rows

/** The inset-grouped card: rows share one surface, with rounded ends and hairlines between. */
private fun groupShape(index: Int, count: Int, radius: androidx.compose.ui.unit.Dp): Shape {
    val top = if (index == 0) radius else 0.dp
    val bottom = if (index == count - 1) radius else 0.dp
    return RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
}

@Composable private fun GroupedRow(index: Int, count: Int, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val theme = LocalConsentTheme.current
    Surface(color = theme.colors.surface.color(), shape = groupShape(index, count, theme.radius.md), modifier = modifier.fillMaxWidth().padding(horizontal = 8.dp)) {
        OnInkGround(theme.colors.surface) {
            Column {
                content()
                if (index < count - 1) Hairline(Modifier.padding(start = 16.dp))
            }
        }
    }
}

/** Emit [count] grouped rows as lazy items. */
private fun LazyListScope.group(count: Int, key: (Int) -> Any, content: @Composable ColumnScope.(Int) -> Unit) {
    items(count, key = key) { index -> GroupedRow(index, count) { content(index) } }
}

/** The 14sp row title, at medium weight: what iOS sets as a subheadline. */
@Composable private fun subheadlineStyle(): TextStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium)

@Composable private fun RowLabel(title: String, description: String? = null, note: String? = null, modifier: Modifier = Modifier, noteTag: String? = null) {
    val theme = LocalConsentTheme.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, style = subheadlineStyle(), color = theme.colors.text.color())
        if (!description.isNullOrEmpty()) Body(description, style = footnoteStyle())
        if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = theme.colors.textMuted.color(),
            modifier = if (noteTag != null) Modifier.testTag(noteTag) else Modifier)
    }
}

/**
 * The icon at the leading edge of a settings row, in the accent. It labels the row; the standard
 * name beside it stays the text. At accessibility sizes it goes, and the text takes the row's
 * whole width.
 */
@Composable private fun RowIcon(icon: ImageVector?) {
    if (icon == null || consentUsesLargeText()) return
    Box(Modifier.width(28.dp), contentAlignment = Alignment.Center) {
        Icon(icon, contentDescription = null, tint = LocalConsentTheme.current.colors.primary.color(), modifier = Modifier.size(22.dp))
    }
    Spacer(Modifier.width(14.dp))
}

@Composable private fun ChoiceRow(title: String, description: String, value: Boolean, id: String, enabled: Boolean = true, note: String? = null,
    noteTag: String? = null, icon: ImageVector? = null, inset: Dp = 16.dp, onChange: (Boolean) -> Unit) {
    val large = LocalDensity.current.fontScale >= 1.5f
    val modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 56.dp)
        .toggleable(value, enabled = enabled, role = Role.Switch, onValueChange = onChange).testTag(id).padding(horizontal = inset, vertical = 12.dp)
    if (large) Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) { RowLabel(title, description, note, noteTag = noteTag); Switch(value, null, enabled = enabled) }
    else Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        RowIcon(icon)
        RowLabel(title, description, note, Modifier.weight(1f), noteTag = noteTag)
        Spacer(Modifier.width(16.dp))
        Switch(value, null, enabled = enabled)
    }
}

@Composable private fun StatusRow(title: String, description: String?, status: String, statusTag: String, note: String? = null, noteTag: String? = null, icon: ImageVector? = null) {
    val theme = LocalConsentTheme.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        RowIcon(icon)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            RowLabel(title, description)
            if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = theme.colors.textMuted.color(), modifier = if (noteTag != null) Modifier.testTag(noteTag) else Modifier)
        }
        Spacer(Modifier.width(12.dp))
        Text(status, style = footnoteStyle(), color = theme.colors.textMuted.color(), modifier = Modifier.testTag(statusTag))
    }
}

@Composable private fun Category(p: ConsentPresenter, c: ConsentCategory) {
    val row = p.draft.category(c)
    val icon = SummaryIcons.category(c.wireName)
    if (!row.locked) ChoiceRow(row.title, row.description, row.checked, "inth.prefs.category.${c.wireName}.switch", row.enabled,
        note = row.note, noteTag = if (row.note != null) "inth.prefs.category.${c.wireName}.restricted" else null, icon = icon, onChange = row.onCheckedChange)
    else StatusRow(row.title, row.description, row.lockedLabel.orEmpty(), "inth.prefs.category.${c.wireName}.locked",
        note = row.note, noteTag = if (c.optional) "inth.prefs.category.${c.wireName}.restricted" else null, icon = icon)
}

// MARK: Preferences

/**
 * Standing settings in the platform's own voice: grouped cards on the canvas. Under an IAB TCF
 * policy this is the TCF second layer, on a policies session too, where it also carries the
 * session's right links and notices; a session under any other policy draws its own switches.
 */
@Composable private fun Preferences(p: ConsentPresenter, policyUrl: String, keptTitle: String?, partners: (Int?) -> Unit, providers: () -> Unit, customVendors: () -> Unit) {
    val session = p.envelope
    if (session != null && !p.tcfDraft) { EnvelopePreferences(p, session, policyUrl, keptTitle); return }
    // What the session shows here counts as delivered, as on its own settings.
    val delivered = session?.let { deliveredWhenVisible(it, ConsentEnvelopeSurface.SETTINGS) } ?: Modifier
    val theme = LocalConsentTheme.current
    val page = actionsInPage()
    val list = rememberLazyListState()
    // A failure beside the pinned action is the page's last row, which a long list may not have
    // composed yet; scroll there once the new rows have been laid out.
    LaunchedEffect(p.errorCode) {
        if (page && p.errorCode != null && showsPinnedStatus(p)) {
            repeat(2) { withFrameNanos {} }
            list.animateScrollToItem((list.layoutInfo.totalItemsCount - 1).coerceAtLeast(0))
        }
    }
    val bottomPadding = 8.dp + if (brandingProvider(LocalBranding.current) != null) ConsentTagRoom else 0.dp
    LazyColumn(Modifier.fillMaxSize().then(delivered).testTag(if (p.iab) "inth.iab" else "inth.prefs"), state = list, contentPadding = PaddingValues(start = 8.dp, top = 8.dp, end = 8.dp, bottom = bottomPadding)) {
        keptTitle?.let { item { KeptTitle(it) } }
        if (p.snapshot.policyPending) {
            item {
                GroupedRow(0, 1) {
                    Column(Modifier.padding(16.dp).testTag("inth.status.unavailable"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(p.iabCopy.appPreferencesUnavailable, color = theme.colors.text.color())
                        TextButton(
                            onClick = p::refresh,
                            colors = ButtonDefaults.textButtonColors(contentColor = theme.linkInkOn(theme.colors.surface).color()),
                            modifier = Modifier.testTag("inth.status.unavailable.retry"),
                        ) { Text(p.iabCopy.appTryAgain) }
                    }
                }
            }
        } else {
            if (p.stale) item {
                InfoCallout(Modifier.padding(horizontal = 8.dp, vertical = 8.dp).testTag("inth.prefs.stale")) {
                    Text(p.iabCopy.appSettingsChanged, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() }.testTag("inth.prefs.stale.title"))
                    Text(p.iabCopy.appSettingsChangedDetail)
                }
            }
            item {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (p.iab) {
                        Body(p.iabCopy.appPreferencesIntro)
                        TextButton(onClick = { partners(null) }, contentPadding = PaddingValues(horizontal = 4.dp), modifier = Modifier.testTag("inth.iab.partner-count")) {
                            Text(p.iabCopy.format(p.iabCopy.appIabPartnerCount, mapOf("count" to "${p.disclosure?.vendors?.size ?: 0}")), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = theme.linkInk.color())
                        }
                    } else Body(p.copy.preferencesDescription)
                }
            }
            // Under an opt-out rule, a direct sale-and-sharing control (11 CCR §7026(a)(4)); elsewhere
            // only the status line of an opt-out still held.
            if (!p.iab && p.optOutState.available) item { SaleAndSharing(p) }
            else p.optOutStatus?.let { status ->
                item {
                    InfoCallout(Modifier.padding(horizontal = 8.dp, vertical = 8.dp).testTag("inth.prefs.opt-out-status")) {
                        Text(status)
                    }
                }
            }
            if (page && showsShortcuts(p)) item { DecisionGroup(p, first = false, DecisionPart.SHORTCUTS, Modifier.padding(start = 8.dp, end = 8.dp, top = 8.dp)) }
            // A policies session's categories follow the TCF purposes, so they take no switches of their own.
            if (session == null) {
                item { if (p.iab) SectionLabel(p.iabCopy.appThisApp) else Spacer(Modifier.height(12.dp)) }
                val categories = p.offeredCategories
                group(categories.size, key = { "category-${categories[it].wireName}" }) { Category(p, categories[it]) }
            }
            p.iabRows?.let { iab ->
                val d = iab.disclosure
                val copy = p.iabCopy
                // Only what this app's partners declare, as the web panel lists it: purpose 1 and the
                // purposes no stack takes, then the stacks, each holding its own purposes.
                val purposes = iab.purposes
                val standalone = iab.standalonePurposes
                val stacks = iab.purposeStacks
                item { SectionLabel(copy.preferenceCenterVendorListPurposes) }
                group(standalone.size + stacks.size, key = { if (it < standalone.size) "purpose-${standalone[it].id}" else "stack-${stacks[it - standalone.size].id}" }) { index ->
                    if (index < standalone.size) Purpose(p, standalone[index]) { partners(standalone[index].id) }
                    else Stack(p, stacks[index - standalone.size], partners)
                }
                // Beside the switches it explains, not at the top of the page.
                if (purposes.any { it.legitimateInterest != null }) item {
                    Footnote(iab.legitimateInterestExplanation, Modifier.testTag("inth.iab.legitimate-interest-explanation"))
                }
                val specials = iab.specialFeatures
                if (specials.isNotEmpty()) {
                    item { SectionLabel(copy.preferenceCenterVendorListSpecialFeatures) }
                    group(specials.size, key = { "special-${specials[it].id}" }) { index ->
                        val row = specials[index]
                        // One opt-in per special feature, with its standard texts and illustrations behind the row.
                        DefinitionRow(row, "inth.iab.special-feature.${row.id}", SummaryIcons.specialFeature(row.id), copy, note = copy.appSpecialFeatureOptIn, trailing = {
                            Switch(row.optIn, row.onOptInChange, enabled = row.enabled,
                                modifier = Modifier.testTag("inth.iab.special-feature.${row.id}.switch").semantics { contentDescription = row.name })
                        })
                    }
                }
                val specialPurposes = iab.specialPurposes
                if (specialPurposes.isNotEmpty()) {
                    item { SectionLabel(copy.preferenceCenterVendorListSpecialPurposes) }
                    group(specialPurposes.size, key = { "sp-${specialPurposes[it].id}" }) { index -> Definition(specialPurposes[index], "inth.iab.special-purpose.${specialPurposes[index].id}", copy, SummaryIcons.specialPurpose(specialPurposes[index].id)) }
                    item { Footnote(iab.specialPurposesExplanation) }
                }
                val features = iab.features
                if (features.isNotEmpty()) {
                    item { SectionLabel(copy.preferenceCenterFeaturesTitle) }
                    group(features.size, key = { "feature-${features[it].id}" }) { index -> Definition(features[index], "inth.iab.feature.${features[index].id}", copy, SummaryIcons.feature(features[index].id)) }
                    item { Footnote(iab.featuresExplanation, Modifier.testTag("inth.iab.features-standard-text")) }
                }
                item { SectionLabel(copy.appPartners) }
                val providerCount = d.adTechProviders.orEmpty().size
                val customCount = d.customVendors.size
                val rows = listOfNotNull("iab", if (providerCount > 0) "providers" else null, if (customCount > 0) "custom" else null)
                group(rows.size, key = { "partners-${rows[it]}" }) { index ->
                    when (rows[index]) {
                        "iab" -> NavigationRow(copy.appIabPartners, "${d.vendors.size}", "inth.iab.partners", SummaryIcons.PARTNERS) { partners(null) }
                        "providers" -> NavigationRow(p.iabCopy.preferenceCenterVendorListAdTechProvidersHeading, "$providerCount", "inth.iab.other-partners", SummaryIcons.AD_TECH_PROVIDERS, providers)
                        else -> NavigationRow(p.iabCopy.preferenceCenterVendorListCustomVendorsHeading, "$customCount", "inth.iab.custom-partners", SummaryIcons.CUSTOM_PARTNERS, customVendors)
                    }
                }
                // Where the TC String lives and for how long, which IAB asks the second layer to say.
                iab.consentStorage?.let { text ->
                    item { Footnote(text, Modifier.padding(top = 12.dp).testTag("inth.iab.consent-storage")) }
                }
            }
            // The session's right links and notices, as its own settings list them.
            val links = session?.screen?.settingsLinks.orEmpty()
            if (session != null && links.isNotEmpty()) {
                item { Spacer(Modifier.height(16.dp)) }
                group(links.size, key = { "link:" + links[it].id }) { index ->
                    Column(Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) { EnvelopeSettingsLink(session, links[index]) }
                }
            }
            item {
                Spacer(Modifier.height(20.dp))
                GroupedRow(0, 1) {
                    Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                        if (session != null) EnvelopePolicyLink(session.screen, session.screen.privacyPolicyUrl ?: policyUrl)
                        else PolicyLink(policyUrl, p.iabCopy)
                        p.snapshot.explicitChoice?.let {
                            Text(p.lastChanged(it.actionAt), style = MaterialTheme.typography.bodySmall,
                                color = theme.colors.textMuted.color(), modifier = Modifier.padding(start = 4.dp, bottom = 8.dp).testTag("inth.prefs.last-changed"))
                        }
                    }
                }
            }
        }
        if (page && showsPinnedStatus(p)) item { DecisionGroup(p, first = false, DecisionPart.PINNED_STATUS, Modifier.padding(start = 8.dp, end = 8.dp, top = 16.dp)) }
    }
}

/**
 * The sale-and-sharing block at the top of settings under an `opt-out` rule. Port of the web
 * `ConsentWidgetOptOut`: the honored opt-out with its receipt and an "Opt back in…" action, or
 * "You haven't opted out" with an Opt out button.
 */
@Composable private fun SaleAndSharing(p: ConsentPresenter) {
    val theme = LocalConsentTheme.current
    val copy = p.optOutCopy
    val receipt = p.optOutReceipt
    val enabled = !p.pending && !p.changingOptOut
    GroupedRow(0, 1, Modifier.padding(top = 8.dp)) {
        Column(Modifier.padding(16.dp).testTag("inth.prefs.opt-out"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Heading(receipt?.heading ?: copy.linkLabel(p.optOutLinkVariant), "inth.prefs.opt-out.heading", subheadlineStyle())
            if (receipt != null) {
                InfoCallout(Modifier.testTag("inth.prefs.opt-out-status")) { Text(receipt.status) }
                Body(receipt.sentence, Modifier.testTag("inth.prefs.opt-out.description"))
                RecordedAt(p, receipt.recordedAt, "inth.prefs.opt-out.recorded-at")
                if (receipt.canOptBackIn) TextButton(onClick = p::requestOptIn, enabled = enabled,
                    contentPadding = PaddingValues(horizontal = 4.dp), modifier = Modifier.defaultMinSize(minHeight = 48.dp).testTag("inth.prefs.opt-in-link")) {
                    Text(copy.optInLink, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = theme.linkInk.color())
                }
            } else {
                Body(copy.notOptedOut, Modifier.testTag("inth.prefs.opt-out.description"))
                ConsentButton(copy.action, "inth.prefs.opt-out.button", enabled, ButtonVariant.ACCENT,
                    progress = p.changingOptOut, progressLabel = p.copy.saving) { p.openPrivacyChoices() }
            }
        }
    }
}

/** The recorded label and when, in the copy's language. */
@Composable private fun RecordedAt(p: ConsentPresenter, at: Long, id: String) {
    val theme = LocalConsentTheme.current
    val text = remember(at, p.copyLanguage) {
        java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT, Locale.forLanguageTag(p.copyLanguage))
            .format(java.util.Date(at))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(p.optOutCopy.recordedLabel, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium, color = theme.colors.textMuted.color())
        Text(text, style = MaterialTheme.typography.bodySmall, color = theme.colors.textMuted.color(), modifier = Modifier.testTag(id))
    }
}

/**
 * What a person sees after the opt-out link recorded their opt-out: the link's title, that the
 * request was honored, where it holds and when it was recorded. Done closes it; Manage
 * preferences opens settings. Port of the web `OptOutConfirmation`.
 */
@Composable private fun OptOutConfirmation(p: ConsentPresenter) {
    val theme = LocalConsentTheme.current
    val copy = p.optOutCopy
    val receipt = p.optOutReceipt
    val layoutDirection = LocalLayoutDirection.current
    Dialog(onDismissRequest = p::closeOptOutConfirmation, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        CompositionLocalProvider(LocalLayoutDirection provides layoutDirection) {
        Box(Modifier.fillMaxWidth().padding(16.dp).semantics { testTagsAsResourceId = true }, contentAlignment = Alignment.Center) {
            Surface(color = theme.colors.surface.color(), shape = RoundedCornerShape(theme.radius.resolvedLg),
                modifier = Modifier.widthIn(max = ContentWidth).testTag("inth.opt-out-confirmation")) {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Heading(copy.linkLabel(p.optOutLinkVariant), "inth.opt-out-confirmation.title")
                    if (receipt != null) {
                        InfoCallout(Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("inth.opt-out-confirmation.status")) { Text(receipt.status) }
                        Body(receipt.sentence, Modifier.testTag("inth.opt-out-confirmation.description"))
                        RecordedAt(p, receipt.recordedAt, "inth.opt-out-confirmation.recorded-at")
                    } else {
                        Body(copy.notOptedOut, Modifier.testTag("inth.opt-out-confirmation.description"))
                    }
                    ConsentButton(copy.done, "inth.opt-out-confirmation.done", enabled = true, ButtonVariant.ACCENT) { p.closeOptOutConfirmation() }
                    TextButton(onClick = p::preferencesFromOptOutConfirmation, enabled = !p.pending,
                        modifier = Modifier.align(Alignment.CenterHorizontally).defaultMinSize(minHeight = 48.dp).testTag("inth.opt-out-confirmation.preferences")) {
                        Text(copy.preferences, fontWeight = FontWeight.Medium, color = theme.linkInkOn(theme.colors.surface).color())
                    }
                }
            }
        }
        }
    }
}

/**
 * The second step of opting back in (11 CCR §7028(a)): nothing changes until the person
 * confirms. Port of the web `OptInConfirmation`.
 */
@Composable private fun OptInConfirmation(p: ConsentPresenter) {
    val theme = LocalConsentTheme.current
    val copy = p.optOutCopy
    val rights = p.snapshot.optOut?.rights.orEmpty()
    val dialogButtonColors = ButtonDefaults.textButtonColors(contentColor = theme.linkInkOn(theme.colors.surface).color())
    AlertDialog(onDismissRequest = p::cancelOptIn,
        modifier = Modifier.semantics { testTagsAsResourceId = true }.testTag("inth.opt-in-confirmation"),
        containerColor = theme.colors.surface.color(), shape = RoundedCornerShape(theme.radius.resolvedLg),
        title = { Text(copy.optInTitle, modifier = Modifier.semantics { heading() }.testTag("inth.opt-in-confirmation.title")) },
        text = { Text(copy.optInSentence(rights), modifier = Modifier.testTag("inth.opt-in-confirmation.description")) },
        confirmButton = { TextButton(onClick = p::confirmOptIn, colors = dialogButtonColors, modifier = Modifier.testTag("inth.opt-in-confirmation.confirm")) { Text(copy.optInConfirm) } },
        dismissButton = { TextButton(onClick = p::cancelOptIn, colors = dialogButtonColors, modifier = Modifier.testTag("inth.opt-in-confirmation.cancel")) { Text(copy.optInCancel) } })
}

@Composable private fun Footnote(text: String, modifier: Modifier = Modifier) {
    if (text.isEmpty() && modifier == Modifier) return
    Text(text, style = MaterialTheme.typography.bodySmall, color = LocalConsentTheme.current.colors.textMuted.color(), modifier = modifier.padding(horizontal = 16.dp, vertical = 8.dp))
}

/** A row that leads to a partner page: icon, name, count and a chevron. */
@Composable private fun NavigationRow(title: String, value: String, id: String, icon: ImageVector? = null, onClick: () -> Unit) {
    val theme = LocalConsentTheme.current
    Row(Modifier.fillMaxWidth().defaultMinSize(minHeight = 52.dp).clickable(onClick = onClick, role = Role.Button).testTag(id).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically) {
        RowIcon(icon)
        Text(title, style = subheadlineStyle(), color = theme.colors.text.color(), modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyMedium, color = theme.colors.textMuted.color(), modifier = Modifier.padding(start = 12.dp, end = 8.dp))
        Icon(ConsentIcons.KeyboardArrowRight, contentDescription = null, tint = theme.colors.textMuted.color(), modifier = Modifier.size(20.dp))
    }
}

/**
 * One row per definition: an icon, the standard name and a note, with the control at the end.
 * Tapping the name opens the rest in place: the user-friendly text, the legal text and the vendor
 * list's standard illustrations, then whatever the row adds. This is every purpose, special
 * purpose, feature and special feature.
 */
@Composable private fun DefinitionRow(item: IabDefinition, id: String, icon: ImageVector?, copy: IabCopy, note: String? = null,
    trailing: @Composable () -> Unit, extra: @Composable ColumnScope.() -> Unit = {}) {
    val theme = LocalConsentTheme.current
    var expanded by rememberSaveable(id) { mutableStateOf(false) }
    val showsIcon = icon != null && !consentUsesLargeText()
    // The partner counts sit on the collapsed row, one per line: consent, then legitimate interest.
    val lines = note?.split(" \u00B7 ").orEmpty()
    val muted = theme.colors.textMuted.color()
    val caption = MaterialTheme.typography.bodySmall
    // The chevron ends the last line of text, so the name and the counts keep the row's width.
    val chevron = mapOf("chevron" to InlineTextContent(Placeholder(caption.fontSize * 1.25f, caption.fontSize * 1.25f, PlaceholderVerticalAlign.TextCenter)) {
        Icon(if (expanded) ConsentIcons.KeyboardArrowUp else ConsentIcons.KeyboardArrowDown, contentDescription = null, tint = muted, modifier = Modifier.fillMaxSize())
    })
    fun ended(text: String, last: Boolean): AnnotatedString = if (!last) AnnotatedString(text) else buildAnnotatedString {
        append(text); append("\u00A0"); appendInlineContent("chevron", "\u00A0")
    }
    Column(Modifier.fillMaxWidth().animateContentSize().testTag(id)) {
        Row(Modifier.fillMaxWidth().padding(end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f).defaultMinSize(minHeight = 56.dp).clickable(role = Role.Button) { expanded = !expanded }
                .semantics {
                    contentDescription = listOfNotNull(item.name, note, if (expanded) copy.appHideDetails else copy.appDetails).joinToString(", ")
                    stateDescription = if (expanded) copy.appExpanded else copy.appCollapsed
                }.testTag("$id.details").padding(start = 16.dp, top = 10.dp, end = 12.dp, bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically) {
                RowIcon(icon)
                Column(Modifier.weight(1f).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(ended(item.name, lines.isEmpty()), style = subheadlineStyle(), color = theme.colors.text.color(), inlineContent = chevron)
                    lines.forEachIndexed { index, line ->
                        Text(ended(line, index == lines.lastIndex), style = caption, color = muted, inlineContent = chevron)
                    }
                }
            }
            trailing()
        }
        if (expanded) Column(Modifier.fillMaxWidth().padding(start = if (showsIcon) 58.dp else 16.dp, top = 2.dp, end = 16.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val footnote = footnoteStyle()
            if (item.description.isNotEmpty()) Text(item.description, style = footnote, color = theme.colors.text.color())
            if (item.legalDescription.isNotEmpty() && item.legalDescription != item.description) Text(item.legalDescription, style = footnote, color = muted)
            Illustrations(item.illustrations, "$id.illustrations")
            extra()
        }
    }
}

/** A special purpose or feature: no choice to make, so its status stands where a switch would. */
@Composable private fun Definition(item: IabDefinition, id: String, copy: IabCopy, icon: ImageVector? = null) {
    DefinitionRow(item, id, icon, copy, trailing = {
        Text(copy.appNoChoice, style = MaterialTheme.typography.bodySmall, color = LocalConsentTheme.current.colors.textMuted.color(), modifier = Modifier.testTag("$id.status"))
    })
}

/** A titled group of read-only rows: a label and, when there is one, its value. */
@Composable private fun FactGroup(title: String, facts: List<IabFact>, tag: String? = null) {
    if (facts.isEmpty()) return
    val theme = LocalConsentTheme.current
    SectionLabel(title)
    Column(if (tag != null) Modifier.testTag(tag) else Modifier) {
        facts.forEachIndexed { index, fact ->
            GroupedRow(index, facts.size) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(fact.label, style = MaterialTheme.typography.bodyMedium, color = theme.colors.text.color(), modifier = Modifier.weight(1f))
                    fact.value?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = theme.colors.textMuted.color()) }
                }
            }
        }
    }
}

/** The list's standard illustrations for one item, verbatim, one bullet line each. */
@Composable private fun Illustrations(illustrations: List<String>, id: String, modifier: Modifier = Modifier) {
    if (illustrations.isEmpty()) return
    val style = footnoteStyle()
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    // A wrapped line hangs under its text, not under the bullet.
    val indent = remember(style, density) { with(density) { measurer.measure("\u2022 ", style).size.width.toSp() } }
    Column(modifier.testTag(id), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        illustrations.forEach { Body("\u2022 $it", style = style.copy(textIndent = TextIndent(restLine = indent))) }
    }
}

/** The purposes Google needs consent to before an ad tech provider counts its consent. */
private val adTechProviderPurposeIds = setOf(1, 3, 4)

@Composable private fun Purpose(p: ConsentPresenter, row: IabPurposeRow, partners: () -> Unit) {
    val id = row.id
    val theme = LocalConsentTheme.current
    val copy = p.iabCopy
    // How many partners ask is on the row itself, not only behind the expansion. Zero is shown
    // too, so an absent count never reads as an omitted one.
    DefinitionRow(row, "inth.iab.purpose.$id", SummaryIcons.purpose(id), copy, note = row.partnersNote, trailing = {
        Switch(row.consent, row.onConsentChange, enabled = row.enabled,
            modifier = Modifier.testTag("inth.iab.purpose.$id.consent").semantics { contentDescription = row.name })
    }) {
        TextButton(onClick = partners, contentPadding = PaddingValues(0.dp), modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("inth.iab.purpose.$id.view-partners")) {
            Text(copy.appViewPartners, style = footnoteStyle(), fontWeight = FontWeight.Medium, color = theme.linkInk.color())
            Icon(ConsentIcons.KeyboardArrowRight, contentDescription = null, tint = theme.linkInk.color(), modifier = Modifier.size(16.dp))
        }
        row.legitimateInterest?.let { interest ->
            // The objection is a control of its own, boxed apart from the consent switch above it.
            Box(Modifier.clip(RoundedCornerShape(theme.radius.resolvedSm)).background(theme.colors.text.color().copy(alpha = 0.06f))) {
                ChoiceRow(copy.preferenceCenterPurposeItemLegitimateInterest, "", interest, "inth.iab.purpose.$id.li", row.enabled,
                    note = row.rightToObject, inset = 12.dp, onChange = row.onLegitimateInterestChange)
            }
        }
    }
}

/**
 * A stack, as the web's IAB dialog draws one: its name and how many partners use it, one switch
 * for the consents of its purposes, and, opened, its description over its purposes, each with its
 * own consent and legitimate-interest switches.
 */
@Composable private fun Stack(p: ConsentPresenter, row: IabStackRow, partners: (Int?) -> Unit) {
    val theme = LocalConsentTheme.current
    val copy = p.iabCopy
    val id = "inth.iab.stack.${row.id}"
    var expanded by rememberSaveable(id) { mutableStateOf(false) }
    val muted = theme.colors.textMuted.color()
    Column(Modifier.fillMaxWidth().animateContentSize().testTag(id)) {
        Row(Modifier.fillMaxWidth().padding(end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f).defaultMinSize(minHeight = 56.dp).clickable(role = Role.Button) { expanded = !expanded }
                .semantics {
                    contentDescription = listOf(row.name, row.partnersNote, if (expanded) copy.appHideDetails else copy.appDetails).joinToString(", ")
                    stateDescription = if (expanded) copy.appExpanded else copy.appCollapsed
                }.testTag("$id.details").padding(start = 16.dp, top = 10.dp, end = 12.dp, bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically) {
                RowIcon(SummaryIcons.STACK)
                Column(Modifier.weight(1f).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(row.name, style = subheadlineStyle(), color = theme.colors.text.color())
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(row.partnersNote, style = MaterialTheme.typography.bodySmall, color = muted)
                        Icon(if (expanded) ConsentIcons.KeyboardArrowUp else ConsentIcons.KeyboardArrowDown, contentDescription = null, tint = muted,
                            modifier = Modifier.padding(start = 2.dp).size(16.dp))
                    }
                }
            }
            row.consent?.let { on ->
                Switch(on, row.onConsentChange, enabled = row.enabled,
                    modifier = Modifier.testTag("$id.switch").semantics { contentDescription = row.name })
            }
        }
        if (expanded) Column(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
            if (row.description.isNotEmpty()) Text(row.description, style = footnoteStyle(), color = theme.colors.text.color(),
                modifier = Modifier.padding(start = if (consentUsesLargeText()) 16.dp else 58.dp, end = 16.dp, bottom = 8.dp).testTag("$id.description"))
            // Its purposes sit inside the stack, set in from its edge.
            Column(Modifier.padding(start = 12.dp, end = 4.dp).clip(RoundedCornerShape(theme.radius.resolvedSm))
                .background(theme.colors.text.color().copy(alpha = 0.04f))) {
                row.purposes.forEachIndexed { index, purpose ->
                    Purpose(p, purpose) { partners(purpose.id) }
                    if (index < row.purposes.lastIndex) Hairline(Modifier.padding(start = 16.dp))
                }
            }
        }
    }
}

// MARK: Partners

private fun String.searchKey() = Normalizer.normalize(this, Normalizer.Form.NFD).replace("\\p{M}+".toRegex(), "").lowercase(Locale.ROOT)

private class SearchFieldLayout {
    var field: LayoutCoordinates? = null
    var content: LayoutCoordinates? = null
    var editor: EditText? = null

    fun updatePadding() {
        val field = field?.takeIf { it.isAttached } ?: return
        val content = content?.takeIf { it.isAttached } ?: return
        val bounds = field.localBoundingBoxOf(content, clipBounds = false)
        editor?.setPadding(bounds.left.roundToInt(), bounds.top.roundToInt(),
            (field.size.width - bounds.right).roundToInt(), (field.size.height - bounds.bottom).roundToInt())
    }
}

@Composable private fun SearchField(value: String, onChange: (String) -> Unit, label: String, id: String) {
    val theme = LocalConsentTheme.current
    val currentValue by rememberUpdatedState(value)
    val currentChange by rememberUpdatedState(onChange)
    val interactions = remember { MutableInteractionSource() }
    var focus by remember { mutableStateOf<FocusInteraction.Focus?>(null) }
    val scope = rememberCoroutineScope()
    val hostView = LocalView.current
    val layout = remember { SearchFieldLayout() }
    val style = MaterialTheme.typography.bodyLarge
    val typeface = LocalFontFamilyResolver.current.resolve(style.fontFamily, style.fontWeight ?: FontWeight.Normal,
        style.fontStyle ?: FontStyle.Normal, style.fontSynthesis ?: FontSynthesis.All).value as android.graphics.Typeface
    val ink = theme.colors.text.color().toArgb()
    val accent = theme.colors.primary.color().toArgb()
    val selection = theme.colors.primary.color().copy(alpha = 0.4f).toArgb()
    val colors = OutlinedTextFieldDefaults.colors(focusedContainerColor = theme.colors.surface.color(), unfocusedContainerColor = theme.colors.surface.color(),
        focusedBorderColor = theme.colors.primary.color(), unfocusedBorderColor = LocalPolicyLook.current.border?.color() ?: theme.colors.text.color().copy(alpha = 0.18f))
    val lineHeight = with(LocalDensity.current) { style.lineHeight.roundToPx() }
    val contentHeight = with(LocalDensity.current) { style.lineHeight.toDp() }
    val labelPadding = with(LocalDensity.current) { MaterialTheme.typography.bodySmall.lineHeight.toDp() / 2 }
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag(id)
        .padding(top = labelPadding)
        .defaultMinSize(minWidth = OutlinedTextFieldDefaults.MinWidth, minHeight = OutlinedTextFieldDefaults.MinHeight)
        .onGloballyPositioned { layout.field = it; layout.updatePadding() }) {
        OutlinedTextFieldDefaults.DecorationBox(value = value, singleLine = true, enabled = true,
            visualTransformation = VisualTransformation.None, interactionSource = interactions,
            label = { Text(label, modifier = Modifier.clearAndSetSemantics {}) },
            leadingIcon = { Icon(ConsentIcons.Search, contentDescription = null, tint = theme.colors.textMuted.color()) },
            colors = colors,
            container = { OutlinedTextFieldDefaults.Container(enabled = true, isError = false, interactionSource = interactions,
                colors = colors,
                shape = RoundedCornerShape(theme.radius.md)) },
            innerTextField = {
                Spacer(Modifier.fillMaxWidth().height(contentHeight).onGloballyPositioned {
                    layout.content = it; layout.updatePadding()
                })
            })
        // Material measures the text insets; the native editor keeps the whole field tappable and editable.
        AndroidView(modifier = Modifier.matchParentSize(), factory = { context ->
            EditText(context).apply {
                layout.editor = this
                tag = id
                background = null
                minimumWidth = 0; minimumHeight = 0
                setPadding(0, 0, 0, 0)
                includeFontPadding = false
                gravity = android.view.Gravity.START or android.view.Gravity.CENTER_VERTICAL
                setSingleLine(true)
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
                imeOptions = EditorInfo.IME_ACTION_DONE
                isSaveEnabled = false
                setHintTextColor(android.graphics.Color.TRANSPARENT)
                addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) = Unit
                    override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) = Unit
                    override fun afterTextChanged(text: Editable?) {
                        val next = text.toString()
                        if (next != currentValue) currentChange(next)
                    }
                })
                setOnFocusChangeListener { _, focused ->
                    scope.launch {
                        if (focused) FocusInteraction.Focus().also { focus = it; interactions.emit(it) }
                        else focus?.let { interactions.emit(FocusInteraction.Unfocus(it)); focus = null }
                    }
                }
            }
        }, onReset = null, onRelease = { edit ->
            edit.context.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(hostView.windowToken, 0)
            edit.clearFocus()
            layout.editor = null
        }, update = { edit ->
            if (edit.text.toString() != value) {
                edit.setText(value)
                edit.setSelection(value.length)
            }
            edit.hint = label
            edit.typeface = typeface
            edit.setTextSize(TypedValue.COMPLEX_UNIT_SP, style.fontSize.value)
            edit.letterSpacing = style.letterSpacing.value / style.fontSize.value
            TextViewCompat.setLineHeight(edit, lineHeight)
            edit.setTextColor(ink)
            edit.highlightColor = selection
            if (Build.VERSION.SDK_INT >= 29) edit.textCursorDrawable?.mutate()?.setTint(accent)
            layout.updatePadding()
        })
    }
}

/** On, Partly on, or Off at a glance, beside the chevron into the partner. */
@Composable private fun StatusTag(status: String, off: Boolean, modifier: Modifier = Modifier) {
    val theme = LocalConsentTheme.current
    Text(status, style = MaterialTheme.typography.labelMedium, color = if (off) theme.colors.textMuted.color() else theme.colors.statusTagText.color(),
        modifier = modifier.background(if (off) theme.colors.surfaceMuted.color() else theme.colors.primary.color().copy(alpha = 0.14f), CircleShape).padding(horizontal = 8.dp, vertical = 4.dp))
}

@Composable private fun Vendors(p: ConsentPresenter, purpose: Int?, clear: () -> Unit, open: (Int) -> Unit, openProviders: () -> Unit, openCustomVendors: (Int?) -> Unit) {
    var search by rememberSaveable { mutableStateOf("") }
    val collator = remember { Collator.getInstance() }
    val theme = LocalConsentTheme.current
    val vendors = p.iabRows?.vendors(purpose).orEmpty().filter { it.name.searchKey().contains(search.searchKey()) }
        .sortedWith { a, b -> collator.compare(a.name, b.name) }
    Column(Modifier.fillMaxSize().testTag("inth.iab.vendors")) {
        SearchField(search, { search = it }, p.iabCopy.appSearchPartners, "inth.iab.vendors.search")
        if (purpose != null) {
            val filterInk = theme.linkInk.color()
            TextButton(onClick = clear, modifier = Modifier.padding(horizontal = 12.dp).testTag("inth.iab.vendors.filter.purpose.clear")) {
                Text(p.iabCopy.format(p.iabCopy.appPurposeFilter, mapOf("purpose" to p.disclosure?.list?.purposes?.get(purpose)?.name.orEmpty())), style = MaterialTheme.typography.bodyMedium, color = filterInk)
                Icon(ConsentIcons.Clear, contentDescription = p.iabCopy.commonClearSelection, tint = filterInk, modifier = Modifier.padding(start = 4.dp).size(16.dp))
            }
        }
        LazyColumn(contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)) {
            if (vendors.isEmpty()) item { Body(p.iabCopy.format(p.iabCopy.appNoPartnersMatch, mapOf("search" to search)), Modifier.padding(16.dp).testTag("inth.iab.vendors.empty")) }
            group(vendors.size, key = { vendors[it].id }) { index ->
                val v = vendors[index]
                PartnerRow(v.name, v.summary, v.statusLabel, v.status, "inth.iab.vendors.vendor.${v.id}") { open(v.id) }
            }
            // The first layer's partner count includes these, so the list it opens leads to them,
            // on their own page apart from IAB partners.
            val providerCount = p.disclosure?.adTechProviders.orEmpty().size
            if ((purpose == null || purpose in adTechProviderPurposeIds) && search.isEmpty() && providerCount > 0) {
                item { Spacer(Modifier.height(16.dp)) }
                group(1, key = { "other-partners" }) {
                    NavigationRow(p.iabCopy.preferenceCenterVendorListAdTechProvidersHeading, "$providerCount", "inth.iab.vendors.other-partners", SummaryIcons.AD_TECH_PROVIDERS, openProviders)
                }
                item { Footnote(p.iabCopy.preferenceCenterVendorListAdTechProvidersNotice) }
            }
            // Custom partners are listed with IAB partners, as on the web, on a page of their own.
            val customCount = p.disclosure?.customVendors.orEmpty().count { purpose == null || purpose in it.purposes || purpose in it.legIntPurposes }
            if (search.isEmpty() && customCount > 0) {
                item { Spacer(Modifier.height(16.dp)) }
                group(1, key = { "custom-partners" }) {
                    NavigationRow(p.iabCopy.preferenceCenterVendorListCustomVendorsHeading, "$customCount", "inth.iab.vendors.custom-partners", SummaryIcons.CUSTOM_PARTNERS) { openCustomVendors(purpose) }
                }
                item { Footnote(p.iabCopy.preferenceCenterVendorListCustomVendorsNotice) }
            }
        }
    }
}

@Composable private fun CustomVendors(p: ConsentPresenter, purpose: Int?, open: (String) -> Unit) {
    var search by rememberSaveable { mutableStateOf("") }
    val collator = remember { Collator.getInstance() }
    val theme = LocalConsentTheme.current
    val vendors = p.iabRows?.customVendors.orEmpty().filter { v ->
        v.name.searchKey().contains(search.searchKey()) && (purpose == null || purpose in v.vendor.purposes || purpose in v.vendor.legIntPurposes)
    }.sortedWith { a, b -> collator.compare(a.name, b.name) }
    Column(Modifier.fillMaxSize().testTag("inth.iab.custom-vendors")) {
        SearchField(search, { search = it }, p.iabCopy.appSearchPartners, "inth.iab.custom-vendors.search")
        LazyColumn(contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)) {
            item { Body(p.iabCopy.preferenceCenterVendorListCustomVendorsNotice, Modifier.padding(horizontal = 16.dp, vertical = 8.dp).testTag("inth.iab.custom-vendors.intro")) }
            if (vendors.isEmpty()) item { Body(p.iabCopy.format(p.iabCopy.appNoPartnersMatch, mapOf("search" to search)), Modifier.padding(16.dp).testTag("inth.iab.custom-vendors.empty")) }
            group(vendors.size, key = { "custom-${vendors[it].id}" }) { index ->
                val v = vendors[index]
                PartnerRow(v.name, v.summary, v.statusLabel, v.status, "inth.iab.custom-vendors.vendor.${v.id}") { open(v.id) }
            }
        }
    }
}

/** A partner in a list: its name, how many purposes it has on each basis, and whether it is on. */
@Composable private fun PartnerRow(name: String, summary: String, statusLabel: String, status: IabVendorSelectionStatus, tag: String, open: () -> Unit) {
    val theme = LocalConsentTheme.current
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open).testTag(tag).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(name, style = subheadlineStyle(), color = theme.colors.text.color())
            Text(summary, style = MaterialTheme.typography.bodySmall, color = theme.colors.textMuted.color())
        }
        StatusTag(statusLabel, status == IabVendorSelectionStatus.OFF, Modifier.testTag("$tag.status"))
    }
}

/** One partner's page: its links, its switches, then everything it discloses. Registered and custom partners share it. */
@Composable private fun PartnerPage(p: ConsentPresenter, tag: String, detail: IabVendorDetail, consent: Boolean?, interest: Boolean?, enabled: Boolean,
    onConsent: (Boolean) -> Unit, onInterest: (Boolean) -> Unit, registered: Boolean, header: @Composable () -> Unit) {
    val copy = p.iabCopy
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 8.dp, vertical = 8.dp).testTag(tag)) {
        header()
        SectionLabel(copy.appYourChoices)
        val choiceRows = listOfNotNull(if (consent != null) "consent" else null, if (interest != null) "li" else null,
            if (detail.notAllowedPurposes.isNotEmpty()) "not-allowed" else null)
        choiceRows.forEachIndexed { index, kind ->
            GroupedRow(index, choiceRows.size) {
                when (kind) {
                    "consent" -> ChoiceRow(copy.appConsent, detail.consentPurposes.joinToString(", "), consent == true, "$tag.consent", enabled, onChange = onConsent)
                    "li" -> ChoiceRow(copy.preferenceCenterPurposeItemLegitimateInterest, detail.legitimateInterestPurposes.joinToString(", "), interest == true, "$tag.li", enabled,
                        note = copy.appTurnOffToObject, onChange = onInterest)
                    else -> Body(copy.format(copy.appNotAllowedPurposes, mapOf("purposes" to detail.notAllowedPurposes.joinToString(", "))), Modifier.padding(16.dp).testTag("$tag.not-allowed"))
                }
            }
        }
        if (registered && interest != null) Footnote(copy.appLegitimateInterestExplanation, Modifier.testTag("$tag.li-explanation"))
        FactGroup(copy.preferenceCenterVendorListSpecialPurposes, detail.specialPurposes.map { IabFact(it, copy.appNoChoice) })
        // Features are read-only, with their standard texts and illustrations and the standard explanation.
        if (detail.features.isNotEmpty()) {
            SectionLabel(copy.preferenceCenterFeaturesTitle)
            detail.features.forEachIndexed { index, item ->
                GroupedRow(index, detail.features.size) { Definition(item, "$tag.feature.${item.id}", copy) }
            }
            Footnote(p.iabRows?.featuresExplanation.orEmpty(), if (registered) Modifier.testTag("$tag.features-standard-text") else Modifier)
        }
        FactGroup(copy.preferenceCenterVendorListSpecialFeatures, detail.specialFeatures)
        if (detail.specialFeatures.isNotEmpty()) Footnote(copy.appSpecialFeaturesElsewhere)
        FactGroup(copy.appDataCollected, detail.dataCategories.map { IabFact(it, null) })
        FactGroup(copy.appRetentionTitle, detail.retention, "$tag.retention")
        FactGroup(copy.appDeviceStorage, detail.storage, "$tag.storage")
        detail.deviceStorageDisclosureUrl?.let { Box(Modifier.padding(horizontal = 12.dp)) { ExternalLink(copy.appDeviceStorageDetails, it, "$tag.storage-link") } }
        Spacer(Modifier.height(16.dp))
    }
}

@Composable private fun CustomVendor(p: ConsentPresenter, id: String) {
    val row = p.iabRows?.customVendors?.firstOrNull { it.id == id } ?: return
    val copy = p.iabCopy
    val tag = "inth.iab.custom-vendor.$id"
    PartnerPage(p, tag, row.details, row.consent, row.legitimateInterest, row.enabled, row.onConsentChange, row.onLegitimateInterestChange, registered = false) {
        GroupedRow(0, 1) {
            Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Body(copy.commonCustomPartner, Modifier.testTag("$tag.note"))
                row.vendor.description?.takeIf { it.isNotEmpty() }?.let { Body(it) }
                ExternalLink(copy.preferenceCenterVendorListPrivacyPolicy, row.vendor.privacyPolicyUrl, "$tag.privacy-link")
            }
        }
    }
}

@Composable private fun Vendor(p: ConsentPresenter, id: Int) {
    val row = p.iabRows?.vendor(id) ?: return
    val copy = p.iabCopy
    val tag = "inth.iab.vendor.$id"
    PartnerPage(p, tag, row.details, row.consent, row.legitimateInterest, row.enabled, row.onConsentChange, row.onLegitimateInterestChange, registered = true) {
        val links = listOfNotNull(row.details.privacyPolicyUrl?.let { copy.preferenceCenterVendorListPrivacyPolicy to it }, row.details.legitimateInterestClaimUrl?.let { copy.appLegitimateInterestStatement to it })
        links.forEachIndexed { index, (label, url) -> GroupedRow(index, links.size) { Box(Modifier.padding(horizontal = 12.dp)) { ExternalLink(label, url, if (index == 0 && label == copy.preferenceCenterVendorListPrivacyPolicy) "$tag.privacy-link" else "$tag.li-claim-link") } } }
    }
}

@Composable private fun Providers(p: ConsentPresenter) {
    var search by rememberSaveable { mutableStateOf("") }
    val collator = remember { Collator.getInstance() }
    val providers = p.iabRows?.adTechProviders.orEmpty().filter { it.name.searchKey().contains(search.searchKey()) }.sortedWith { a, b -> collator.compare(a.name, b.name) }
    Column(Modifier.fillMaxSize().testTag("inth.ac")) {
        SearchField(search, { search = it }, p.iabCopy.appSearchOtherPartners, "inth.ac.search")
        LazyColumn(contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)) {
            item { Body(providerIntro(p), Modifier.padding(horizontal = 16.dp, vertical = 8.dp).testTag("inth.ac.intro")) }
            if (providers.isEmpty()) item { Body(p.iabCopy.format(p.iabCopy.appNoPartnersMatch, mapOf("search" to search)), Modifier.padding(16.dp).testTag("inth.ac.empty")) }
            group(providers.size, key = { providers[it].id }) { index ->
                val provider = providers[index]
                ChoiceRow(provider.name, "", provider.consent, "inth.ac.provider.${provider.id}.switch", provider.enabled, onChange = provider.onConsentChange)
                Box(Modifier.padding(start = 12.dp, bottom = 4.dp)) { ExternalLink(p.iabCopy.preferenceCenterVendorListPrivacyPolicy, provider.policyUrl, "inth.ac.provider.${provider.id}.privacy-link") }
            }
        }
    }
}

/** The web's notice, plus why the providers stay off while their purposes are. */
private fun providerIntro(p: ConsentPresenter): String =
    p.iabRows?.adTechProvidersNotice ?: p.iabCopy.preferenceCenterVendorListAdTechProvidersNotice

// MARK: Contract 2

/** The official California opt-out icon (privacyoptions.svg) at 3x, the raster the React Native components draw. */
private const val OPT_OUT_ICON_PNG = "iVBORw0KGgoAAAANSUhEUgAAAFoAAAAqCAYAAAAzikzDAAAJOUlEQVR4nORbC1AV1xn+FjGJSKggJiZqfWFJNanxEaWokcRXnaZN2sRJ1dQUAiI1TWto6kzNgzRNO23a1MlTUdHqoMTEUcxzVAxoQHxjMlGJEQ2IL1CRRwgqnHxn1727e7nA7uXmcid+DNxz/nN22fPtOf/5H+cGo71IENHohLuh8FdgHD/74vuBoxzPFv4WsLwVS5UTaAcUeIM54iY0Ip5Xx7MWjWsDO0l6OqqwBm8r9XAIZ0TPFrfxnz3Nq2biWoVADce/jKUXka5U2r3MPtFJ4iX2/nNLzV0643CPG1ETEYJL/GzsFsJH8jNOXIDYUYI4+Ae1/E0l2el2OrdNdLzog87IZmmYexMJLZo5CtV/vBcD+0WiFzoY//gA2xdkc5/wJwSyqE4S2lInwa01IlmM5I0+Yqm7Wdw5CKWrE3H6oREYhQBC1m5uy/6Ggt8gnPtUvJiC5UpFy91aQpKIZWu+u3j6XdhGkkezeD0CC6LTHJxtErgZHQGBL9GAGKxUznlq9jyjHxNRJPkDs0hRcG5DCsp+OZRmXABifymKSfJt6CgoiMIN2MTSCE/NQfAszeTfH+hVbnQlZf9EPUm+EwGK5QU4jY7HcNVo8IDmRM8WqXw7hu4VqNuzAKJXOHojgJFdhBAEAqRllihi3MVWohOF1G8vmEVLZmH34FswEAGMK41oKL2AIQgUKFiMNGHhNsitgyS5i16NHYgdiWP9ZpeitgHILabvW+HsupxiHORHV3d5MEf31GTgyYkcqBc+MCcY0n4B3OvU91XwE5zCo5ZncZWkvawgydRWvzbJf+rim8sc0H+B3V9pBH34BDDxx/auXZ6Pi57k86cAf39AK989CHhoMWd/E2xhKEeemwrQ8cLlRqDPfOBMDeyjCc/JR9OrxozubCEZU4fgE+rlPvATfpuhkSwhyVi5w/61mw9Z7XwdfSKM8v3cxtfN4TBtWNrDOOqPr5IsIa8J6wJnkMG1ZPEzvWpWHTPM/TIT/WcqPf8e8M4+q+x2m35mTQOqztfhDk9tr+cCdQ1GnVYT1qe0TvaIHwJ5DDSEm7bWnMPAkbNwjiZM14sa0dJuhrHhde+KXfxHfpnN60hw2rtW2Xgu89RJti7Hur043FLbZ+XA5IWa7tfxc76S9x+nt+XBg7iLAd6tTwI33mDI9nKVPfAGvMV9eiHo6t97zK0zRtF79wP2cBAzl1llg24CNs4FOgXZuwdVzDettReUaLrfTPakwcBHT1jJVklOtaqITxmBnvA/67WOoCCCdrVqDenDsTgic+PQD98xGGnD1FeAhiuGLDIU2PQnZ/qw8FjbG7bU/ZLsalPYJy5aI5vOGGIHaCSHmoIKh04B9/Cai44jz25QMFR+BF2tWPb36J7fbbxA6k25pCtrDZmcXdLS6Nfd/n1OVuFE/WVE2emrkv0ydbpp/kuy5aa3eZ6V5MP0Mcf/Bzj/NXwBda/TiBYI06U0NznXDPfb12A8Ar96kzPGzWHOfAwY6TAJtrIQx5z031tKM48O8gUTgaP7AyHXGfVjldoLqaiFbyC01J4+o10a8bpOOA8HeJGhpzi+/bV77PWft1Y1x6z3oK374HA4BsOiNjW5gSLq3XH/tpKto+y8NpNPXYTvoGhxem07EAzwKa4G2w8v9djT2Vo57wiXWh3TieNb7r8oD3hlq1U2i1GBv06FV6BV4VW+spGrSnjI/8jV5o0H2SqE5mnrpLreLzcn21pSLjmzTZqymp7Y+577bqaTPHeNVSbNuKWz4BVoERwjMZFwiKgewDbayRFdm7f15cjz6QH2jYDvoKgpLxfR5iRjWP0l2DJo5IO9k0xTzDQLntkI/GGNdcZIY1+6v00mmTTj1v/enqfmCSsKcBwOMYCv5ZO/qCk4F86Rhs9PGvVe3WgSzteez0dQXR1dRxebW744g5N27yK9rawk65J7LZe2+FKNWKkLpYVRbdrtpdclzbjwdgQ21zsMi/bupnl8N4cZMmn1jKG+HveSlexb2Xf7U9qL8QFUh0q3Og6YW+i6OtrNmTvE/+OtebEsbo4PLqJr9Cpw3JTckWbce487M+M8QPCeNkNOQE+Su50zuXe4ITtTDYwlycVntMkgyS4qM9rlC5EzO7q9hq6AGlzQiA6GZYt6ey/C4RCPMIu4KsFK9oYizTMzI+NRNfzaLuQcUsOiYXb69gjVZqf5xUqSY/+lkaxDki0tDneyparxmmzBHwV5sqgR/aYibWdXWKeqHsMqauAwKkx3enTrm5uM7c7wQd58ab69tJXcrKVDEmXSt+VV2kwu8XD0Rao3SfYu03qW3mo+ye7v3QrMQ7qiGhqGKSew1tzjkWX4DF4gYQzwxozmcknwc/fBJ9hy0J61MYUxjSG3GnXp9kuSv2xlCkmyJzK+sdNEdvdQLyeIgiy9aBDdiFXmPpsOIpYPVgovkEJb+uVpRn0sneQVv4NPQPe9obJOix+0hQMnDOtH7hOS5OPn2r6OoVeV7IKjhqzI+RFHOZNdRFvN89niNf6dq1fv7I2P9z9jjew5wf5SzXy73YdnmFbvxK6ZGfYP7tzB/x1DN/utPVbLxw5kpufhkcDpai0m7RDPU22k6RV3oiOpQkoodVmadI9z6LlNQICAMy2Xg45DYOM0LqE/ViiuV2t1t+XpSAXPmkULNmDCxgPYjQBB4VHcgkCHwDwzyRLN4xrpykJ2LDSL7n8dg7Ycwj50MLiEL9RdDvDz2ALZWKJkuYtbOqkkjTQjUKig26SFGL5oW/OzeP5EZiGca0r/oow+SbynBs9EL1YYi0OzmFpKJsZMW4wcxkLq0AHI3IkrCFzI4Orkqz5JM7QeFEwWP+VSkPG4cLeLKhLH4sCr0xFDlzoUfkJwCsobmzr+HLYHlHEKTEKGUtxSh7ajrwliAJfDBpaap/QFan7UE0WJY9Q49BBmj30ZYLSAse/ywWkBSXIO08MPt3RcV4e9MPc00YVzmqlKpLTWjZnr8ogQnO0fiVqGUG2eCbKHfV/h+qOViEFg4VkaDy/Y6egsn5AshnIWS/Pv17hWIdTjDav4+TcnX4nz9utvveiyM52KJN4hoI/z+gwCjEViiRqqyFCcnMJT0f4M2Wwhdfd4PojMFsovdHbMVxt8jyMc01aOZwc3us0k13YyxBO+BQAA//9vluXsAAAABklEQVQDAF3FtP+1ymyLAAAAAElFTkSuQmCC"

@Composable private fun OptOutIcon() {
    val image = remember {
        val bytes = android.util.Base64.decode(OPT_OUT_ICON_PNG, android.util.Base64.DEFAULT)
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    } ?: return
    Image(image, contentDescription = null, modifier = Modifier.size(width = 30.dp, height = 14.dp).testTag("inth.cppa-icon"))
}

/**
 * Reports a contract-2 surface body, link or objection row ([control]) once at least half of it is
 * inside the window clipped by its parents, its scroll container included, for a frame, which is
 * when it counts as delivered (impl/sdk.md §4.6). Measured again on every layout, scroll and window
 * size change; a measurement a newer one or another view overtook within that frame counts for
 * nothing. The session sends each once per element and view.
 */
@Composable private fun deliveredWhenVisible(session: ConsentEnvelopeSession, surface: ConsentEnvelopeSurface, control: String? = null): Modifier {
    var share by remember { mutableStateOf(0f) }
    val view = session.screen.view
    LaunchedEffect(share >= 0.5f, view) {
        if (share < 0.5f) return@LaunchedEffect
        withFrameNanos {}
        if (share >= 0.5f && session.screen.view == view) session.visible(surface, control)
    }
    return Modifier.onGloballyPositioned { coordinates ->
        val area = coordinates.size.width.toFloat() * coordinates.size.height
        val visible = coordinates.boundsInWindow()
        share = if (area <= 0f) 0f else visible.width * visible.height / area
    }
}

private fun openPolicy(context: android.content.Context, url: String?) {
    val uri = url?.let(Uri::parse) ?: return
    if (uri.scheme in listOf("https", "http")) context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** A text action in the accent, with the CPPA icon after it when the right asks for it. */
@Composable private fun EnvelopeLinkButton(text: String, id: String, icon: String?, enabled: Boolean, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = enabled, modifier = Modifier.defaultMinSize(minHeight = 48.dp).testTag(id).semantics { contentDescription = text },
        contentPadding = PaddingValues(horizontal = 4.dp)) {
        Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium,
            color = LocalConsentTheme.current.linkInk.color().copy(alpha = if (enabled) 1f else 0.5f))
        if (icon == "ca-privacy-options") { Spacer(Modifier.width(6.dp)); OptOutIcon() }
    }
}

/** A switch row with its nested rows. A guardian's step shows locked with its note. An objection row counts as delivered by its own visibility. */
@Composable private fun EnvelopeRow(session: ConsentEnvelopeSession, row: ConsentEnvelopeScreen.Row, surface: ConsentEnvelopeSurface, depth: Int = 0) {
    val measured = if (row.control.kind == "objection-switch") deliveredWhenVisible(session, surface, row.control.id) else Modifier
    Column(measured) {
        ChoiceRow(row.label, row.description, row.value, "inth.prefs.control.${row.control.id}.switch", enabled = !row.disabled && !session.busy,
            inset = 16.dp + 16.dp * depth) { session.toggle(row, it) }
    }
    row.children.forEach { EnvelopeRow(session, it, surface, depth + 1) }
}

/**
 * A first-layer or persistent link: the settings link opens settings, the notice at collection
 * records its press and opens the privacy policy, a single right not yet exercised is exercised,
 * and any other right opens settings, where its status and lift are. The settings link carrying a
 * notice shows that notice's words under it. Each link counts as delivered by its own visibility.
 */
@Composable private fun EnvelopeLink(session: ConsentEnvelopeSession, control: ConsentEnvelopeScreen.Control, source: ConsentEnvelopeSource,
    surface: ConsentEnvelopeSurface, showsStatus: Boolean) {
    val screen = session.screen
    val context = LocalContext.current
    if (control.kind == "signal-status") { Body(screen.label(control), style = footnoteStyle()); return }
    val icon = control.rights.firstOrNull()?.let { screen.rights[it]?.icon } ?: control.icon
    val text = if (surface == ConsentEnvelopeSurface.PERSISTENT_LINKS) screen.persistentLinkLabel(control) else screen.label(control)
    Column(deliveredWhenVisible(session, surface, control.id)) {
        EnvelopeLinkButton(text, "inth.link.${control.id}", icon, !session.busy) {
            when (control.kind) {
                "settings-link" -> session.openSettings()
                "notice-at-collection-link" -> { session.press(control, source); openPolicy(context, screen.privacyPolicyUrl) }
                else -> {
                    val right = control.rights.singleOrNull()
                    if (right != null && right !in control.exercised) session.exercise(control, right, source) else session.openSettings()
                }
            }
        }
        screen.lines(control).forEach { Body(it, style = footnoteStyle()) }
        if (showsStatus && control.exercised.isNotEmpty()) Body(screen.string("status.exercised"), style = footnoteStyle())
    }
}

/**
 * One right: its locked title exercises it; once exercised the title shows the status, and a
 * separate action lifts it unless a signal holds it. A two-step lift the session holds shows its
 * confirmation, the description over Dismiss and Confirm for that request, under the right.
 */
@Composable private fun EnvelopeRight(session: ConsentEnvelopeSession, control: ConsentEnvelopeScreen.Control, right: String) {
    val screen = session.screen
    val exercised = right in control.exercised
    val held = control.disabled || screen.rights[right]?.held == true
    val confirming = session.confirming(control, right)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        EnvelopeLinkButton(screen.rights[right]?.title ?: right, "inth.prefs.right.$right", screen.rights[right]?.icon ?: control.icon,
            !session.busy && !exercised && !control.disabled) { session.exercise(control, right, ConsentEnvelopeSource.DIALOG) }
        if (exercised) Body(screen.string("status.exercised"), style = footnoteStyle())
        if (exercised && !held && confirming == null) {
            EnvelopeLinkButton(screen.string("control.opt-back-in"), "inth.prefs.right.$right.lift", null, !session.busy) { session.lift(control, right) }
        }
        if (exercised && !held && confirming != null) {
            Body(screen.string("confirm.opt-back-in"), style = footnoteStyle())
            EqualDecisions {
                ConsentButton(screen.string("control.cancel"), "inth.prefs.right.$right.lift.dismiss", !session.busy, ButtonVariant.QUIET, settings = true) { session.cancelOptBackIn(confirming) }
                ConsentButton(screen.string("confirm.opt-back-in.yes"), "inth.prefs.right.$right.lift.confirm", !session.busy, ButtonVariant.ACCENT, settings = true) { session.confirmOptBackIn(confirming) }
            }
        }
    }
}

/** A settings link: the signal status line, the notice at collection, or a right link. An alternative group is one entry opening the choice of its rights. */
@Composable private fun EnvelopeSettingsLink(session: ConsentEnvelopeSession, control: ConsentEnvelopeScreen.Control) {
    val screen = session.screen
    val context = LocalContext.current
    when {
        control.kind == "signal-status" -> Body(screen.label(control), style = footnoteStyle())
        control.kind == "notice-at-collection-link" -> Column(deliveredWhenVisible(session, ConsentEnvelopeSurface.SETTINGS, control.id)) {
            EnvelopeLinkButton(screen.label(control), "inth.prefs.link.${control.id}", null, !session.busy) {
                session.press(control, ConsentEnvelopeSource.DIALOG); openPolicy(context, screen.privacyPolicyUrl)
            }
        }
        screen.groups(control) -> {
            val expanded = session.openGroup == control.id
            EnvelopeLinkButton(screen.label(control), "inth.prefs.group.${control.id}", control.icon, true) { session.openGroup = if (expanded) null else control.id }
            if (expanded) control.rights.forEach { EnvelopeRight(session, control, it) }
        }
        else -> control.rights.forEach { EnvelopeRight(session, control, it) }
    }
}

@Composable private fun EnvelopeFailure(session: ConsentEnvelopeSession) {
    if (session.failed && session.failureMessage.isNotEmpty()) Text(session.failureMessage, style = MaterialTheme.typography.bodyMedium, color = ConsentThemeColor(0xB42318, 0xFF9C8F).color(),
        modifier = Modifier.testTag("inth.envelope.error").semantics { liveRegion = LiveRegionMode.Polite })
}

/** The room a first layer's title leaves at its end for the × beside it. */
private val CloseRoom = 32.dp

/**
 * The full-page first layer's × in its top end corner (mirrored in a right-to-left layout), which
 * only a policy that does not block the app gives it. It is the site's Close, named by the pack's
 * `control.close`, where the envelope offers one; otherwise it closes the page and records nothing,
 * named by the pack's `dialog.close`. See [ConsentPresenter.closeFirstLayer].
 */
@Composable private fun FirstLayerCloseButton(p: ConsentPresenter, close: ConsentEnvelopeScreen.Close, modifier: Modifier = Modifier) {
    val screen = p.envelope?.screen ?: return
    val label = when (close) {
        is ConsentEnvelopeScreen.Close.Site -> screen.label(close.control)
        ConsentEnvelopeScreen.Close.Page -> screen.string("dialog.close").ifEmpty { p.iabCopy.appClose }
    }
    CloseIcon(label, !p.pending, modifier) { p.closeFirstLayer() }
}

/** An icon-only × with a 48dp target, announced as [label]. */
@Composable private fun CloseIcon(label: String, enabled: Boolean, modifier: Modifier, tag: String = "inth.first-layer.close", onClick: () -> Unit) {
    IconButton(onClick = onClick, enabled = enabled, modifier = modifier.testTag(tag).semantics { contentDescription = label }) {
        Icon(ConsentIcons.Close, contentDescription = null, tint = LocalConsentTheme.current.colors.textMuted.color(), modifier = Modifier.size(16.dp))
    }
}

/**
 * A contract-2 first layer, choice or notice, centred as on iOS: the mark, the title and text from
 * the session's wording, under an IAB TCF policy the TCF disclosure, then the layer's switches and
 * links and the privacy policy link.
 */
@Composable private fun EnvelopeFirstLayer(p: ConsentPresenter, session: ConsentEnvelopeSession, policyUrl: String, titleTag: String = "inth.first-layer.title",
    partners: () -> Unit = {}) {
    val theme = LocalConsentTheme.current
    val screen = session.screen
    val gutter = theme.spacing.lg
    // A notice always has its ×; a choice has one when its policy does not block the app.
    val room = if (screen.surface == ConsentEnvelopeScreen.Surface.NOTICE || screen.close != null) CloseRoom else 0.dp
    val top = firstLayerTopPadding(iab = p.iab && screen.surface == ConsentEnvelopeScreen.Surface.CHOICE)
    Column(Modifier.widthIn(max = ContentWidth).fillMaxWidth().padding(start = gutter, end = gutter, top = top, bottom = theme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(theme.spacing.md + theme.spacing.xs),
        horizontalAlignment = Alignment.CenterHorizontally) {
        if (!theme.brand.hidden) IdentityHeader(p.copy.brandPlaceholder)
        val titleSlot = theme.slot(ConsentTheme.Slot.ConsentBannerTitle)
        val baseTitleStyle = headlineStyle(theme).copy(fontWeight = FontWeight.Bold)
        Box(Modifier.padding(horizontal = room)) {
            Heading(
                screen.string("firstLayer.title"),
                titleTag,
                titleSlot.fontSize?.let { baseTitleStyle.copy(fontSize = it) } ?: baseTitleStyle,
                color = titleSlot.color ?: theme.colors.text,
                textAlign = TextAlign.Center,
            )
        }
        Text(screen.string("firstLayer.body"), style = MaterialTheme.typography.bodyLarge,
            color = (theme.slot(ConsentTheme.Slot.ConsentBannerDescription).color ?: theme.colors.textMuted).color(),
            textAlign = TextAlign.Center,
            modifier = deliveredWhenVisible(session, ConsentEnvelopeSurface.FIRST_LAYER).testTag("inth.first-layer.body"))
        // TCF asks for its disclosure on the first layer, before any choice is saved.
        if (p.iab && screen.surface == ConsentEnvelopeScreen.Surface.CHOICE) IabFirstLayer(p, partners)
        screen.firstLayer?.let { layer ->
            layer.objections.forEach { EnvelopeRow(session, it, ConsentEnvelopeSurface.FIRST_LAYER) }
            Column(Modifier.testTag("inth.first-layer.links")) {
                layer.links.forEach { EnvelopeLink(session, it, ConsentEnvelopeSource.BANNER, ConsentEnvelopeSurface.FIRST_LAYER, showsStatus = true) }
            }
        }
        EnvelopePolicyLink(screen, screen.privacyPolicyUrl ?: policyUrl, footnoteStyle())
    }
}

/**
 * The order the first layer's actions are drawn in, as the web banner draws them: the settings
 * link (Customize) leads on its own, then the rest. [ConsentEnvelopeScreen.FirstLayer.actions]
 * keeps the envelope's order, which the shared screens fixture pins.
 */
internal fun drawOrder(actions: List<ConsentEnvelopeScreen.Control>): List<ConsentEnvelopeScreen.Control> =
    actions.filter { it.kind == "settings-link" } + actions.filter { it.kind != "settings-link" }

/** The first-layer action an envelope control is, for the policy's button look. */
private fun envelopeRole(control: ConsentEnvelopeScreen.Control): ActionRole? = when (control.kind) {
    "accept-all" -> ActionRole.ACCEPT
    "reject-all" -> ActionRole.REJECT
    "acknowledge" -> ActionRole.DISMISS
    "settings-link" -> ActionRole.CUSTOMIZE
    else -> null
}

/**
 * The decision an envelope control is when the draft takes it: Accept all and Reject all under an
 * IAB TCF policy ([ConsentPresenter.tcfDraft]), so the core saves the TC String with them. Null
 * for every other control, and for every control outside TCF, which the session takes.
 */
private fun draftDecision(p: ConsentPresenter, control: ConsentEnvelopeScreen.Control): ConsentPresenter.Action? =
    if (!p.tcfDraft) null else when (control.kind) {
        "accept-all" -> ConsentPresenter.Action.ACCEPT
        "reject-all" -> ConsentPresenter.Action.REJECT
        else -> null
    }

/**
 * Under an IAB TCF policy, what stands in for the decisions or beside them: Load current settings
 * when another surface changed the record; Reject all with Try again while the vendor list can't
 * back a new decision, as on the stock IAB screens; else the last failure with Try again beside
 * it. Returns whether the decisions may show.
 */
@Composable private fun TcfDraftStatus(p: ConsentPresenter, screen: ConsentEnvelopeScreen, first: Boolean): Boolean {
    if (!p.tcfDraft) return true
    if (p.stale) {
        ConsentButton(p.iabCopy.appLoadCurrentSettings, "inth.prefs.stale.reload", !p.pending, ButtonVariant.ACCENT, settings = !first) { p.loadDraft() }
        return false
    }
    val prefix = if (first) "inth.first-layer" else "inth.prefs"
    p.errorMessage?.let { FailureRow(it, "$prefix.error", !p.pending, p.iabCopy.appTryAgain, p::retry) }
    if (!p.listUnavailable) return true
    Body(p.iabCopy.appListOutdated, Modifier.testTag(if (first) "inth.first-layer.list-stale" else "inth.iab.list-stale"))
    EqualDecisions {
        ConsentButton(screen.string("control.reject-all").ifEmpty { p.iabCopy.commonRejectAll }, "$prefix.reject-all", !p.pending,
            role = ActionRole.REJECT, progress = p.showProgress && p.pendingAction == ConsentPresenter.Action.REJECT, progressLabel = p.copy.saving) {
            p.commit(ConsentPresenter.Action.REJECT)
        }
        ConsentButton(p.iabCopy.appTryAgain, "$prefix.retry", !p.pending, ButtonVariant.QUIET, settings = !first) { p.refresh() }
    }
    return false
}

/** Reject beside accept at equal weight, then the settings link (Customize) on its own row below, as the outlined quiet button. */
@Composable private fun EnvelopeFirstLayerActions(p: ConsentPresenter, session: ConsentEnvelopeSession) {
    val screen = session.screen
    val actions = screen.firstLayer?.actions.orEmpty()
    val enabled = !session.busy && !p.pending
    EnvelopeFailure(session)
    if (!TcfDraftStatus(p, screen, first = true)) return
    // Reject and Accept keep equal weight; Customize is the quiet button below them, as on the web on a phone.
    EqualDecisions {
        actions.filter { it.kind != "settings-link" }.forEach { action ->
            val decision = draftDecision(p, action)
            ConsentButton(screen.label(action), "inth.first-layer.${action.kind}", enabled, role = envelopeRole(action),
                progress = decision != null && p.showProgress && p.pendingAction == decision, progressLabel = p.copy.saving) {
                if (decision != null) p.commit(decision) else session.press(action, ConsentEnvelopeSource.BANNER)
            }
        }
    }
    actions.filter { it.kind == "settings-link" }.forEach { action ->
        ConsentButton(screen.label(action), "inth.first-layer.customize", enabled, ButtonVariant.QUIET, role = ActionRole.CUSTOMIZE) { session.openSettings() }
    }
}

/**
 * Reject and accept in the settings footer row, over Save, drawn as on the first layer. Under an
 * IAB TCF policy all three are the draft's, worded by the envelope where it words them.
 */
@Composable private fun EnvelopeSettingsActions(p: ConsentPresenter, session: ConsentEnvelopeSession) {
    val screen = session.screen
    val enabled = !session.busy && !p.pending
    val saveAtTop = saveInBar(p)
    EnvelopeFailure(session)
    if (!p.tcfDraft) {
        if (screen.decisions.isNotEmpty()) {
            EqualDecisions {
                screen.decisions.forEach { control ->
                    ConsentButton(screen.label(control), "inth.prefs.${control.kind}", enabled, role = envelopeRole(control)) { session.press(control, ConsentEnvelopeSource.DIALOG) }
                }
            }
        }
        if (!saveAtTop) {
            ConsentButton(screen.string("control.save"), "inth.prefs.save", enabled, ButtonVariant.ACCENT, settings = true) { session.save() }
        }
        return
    }
    if (!TcfDraftStatus(p, screen, first = false)) return
    fun busy(action: ConsentPresenter.Action) = p.showProgress && p.pendingAction == action
    @Composable fun decision(kind: String, fallback: String, action: ConsentPresenter.Action, role: ActionRole) {
        val label = screen.decisions.firstOrNull { it.kind == kind }?.let(screen::label)?.takeIf { it.isNotEmpty() }
            ?: screen.string("control.$kind").ifEmpty { fallback }
        ConsentButton(label, "inth.prefs.$kind", enabled, role = role, progress = busy(action), progressLabel = p.copy.saving) { p.commit(action) }
    }
    // TCF asks for both blanket choices beside the detailed one, so both show even where the envelope's settings omit one.
    EqualDecisions {
        decision("reject-all", p.iabCopy.commonRejectAll, ConsentPresenter.Action.REJECT, ActionRole.REJECT)
        decision("accept-all", p.iabCopy.commonAcceptAll, ConsentPresenter.Action.ACCEPT, ActionRole.ACCEPT)
    }
    if (!saveAtTop) {
        ConsentButton(screen.string("control.save").ifEmpty { p.iabCopy.commonSaveSettings }, "inth.prefs.save", enabled, ButtonVariant.ACCENT,
            progress = busy(ConsentPresenter.Action.SAVE), progressLabel = p.copy.saving, settings = true) { p.commit(ConsentPresenter.Action.SAVE) }
    }
}

/** The first layer's title at the top of settings unfolded from it, so the page reads as one surface. */
@Composable private fun KeptTitle(title: String) {
    val theme = LocalConsentTheme.current
    Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 4.dp)) {
        Heading(title, "inth.prefs.title", headlineStyle(theme).copy(fontWeight = FontWeight.Bold),
            color = theme.slot(ConsentTheme.Slot.ConsentBannerTitle).color ?: theme.colors.text)
    }
}

/**
 * Contract-2 settings in the same grouped cards: the introduction, the always-on strictly necessary
 * row when the envelope sends no switch for it, the purpose switches with their nested operation,
 * separate and joint-consent rows, the objection switches, then the right links, the notice at
 * collection and the signal status, and the policy link.
 */
@Composable private fun EnvelopePreferences(p: ConsentPresenter, session: ConsentEnvelopeSession, policyUrl: String, keptTitle: String?) {
    val screen = session.screen
    val rows = screen.settingsRows
    val links = screen.settingsLinks
    val showAlwaysOn = rows.none { it.control.kind == "purpose-switch" && (it.control.id == "purpose:necessary" || it.control.group == "purpose:necessary") }
    val lang = screen.wording.language.ifEmpty { p.copyLanguage }
    val necessaryTitle = if (showAlwaysOn) screen.string("necessary.title").ifEmpty { ConsentCopy.forLanguage(lang).necessaryTitle } else ""
    val necessaryDescription = if (showAlwaysOn) screen.string("necessary.description").ifEmpty { ConsentCopy.forLanguage(lang).necessaryDescription } else ""
    val alwaysOnStatus = if (showAlwaysOn) screen.string("status.always-on").ifEmpty { IabCopy.forLanguage(lang).appAlwaysOn } else ""
    val rowCount = rows.size + if (showAlwaysOn) 1 else 0
    val bottomPadding = 8.dp + if (brandingProvider(LocalBranding.current) != null) ConsentTagRoom else 0.dp
    LazyColumn(Modifier.fillMaxSize().then(deliveredWhenVisible(session, ConsentEnvelopeSurface.SETTINGS)).testTag("inth.prefs"),
        contentPadding = PaddingValues(start = 8.dp, top = 8.dp, end = 8.dp, bottom = bottomPadding)) {
        keptTitle?.let { item { KeptTitle(it) } }
        item { Body(screen.string("dialog.intro"), Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) }
        group(rowCount, key = { index -> if (showAlwaysOn && index == 0) "necessary-always-on" else rows[index - if (showAlwaysOn) 1 else 0].control.id }) { index ->
            if (showAlwaysOn && index == 0) {
                StatusRow(
                    title = necessaryTitle,
                    description = necessaryDescription,
                    status = alwaysOnStatus,
                    statusTag = "inth.prefs.category.necessary.locked",
                )
            } else {
                EnvelopeRow(session, rows[index - if (showAlwaysOn) 1 else 0], ConsentEnvelopeSurface.SETTINGS)
            }
        }
        if (links.isNotEmpty()) item { Spacer(Modifier.height(16.dp)) }
        group(links.size, key = { "link:" + links[it].id }) { index ->
            Column(Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) { EnvelopeSettingsLink(session, links[index]) }
        }
        item { EnvelopePolicyLink(screen, screen.privacyPolicyUrl ?: policyUrl) }
    }
}
