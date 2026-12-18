package com.inth.android.integrations

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.inth.core.AutomaticIntegration
import com.inth.core.ConsentCore
import com.inth.core.Inth
import com.inth.core.Subscription
import java.lang.reflect.Constructor
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Vendor class and member names the automatic integrations look up at runtime.
 *
 * Inth has no compile-time dependency on any of these SDKs. `consumer-rules.pro` keeps
 * exactly these names in a minified app; change both together.
 */
internal object VendorNames {
	const val FIREBASE_ANALYTICS = "com.google.firebase.analytics.FirebaseAnalytics"
	const val FIREBASE_CONSENT_TYPE = "com.google.firebase.analytics.FirebaseAnalytics\$ConsentType"
	const val FIREBASE_CONSENT_STATUS = "com.google.firebase.analytics.FirebaseAnalytics\$ConsentStatus"
	const val APPS_FLYER_LIB = "com.appsflyer.AppsFlyerLib"
	const val APPS_FLYER_CONSENT = "com.appsflyer.AppsFlyerConsent"
	const val APPS_FLYER_7_CONSENT = "com.appsflyer.share.AppsFlyerConsent"
	const val ADJUST = "com.adjust.sdk.Adjust"
	const val ADJUST_THIRD_PARTY_SHARING = "com.adjust.sdk.AdjustThirdPartySharing"
	const val BRANCH = "io.branch.referral.Branch"
	const val BRANCH_ATTRIBUTION_LEVEL = "io.branch.referral.Defines\$BranchAttributionLevel"
	const val SINGULAR = "com.singular.sdk.Singular"
	const val SINGULAR_CONFIG = "com.singular.sdk.SingularConfig"
	const val POSTHOG = "com.posthog.PostHog"
}

/** Finds a vendor class by name, or answers `null` when the app does not include it. */
internal fun interface VendorClasses {
	fun find(name: String): Class<*>?

	companion object {
		/** `Class.forName` against the class loader that loaded Inth, which is the app's. */
		val APP = VendorClasses { name ->
			try {
				Class.forName(name, false, VendorClasses::class.java.classLoader)
			} catch (_: ClassNotFoundException) {
				null
			} catch (_: LinkageError) {
				null
			}
		}
	}
}

/** The Singular SDK key and secret, read from `com.inth.SINGULAR_SDK_KEY` and `com.inth.SINGULAR_SDK_SECRET`. */
internal data class SingularCredentials(val sdkKey: String, val sdkSecret: String)

/** Why a vendor could not be connected; the message is the warning that is logged. */
internal class VendorUnavailable(message: String) : Exception(message)

/** When a vendor is connected relative to the app's own startup. */
internal enum class ConnectTiming {
	/** At install: the vendor queues calls made before its own initialization. */
	AT_INSTALL,

	/** After `Application.onCreate`, before the first activity starts, once the app has set the vendor up. */
	AFTER_APPLICATION_CREATE,
}

internal val AutomaticIntegration.timing: ConnectTiming
	get() = when (this) {
		// Adjust queues `enable`, `disable` and third-party sharing made before `initSdk`
		// and applies them at startup, so the first session follows consent.
		AutomaticIntegration.ADJUST -> ConnectTiming.AT_INSTALL
		// The others need the instance the app creates in `Application.onCreate`
		// (`FirebaseApp`, `AppsFlyerLib.init`, `Branch.getAutoInstance`), and Singular
		// must not start before the app finished launching.
		else -> ConnectTiming.AFTER_APPLICATION_CREATE
	}

internal val AutomaticIntegration.vendorName: String
	get() = when (this) {
		AutomaticIntegration.FIREBASE_ANALYTICS -> "Firebase Analytics"
		AutomaticIntegration.APPS_FLYER -> "AppsFlyer"
		AutomaticIntegration.ADJUST -> "Adjust"
		AutomaticIntegration.BRANCH -> "Branch"
		AutomaticIntegration.SINGULAR -> "Singular"
		AutomaticIntegration.POSTHOG -> "PostHog"
	}

