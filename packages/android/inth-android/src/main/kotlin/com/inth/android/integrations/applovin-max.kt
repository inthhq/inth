package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Keep AppLovin MAX privacy flags (`AppLovinPrivacySettings.setHasUserConsent` and
 * `AppLovinPrivacySettings.setDoNotSell`) in sync with native consent, opt-out and
 * GPP state.
 *
 * `hasUserConsent` is `true` only while `marketing` is granted. `doNotSell` is `true`
 * while `marketing` is pending or denied, whenever an opt-out right or GPC signal is
 * honored (`core.optOutState().honored` or `snapshot.optOut != null`), when a GPP
 * string is active alongside GPC, or after [close]. When allowing ads,
 * `setDoNotSell(false)` runs before `setHasUserConsent(true)`. When restricting,
 * `setHasUserConsent(false)` runs before `setDoNotSell(true)`, and both run even if
 * the first throws. The helper adds no AppLovin MAX dependency.
 *
 * In the EEA, UK and Switzerland, AppLovin MAX reads `IABTCF_*` keys written by
 * Inth's native core under an IAB TCF policy; `setHasUserConsent` does not replace a
 * TC string where TCF applies. Under a US GPP policy, Inth's native core also writes
 * `IABGPP_*` keys.
 *
 * Callbacks run synchronously on the publishing thread, serialized per helper.
 * Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param setHasUserConsent Call `AppLovinPrivacySettings.setHasUserConsent`.
 * @param setDoNotSell Call `AppLovinPrivacySettings.setDoNotSell`.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 */
class AppLovinMaxIntegration(
	core: ConsentCore,
	setHasUserConsent: (Boolean) -> Unit,
	setDoNotSell: (Boolean) -> Unit,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private data class State(val hasUserConsent: Boolean, val doNotSell: Boolean)

	private val binding = ConsentBinding(
		core = core,
		category = ConsentCategory.MARKETING,
		onError = onError,
		read = { State(hasUserConsent = false, doNotSell = true) },
		categories = listOf(ConsentCategory.MARKETING),
		readState = { active, recordGrant ->
			if (!active) {
				State(hasUserConsent = false, doNotSell = true)
			} else {
				val snapshot = core.snapshot()
				val marketingGranted = snapshot.isAllowed(ConsentCategory.MARKETING)
				if (marketingGranted) recordGrant(ConsentCategory.MARKETING.wireName)
				val optOutHonored = core.optOutState().honored || snapshot.optOut != null
				val gppGpcOptOut = snapshot.gppString != null && snapshot.privacySignals.gpc.active
				val doNotSell = !marketingGranted || optOutHonored || gppGpcOptOut
				if (!doNotSell) recordGrant("applovin:sell")
				State(hasUserConsent = marketingGranted, doNotSell = doNotSell)
			}
		},
	) { previous, state, current ->
		if (state.hasUserConsent && !state.doNotSell) {
			setDoNotSell(false)
			val now = current()
			if (now.hasUserConsent && !now.doNotSell) {
				setHasUserConsent(true)
			} else {
				runAll(
					{ if (!now.hasUserConsent) setHasUserConsent(false) },
					{ if (now.doNotSell) setDoNotSell(true) },
				)
			}
		} else if (state.hasUserConsent) {
			setDoNotSell(true)
			val now = current()
			if (now.hasUserConsent) {
				if (previous?.hasUserConsent != true) setHasUserConsent(true)
			} else {
				setHasUserConsent(false)
			}
		} else {
			runAll(
				{ setHasUserConsent(false) },
				{ setDoNotSell(true) },
			)
		}
	}

	/** Reapply current consent after app code changes AppLovin MAX settings. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing, set `hasUserConsent = false` and `doNotSell = true`. Safe to call more than once. */
	override fun close() = binding.close()
}
