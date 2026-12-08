package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentModel
import com.inth.core.model.ConsentSnapshot
import java.util.Locale

/**
 * The EEA flag Google's DMA consent signals carry, as Inth supplies it in automatic mode.
 *
 * AppsFlyer (`isUserSubjectToGDPR`), Adjust (`google_dma` `eea`) and Branch
 * (`setDMAParamsForEEA`) each take this flag. The manual helpers leave it to the app;
 * the automatic integrations use [isEea]. The rule leans to `true`, because `true` is
 * the value that restricts what a vendor shares:
 *
 * 1. `true` when the IAB TCF policy applies: the core resolved an `iab` policy, which
 *    is when it writes `IABTCF_gdprApplies` as `1`.
 * 2. Otherwise, `true` when the country the core resolved for the hosted policy is in
 *    the EEA: the 27 EU member states plus Iceland, Liechtenstein and Norway. The
 *    United Kingdom and Switzerland are not in the EEA.
 * 3. `true` when that country is unknown.
 */
object GoogleDmaRegion {
	/** ISO 3166-1 alpha-2 codes of the EU 27 plus Iceland, Liechtenstein and Norway. */
	val EEA_COUNTRIES: Set<String> = setOf(
		"AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
		"IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
		"IS", "LI", "NO",
	)

	/** [isEea] for the core's current snapshot. */
	fun isEea(core: ConsentCore): Boolean = isEea(core.snapshot())

	/**
	 * Whether a snapshot puts the visitor in the EEA for Google's DMA signals.
	 *
	 * @param snapshot A consent snapshot from the installed core.
	 * @return `true` under an IAB TCF policy, in an EEA country, or when the country is
	 * unknown; `false` only for a known country outside the EEA.
	 */
	fun isEea(snapshot: ConsentSnapshot): Boolean = isEea(
		tcfApplies = !snapshot.policyPending && snapshot.resolution.matched && snapshot.model == ConsentModel.IAB,
		country = snapshot.location?.country,
	)

	/**
	 * The rule itself, from the two inputs it reads.
	 *
	 * @param tcfApplies Whether the IAB TCF policy applies (`IABTCF_gdprApplies` is `1`).
	 * @param country The resolved country code, or `null` when unknown.
	 */
	fun isEea(tcfApplies: Boolean, country: String?): Boolean {
		if (tcfApplies) return true
		val code = country?.trim()?.uppercase(Locale.ROOT)?.takeIf { it.length == 2 } ?: return true
		return code in EEA_COUNTRIES
	}
}
