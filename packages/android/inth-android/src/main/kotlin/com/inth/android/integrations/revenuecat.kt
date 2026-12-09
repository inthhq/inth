package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Gate RevenueCat device identifier collection and ad attribution attributes on one
 * optional native category while leaving core purchases ungated.
 *
 * Configure RevenueCat and keep purchases, entitlements and restore flows running as
 * `necessary`. Call `Purchases.sharedInstance.collectDeviceIdentifiers()` (and any
 * attribution partner IDs your app forwards) inside [collectDeviceIdentifiers], and
 * clear those subscriber attributes (such as `$gpsAdId` and `$androidId` set to `""`
 * via `Purchases.sharedInstance.setAttributes`) inside [clearDeviceIdentifiers].
 *
 * While [category] is denied or pending, the helper calls [clearDeviceIdentifiers].
 * When it is granted, it calls [collectDeviceIdentifiers]. Marketing is the default
 * category; pass [ConsentCategory.ANALYTICS] when device identifiers are used only
 * for analytics. After `Purchases.sharedInstance.logIn` or `logOut`, call [sync]
 * to reapply current consent on the active customer. The helper adds no RevenueCat
 * dependency.
 *
 * Callbacks run synchronously on the publishing thread, serialized per helper.
 * Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param category Optional category controlling device identifiers and attribution.
 * Defaults to marketing.
 * @param collectDeviceIdentifiers Collect device identifiers (and optional attribution
 * attributes) on the configured `Purchases` instance.
 * @param clearDeviceIdentifiers Clear device identifier and attribution subscriber
 * attributes on the same `Purchases` instance.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If category is necessary.
 */
class RevenueCatIntegration(
	core: ConsentCore,
	category: ConsentCategory = ConsentCategory.MARKETING,
	collectDeviceIdentifiers: () -> Unit,
	clearDeviceIdentifiers: () -> Unit,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private val binding = AnalyticsConsentBinding(core, category, onError) { allowed, stillAllowed ->
		if (allowed && stillAllowed()) collectDeviceIdentifiers() else clearDeviceIdentifiers()
	}

	/** Reapply current consent, for example after `logIn` or `logOut`. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing and clear device identifiers. Safe to call more than once. */
	override fun close() = binding.close()
}