/**
 * One installed core's automatic integrations.
 *
 * [connect] looks one vendor SDK up through [classes] and, if it is there, builds the
 * same helper the manual integration documents, with calls that reach the SDK by
 * reflection. Mapping, ordering and start and stop behavior are the helper's. A missing
 * or unsupported SDK logs one warning and is skipped; nothing here throws to the app.
 * Connected helpers stay open until [close].
 *
 * @param context The application context passed to vendor calls that take one. `null`
 * only in JVM tests, whose fake vendors ignore it.
 */
internal class AutomaticIntegrationSession(
	val core: ConsentCore,
	private val context: Context?,
	private val classes: VendorClasses = VendorClasses.APP,
	private val singularCredentials: () -> SingularCredentials? = { null },
	private val warn: (String, Throwable?) -> Unit = { message, error -> Log.w(TAG, message, error) },
) : AutoCloseable {
	private val lock = Any()
	private val helpers = LinkedHashMap<AutomaticIntegration, AutoCloseable>()
	private var closed = false

	/** The helpers connected so far, by integration. */
	val connected: Map<AutomaticIntegration, AutoCloseable>
		get() = synchronized(lock) { LinkedHashMap(helpers) }

	/**
	 * Connect [integration] unless it is connected already.
	 *
	 * @return The helper, or `null` when the SDK is missing, unsupported or failed to
	 * apply consent at construction; each case logs one warning.
	 */
	fun connect(integration: AutomaticIntegration): AutoCloseable? {
		synchronized(lock) {
			if (closed) return null
			helpers[integration]?.let { return it }
		}
		val helper = try {
			build(integration)
		} catch (unavailable: VendorUnavailable) {
			warn("Automatic integration ${integration.id} is off: ${unavailable.message}", null)
			return null
		} catch (error: Exception) {
			warn("Automatic integration ${integration.id} could not connect ${integration.vendorName} and is off.", error)
			return null
		} catch (error: LinkageError) {
			warn("Automatic integration ${integration.id} could not load ${integration.vendorName} and is off.", error)
			return null
		}
		val keep = synchronized(lock) {
			if (closed || helpers.containsKey(integration)) false else {
				helpers[integration] = helper
				true
			}
		}
		if (!keep) {
			closeQuietly(integration, helper)
			return synchronized(lock) { helpers[integration] }
		}
		return helper
	}

	private fun build(integration: AutomaticIntegration): AutoCloseable {
		val reflect = Reflect(classes, integration)
		val onError: (Exception) -> Unit = { error ->
			warn("Automatic integration ${integration.id} could not update ${integration.vendorName}.", error)
		}
		val eea = { GoogleDmaRegion.isEea(core) }
		return when (integration) {
			AutomaticIntegration.FIREBASE_ANALYTICS -> firebaseAnalytics(reflect, onError)
			AutomaticIntegration.APPS_FLYER -> appsFlyer(reflect, eea, onError)
			AutomaticIntegration.ADJUST -> adjust(reflect, eea, onError)
			AutomaticIntegration.BRANCH -> branch(reflect, eea, onError)
			AutomaticIntegration.SINGULAR -> singular(reflect, onError)
			AutomaticIntegration.POSTHOG -> posthog(reflect, onError)
		}
	}

	/**
	 * Firebase: `FirebaseAnalytics.getInstance(Context)`, then `setConsent` with the four
	 * Consent Mode v2 types and `setAnalyticsCollectionEnabled`, through
	 * [FirebaseAnalyticsIntegration].
	 */
	private fun firebaseAnalytics(reflect: Reflect, onError: (Exception) -> Unit): AutoCloseable {
		val analytics = reflect.type(VendorNames.FIREBASE_ANALYTICS)
		val typeClass = reflect.type(VendorNames.FIREBASE_CONSENT_TYPE)
		val statusClass = reflect.type(VendorNames.FIREBASE_CONSENT_STATUS)
		val getInstance = reflect.method(analytics, "getInstance", Context::class.java)
		val setConsent = reflect.method(analytics, "setConsent", Map::class.java)
		val setCollectionEnabled = reflect.method(analytics, "setAnalyticsCollectionEnabled", Boolean::class.javaPrimitiveType!!)
		val analyticsStorage = reflect.constant(typeClass, "ANALYTICS_STORAGE")
		val adStorage = reflect.constant(typeClass, "AD_STORAGE")
		val adUserData = reflect.constant(typeClass, "AD_USER_DATA")
		val adPersonalization = reflect.constant(typeClass, "AD_PERSONALIZATION")
		val granted = reflect.constant(statusClass, "GRANTED")
		val denied = reflect.constant(statusClass, "DENIED")
		val instance = getInstance.call(null, context)
			?: throw VendorUnavailable("FirebaseAnalytics.getInstance returned null. Check the Firebase setup.")
		fun status(value: Boolean) = if (value) granted else denied
		return FirebaseAnalyticsIntegration(
			core = core,
			setConsent = { consent ->
				setConsent.call(
					instance,
					linkedMapOf(
						analyticsStorage to status(consent.analyticsStorage),
						adStorage to status(consent.adStorage),
						adUserData to status(consent.adUserData),
						adPersonalization to status(consent.adPersonalization),
					),
				)
			},
			setCollectionEnabled = { enabled -> setCollectionEnabled.call(instance, enabled) },
			onError = onError,
		)
	}

	/**
	 * AppsFlyer SDK 6: `AppsFlyerLib.getInstance()`, `setConsentData(AppsFlyerConsent)` with
	 * the 4-argument constructor, `stop(boolean, Context)` and `start(Context)`, through
	 * [AppsFlyerIntegration]. SDK 7 is refused, as the helper documents.
	 */
	private fun appsFlyer(reflect: Reflect, eea: () -> Boolean, onError: (Exception) -> Unit): AutoCloseable {
		val lib = reflect.type(VendorNames.APPS_FLYER_LIB)
		val consentClass = classes.find(VendorNames.APPS_FLYER_CONSENT)
			?: throw VendorUnavailable(
				if (classes.find(VendorNames.APPS_FLYER_7_CONSENT) != null) {
					"AppsFlyer SDK 7 is not supported. The manual helper does not handle SDK 7's " +
						"session-ready listener. Use AppsFlyer SDK 6.16 to 6.x."
				} else {
					"${VendorNames.APPS_FLYER_CONSENT} was not found. Use AppsFlyer SDK 6.16 to 6.x."
				},
			)
		val nullableBoolean = Boolean::class.javaObjectType
		val newConsent = reflect.constructor(consentClass, nullableBoolean, nullableBoolean, nullableBoolean, nullableBoolean)
		val getInstance = reflect.method(lib, "getInstance")
		val setConsentData = reflect.method(lib, "setConsentData", consentClass)
		val stop = reflect.method(lib, "stop", Boolean::class.javaPrimitiveType!!, Context::class.java)
		val start = reflect.method(lib, "start", Context::class.java)
		val instance = getInstance.call(null) ?: throw VendorUnavailable("AppsFlyerLib.getInstance returned null.")
		return AppsFlyerIntegration(
			core = core,
			setConsentData = { consent ->
				setConsentData.call(
					instance,
					newConsent.create(eea(), consent.adUserData, consent.adPersonalization, consent.adStorage),
				)
			},
			stop = { stopped -> stop.call(instance, stopped, context) },
			start = { start.call(instance, context) },
			onError = onError,
		)
	}

	/**
	 * Adjust SDK v5: static `Adjust.enable()`, `Adjust.disable()` and
	 * `Adjust.trackThirdPartySharing(AdjustThirdPartySharing)`, with the `google_dma`
	 * granular options, through [AdjustIntegration]. SDK v4 is refused.
	 */
	private fun adjust(reflect: Reflect, eea: () -> Boolean, onError: (Exception) -> Unit): AutoCloseable {
		val adjust = reflect.type(VendorNames.ADJUST)
		val sharingClass = reflect.type(VendorNames.ADJUST_THIRD_PARTY_SHARING)
		val enable = reflect.methodOrNull(adjust, "enable")
			?: throw VendorUnavailable("Adjust.enable() was not found. Use Adjust SDK v5; v4 is not supported.")
		val disable = reflect.method(adjust, "disable")
		val track = reflect.method(adjust, "trackThirdPartySharing", sharingClass)
		val newSharing = reflect.constructor(sharingClass, Boolean::class.javaObjectType)
		val string = String::class.java
		val addGranularOption = reflect.method(sharingClass, "addGranularOption", string, string, string)
		fun flag(value: Boolean) = if (value) "1" else "0"
		return AdjustIntegration(
			core = core,
			enable = { enable.call(null) },
			disable = { disable.call(null) },
			trackThirdPartySharing = { consent ->
				val sharing = newSharing.create(consent.adUserData)
				addGranularOption.call(sharing, "google_dma", "eea", flag(eea()))
				addGranularOption.call(sharing, "google_dma", "ad_personalization", flag(consent.adPersonalization))
				addGranularOption.call(sharing, "google_dma", "ad_user_data", flag(consent.adUserData))
				track.call(null, sharing)
			},
			onError = onError,
		)
	}

	/**
	 * Branch SDK 5: `Branch.getInstance()`,
	 * `setConsumerProtectionAttributionLevel(Defines.BranchAttributionLevel)` and
	 * `setDMAParamsForEEA(boolean, boolean, boolean)`, through [BranchIntegration].
	 */
	private fun branch(reflect: Reflect, eea: () -> Boolean, onError: (Exception) -> Unit): AutoCloseable {
		val branch = reflect.type(VendorNames.BRANCH)
		val levelClass = reflect.type(VendorNames.BRANCH_ATTRIBUTION_LEVEL)
		val getInstance = reflect.method(branch, "getInstance")
		val setLevel = reflect.method(branch, "setConsumerProtectionAttributionLevel", levelClass)
		val bool = Boolean::class.javaPrimitiveType!!
		val setDma = reflect.methodOrNull(branch, "setDMAParamsForEEA", bool, bool, bool)
			?: throw VendorUnavailable("Branch.setDMAParamsForEEA was not found. Use Branch Android SDK 5.x.")
		val levels = BranchAttribution.entries.associateWith { reflect.constant(levelClass, it.name) }
		getInstance.call(null) ?: throw VendorUnavailable(
			"Branch is not initialized. Call Branch.getAutoInstance(context) in Application.onCreate.",
		)
		fun instance() = getInstance.call(null) ?: throw IllegalStateException("Branch.getInstance() returned null")
		return BranchIntegration(
			core = core,
			setConsumerProtectionAttributionLevel = { level -> setLevel.call(instance(), levels.getValue(level)) },
			setDMAParamsForEEA = { consent ->
				setDma.call(instance(), eea(), consent.adPersonalization, consent.adUserData)
			},
			onError = onError,
		)
	}

	/**
	 * Singular: `Singular.init(Context, SingularConfig)` with
	 * `new SingularConfig(key, secret).withLimitDataSharing(boolean)`, then the static
	 * `limitDataSharing`, `stopAllTracking`, `resumeAllTracking` and `trackingOptIn`,
	 * through [SingularIntegration], which owns initialization.
	 */
	private fun singular(reflect: Reflect, onError: (Exception) -> Unit): AutoCloseable {
		val singular = reflect.type(VendorNames.SINGULAR)
		val configClass = reflect.type(VendorNames.SINGULAR_CONFIG)
		val bool = Boolean::class.javaPrimitiveType!!
		val init = reflect.method(singular, "init", Context::class.java, configClass)
		val newConfig = reflect.constructor(configClass, String::class.java, String::class.java)
		val withLimitDataSharing = reflect.method(configClass, "withLimitDataSharing", bool)
		val limitDataSharing = reflect.method(singular, "limitDataSharing", bool)
		val stopAllTracking = reflect.method(singular, "stopAllTracking")
		val resumeAllTracking = reflect.method(singular, "resumeAllTracking")
		val trackingOptIn = reflect.method(singular, "trackingOptIn")
		val credentials = singularCredentials() ?: throw VendorUnavailable(
			"Singular needs its SDK key and secret in the com.inth.SINGULAR_SDK_KEY and " +
				"com.inth.SINGULAR_SDK_SECRET meta-data, because Inth initializes Singular.",
		)
		return SingularIntegration(
			core = core,
			start = { limit ->
				val config = withLimitDataSharing.call(newConfig.create(credentials.sdkKey, credentials.sdkSecret), limit)
				init.call(null, context, config) == true
			},
			limitDataSharing = { limit -> limitDataSharing.call(null, limit) },
			stopAllTracking = { stopAllTracking.call(null) },
			resumeAllTracking = { resumeAllTracking.call(null) },
			trackingOptIn = { trackingOptIn.call(null) },
			onError = onError,
		)
	}

	/**
	 * PostHog: static `PostHog.optIn()` and `PostHog.optOut()`, through
	 * [PostHogIntegration].
	 */
	private fun posthog(reflect: Reflect, onError: (Exception) -> Unit): AutoCloseable {
		val posthog = reflect.type(VendorNames.POSTHOG)
		val optIn = reflect.method(posthog, "optIn")
		val optOut = reflect.method(posthog, "optOut")
		return PostHogIntegration(
			core = core,
			optIn = { optIn.call(null) },
			optOut = { optOut.call(null) },
			onError = onError,
		)
	}

	/** Close every helper, which denies or stops each vendor. Safe to call more than once. */
	override fun close() {
		val open = synchronized(lock) {
			closed = true
			helpers.entries.map { it.key to it.value }.also { helpers.clear() }
		}
		for ((integration, helper) in open) closeQuietly(integration, helper)
	}

	private fun closeQuietly(integration: AutomaticIntegration, helper: AutoCloseable) {
		try {
			helper.close()
		} catch (error: Exception) {
			warn("Automatic integration ${integration.id} could not close ${integration.vendorName}.", error)
		}
	}

	internal companion object {
		const val TAG = "inth"
	}
}

