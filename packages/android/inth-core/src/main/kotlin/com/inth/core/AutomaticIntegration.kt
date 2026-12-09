package com.inth.core

/**
 * A vendor SDK that Inth can connect to consent with configuration alone.
 *
 * List one in [NativeConfig.automaticIntegrations], or its [id] in the comma-separated
 * `com.inth.INTEGRATIONS` manifest meta-data. When the core is installed, the Android SDK
 * looks the vendor SDK up in the app, and if it is there, drives it with the same helper
 * the manual integration uses. Inth adds no dependency on any vendor SDK.
 *
 * The ids are shared with iOS (`com.inth.integrations` in `Info.plist`) and with the Expo
 * plugin's `integrations` option.
 *
 * @property id The id used in the manifest, `Info.plist` and Expo plugin.
 */
enum class AutomaticIntegration(val id: String) {
	/** Google Analytics for Firebase: Consent Mode v2 and collection. */
	FIREBASE_ANALYTICS("firebaseAnalytics"),

	/** AppsFlyer Android SDK 6: start, stop and DMA consent data. */
	APPS_FLYER("appsFlyer"),

	/** Adjust Android SDK v5: enable, disable and Google DMA third-party sharing. */
	ADJUST("adjust"),

	/** Branch Android SDK 5: attribution level and DMA parameters. */
	BRANCH("branch"),

	/** Singular Android SDK: initialization, tracking and data sharing. */
	SINGULAR("singular"),

	/** PostHog Android SDK: event capture opt-in and opt-out. */
	POSTHOG("posthog"),
	;

	companion object {
		/** The integration with this [id], matched exactly, or `null` for an unknown id. */
		fun fromId(id: String): AutomaticIntegration? = entries.firstOrNull { it.id == id }
	}
}
