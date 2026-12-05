package com.inth.consentui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** The Inth mark, from the web branding tag in `packages/sdk/browser/src/ui/branding.ts`. The mobile screens draw no other provider's mark. */
internal object ProviderMarks {
    val inth: ImageVector = ImageVector.Builder("Inth", 15.dp, 15.dp, 88f, 90f)
        .addPath(PathParser().parsePathString("M40.9164 0V8.26444H27.6933V26.7966H40.9164V35.0608H6.15594V26.7966H19.3788V8.26444H6.15594V0H40.9164Z").toNodes(), fill = SolidColor(Color.Black), pathFillType = PathFillType.EvenOdd)
        .addPath(PathParser().parsePathString("M72.1149 20.1264V0H80.0343V35.0608H74.2747L54.9798 14.8193V35.0608H47.0604V0H52.964L72.1149 20.1264Z").toNodes(), fill = SolidColor(Color.Black), pathFillType = PathFillType.EvenOdd)
        .addPath(PathParser().parsePathString("M71.36 41.6H88V89.6H0V41.6H61.12V31.04L71.36 41.6ZM6.15594 48.0891V56.4034H19.1784V83.2H27.4428V56.4034H40.5656V48.0891H6.15594ZM47.0603 48.1391V83.2H55.3247V70.2441H71.7531V83.2H80.0675V48.1391H71.7531V61.9797H55.3247V48.1391H47.0603Z").toNodes(), fill = SolidColor(Color.Black), pathFillType = PathFillType.EvenOdd)
        .build()
}

/**
 * The backend's `branding` in scope (`/init`, carried on the snapshot and the contract-2 screen):
 * `inth`, `c15t`, `consent` or `none`; null when no backend has named one. Set by [InthConsent].
 */
internal val LocalBranding = staticCompositionLocalOf<String?> { null }

/**
 * The provider the tag credits for a backend `branding`: Inth for every value, and for none, or null
 * for `none`, which hides the tag. Mobile draws only the Inth mark.
 */
internal fun brandingProvider(branding: String?): ConsentTheme.Branding? = if (branding == "none") null else ConsentTheme.Branding.Inth

/** How far the tag's pill floats above the top edge of the pinned footer. */
private val TagLift = 8.dp
/** The pill's own height and the tap target around it, as the web `.tag` and its 44px hit area. */
private val TagHeight = 26.dp
private val TagTarget = 48.dp

/** The room a page leaves under its last line for the tag, so the text can scroll clear of it. */
internal val ConsentTagRoom = TagHeight + TagLift * 2

/**
 * The Consent-by tag on the full page and in Privacy Settings: a pill of its own, as the web's
 * `.tag`, floating [TagLift] above the top edge of the pinned footer at the end side (which mirrors
 * in a right-to-left layout). It is never part of the footer or a line of the page. It reads
 * [securedBy] in the screen's language, then the Inth mark, and opens inth.com. Only the backend decides it: `branding: none` hides it. Place it at the bottom of the area
 * above the footer; the tap target reaches past the pill, as the web's does.
 */
@Composable internal fun ConsentTag(securedBy: String, id: String, modifier: Modifier = Modifier) {
    val provider = brandingProvider(LocalBranding.current) ?: return
    val theme = LocalConsentTheme.current
    val context = LocalContext.current
    val shape = RoundedCornerShape(8.dp)
    // The target is centred on the pill, so it reaches (target - pill) / 2 under it; the pill itself sits TagLift above the footer.
    Box(modifier.offset(y = (TagTarget - TagHeight) / 2 - TagLift).heightIn(min = TagTarget)
        .clickable(role = Role.Button) {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://inth.com?ref=${Uri.encode(context.packageName)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        .semantics(mergeDescendants = true) { contentDescription = "$securedBy ${provider.name}" }
        .testTag(id), contentAlignment = Alignment.Center) {
        Row(Modifier.heightIn(min = TagHeight).shadow(1.dp, shape).background(theme.colors.surface.color(), shape)
            .border(1.dp, theme.colors.text.color().copy(alpha = 0.16f), shape).padding(horizontal = 10.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            val muted = theme.colors.textMuted.color()
            Text(securedBy, style = MaterialTheme.typography.labelSmall, color = muted, modifier = Modifier.clearAndSetSemantics {})
            InthMark(id, theme.colors.text.color())
        }
    }
}

/** The square Inth mark, 15dp tall as the web tag's, tagged `[id].logo`. Decorative: the tag names Inth. */
@Composable private fun InthMark(id: String, tint: androidx.compose.ui.graphics.Color) {
    Icon(ProviderMarks.inth, null, tint = tint, modifier = Modifier.size(width = 15.dp * 88f / 90f, height = 15.dp).testTag("$id.logo"))
}
