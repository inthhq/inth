package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Keep TikTok Business SDK tracking, Limited Data Use and optional advertiser
 * tracking in sync with one native category.
 *
 * While [category] is denied, pending or closed, the helper disables tracking
 * (`setTrackingEnabled(false)`), turns off advertiser tracking when provided, and
 * enables Limited Data Use (`setLimitedDataUse(true)`). On withdrawal all calls
 * run even if one throws, and the first failure is reported. When granted, it
 * clears Limited Data Use first, enables advertiser tracking when provided, and
 * enables tracking last. Marketing is the default category, as for the web's
 * TikTok Pixel. The helper adds no TikTok dependency.
 *
 * Configure `TTConfig` with `disableAutoStart()` and `disableAutoEvents()` before
 * initializing the SDK so nothing fires before this helper connects. Callbacks
 * run synchronously on the publishing thread, serialized per helper. Retain the
 * helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param category Optional category controlling TikTok. Defaults to marketing.
 * @param setTrackingEnabled Start (`true`) or stop (`false`) TikTok tracking.
 * @param setLimitedDataUse Turn TikTok Limited Data Use on (`true`) or off (`false`).
 * @param setAdvertiserTrackingEnabled Optional callback controlling advertiser tracking / AAID collection.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If category is necessary.
 */
class TikTokAppEventsIntegration(
	core: ConsentCore,
	category: ConsentCategory = ConsentCategory.MARKETING,
	setTrackingEnabled: (Boolean) -> Unit,
	setLimitedDataUse: (Boolean) -> Unit,
	setAdvertiserTrackingEnabled: ((Boolean) -> Unit)? = null,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private val binding = AnalyticsConsentBinding(core, category, onError) { allowed, stillAllowed ->
		// Each enabling call checks current authority first; a late grant is reapplied.
		if (allowed && stillAllowed()) {
			setLimitedDataUse(false)
			if (stillAllowed()) setAdvertiserTrackingEnabled?.invoke(true)
			if (stillAllowed()) setTrackingEnabled(true)
		} else {
			runAll(
				{ setTrackingEnabled(false) },
				{ setAdvertiserTrackingEnabled?.invoke(false) },
				{ setLimitedDataUse(true) },
			)
		}
	}

	/** Reapply current consent after app code changes TikTok's settings. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing, disable tracking and turn Limited Data Use on. Safe to call more than once. */
	override fun close() = binding.close()
}
