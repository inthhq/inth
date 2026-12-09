package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Keep Firebase Crashlytics collection in sync with one optional native category.
 *
 * [FirebaseAnalyticsIntegration] and the `firebaseAnalytics` automatic integration
 * do not gate Crashlytics. Set `firebase_crashlytics_collection_enabled` to `false`
 * in `AndroidManifest.xml` before Firebase initializes, then bind this helper with
 * `{ FirebaseCrashlytics.getInstance().isCrashlyticsCollectionEnabled = it }`. While
 * [category] is pending, denied or closed, the helper passes `false`. When it is
 * granted, it passes `true`.
 *
 * Analytics ([ConsentCategory.ANALYTICS]) is the default category. Teams that treat
 * basic crash reporting as `necessary` operational diagnostics do not need to gate
 * Crashlytics with this helper. The helper adds no Firebase Crashlytics dependency.
 *
 * Callbacks run synchronously on the publishing thread, serialized per helper.
 * Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param category Optional category controlling Crashlytics collection. Defaults to
 * analytics.
 * @param setCrashlyticsCollectionEnabled Set
 * `FirebaseCrashlytics.getInstance().isCrashlyticsCollectionEnabled`.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If category is necessary.
 */
class FirebaseCrashlyticsIntegration(
	core: ConsentCore,
	category: ConsentCategory = ConsentCategory.ANALYTICS,
	setCrashlyticsCollectionEnabled: (Boolean) -> Unit,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private val binding = AnalyticsConsentBinding(core, category, onError) { allowed, stillAllowed ->
		setCrashlyticsCollectionEnabled(allowed && stillAllowed())
	}

	/** Reapply current consent after the app changes Crashlytics settings. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing and disable Crashlytics collection. Safe to call more than once. */
	override fun close() = binding.close()
}
