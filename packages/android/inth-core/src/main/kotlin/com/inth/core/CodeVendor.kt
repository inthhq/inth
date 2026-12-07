package com.inth.core

import com.inth.core.model.ConsentCategory

/**
 * A vendor the app declares in code, for vendor-level consent outside IAB. Web `Vendor`
 * in the `vendors` option; [NativeConfig.vendors] is the IAB vendor list here, so the
 * Android option is [NativeConfig.codeVendors].
 *
 * A vendor the policy does not hold gets a gate: [ConsentCore.gateOperation] with its [id]
 * follows [category], and stays closed while the person has switched the vendor off on this
 * device. Those switches are saved with [CommitIntent.Custom.vendors]; they stay on the
 * device and are not sent to the backend, as on the web.
 */
data class CodeVendor(
	/** Lowercase slug of up to 64 characters, such as `meta-pixel`. */
	val id: String,
	/** The category the vendor's processing falls under. */
	val category: ConsentCategory,
	/** Display name shown to the person. */
	val name: String,
	val privacyPolicyUrl: String? = null,
	val description: String? = null,
	val legalName: String? = null,
	/** List the vendor without a switch. Always the case for a `necessary` vendor. */
	val disabled: Boolean = false,
) {
	/** Whether a preferences screen offers a switch for this vendor. */
	val switchable: Boolean get() = !disabled && category.optional

	internal companion object {
		private val ID = Regex("^[a-z0-9][a-z0-9._-]{0,63}$")

		fun isValidId(id: String): Boolean = ID.matches(id)
	}
}