/** Reflection lookups that turn a missing class or member into [VendorUnavailable]. */
internal class Reflect(private val classes: VendorClasses, private val integration: AutomaticIntegration) {
	fun type(name: String): Class<*> = classes.find(name) ?: throw VendorUnavailable(
		"the ${integration.vendorName} SDK ($name) is not in this app. Add the SDK, or remove " +
			"${integration.id} from com.inth.INTEGRATIONS or automaticIntegrations.",
	)

	fun methodOrNull(type: Class<*>, name: String, vararg parameters: Class<*>): Method? = try {
		type.getMethod(name, *parameters)
	} catch (_: NoSuchMethodException) {
		null
	}

	fun method(type: Class<*>, name: String, vararg parameters: Class<*>): Method =
		methodOrNull(type, name, *parameters) ?: throw VendorUnavailable(
			"${type.name}.$name(${parameters.joinToString { it.simpleName }}) was not found. " +
				"This ${integration.vendorName} SDK version is not supported.",
		)

	fun constructor(type: Class<*>, vararg parameters: Class<*>): Constructor<*> = try {
		type.getConstructor(*parameters)
	} catch (_: NoSuchMethodException) {
		throw VendorUnavailable(
			"the ${type.name}(${parameters.joinToString { it.simpleName }}) constructor was not found. " +
				"This ${integration.vendorName} SDK version is not supported.",
		)
	}

