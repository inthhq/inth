package com.inth.core.iab

import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.StoredAdapterRecord
import com.inth.core.session.SessionGateResult
import com.inth.core.tc.GlobalVendorList
import com.inth.core.tc.TcSection
import com.inth.core.tc.TcStringDecoder

/**
 * Turns the `iab-tcf` adapter record a policy session keeps into the committed IAB decision,
 * after a restart or a state fetch: `SessionIAB.restoreAndNarrow` in Swift and
 * `restoreStoredRecord` on the web. The record holds the TC String in `output` and the
 * Additional Consent string in `nativeInput`.
 */
internal object SessionIabRestore {
	/**
	 * The decision [record] holds under the current settings, narrowed to the category gates
	 * that are open now, or `null` when it no longer stands: an unreadable string, another
	 * TCF policy version, or publisher restrictions other than those it was confirmed under.
	 *
	 * When [previous] holds the same TC String, its choices are kept: they carry what the
	 * string cannot, such as objections and custom vendors.
	 */
	fun restore(
		record: StoredAdapterRecord,
		configuration: IabConfiguration,
		gvl: GlobalVendorList,
		gates: Map<String, SessionGateResult>,
		policy: ResolvedPolicy?,
		subjectId: String,
		externalId: String?,
		fingerprint: String,
		additionalConsentList: AdditionalConsentList?,
		customVendors: List<IabCustomVendor>,
		previous: IabCommittedConsent?,
	): IabCommittedConsent? {
		val tc = runCatching { TcStringDecoder.decode(record.output) }.getOrNull() ?: return null
		val core = tc.core
		if (core.policyVersion.toLong() != gvl.tcfPolicyVersion) return null
		if (!sameListedRestrictions(core.publisherRestrictions.restrictions.flatMap { r ->
				r.vendorIds.map { Triple(r.purposeId, r.restrictionTypeValue, it) }
			}, configuration, gvl)) return null

		val same = previous?.tcString == record.output
		val listed = gvl.vendors.filterValues { it.deletedDate.isNullOrEmpty() }.keys
		val providers = additionalConsentList?.providers.orEmpty()
		// The TC String cannot carry Additional Consent, so its grants are read from the record
		// and the providers disclosed now on every restore, even when the TC String is the same.
		val decodedAc = record.nativeInput?.let(AdditionalConsent::decode)
		// A record whose Additional Consent this build cannot read (an older format) restores
		// no decision under a provider list: the visitor chooses again rather than lose grants.
		if (providers.isNotEmpty() && record.nativeInput != null && decodedAc == null) return null
		val restoredAc = decodedAc?.first?.filter { id -> providers.any { it.id == id } }
			?: if (providers.isNotEmpty()) emptyList() else null
		val stored = if (same) {
			previous!!.choices.copy(adTechProviderConsents = restoredAc)
		} else {
			val publisher = tc.sections.filterIsInstance<TcSection.PublisherTransparency>().firstOrNull()?.publisher
			IabChoices(
				adTechProviderConsents = restoredAc,
				purposeConsents = core.purposeConsents.sorted(),
				purposeLegitimateInterests = core.purposeLegitimateInterests.sorted(),
				vendorConsents = core.vendorConsents.ids.filter { it in listed }.sorted(),
				vendorLegitimateInterests = core.vendorLegitimateInterests.ids.filter { it in listed }.sorted(),
				specialFeatureOptIns = core.specialFeatureOptins.sorted(),
				publisherConsents = publisher?.publisherConsents.orEmpty().sorted(),
				publisherLegitimateInterests = publisher?.publisherLegitimateInterests.orEmpty().sorted(),
				publisherCustomConsents = publisher?.publisherCustomConsents.orEmpty().sorted(),
				publisherCustomLegitimateInterests = publisher?.publisherCustomLegitimateInterests.orEmpty().sorted(),
			)
		}
		val (choices, narrowed) = SessionIabGates.narrowChoices(stored, gates, policy)
		if (!narrowed && same && restoredAc == previous!!.choices.adTechProviderConsents) return previous
		val createdAt = core.createdMillis
		val actionAt = core.lastUpdatedMillis
		if (narrowed) {
			// Re-encoded on the day the string was last updated, as Swift and the web narrow it.
			val rebuilt = runCatching {
				IabAuthority.build(
					c = configuration,
					requested = choices,
					gvl = gvl,
					subjectId = subjectId,
					externalId = externalId,
					fingerprint = fingerprint,
					actionAt = actionAt,
					previous = null,
					additionalConsentList = additionalConsentList,
					customVendors = customVendors,
				)
			}.getOrNull() ?: return null
			return rebuilt.copy(
				createdAt = minOf(createdAt, actionAt),
				consentVersion = maxOf(1, previous?.consentVersion ?: 1),
			)
		}
		// Published as granted only for providers listed now; withheld while no list is loaded.
		val addtlConsent = if (decodedAc != null && providers.isNotEmpty()) {
			runCatching {
				AdditionalConsent.encode(choices.adTechProviderConsents.orEmpty(), providers.map { it.id }, choices.purposeConsents)
			}.getOrNull()
		} else {
			null
		}
		return IabCommittedConsent(
			// Labelled with the settings the string carries, so a change of CMP settings since it
			// was saved re-encodes it under the current ones, as it does without a restart.
			configuration = configuration.copy(
				cmpId = core.cmpId,
				cmpVersion = core.cmpVersion,
				consentScreen = core.consentScreen,
				consentLanguage = core.consentLanguage,
				publisherCountryCode = core.publisherCountryCode,
			),
			choices = choices.copy(
				adTechProviderConsents = choices.adTechProviderConsents?.let {
					if (choices.purposeConsents.containsAll(adTechProviderPurposeIds)) it else emptyList()
				},
			).keepingCustomVendors(customVendors),
			subjectId = subjectId,
			externalId = externalId,
			fingerprint = fingerprint,
			vendorListVersion = core.vendorListVersion,
			policyVersion = core.policyVersion,
			consentVersion = maxOf(1, previous?.consentVersion ?: 1),
			createdAt = minOf(createdAt, actionAt),
			actionAt = actionAt,
			tcString = record.output,
			disclosureID = IabAuthority.disclosureID(gvl),
			addtlConsent = addtlConsent,
			adTechProvidersID = if (providers.isEmpty()) null else additionalConsentList?.disclosureID,
		).detached()
	}

	/**
	 * Whether the restrictions encoded in the string match the configured ones for the vendors
	 * the list carries: `sameListedRestrictions` on the web.
	 */
	private fun sameListedRestrictions(
		encoded: List<Triple<Int, Int, Int>>,
		configuration: IabConfiguration,
		gvl: GlobalVendorList,
	): Boolean {
		val configured = configuration.publisherRestrictions.flatMap { r ->
			r.vendorIds.map { Triple(r.purposeId, r.type, it) }
		}
		return encoded.filter { it.third in gvl.vendors }.toSet() == configured.filter { it.third in gvl.vendors }.toSet()
	}
}
