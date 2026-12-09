package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Keep OneSignal's privacy consent state in sync with one optional native category.
 *
 * Set `OneSignal.consentRequired = true` before `OneSignal.initWithContext` so
 * OneSignal holds all network requests and device registration until consent is
 * granted. Pass `{ OneSignal.consentGiven = it }` to [setConsentGiven]. While
 * [category] is pending, denied or closed, the helper passes `false`. When it is
 * granted, it passes `true`.
 *
 * Marketing is the default category; pass [ConsentCategory.FUNCTIONALITY] when
 * OneSignal delivers strictly transactional or functional notifications. Android
 * notification permission stays separate from consent. The helper adds no OneSignal
 * dependency.
 *
 * Callbacks run synchronously on the publishing thread, serialized per helper.
 * Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param category Optional category controlling OneSignal consent. Defaults to marketing.
 * @param setConsentGiven Set `OneSignal.consentGiven`.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If category is necessary.
 */
class OneSignalIntegration(
	core: ConsentCore,
	category: ConsentCategory = ConsentCategory.MARKETING,
	setConsentGiven: (Boolean) -> Unit,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private val binding = AnalyticsConsentBinding(core, category, onError) { allowed, stillAllowed ->
		setConsentGiven(allowed && stillAllowed())
	}

	/** Reapply current consent after the app resets OneSignal or changes users. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing and revoke OneSignal consent. Safe to call more than once. */
	override fun close() = binding.close()
}
