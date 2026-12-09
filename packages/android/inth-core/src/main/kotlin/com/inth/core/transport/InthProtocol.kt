package com.inth.core.transport

import com.inth.core.session.V3Routes

/**
 * Routes and headers of the Inth backend's `/v1` schema-3 consent API.
 */
object InthProtocol {
	/** `GET`: resolved policy, wording, envelope inputs, age bounds, and server time (schema 3). */
	const val INIT_PATH = V3Routes.INIT

	/** `POST`: restore a subject's per-scope consent state (schema 3). */
	const val STATE_PATH = V3Routes.STATE

	/** `POST`: submit a batch of schema-3 consent commands. */
	const val COMMANDS_PATH = V3Routes.COMMANDS

	/** The response header a request id falls back to when the error body names none. */
	const val REQUEST_ID_HEADER = "x-request-id"

	/** The `x-inth-vendors` header name: the publisher's declared vendor scope. */
	const val VENDOR_SCOPE_HEADER = "x-inth-vendors"

	/** Maximum vendor IDs sent in `x-inth-vendors`. */
	const val MAX_VENDOR_SCOPE_HEADER_IDS = 500

	/** The `x-inth-platform` header name: which host built the request. Telemetry only. */
	const val PLATFORM_HEADER = "x-inth-platform"

	/** Platform tag for a Kotlin or Java app that installs the core itself. */
	const val PLATFORM_ANDROID = "android"

	/** Platform tag for the Android side of `@inth/react-native`. */
	const val PLATFORM_REACT_NATIVE = "rn"

	/** Platform tag for the Android side of `@inth/nitro-ui`. */
	const val PLATFORM_NITRO_UI = "nitro-ui"

	/** Default SDK version, kept in step with the native Android release line. */
	const val DEFAULT_SDK_VERSION = "0.1.0-alpha.0"

	/** The telemetry header every Inth-bound request carries. */
	fun protocolHeaders(
		sdkVersion: String = DEFAULT_SDK_VERSION,
		platform: String? = null,
	): Map<String, String> = buildMap {
		platform?.takeIf { it.isNotBlank() }?.let { put(PLATFORM_HEADER, "$it->$sdkVersion") }
	}

	/** The `x-inth-vendors` value for a declared scope, or `null` for no header. */
	fun vendorScopeHeaderValue(vendorIds: List<Int>?): String? {
		if (vendorIds.isNullOrEmpty()) return null
		if (vendorIds.size > MAX_VENDOR_SCOPE_HEADER_IDS) return null
		val ids = vendorIds.distinct().sorted()
		if (ids.isEmpty()) return null
		return ids.joinToString(",")
	}
}