	/** An enum constant by name, the reflective `Enum.valueOf`. */
	fun constant(type: Class<*>, name: String): Any =
		type.enumConstants?.firstOrNull { (it as Enum<*>).name == name }
			?: throw VendorUnavailable("${type.name}.$name was not found. This ${integration.vendorName} SDK version is not supported.")
}

/** Invoke, rethrowing what the vendor threw rather than the reflection wrapper. */
internal fun Method.call(target: Any?, vararg arguments: Any?): Any? = unwrapped { invoke(target, *arguments) }

internal fun Constructor<*>.create(vararg arguments: Any?): Any = unwrapped { newInstance(*arguments) }

private inline fun <T> unwrapped(block: () -> T): T = try {
	block()
} catch (error: InvocationTargetException) {
	when (val cause = error.cause) {
		is Exception -> throw cause
		// A vendor Error must not escape into the core's publisher; report it as a failure.
		null -> throw IllegalStateException(error)
		else -> throw IllegalStateException(cause)
	}
}

/**
 * The automatic integrations of the installed core.
 *
 * One session at a time. A new core, after `Inth.uninstall()`, closes the previous one.
 * The session is closed when the core is uninstalled, so its vendors are left denied.
 */
internal object AutomaticIntegrations {
	private const val TAG = "inth"
	private val lock = Any()
	// The session holds the application context only, which lives as long as the process.
	@SuppressLint("StaticFieldLeak")
	private var session: AutomaticIntegrationSession? = null
	private var uninstallHook: Subscription? = null

