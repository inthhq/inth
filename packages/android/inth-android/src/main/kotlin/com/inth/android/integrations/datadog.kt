package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentDecision

/**
 * The Datadog SDK tracking consent value [DatadogIntegration] sets.
 * Map each value to `com.datadog.android.privacy.TrackingConsent`
 * (`GRANTED`, `NOT_GRANTED`, `PENDING`).
 */
enum class DatadogTrackingConsent {
	/** The category is granted: Datadog sends buffered and new events. */
	GRANTED,

	/** The category is denied or the helper was closed: Datadog drops events. */
	NOT_GRANTED,

	/** The policy has not resolved yet: Datadog buffers events until a decision arrives. */
	PENDING,
}

private fun ConsentDecision.toDatadogTrackingConsent(): DatadogTrackingConsent = when (this) {
	ConsentDecision.GRANTED -> DatadogTrackingConsent.GRANTED
	ConsentDecision.DENIED -> DatadogTrackingConsent.NOT_GRANTED
	ConsentDecision.PENDING -> DatadogTrackingConsent.PENDING
}

/**
 * Keep the Datadog SDK's `TrackingConsent` in sync with one native category.
 *
 * Maps [ConsentDecision] 1:1 to [DatadogTrackingConsent]: `GRANTED` becomes
 * [DatadogTrackingConsent.GRANTED], `DENIED` becomes [DatadogTrackingConsent.NOT_GRANTED],
 * and `PENDING` becomes [DatadogTrackingConsent.PENDING]. Initialize Datadog with
 * `TrackingConsent.PENDING` (or `NOT_GRANTED` to avoid buffering before a decision),
 * then bind this helper so `Datadog.setTrackingConsent` stays in sync. Analytics is
 * the default category. The helper adds no Datadog dependency.
 *
 * [close] sets [DatadogTrackingConsent.NOT_GRANTED] so Datadog stops sending and drops
 * buffered data. Callbacks run synchronously on the publishing thread, serialized per
 * helper. Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param category Optional category controlling Datadog. Defaults to analytics.
 * @param setTrackingConsent Map the value into `Datadog.setTrackingConsent`.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If category is necessary.
 */
class DatadogIntegration(
	core: ConsentCore,
	category: ConsentCategory = ConsentCategory.ANALYTICS,
	setTrackingConsent: (DatadogTrackingConsent) -> Unit,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	init {
		require(category.optional) { "Analytics integrations require an optional consent category." }
	}

	private val binding = ConsentBinding(
		core = core,
		category = category,
		onError = onError,
		read = { DatadogTrackingConsent.NOT_GRANTED },
		categories = listOf(category),
		readState = { active, recordGrant ->
			if (!active) {
				DatadogTrackingConsent.NOT_GRANTED
			} else {
				val decision = core.snapshot().decision(category)
				if (decision == ConsentDecision.GRANTED) recordGrant(category.wireName)
				decision.toDatadogTrackingConsent()
			}
		},
	) { _, _, current ->
		setTrackingConsent(current())
	}

	/** Reapply current consent after Datadog is reinitialized or reset. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing and set [DatadogTrackingConsent.NOT_GRANTED]. Safe to call more than once. */
	override fun close() = binding.close()
}
