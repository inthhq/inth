package com.inth.nitroui

import android.content.Context
import android.content.pm.PackageManager
import com.inth.android.InthAndroid
import com.inth.android.InthManifestValue
import com.inth.core.Inth
import com.inth.core.NativeConfig
import com.inth.core.model.KernelOverrides
import com.inth.core.transport.InthProtocol
import java.util.Locale

/**
 * Starts the consent core, once, ahead of the NitroUI JavaScript runtime.
 *
 * Hydration reads the stored envelope synchronously before any worker runs, so
 * calling [ensure] from [InthNitroActivityInitializer] means the first JS frame
 * resolves `getBootstrap()` and `getSnapshot()` against real stored consent.
 *
 * An app that installs the core itself sets `com.inth.nitroui.AUTO_BOOTSTRAP` to
 * `false` in `AndroidManifest.xml` and calls [InthAndroid.install] directly.
 */
object InthNitroBootstrap {
	/** Manifest switch for apps that own their own bootstrap. */
	const val META_AUTO_BOOTSTRAP = "com.inth.nitroui.AUTO_BOOTSTRAP"

	private val lock = Any()

	@Volatile
	private var refused = false

	/**
	 * Install the core if it is not already running.
	 *
	 * Refusals (missing `com.inth.BACKEND_URL`, retired key, or `AUTO_BOOTSTRAP=false`)
	 * are latched once per process so repeated JS reads do not re-query `PackageManager`
	 * or spam logs on the main Looper. A core installed manually later via
	 * [InthAndroid.install] is still found immediately via `Inth.current != null`.
	 *
	 * @return `true` when a core is installed after the call.
	 */
	fun ensure(context: Context): Boolean {
		if (Inth.current != null) {
			return true
		}
		if (refused) {
			return false
		}
		synchronized(lock) {
			if (Inth.current != null) {
				return true
			}
			if (refused) {
				return false
			}
			if (!autoBootstrapEnabled(context)) {
				refused = true
				return false
			}
			val config = InthAndroid.configFrom(context)?.withDeviceLanguage()?.forNitroUI()
			if (config == null) {
				refused = true
				return false
			}
			InthAndroid.install(context, config)
		}
		return Inth.current != null
	}

	/** Whether the Activity initializer should bootstrap, honouring the host's opt-out. */
	fun autoBootstrapEnabled(context: Context): Boolean = readFlag(context) != false

	private fun readFlag(context: Context): Boolean? = try {
		InthManifestValue.boolean(
			InthManifestValue.raw(
				context.packageManager
					.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
					.metaData,
				META_AUTO_BOOTSTRAP,
			)
		)
	} catch (error: PackageManager.NameNotFoundException) {
		null
	}

	internal fun NativeConfig.withDeviceLanguage(deviceLanguage: String = Locale.getDefault().language): NativeConfig {
		val language = overrides.language?.takeIf { it.isNotBlank() }
			?: deviceLanguage.takeIf { it.isNotBlank() } ?: InthPayload.DEFAULT_LANGUAGE
		return copy(
			overrides = KernelOverrides(
				country = overrides.country,
				region = overrides.region,
				language = language,
				gpc = overrides.gpc,
			),
			iab = iab?.let { declared -> iabConsentLanguage(language)?.let { declared.copy(consentLanguage = it) } ?: declared },
		)
	}

	/** Report NitroUI as the host platform in `x-inth-platform`. */
	internal fun NativeConfig.forNitroUI(): NativeConfig = copy(
		platform = InthProtocol.PLATFORM_NITRO_UI,
		onIdentityTokenExpired = onIdentityTokenExpired ?: { InthIdentityTokenRefreshBridge.shared.requestToken() },
	)

	internal fun iabConsentLanguage(tag: String): String? =
		tag.split('-', '_').first().takeIf { it.length == 2 && it.all { c -> c in 'a'..'z' || c in 'A'..'Z' } }?.uppercase()
}