	/** The current session, for tests. */
	internal val current: AutomaticIntegrationSession?
		get() = synchronized(lock) { session }

	/**
	 * Connect [enabled] for [core]: Adjust at once, the others after `Application.onCreate`.
	 */
	fun start(
		context: Context,
		core: ConsentCore,
		enabled: Set<AutomaticIntegration>,
		singularCredentials: () -> SingularCredentials?,
	) {
		if (enabled.isEmpty()) return
		val appContext = context.applicationContext ?: context
		val next = AutomaticIntegrationSession(core, appContext, singularCredentials = singularCredentials)
		val previous = synchronized(lock) {
			val previous = session
			session = next
			uninstallHook?.close()
			uninstallHook = Inth.onUninstall { dropped -> stop(dropped) }
			previous
		}
		previous?.close()
		run(next, enabled) { block -> afterApplicationCreate(appContext, block) }
	}

	/** Connect each integration at its [ConnectTiming], in [AutomaticIntegration] order. */
	internal fun run(
		session: AutomaticIntegrationSession,
		enabled: Set<AutomaticIntegration>,
		later: (() -> Unit) -> Unit,
	) {
		val ordered = AutomaticIntegration.entries.filter { it in enabled }
		ordered.filter { it.timing == ConnectTiming.AT_INSTALL }.forEach { session.connect(it) }
		val deferred = ordered.filter { it.timing == ConnectTiming.AFTER_APPLICATION_CREATE }
		if (deferred.isNotEmpty()) later { deferred.forEach { session.connect(it) } }
	}

