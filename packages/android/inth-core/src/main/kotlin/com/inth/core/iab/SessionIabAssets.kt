package com.inth.core.iab

import com.inth.core.policies.AdapterKind
import com.inth.core.policies.ResolvedAdapter
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * The `iab-tcf` adapter of a resolved policy: `SessionTCFAdapter` in Swift. It carries the
 * CMP identity and publisher settings the TC String is built with, and the lists the
 * session core fetches. An option that is missing or malformed is absent.
 */
internal data class SessionTcfAdapter(
	val cmpId: Int? = null,
	val cmpVersion: Int? = null,
	val publisherCountryCode: String? = null,
	val consentScreen: Int? = null,
	val consentLanguage: String? = null,
	val numCustomPurposes: Int? = null,
	val publisherRestrictions: List<IabPublisherRestriction>? = null,
	/** The adapter's vendor scope, or `null` when it names none. */
	val vendors: List<Int>? = null,
	val gvlUrl: String? = null,
	/** Google ATP IDs from `additionalConsent.providers`; empty when the adapter names none. */
	val adTechProviders: List<Long> = emptyList(),
	val adTechProvidersUrl: String? = null,
) {
	/**
	 * The CMP settings this policy saves with: each adapter option wins over [fallback]
	 * (`NativeConfig.iab`). `null` without a CMP ID from 2 to 4095 or a CMP version from 0
	 * to 4095. `resolveConfiguration` in Swift.
	 */
	fun resolveConfiguration(fallback: IabConfiguration?, wordingLanguage: String?): IabConfiguration? {
		val id = cmpId ?: fallback?.cmpId ?: return null
		if (id !in 2..4095) return null
		val version = cmpVersion ?: fallback?.cmpVersion ?: 1
		if (version !in 0..4095) return null
		return IabConfiguration(
			cmpId = id,
			cmpVersion = version,
			publisherCountryCode = publisherCountryCode ?: fallback?.publisherCountryCode ?: "US",
			// Out-of-range adapter values count as absent, as malformed options do.
			consentScreen = consentScreen?.takeIf { it in 0..63 } ?: fallback?.consentScreen ?: 1,
			consentLanguage = consentLanguage ?: fallback?.consentLanguage ?: consentLanguageOf(wordingLanguage),
			numCustomPurposes = numCustomPurposes?.takeIf { it in 0..63 } ?: fallback?.numCustomPurposes ?: 0,
			publisherRestrictions = publisherRestrictions ?: fallback?.publisherRestrictions.orEmpty(),
		)
	}

	companion object {
		fun find(adapters: List<ResolvedAdapter>): SessionTcfAdapter? {
			val entry = adapters.firstOrNull { it.kind == AdapterKind.IAB_TCF } ?: return null
			val options = entry.options ?: JsonObject(emptyMap())
			val additional = options["additionalConsent"] as? JsonObject
			return SessionTcfAdapter(
				cmpId = int(options["cmpId"]),
				cmpVersion = int(options["cmpVersion"]),
				publisherCountryCode = twoLetterCode(options["publisherCountryCode"]),
				consentScreen = int(options["consentScreen"]),
				consentLanguage = twoLetterCode(options["consentLanguage"]),
				numCustomPurposes = int(options["numCustomPurposes"]),
				publisherRestrictions = restrictions(options["publisherRestrictions"]),
				vendors = longs(options["vendors"])?.map { it.toInt() },
				gvlUrl = string(options["gvlUrl"]),
				adTechProviders = longs(additional?.get("providers")).orEmpty(),
				adTechProvidersUrl = string(additional?.get("url")),
			)
		}

		/** The TC String language from the wording's language tag, `EN` when it has none. */
		fun consentLanguageOf(tag: String?): String {
			val two = tag?.take(2)?.uppercase() ?: return "EN"
			return if (two.length == 2 && two.all { it in 'A'..'Z' }) two else "EN"
		}

		private fun string(value: Any?): String? =
			(value as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() }?.content

		private fun twoLetterCode(value: Any?): String? =
			string(value)?.uppercase()?.takeIf { code -> code.length == 2 && code.all { it in 'A'..'Z' } }

		private fun long(value: Any?): Long? {
			val primitive = value as? JsonPrimitive ?: return null
			if (primitive.isString) return null
			return primitive.longOrNull
		}

		private fun int(value: Any?): Int? =
			long(value)?.takeIf { it in Int.MIN_VALUE..Int.MAX_VALUE }?.toInt()

		/** Whole numbers only; one entry that is not makes the list absent, as in Swift. */
		private fun longs(value: Any?): List<Long>? {
			val items = value as? JsonArray ?: return null
			return items.map { long(it) ?: return null }
		}

		/** Entries without a purpose, type or vendor list are skipped, as in Swift. */
		private fun restrictions(value: Any?): List<IabPublisherRestriction>? {
			val items = value as? JsonArray ?: return null
			return items.mapNotNull { item ->
				val entry = item as? JsonObject ?: return@mapNotNull null
				val purposeId = int(entry["purposeId"]) ?: return@mapNotNull null
				val type = int(entry["restrictionType"]) ?: int(entry["type"]) ?: return@mapNotNull null
				val vendorIds = longs(entry["vendorIds"])?.map { it.toInt() } ?: return@mapNotNull null
				IabPublisherRestriction(purposeId = purposeId, type = type, vendorIds = vendorIds)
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
