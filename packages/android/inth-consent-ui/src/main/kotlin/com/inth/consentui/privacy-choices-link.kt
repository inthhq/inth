@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
package com.inth.consentui

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.unit.dp
import com.inth.consentui.headless.OptOutLinkVariant
import com.inth.consentui.headless.PrivacyChoicesLinkAction
import com.inth.core.ConsentCore
import com.inth.core.Inth

/**
 * The persistent "Do Not Sell or Share" / "Your Privacy Choices" link, for the app's settings or
 * account screen, drawn as a row of that screen's list: the title with its icon (mirrored in a
 * right-to-left layout), across the full width with a 56dp row height. Port of the
 * web `PrivacyChoicesLink`. Put it in the app's settings list, not in a bar over the app. The icon
 * is California's CPPA opt-out icon, after the title, where it is required, and the choicemark
 * (https://choicemark.org), before the title in the link's text color, everywhere else.
 *
 * Under a policies session (contract 2), as on the web, the session decides the title and icon:
 * the right that carries the California privacy options icon names it and shows the CPPA icon,
 * otherwise the pack's `link.privacy-choices` titles it and the choicemark leads it. [variant] is
 * ignored, and a tap opens privacy settings, where the rights are. It shows nothing when settings
 * would hold no right, switch or decision.
 *
 * Without a session, under an `opt-out` rule (a US state opt-out region) it shows the [variant] title. One tap
 * records a durable opt-out of sale and sharing on this device, queues it for the backend, and
 * shows a confirmation with its receipt. A person already opted out sees the receipt again. The
 * Privacy Choices titles carry the CPPA opt-out icon; the statutory "Do Not Sell or Share My
 * Personal Information" title carries the choicemark. Under an `opt-in` rule it reads "Your
 * Privacy Choices", with the choicemark, and opens privacy settings. It shows nothing before a
 * policy resolves, or under IAB or a `none` rule.
 *
 * The confirmation is drawn by the stock UI on the same prompt, so keep [InthConsent] on screen.
 *
 * ```kotlin
 * LazyColumn {
 *     item { AccountRows() }
 *     item { PrivacyChoicesLink(variant = OptOutLinkVariant.PRIVACY_CHOICES) }
 * }
 * ```
 *
 * @param variant The opt-out title, as `presentation.optOutLink` on the web.
 * @param core The core to follow. Defaults to the one the app installed.
 */
@Composable
fun PrivacyChoicesLink(
    modifier: Modifier = Modifier,
    variant: OptOutLinkVariant = OptOutLinkVariant.DO_NOT_SELL,
    core: ConsentCore = requireNotNull(Inth.current) { "Install Inth before showing the Privacy Choices link" },
) = PrivacyChoicesLink(ConsentPrompt.of(core).presenter, modifier, variant)

/**
 * The Privacy Choices link for an app that holds its own [presenter]. Draw [InthConsent] with the
 * same presenter so the confirmation shows.
 */
@Composable
fun PrivacyChoicesLink(
    presenter: ConsentPresenter,
    modifier: Modifier = Modifier,
    variant: OptOutLinkVariant = OptOutLinkVariant.DO_NOT_SELL,
) {
    // A contract-2 session decides the title and icon, as on the web, where `variant` is ignored.
    val session = presenter.envelope
    val link = (if (session != null) session.screen.privacyChoices?.let { PrivacyChoicesLinkLook(it.label, it.icon) }
        else presenter.privacyChoicesLink(variant)?.let { PrivacyChoicesLinkLook(it.label, it.showsOptOutIcon, it.action == PrivacyChoicesLinkAction.OPT_OUT) })
        ?: return
    val busy = if (session != null) session.busy else link.optsOut && (presenter.changingOptOut || presenter.pending)
    // A settings row: the whole row is the target. The choicemark leads the title; California's
    // opt-out icon follows it.
    Row(
        modifier = modifier.fillMaxWidth().defaultMinSize(minHeight = 56.dp)
            .clickable(enabled = !busy, role = Role.Button) { presenter.openPrivacyChoices(variant) }
            .semantics(mergeDescendants = true) { testTagsAsResourceId = true }
            .testTag("inth.privacy-choices-link")
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .alpha(if (busy) 0.5f else 1f),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Icons are decorative beside the visible title, so TalkBack reads the title alone.
        // The choicemark, in the title's color, where no right asks for California's icon.
        if (!link.icon) Image(Choicemark, contentDescription = null, colorFilter = ColorFilter.tint(MaterialTheme.colorScheme.onSurface),
            modifier = Modifier.size(18.dp).testTag("inth.privacy-choices-link.choicemark"))
        // Weighted without filling, so a long title wraps in the room the icon leaves rather than taking it.
        Text(link.label, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f, fill = false).testTag("inth.privacy-choices-link.label"))
        if (link.icon) Image(CppaOptOutIcon, contentDescription = null,
            modifier = Modifier.size(width = 30.dp, height = 14.dp).testTag("inth.privacy-choices-link.icon"))
    }
}

