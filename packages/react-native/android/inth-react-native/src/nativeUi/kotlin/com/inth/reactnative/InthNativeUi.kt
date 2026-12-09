package com.inth.reactnative

import android.app.Activity
import android.app.Application
import com.inth.consentui.ConsentEnvelopeScreen
import com.inth.consentui.ConsentHost
import com.inth.consentui.ConsentHostOutcome
import com.inth.consentui.ConsentHostPresentation
import com.inth.consentui.ConsentTheme
import com.inth.core.ConsentCore

/**
 * The stock consent screens, in a build that links them. `library.gradle` compiles this
 * file unless the `inth.nativeUI` Gradle property is `false`, and the
 * `src/withoutNativeUi` twin otherwise.
 */
internal object InthNativeUi {
	/** Whether this build links the stock consent screens. */
	const val AVAILABLE = true

	/** The provider's presentation over the app's own [ConsentTheme.current]. */
	private val presentationOverride = InthPresentationOverride<ConsentTheme.Presentation>()

	/**
	 * Draw the first layer and the notice as the provider's `presentation` (`fullPage` or
	 * `card`). It goes on [ConsentTheme.current], so a manifest `PRESENTATION` the Expo theme
	 * wrote still wins, as on iOS. `null` takes back a value set earlier and restores the one the
	 * app's theme had, such as a card it set at launch.
	 */
	fun usePresentation(value: String?) {
		val next = ConsentTheme.Presentation.entries.firstOrNull { it.name.equals(value, ignoreCase = true) }
		val theme = ConsentTheme.current ?: ConsentTheme.default
		val presentation = presentationOverride.apply(next, theme.presentation) ?: return
		ConsentTheme.current = theme.copy(presentation = presentation)
	}

	/**
	 * Apply the provider's runtime `theme` overlay JSON on top of manifest `<meta-data>` so
	 * Fast Refresh updates the native Compose screens immediately without rebuilding. `null`
	 * clears the runtime overlay and restores the build-time theme.
	 */
	fun useTheme(themeJson: String?) {
		ConsentTheme.setRuntimeOverlay(themeJson)
	}

	fun present(
		activity: Activity,
		core: ConsentCore,
		preferences: Boolean,
		privacyPolicyUrl: String,
		owner: Any,
		outcome: (String) -> Unit,
	): String {
		val session = ConsentHost.present(activity, core, preferences, privacyPolicyUrl, owner = owner) {
			outcome(InthHostPayload.consentHostOutcome(it))
		}
		return InthHostPayload.consentHostSession(session)
	}

	/**
	 * Hand the native prompt the provider's settings. The prompt decides when one is owed;
	 * [emit] carries what it shows to JavaScript.
	 *
	 * @throws IllegalArgumentException When auto-present is on and the URL is not HTTPS.
	 */
	fun configure(
		application: Application,
		activity: Activity?,
		core: ConsentCore,
		autoPresent: Boolean,
		privacyPolicyUrl: String?,
		owner: Any,
		emit: (event: String, payload: String) -> Unit,
	) = ConsentHost.configure(application, activity, core, autoPresent, privacyPolicyUrl, owner, object : ConsentHost.Listener {
		override fun presented(sessionId: String, presentation: ConsentHostPresentation, automatic: Boolean) =
			emit(InthPayload.EVENT_PRESENTER_PRESENTED, InthHostPayload.consentHostPresented(sessionId, presentation, automatic))

		override fun unavailable(code: String, message: String) =
			emit(InthPayload.EVENT_PRESENTER_UNAVAILABLE, InthPayload.presenterUnavailable(code, message))

		override fun outcome(outcome: ConsentHostOutcome) =
			emit(InthPayload.EVENT_PRESENTER_OUTCOME, InthHostPayload.consentHostOutcome(outcome))
	})

	/** Move to [core]'s prompt after an uninstall and a new install. */
	fun follow(core: ConsentCore) = ConsentHost.follow(core)

	fun close(sessionId: String) = ConsentHost.close(sessionId)

	fun detach(owner: Any) {
		ConsentHost.closeEnvelope()
		ConsentHost.detach(owner)
	}

	/**
	 * Show the contract-2 screens for [screen], a `NativeSessionScreen`, or update them; [emit]
	 * carries each intent to JavaScript.
	 *
	 * @return false when [screen] does not parse.
	 * @throws IllegalArgumentException When the screen names no HTTPS privacy policy.
	 */
	fun showSession(
		activity: Activity,
		core: ConsentCore,
		screen: String,
		emit: (event: String, payload: String) -> Unit,
	): Boolean {
		val parsed = ConsentEnvelopeScreen.parse(screen) ?: return false
		val url = requireNotNull(parsed.privacyPolicyUrl?.takeIf { android.net.Uri.parse(it).let { uri -> uri.scheme == "https" && !uri.host.isNullOrEmpty() } }) {
			"The privacy-policy URL is not an absolute HTTPS URL with a host."
		}
		usePresentation(InthPayload.parseScreenPresentation(screen))
		ConsentHost.showEnvelope(activity, core, parsed, url) { emit(InthPayload.EVENT_SESSION_SCREEN_INTENT, it) }
		return true
	}

	fun answerSession(id: String, result: String) = ConsentHost.answerEnvelope(id, result)

	fun closeSession() = ConsentHost.closeEnvelope()
}
