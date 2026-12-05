package com.inth.core.iab

import com.inth.core.policies.AdapterKind
import com.inth.core.policies.ResolvedAdapter
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * What the `iab-tcf` adapter of a resolved policy says about the lists a session core
 * fetches: `SessionTCFAdapter` in Swift, reduced to the fields the fetch reads.
 */
internal data class SessionTcfLists(
	/** The adapter's vendor scope, or `null` when it names none. */
	val vendors: List<Int>?,
	val gvlUrl: String?,
	/** Google ATP IDs from `additionalConsent.providers`; empty when the adapter names none. */
	val adTechProviders: List<Long>,
	val adTechProvidersUrl: String?,
) {
	companion object {
		fun find(adapters: List<ResolvedAdapter>): SessionTcfLists? {
			val entry = adapters.firstOrNull { it.kind == AdapterKind.IAB_TCF } ?: return null
			val options = entry.options ?: JsonObject(emptyMap())
			val additional = options["additionalConsent"] as? JsonObject
			return SessionTcfLists(
				vendors = longs(options["vendors"])?.map { it.toInt() },
				gvlUrl = string(options["gvlUrl"]),
				adTechProviders = longs(additional?.get("providers")).orEmpty(),
				adTechProvidersUrl = string(additional?.get("url")),
			)
		}

		private fun string(value: Any?): String? =
			(value as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() }?.content

		/** Whole numbers only; one entry that is not makes the list absent, as in Swift. */
		private fun longs(value: Any?): List<Long>? {
			val items = value as? JsonArray ?: return null
			return items.map { item ->
				val primitive = item as? JsonPrimitive ?: return null
				if (primitive.isString) return null
				primitive.longOrNull ?: return null
			}
		}
	}
}

/**
 * The vendor list and Google ATP list a session core fetches for its `iab-tcf` adapter:
 * `IABAssetPhase` in Swift. A failure waits out a backoff; the timer only opens the way
 * for the next plan, so nothing is fetched on a cadence. A plan for another key (another
 * vendor scope, URL or list) is not held back.
 */
internal sealed class IabAssetPhase {
	data object Idle : IabAssetPhase()
	data class Loading(val key: String, val attempt: Int) : IabAssetPhase()

	/** The lists in hand came from this run's fetch (`false`) or from the store (`true`). */
	data class Loaded(val fromCache: Boolean) : IabAssetPhase()

	/** Attempt [attempt] for [key] failed; [key] is not fetched again for [delayMs]. */
	data class Failed(val key: String, val attempt: Int, val delayMs: Long) : IabAssetPhase()

	/** The backoff for [key] is over; its next plan is attempt `attempt + 1`. */
	data class RetryReady(val key: String, val attempt: Int) : IabAssetPhase()
	data object Disposed : IabAssetPhase()

	sealed class Event {
		data class Hydrated(val fromCache: Boolean) : Event()
		data class Plan(val key: String) : Event()
		data class Fetched(val key: String, val fromCache: Boolean) : Event()
		data class FetchFailed(val key: String) : Event()
		data class RetryDue(val key: String) : Event()
		data object Dispose : Event()
	}

	companion object {
		const val BASE_DELAY_MS: Long = 2_000
		const val MAX_DELAY_MS: Long = 300_000

		fun delay(afterAttempt: Int): Long =
			minOf(BASE_DELAY_MS shl (afterAttempt - 1).coerceIn(0, 16), MAX_DELAY_MS)

		fun transition(state: IabAssetPhase, event: Event): IabAssetPhase = when {
			state is Disposed -> Disposed
			event is Event.Dispose -> Disposed
			event is Event.Hydrated && (state is Idle || state is Loaded) -> Loaded(event.fromCache)
			event is Event.Plan -> when (state) {
				is Idle, is Loaded -> Loading(event.key, 1)
				is Loading -> if (state.key == event.key) state else Loading(event.key, 1)
				is Failed -> if (state.key == event.key) state else Loading(event.key, 1)
				is RetryReady -> Loading(event.key, if (state.key == event.key) state.attempt + 1 else 1)
				else -> state
			}
			event is Event.Fetched && state is Loading ->
				if (state.key == event.key) Loaded(event.fromCache) else state
			event is Event.FetchFailed && state is Loading ->
				if (state.key == event.key) Failed(event.key, state.attempt, delay(state.attempt)) else state
			event is Event.RetryDue && state is Failed ->
				if (state.key == event.key) RetryReady(event.key, state.attempt) else state
			else -> state
		}
	}
}