/** What the link shows, whether it carries the CPPA icon, and whether a tap records an opt-out. */
private class PrivacyChoicesLinkLook(val label: String, val icon: Boolean, val optsOut: Boolean = false)

/**
 * The choicemark (https://choicemark.org), the neutral Privacy Choices icon, from the same path as
 * the web SDKs (`packages/sdk/ui/src/utils/privacy-choices-icon.ts`). Drawn black; the link tints it
 * with its text color.
 */
internal val Choicemark: ImageVector by lazy {
    ImageVector.Builder("choicemark", 24.dp, 24.dp, 24f, 24f)
        .addPath(addPathNodes("M8.66 4.56L3 8.8V15.2L8.66 19.44L11.3 15.92L7.4 13V11L11.3 8.08ZM15.34 4.56L21 8.8V15.2L15.34 19.44L12.7 15.92L16.6 13V11L12.7 8.08Z"),
            fill = SolidColor(Color.Black))
        .build()
}

/**
 * The California Privacy Protection Agency's opt-out icon, in its own colours, from the same
 * path data as the web SDKs (`packages/sdk/ui/src/utils/opt-out-icon.ts`).
 */
internal val CppaOptOutIcon: ImageVector by lazy {
    val white = SolidColor(Color(0xFFFFFFFF))
    val blue = SolidColor(Color(0xFF0066FF))
    ImageVector.Builder("cppa-opt-out", 30.dp, 14.dp, 30f, 14f)
        .addPath(addPathNodes("M7.4,12.8h6.8l3.1-11.6H7.4C4.2,1.2,1.6,3.8,1.6,7S4.2,12.8,7.4,12.8z"),
            fill = white, pathFillType = PathFillType.EvenOdd)
        .addPath(addPathNodes("M22.6,0H7.4c-3.9,0-7,3.1-7,7s3.1,7,7,7h15.2c3.9,0,7-3.1,7-7S26.4,0,22.6,0z M1.6,7c0-3.2,2.6-5.8,5.8-5.8 h9.9l-3.1,11.6H7.4C4.2,12.8,1.6,10.2,1.6,7z"),
            fill = blue, pathFillType = PathFillType.EvenOdd)
        .addPath(addPathNodes("M24.6,4c0.2,0.2,0.2,0.6,0,0.8l0,0L22.5,7l2.2,2.2c0.2,0.2,0.2,0.6,0,0.8c-0.2,0.2-0.6,0.2-0.8,0 l0,0l-2.2-2.2L19.5,10c-0.2,0.2-0.6,0.2-0.8,0c-0.2-0.2-0.2-0.6,0-0.8l0,0L20.8,7l-2.2-2.2c-0.2-0.2-0.2-0.6,0-0.8 c0.2-0.2,0.6-0.2,0.8,0l0,0l2.2,2.2L23.8,4C24,3.8,24.4,3.8,24.6,4z"),
            fill = white)
        .addPath(addPathNodes("M12.7,4.1c0.2,0.2,0.3,0.6,0.1,0.8l0,0L8.6,9.8C8.5,9.9,8.4,10,8.3,10c-0.2,0.1-0.5,0.1-0.7-0.1l0,0 L5.4,7.7c-0.2-0.2-0.2-0.6,0-0.8c0.2-0.2,0.6-0.2,0.8,0l0,0L8,8.6l3.8-4.5C12,3.9,12.4,3.9,12.7,4.1z"),
            fill = blue)
        .build()
}
