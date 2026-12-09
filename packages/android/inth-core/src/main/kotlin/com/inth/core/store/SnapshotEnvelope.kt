package com.inth.core.store

import com.inth.core.InthInternalApi
import com.inth.core.model.ConsentSnapshot
import com.inth.core.tc.GlobalVendorList
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Legacy snapshot envelope kept only for the IAB TCF storage bus projection and
 * React Native contract-1 bridge tests until React Native drops contract 1.
 *
 * The native policy session persists Record v4 under `com.inth.session.record`
 * and imports any pre-upgrade `com.inth.snapshot` once via [com.inth.core.session.readLegacyAndroidRecords].
 */
@InthInternalApi
@Serializable
data class SnapshotEnvelope(
	val snapshot: ConsentSnapshot,
	@SerialName("lastIABActionAt") val lastIabActionAt: Long? = null,
	val additionalConsentList: com.inth.core.iab.AdditionalConsentList? = null,
	val customVendors: List<com.inth.core.iab.IabCustomVendor>? = null,
	val iabListFetchedAt: Long? = null,
	val iabConsent: com.inth.core.iab.IabCommittedConsent? = null,
	val optOutGpcReported: Boolean = false,
	val gvl: GlobalVendorList? = null,
)
