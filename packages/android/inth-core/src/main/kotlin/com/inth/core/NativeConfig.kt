package com.inth.core

import com.inth.core.model.ConsentCategory
import com.inth.core.model.KernelOverrides
import com.inth.core.policies.AgeInput
import com.inth.core.transport.InthProtocol

/**
 * Everything the core needs that is not an injected capability.
 *
 * The Android SDK runs against Inth's hosted schema-3 policy service (`/v1/consent/init`,
 * `/v1/consent/state`, `/v1/consent/commands`). The server resolves policies; the SDK
 * never compiles or resolves rule packs on the device.
 */
data class NativeConfig(
	val projectUrl: String,
	val property: String? = null,
	val sdkVersion: String = InthProtocol.DEFAULT_SDK_VERSION,
	val platform: String? = InthProtocol.PLATFORM_ANDROID,
	/**
	 * Categories to offer. On a category-only policy the choice controls offer these
	 * plus the ones the app's integrations register through
	 * [ConsentCore.registerConsentCategories]. `null` or empty with nothing registered
	 * offers `necessary` alone, as on the web.
	 */
	val consentCategories: List<ConsentCategory>? = null,
	val vendors: List<Int>? = null,
	val iab: com.inth.core.iab.IabConfiguration? = null,
	val iabListMaxAgeMs: Long = 604_800_000,
	val overrides: KernelOverrides = KernelOverrides(),
	val detectedGpc: Boolean? = null,
	val extraHeaders: Map<String, String> = emptyMap(),
	val maxPendingSaves: Int = 20,
	val gpp: com.inth.core.gpp.GppOptions? = null,
	val dryRun: Boolean = false,
	/**
	 * Lets a release build install against a temporary sandbox project URL
	 * (`sandbox-…-inth-sandbox.inth.app`), for a preview build. Off by default: a release build
	 * refuses a sandbox, which stops answering when it expires. Web's `INTH_ALLOW_UNCLAIMED=1`.
	 */
	val allowUnclaimedSandbox: Boolean = false,
	/** Visitor age input forwarded on `/v1/consent/init` (widened to policy age bounds). */
	val age: AgeInput = AgeInput.Unknown,
	/** Optional build code-registration digest forwarded as `b` on `/v1/consent/init`. */
	val registration: String? = null,
	/** Signed test context header (`x-inth-test-context`) for test environments. */
	val testContext: String? = null,
	/**
	 * Called at most once per request when `/v1/consent/state` or `/v1/consent/commands`
	 * rejects `identityToken` with HTTP 401 (`identity_token_invalid`). Return a fresh
	 * token to retry once, or `null`/empty to drop signed-in state and keep device scope.
	 */
	val onIdentityTokenExpired: (() -> String?)? = null,
	/** Optional A/B experiment on look (`theme`); invalid configurations throw at init. */
	val experiment: com.inth.core.session.ConsentExperiment? = null,
	/** Vendors declared in code, outside IAB. Web's `vendors` option; see [CodeVendor]. */
	val codeVendors: List<CodeVendor> = emptyList(),
	/**
	 * Partners the publisher declares under IAB TCF that are not on the Global Vendor List:
	 * web's `customVendors` IAB option, Swift's `CoreConfig.customVendors`. The consent screens
	 * list them, and a save records their choices beside the TC String, which cannot carry them.
	 */
	val customVendors: List<com.inth.core.iab.IabCustomVendor> = emptyList(),
	/**
	 * Vendor SDKs the Android SDK connects to consent by itself, with no app code. Each one
	 * runs only when its SDK is in the app; a missing SDK logs one warning. Empty by default.
	 * The manifest spelling is `com.inth.INTEGRATIONS`. See [AutomaticIntegration].
	 */
	val automaticIntegrations: Set<AutomaticIntegration> = emptySet(),
) {
	init {
		require(iabListMaxAgeMs > 0)
		require(projectUrl.isNotBlank()) { "NativeConfig.projectUrl must not be blank" }
	}

	/** Legacy alias for [projectUrl]. */
	@Deprecated("Use projectUrl instead.", replaceWith = ReplaceWith("projectUrl"))
	val backendUrl: String
		get() = projectUrl

	/**
	 * The `property` sent on `/v1/consent/state`, `/v1/consent/commands`, and `/v1/consent/impressions`:
	 * [property] trimmed and lowercased, or `null` when none is configured.
	 */
	internal val resolvedProperty: String?
		get() = property?.trim()?.takeIf { it.isNotEmpty() }?.lowercase()
}

/** Legacy factory kept for downstream callers migrating from `backendUrl` to `projectUrl`. */
@Deprecated("Use NativeConfig(projectUrl = ...) instead.")
@Suppress("FunctionName")
fun NativeConfig(
	dryRun: Boolean = false,
	backendUrl: String,
	property: String? = null,
	sdkVersion: String = InthProtocol.DEFAULT_SDK_VERSION,
	platform: String? = InthProtocol.PLATFORM_ANDROID,
	consentCategories: List<ConsentCategory>? = null,
	vendors: List<Int>? = null,
	iab: com.inth.core.iab.IabConfiguration? = null,
	iabListMaxAgeMs: Long = 604_800_000,
	overrides: KernelOverrides = KernelOverrides(),
	detectedGpc: Boolean? = null,
	extraHeaders: Map<String, String> = emptyMap(),
	maxPendingSaves: Int = 20,
	gpp: com.inth.core.gpp.GppOptions? = null,
	allowUnclaimedSandbox: Boolean = false,
	age: AgeInput = AgeInput.Unknown,
	registration: String? = null,
	testContext: String? = null,
	onIdentityTokenExpired: (() -> String?)? = null,
	experiment: com.inth.core.session.ConsentExperiment? = null,
	codeVendors: List<CodeVendor> = emptyList(),
	customVendors: List<com.inth.core.iab.IabCustomVendor> = emptyList(),
	automaticIntegrations: Set<AutomaticIntegration> = emptySet(),
): NativeConfig = NativeConfig(
	projectUrl = backendUrl,
	property = property,
	sdkVersion = sdkVersion,
	platform = platform,
	consentCategories = consentCategories,
	vendors = vendors,
	iab = iab,
	iabListMaxAgeMs = iabListMaxAgeMs,
	overrides = overrides,
	detectedGpc = detectedGpc,
	extraHeaders = extraHeaders,
	maxPendingSaves = maxPendingSaves,
	gpp = gpp,
	dryRun = dryRun,
	allowUnclaimedSandbox = allowUnclaimedSandbox,
	age = age,
	registration = registration,
	testContext = testContext,
	onIdentityTokenExpired = onIdentityTokenExpired,
	experiment = experiment,
	codeVendors = codeVendors,
	customVendors = customVendors,
	automaticIntegrations = automaticIntegrations,
)