	private fun stop(dropped: ConsentCore) {
		val ending = synchronized(lock) {
			val ending = session?.takeIf { it.core === dropped } ?: return
			session = null
			uninstallHook?.close()
			uninstallHook = null
			ending
		}
		ending.close()
	}

	/**
	 * Run [block] once, on the main thread, after `Application.onCreate` returned and
	 * before the first activity starts: whichever comes first of a main-thread post and
	 * the first `onActivityCreated`. Inth's startup initializer runs before
	 * `Application.onCreate`, so a post from it runs after `onCreate` returns, and an
	 * activity's `onCreate` precedes its `onStart`.
	 */
	private fun afterApplicationCreate(context: Context, block: () -> Unit) {
		val ran = AtomicBoolean(false)
		val application = context as? Application
		var callbacks: Application.ActivityLifecycleCallbacks? = null
		val once = {
			callbacks?.let { application?.unregisterActivityLifecycleCallbacks(it) }
			if (ran.compareAndSet(false, true)) {
				try {
					block()
				} catch (error: Exception) {
					Log.w(TAG, "Automatic integrations could not connect.", error)
				}
			}
		}
		if (application != null) {
			callbacks = object : Application.ActivityLifecycleCallbacks {
				override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = once()
				override fun onActivityStarted(activity: Activity) = Unit
				override fun onActivityResumed(activity: Activity) = Unit
				override fun onActivityPaused(activity: Activity) = Unit
				override fun onActivityStopped(activity: Activity) = Unit
				override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
				override fun onActivityDestroyed(activity: Activity) = Unit
			}
			application.registerActivityLifecycleCallbacks(callbacks)
		}
		Handler(Looper.getMainLooper()).post { once() }
	}
}
