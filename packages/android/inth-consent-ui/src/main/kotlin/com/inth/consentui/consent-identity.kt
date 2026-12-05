package com.inth.consentui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The stock header uses the selected provider's bundled mark until the host supplies its own. */
internal data class HeaderIdentity(
    val name: String,
    val markResId: Int? = null,
    val provider: ConsentTheme.Branding? = null,
    /** The app's launcher icon, where the header stands for the app. */
    val icon: Drawable? = null,
) {
    companion object {
        /**
         * [placeholder] stands in for a brand with no name, in the screen's language.
         *
         * @param appIdentity The system page and the sheet present as part of the app, so the
         *   app's label stands in for a missing brand name and its launcher icon for a missing mark, each on
         *   its own. A named brand with no mark gets the app icon, not the provider's mark beside its name.
         */
        fun resolve(context: Context, brand: ConsentTheme.Brand, provider: ConsentTheme.Branding?, placeholder: String, appIdentity: Boolean = false): HeaderIdentity {
            val name = brand.name ?: (if (appIdentity) appName(context) else null) ?: placeholder
            fun drawable(id: Int?): Int? = id?.takeIf {
                runCatching { context.resources.getResourceTypeName(it) in listOf("drawable", "mipmap") }.getOrDefault(false)
            }
            if (brand.markResId != null) return HeaderIdentity(name, markResId = drawable(brand.markResId))
            if (appIdentity) appIcon(context)?.let { return HeaderIdentity(name, icon = it) }
            return when (provider) {
                // The backend hides the tag (`none`): no provider mark stands in for the app's.
                null -> HeaderIdentity(name)
                // Mobile draws only the Inth mark, whatever the backend names.
                ConsentTheme.Branding.C15t, ConsentTheme.Branding.Inth -> HeaderIdentity(name, provider = ConsentTheme.Branding.Inth)
                is ConsentTheme.Branding.Custom -> HeaderIdentity(name, markResId = drawable(provider.markResId))
            }
        }

        /** The label the app declares. An app with none is not named after its package. */
        fun appName(context: Context): String? {
            val info = context.applicationInfo
            if (info.labelRes == 0 && info.nonLocalizedLabel == null) return null
            return runCatching { info.loadLabel(context.packageManager).toString().trim() }.getOrNull()?.takeIf { it.isNotEmpty() }
        }

        /** The launcher icon the app declares; the system's stand-in for an app with none is not used. */
        fun appIcon(context: Context): Drawable? {
            val info = context.applicationInfo
            if (info.icon == 0) return null
            return runCatching { context.packageManager.getApplicationIcon(info) }.getOrNull()
        }

        fun initial(name: String): String = name.trim().firstOrNull()?.uppercase() ?: ""
    }
}

/**
 * The mark alone, centred over the title, as on iOS; it is read as the brand's name. The page
 * stands for the app, so the app's label and launcher icon stand in for a missing brand name and
 * mark.
 */
@Composable internal fun IdentityHeader(placeholder: String) {
    val theme = LocalConsentTheme.current
    val context = LocalContext.current
    // With no app mark, the header shows the Inth mark; under `branding: none` it shows no logo.
    val provider = brandingProvider(LocalBranding.current)
    val identity = remember(theme.brand, provider, placeholder) { HeaderIdentity.resolve(context, theme.brand, provider, placeholder, appIdentity = true) }
    if (provider == null && identity.markResId == null && identity.icon == null) return
    Box(Modifier.semantics { contentDescription = identity.name }.testTag("inth.first-layer.brand")) { IdentityTile(identity, 76f / 56f) }
}

/**
 * The card's header: the mark, small, beside the brand's name, which is read once. Under
 * `branding: none` with no app mark or icon, the name stands alone.
 */
@Composable internal fun CardIdentityHeader(placeholder: String) {
    val theme = LocalConsentTheme.current
    val context = LocalContext.current
    val provider = brandingProvider(LocalBranding.current)
    val identity = remember(theme.brand, provider, placeholder) { HeaderIdentity.resolve(context, theme.brand, provider, placeholder, appIdentity = true) }
    val logo = provider != null || identity.markResId != null || identity.icon != null
    Row(Modifier.semantics(mergeDescendants = true) { contentDescription = identity.name }.testTag("inth.first-layer.brand"),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        if (logo) IdentityTile(identity, 36f / 56f)
        Text(identity.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold,
            color = theme.colors.textMuted.color(), modifier = Modifier.clearAndSetSemantics {})
    }
}

@Composable private fun IdentityTile(identity: HeaderIdentity, scale: Float) {
    val theme = LocalConsentTheme.current
    val shape = RoundedCornerShape(22)
    val tile = Modifier.size(56.dp * scale).clip(shape)
    when {
        identity.markResId != null -> Image(painterResource(identity.markResId), contentDescription = null, contentScale = ContentScale.Crop,
            modifier = tile.border(1.dp, Color.Black.copy(alpha = 0.08f), shape).testTag("inth.first-layer.brand-logo.custom"))
        identity.icon != null -> {
            // Launcher icons are adaptive or bitmap drawables; either draws into a square at the largest launcher density.
            val bitmap = remember(identity.icon) {
                val drawable = identity.icon.constantState?.newDrawable()?.mutate() ?: identity.icon
                Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888).also { drawable.setBounds(0, 0, 192, 192); drawable.draw(Canvas(it)) }.asImageBitmap()
            }
            Image(bitmap, contentDescription = null, contentScale = ContentScale.Crop, modifier = tile.testTag("inth.first-layer.brand-logo.app"))
        }
        // A bundled provider mark has no tile, so it starts at the text edge like the headline.
        identity.provider != null -> Icon(ProviderMarks.inth, contentDescription = null, tint = theme.colors.text.color(),
            modifier = Modifier.size(40.dp * scale).testTag("inth.first-layer.brand-logo.inth"))
        else -> Box(tile.background(theme.colors.primary.color().copy(alpha = 0.12f)).testTag("inth.first-layer.brand-logo.initial"), contentAlignment = Alignment.Center) {
            Text(HeaderIdentity.initial(identity.name), fontFamily = theme.typography.headlineFont.family, fontWeight = FontWeight.SemiBold,
                fontSize = 28.sp * scale, color = theme.colors.primary.color(), modifier = Modifier.clearAndSetSemantics {})
        }
    }
}
