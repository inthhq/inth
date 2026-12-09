package com.inth.android

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.inth.android.integrations.AutomaticIntegrations
import com.inth.android.integrations.SingularCredentials
import com.inth.core.AutomaticIntegration
import com.inth.core.ConsentCore
import com.inth.core.Inth
import com.inth.core.InthInternalApi
import com.inth.core.InthProjectUrl
import com.inth.core.NativeConfig
import com.inth.core.UnclaimedSandboxInReleaseBuildException
import com.inth.core.gpp.GppMspaMode
import com.inth.core.gpp.GppOptions
import com.inth.core.iab.IabConfiguration
import com.inth.core.model.ConsentCategory
import com.inth.core.model.KernelError
import com.inth.core.session.PolicyHttpTransport
import com.inth.core.session.PolicyTransport
import com.inth.core.spi.Clock
import com.inth.core.spi.TaskExecutor
import com.inth.core.transport.InthProtocol
import com.inth.core.transport.InthTransport
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Android wiring for Inth: encrypted storage, HTTP client speaking schema-3 `/v1/consent/`
 * routes, foreground replay, and reachability recovery.
 */
object InthAndroid {
	private const val TAG = "inth"

	const val META_PROJECT_URL = "com.inth.PROJECT_URL"
	@Deprecated("Use META_PROJECT_URL instead.", replaceWith = ReplaceWith("META_PROJECT_URL"))
	const val META_BACKEND_URL = "com.inth.BACKEND_URL"
	const val META_BUNDLED_POLICY = "com.inth.POLICY_RESOURCE"
	const val META_DRY_RUN = "com.inth.DRY_RUN"
	const val META_ALLOW_UNCLAIMED_SANDBOX = "com.inth.ALLOW_UNCLAIMED_SANDBOX"
	const val META_POLICY_RULES = "com.inth.POLICY_RULES"
	const val META_BACKEND_PROPERTY = "com.inth.BACKEND_PROPERTY"
	const val META_CATEGORIES = "com.inth.CATEGORIES"
	const val META_IAB_CMP_ID = "com.inth.IAB_CMP_ID"
	const val META_IAB_CMP_VERSION = "com.inth.IAB_CMP_VERSION"
	const val META_IAB_PUBLISHER_COUNTRY_CODE = "com.inth.IAB_PUBLISHER_COUNTRY_CODE"
	const val META_IAB_CONSENT_SCREEN = "com.inth.IAB_CONSENT_SCREEN"
	const val META_GPP = "com.inth.GPP"
	const val META_GPP_MSPA_MODE = "com.inth.GPP_MSPA_MODE"
	const val META_GPP_OPT_OUT_CATEGORIES = "com.inth.GPP_OPT_OUT_CATEGORIES"
	const val GPP_NO_OPT_OUT_CATEGORIES = "none"
	const val META_GPP_TCF = "com.inth.GPP_TCF"
	const val META_GPC = "com.inth.FORCE_GPC"
	const val META_VENDORS = "com.inth.VENDORS"
	/** Comma-separated [AutomaticIntegration] ids, such as `firebaseAnalytics,appsFlyer`. */
	const val META_INTEGRATIONS = "com.inth.INTEGRATIONS"
	/** Singular SDK key, for the automatic Singular integration, which initializes Singular. */
	const val META_SINGULAR_SDK_KEY = "com.inth.SINGULAR_SDK_KEY"
	/** Singular SDK secret, for the automatic Singular integration. */
	const val META_SINGULAR_SDK_SECRET = "com.inth.SINGULAR_SDK_SECRET"

	@Volatile
	private var foregroundObserver: InthForegroundObserver? = null

	@Volatile
	private var reachability: InthReachability? = null

	private val background = Executors.newSingleThreadExecutor { runnable ->
		Thread(runnable, "inth-io").apply { isDaemon = true }
	}

	internal val worker = TaskExecutor { task -> background.execute(task) }

	/**
	 * Build platform capabilities, install the schema-3 policy transport, and start the core.
	 */
	fun install(
		context: Context,
		config: NativeConfig,
		clock: Clock = Clock.SYSTEM,
		observeForeground: Boolean = true,
		observeReachability: Boolean = true,
		logger: (KernelError) -> Unit = defaultLogger,
	): ConsentCore {
		if (Inth.current != null) {
			return start(context, config, PolicyTransport.NONE, clock, observeForeground, observeReachability, logger)
		}
		val checked = checkedConfig(config, isDebuggable(context), enforceProjectUrl = true, context.packageName)
		val transport = buildHttpTransport(checked)
		return start(context, checked, transport, clock, observeForeground, observeReachability, logger)
	}

	/** [install] with a caller-supplied schema-3 [PolicyTransport] for tests and local fixtures. */
	@InthInternalApi
	fun install(
		context: Context,
		config: NativeConfig,
		policyTransport: PolicyTransport,
		clock: Clock = Clock.SYSTEM,
		observeForeground: Boolean = true,
		observeReachability: Boolean = true,
		logger: (KernelError) -> Unit = defaultLogger,
	): ConsentCore {
		if (Inth.current != null) {
			return start(context, config, policyTransport, clock, observeForeground, observeReachability, logger)
		}
		val checked = checkedConfig(config, isDebuggable(context), enforceProjectUrl = false, context.packageName)
		return start(context, checked, policyTransport, clock, observeForeground, observeReachability, logger)
	}

	/** Compatibility overload kept only for existing tests passing legacy [InthTransport]. */
	@Deprecated("Use install(context, config, policyTransport = ...) for schema-3 policies.")
	@InthInternalApi
	fun install(
		context: Context,
		config: NativeConfig,
		transport: InthTransport,
		clock: Clock = Clock.SYSTEM,
		observeForeground: Boolean = true,
		observeReachability: Boolean = true,
		logger: (KernelError) -> Unit = defaultLogger,
	): ConsentCore {
		if (Inth.current != null) {
			return startLegacy(context, config, transport, clock, observeForeground, observeReachability, logger)
		}
		val checked = checkedConfig(config, isDebuggable(context), enforceProjectUrl = false, context.packageName)
		return startLegacy(context, checked, transport, clock, observeForeground, observeReachability, logger)
	}

	private fun buildHttpTransport(config: NativeConfig): PolicyHttpTransport {
		val headers = buildMap {
			putAll(InthProtocol.protocolHeaders(config.sdkVersion, config.platform))
			InthProtocol.vendorScopeHeaderValue(config.vendors)?.let { put(InthProtocol.VENDOR_SCOPE_HEADER, it) }
			putAll(config.extraHeaders)
		}
		return PolicyHttpTransport(
			httpClient = InthHttpClient(),
			projectUrl = config.projectUrl,
			headers = headers,
			testContext = config.testContext,
		)
	}

	private val defaultLogger: (KernelError) -> Unit = { error -> Log.w(TAG, "${error.code}: ${error.message}") }

	internal fun isDebuggable(context: Context): Boolean =
		(context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

	internal fun checkedConfig(
		config: NativeConfig,
		debuggable: Boolean,
		enforceProjectUrl: Boolean,
		applicationId: String? = null,
	): NativeConfig {
		check(!config.dryRun || debuggable) { DRY_RUN_IN_RELEASE }
		val withProperty = config.copy(property = config.property?.takeIf { it.isNotBlank() } ?: applicationId)
		val checked = if (!enforceProjectUrl) {
			withProperty
		} else {
			withProperty.copy(projectUrl = InthProjectUrl.normalize(config.projectUrl, relaxed = config.dryRun))
		}
		if (!debuggable && !config.allowUnclaimedSandbox && InthProjectUrl.isTemporarySandbox(checked.projectUrl)) {
			throw UnclaimedSandboxInReleaseBuildException(java.net.URI(checked.projectUrl.trim()).host.lowercase())
		}
		return checked
	}

	internal const val DRY_RUN_IN_RELEASE =
		"dryRun is for development and CI and cannot run in a release build. " +
			"Remove dryRun (NativeConfig.dryRun or the com.inth.DRY_RUN meta-data) from release builds."

	private fun start(
		context: Context,
		config: NativeConfig,
		policyTransport: PolicyTransport,
		clock: Clock,
		observeForeground: Boolean,
		observeReachability: Boolean,
		logger: (KernelError) -> Unit,
	): ConsentCore {
		val appContext = context.applicationContext
		val executor = worker
		alreadyInstalled(config)?.let { existing ->
			registerObservers(appContext, executor, observeForeground, observeReachability)
			return existing
		}
		val store = InthStores.create(appContext)
		val core = Inth.bootstrap(
			config = config,
			store = store,
			clock = clock,
			policyTransport = policyTransport,
			executor = executor,
			logger = logger,
		)
		// A category used at runtime but never declared is a debug-build warning, as on the web.
		if (isDebuggable(appContext)) core.developmentWarning = { Log.w(TAG, it) }
		// A release build refused a sandbox URL in checkedConfig. Here `/init` says whether the
		// project is still unclaimed: log it once (a debug or preview build), never block consent.
		core.warnWhileUnclaimed { Log.w(TAG, it) }
		registerObservers(appContext, executor, observeForeground, observeReachability)
		// Vendor SDKs listed in the configuration are connected without app code. A missing
		// SDK logs a warning and is skipped; nothing here stops consent from starting.
		AutomaticIntegrations.start(appContext, core, config.automaticIntegrations) { singularCredentials(appContext) }
		return core
	}

	private fun singularCredentials(context: Context): SingularCredentials? {
		val bundle = try {
			context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
		} catch (error: PackageManager.NameNotFoundException) {
			null
		}
		return singularCredentials { key -> InthManifestValue.raw(bundle, key) }
	}

	internal fun singularCredentials(read: (String) -> Any?): SingularCredentials? {
		val key = InthManifestValue.string(read(META_SINGULAR_SDK_KEY)) ?: return null
		val secret = InthManifestValue.string(read(META_SINGULAR_SDK_SECRET)) ?: return null
		return SingularCredentials(key, secret)
	}

	private fun startLegacy(
		context: Context,
		config: NativeConfig,
		transport: InthTransport,
		clock: Clock,
		observeForeground: Boolean,
		observeReachability: Boolean,
		logger: (KernelError) -> Unit,
	): ConsentCore {
		val appContext = context.applicationContext
		val executor = worker
		alreadyInstalled(config)?.let { existing ->
			registerObservers(appContext, executor, observeForeground, observeReachability)
			return existing
		}
		val store = InthStores.create(appContext)
		@Suppress("DEPRECATION")
		val core = Inth.bootstrap(
			config = config,
			store = store,
			clock = clock,
			transport = transport,
			executor = executor,
			logger = logger,
		)
		registerObservers(appContext, executor, observeForeground, observeReachability)
		return core
	}

	/**
	 * The core already installed, if any. A second install keeps it, so no second store is
	 * opened over the same files, and says so when its configuration would have differed.
	 */
	private fun alreadyInstalled(config: NativeConfig): ConsentCore? {
		val existing = Inth.current ?: return null
		if (existing.config.projectUrl != config.projectUrl || existing.config.iab != config.iab ||
			existing.config.consentCategories != config.consentCategories || existing.config.gpp != config.gpp ||
			existing.config.automaticIntegrations != config.automaticIntegrations
		) {
			Log.w(TAG, "Inth is already installed; this install's configuration is ignored. Call Inth.uninstall() first to change it.")
		}
		return existing
	}

	private fun registerObservers(
		appContext: Context,
		executor: TaskExecutor,
		observeForeground: Boolean,
		observeReachability: Boolean,
	) {
		if (observeForeground) {
			registerOnce({ foregroundObserver != null }, ::onMainThread) {
				val observer = InthForegroundObserver(executor)
				foregroundObserver = observer
				androidx.lifecycle.ProcessLifecycleOwner.get().lifecycle.addObserver(observer)
			}
		}
		if (observeReachability) {
			registerOnce({ reachability != null }, ::onMainThread) {
				reachability = InthReachability.register(appContext) { onNetworkGained(executor) }
			}
		}
	}

	/**
	 * Run [register] on the main thread unless something is registered by then. The check is
	 * made again where it runs: two installs off the main thread can both pass the first one
	 * before either posted block runs.
	 */
	internal fun registerOnce(isRegistered: () -> Boolean, onMain: (() -> Unit) -> Unit, register: () -> Unit) {
		if (isRegistered()) return
		onMain { if (!isRegistered()) register() }
	}

	internal fun awaitWorkerIdle() {
		background.submit {}.get()
	}

	internal fun onNetworkGained(executor: TaskExecutor) {
		executor.execute { Inth.flushPending() }
		Inth.refresh()
	}

	/** Start Inth from manifest metadata (`com.inth.PROJECT_URL`, or legacy `com.inth.BACKEND_URL`). */
	fun bootstrap(context: Context) {
		when (val declared = checkedDeclaration(context)) {
			DeclaredConfig.None ->
				Log.i(TAG, "no $META_PROJECT_URL meta-data declared; Inth stays inactive until InthAndroid.install")
			is DeclaredConfig.Refused -> Log.e(TAG, declared.reason)
			is DeclaredConfig.Valid -> start(
				context, declared.config, buildHttpTransport(declared.config),
				Clock.SYSTEM, observeForeground = true, observeReachability = true, logger = defaultLogger,
			)
		}
	}

	fun configFrom(context: Context): NativeConfig? = when (val declared = checkedDeclaration(context)) {
		DeclaredConfig.None -> null
		is DeclaredConfig.Refused -> {
			Log.e(TAG, declared.reason)
			null
		}
		is DeclaredConfig.Valid -> declared.config
	}

	internal sealed interface DeclaredConfig {
		data object None : DeclaredConfig
		data class Valid(val config: NativeConfig) : DeclaredConfig
		data class Refused(val reason: String) : DeclaredConfig
	}

	private fun checkedDeclaration(context: Context): DeclaredConfig {
		val bundle = try {
			context.packageManager
				.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
				.metaData
		} catch (error: PackageManager.NameNotFoundException) {
			null
		} ?: return DeclaredConfig.None

		return checkedDeclaration(
			read = { key -> InthManifestValue.raw(bundle, key) },
			readAsset = { _ -> null },
			debuggable = isDebuggable(context),
			applicationId = context.packageName,
		)
	}

	internal fun checkedDeclaration(
		read: (String) -> Any?,
		readAsset: (String) -> String?,
		debuggable: Boolean,
		applicationId: String? = null,
	): DeclaredConfig {
		val declared = declaredConfig(read, readAsset)
		if (declared !is DeclaredConfig.Valid) return declared
		return try {
			DeclaredConfig.Valid(checkedConfig(declared.config, debuggable, enforceProjectUrl = true, applicationId))
		} catch (error: IllegalStateException) {
			DeclaredConfig.Refused("${error.message} Inth stays inactive.")
		} catch (error: IllegalArgumentException) {
			@Suppress("DEPRECATION")
			val key = if (InthManifestValue.string(read(META_PROJECT_URL)) != null) META_PROJECT_URL else META_BACKEND_URL
			DeclaredConfig.Refused("$key refused: ${error.message} Inth stays inactive.")
		}
	}

	private val retiredKeys = mapOf(
		"com.inth.MODE" to "com.inth.MODE is no longer read. For development and CI set $META_DRY_RUN to true. In production keep $META_PROJECT_URL.",
		"com.inth.BACKEND_INIT_URL" to "com.inth.BACKEND_INIT_URL is no longer read and has no replacement. Policy is fetched from $META_PROJECT_URL.",
		META_POLICY_RULES to "$META_POLICY_RULES is retired: policies are resolved by the Inth backend and never compiled on the device.",
		META_BUNDLED_POLICY to "$META_BUNDLED_POLICY is retired: policies are resolved by the Inth backend.",
	)

	internal fun configFrom(read: (String) -> Any?, readAsset: (String) -> String?): NativeConfig? =
		(declaredConfig(read, readAsset) as? DeclaredConfig.Valid)?.config

	internal fun declaredConfig(read: (String) -> Any?, @Suppress("UNUSED_PARAMETER") readAsset: (String) -> String?): DeclaredConfig {
		retiredKeys.entries.firstOrNull { read(it.key) != null }?.let { retired ->
			return DeclaredConfig.Refused("${retired.value} Remove the key. Inth stays inactive.")
		}
		@Suppress("DEPRECATION")
		val projectUrl = InthManifestValue.string(read(META_PROJECT_URL))
			?: InthManifestValue.string(read(META_BACKEND_URL))
			?: return DeclaredConfig.None
		return DeclaredConfig.Valid(
			NativeConfig(
				projectUrl = projectUrl,
				dryRun = InthManifestValue.boolean(read(META_DRY_RUN)) == true,
				allowUnclaimedSandbox = InthManifestValue.boolean(read(META_ALLOW_UNCLAIMED_SANDBOX)) == true,
				property = InthManifestValue.string(read(META_BACKEND_PROPERTY)),
				consentCategories = declaredCategories(read(META_CATEGORIES)),
				vendors = declaredVendors(read(META_VENDORS)),
				iab = when (val declared = declaredIab(read)) {
					is DeclaredIab.Valid -> declared.configuration
					is DeclaredIab.Invalid -> {
						Log.e(TAG, "IAB meta-data refused: ${declared.reason}")
						null
					}
					DeclaredIab.None -> null
				},
				detectedGpc = InthManifestValue.boolean(read(META_GPC)),
				gpp = declaredGpp(read),
				automaticIntegrations = declaredIntegrations(read(META_INTEGRATIONS)),
			),
		)
	}

	/** Unknown ids already reported, so each is logged once per process. */
	private val reportedUnknownIntegrations = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

	/**
	 * Parse `com.inth.INTEGRATIONS`: comma-separated [AutomaticIntegration] ids, matched
	 * exactly, spaces trimmed. An unknown id is logged once and ignored.
	 */
	internal fun declaredIntegrations(
		raw: Any?,
		warn: (String) -> Unit = { Log.w(TAG, it) },
	): Set<AutomaticIntegration> {
		val text = InthManifestValue.string(raw) ?: return emptySet()
		val declared = LinkedHashSet<AutomaticIntegration>()
		for (entry in text.split(',').map { it.trim() }.filter { it.isNotEmpty() }) {
			val integration = AutomaticIntegration.fromId(entry)
			if (integration != null) {
				declared += integration
			} else if (reportedUnknownIntegrations.add(entry)) {
				warn(
					"$META_INTEGRATIONS names an unknown integration, \"$entry\", which is ignored. " +
						"Known ids: ${AutomaticIntegration.entries.joinToString { it.id }}.",
				)
			}
		}
		return declared
	}

	internal fun declaredGpp(read: (String) -> Any?): GppOptions? {
		if (InthManifestValue.boolean(read(META_GPP)) != true) return null
		return GppOptions(
			mspaMode = GppMspaMode.fromWireName(InthManifestValue.string(read(META_GPP_MSPA_MODE))?.trim()),
			optOutCategories = declaredGppOptOutCategories(read(META_GPP_OPT_OUT_CATEGORIES)),
			tcf = InthManifestValue.boolean(read(META_GPP_TCF)) ?: true,
		)
	}

	internal fun declaredGppOptOutCategories(raw: Any?): List<ConsentCategory>? {
		if (raw == null) return null
		val text = raw.toString().trim()
		if (text.isEmpty() || text.equals(GPP_NO_OPT_OUT_CATEGORIES, ignoreCase = true)) return emptyList()
		return text.split(',').mapNotNull { ConsentCategory.fromWireName(it.trim()) }.distinct()
	}

	internal sealed interface DeclaredIab {
		data object None : DeclaredIab
		data class Valid(val configuration: IabConfiguration) : DeclaredIab
		data class Invalid(val reason: String) : DeclaredIab
	}

	internal fun declaredIab(read: (String) -> Any?): DeclaredIab {
		val keys = listOf(META_IAB_CMP_ID, META_IAB_CMP_VERSION, META_IAB_PUBLISHER_COUNTRY_CODE, META_IAB_CONSENT_SCREEN)
		if (keys.all { read(it) == null }) return DeclaredIab.None
		fun integer(key: String): Int? = InthManifestValue.string(read(key))?.toIntOrNull()

		val cmpId = integer(META_IAB_CMP_ID)
		if (cmpId == null || cmpId !in 2..4095) {
			return DeclaredIab.Invalid("$META_IAB_CMP_ID must be your registered CMP ID, a whole number from 2 to 4095.")
		}
		val cmpVersion = integer(META_IAB_CMP_VERSION)
		if (cmpVersion == null || cmpVersion !in 0..4095) {
			return DeclaredIab.Invalid("$META_IAB_CMP_VERSION must be a whole number from 0 to 4095.")
		}
		val country = InthManifestValue.string(read(META_IAB_PUBLISHER_COUNTRY_CODE))?.uppercase(Locale.ROOT)
		if (country == null || country.length != 2 || !country.all { it in 'A'..'Z' }) {
			return DeclaredIab.Invalid("$META_IAB_PUBLISHER_COUNTRY_CODE must be a two-letter country code.")
		}
		val consentScreen = if (read(META_IAB_CONSENT_SCREEN) == null) 1 else integer(META_IAB_CONSENT_SCREEN)
		if (consentScreen == null || consentScreen !in 0..63) {
			return DeclaredIab.Invalid("$META_IAB_CONSENT_SCREEN must be a whole number from 0 to 63.")
		}
		return DeclaredIab.Valid(
			IabConfiguration(
				cmpId = cmpId,
				cmpVersion = cmpVersion,
				publisherCountryCode = country,
				consentScreen = consentScreen,
			),
		)
	}

	internal fun declaredCategories(raw: Any?): List<ConsentCategory>? =
		InthManifestValue.string(raw)
			?.split(',')
			?.mapNotNull { ConsentCategory.fromWireName(it.trim()) }
			?.takeIf { it.isNotEmpty() }

	internal fun declaredVendors(raw: Any?): List<Int>? =
		InthManifestValue.string(raw)
			?.split(',')
			?.mapNotNull { entry -> entry.trim().toIntOrNull()?.takeIf { it > 0 } }
			?.distinct()
			?.takeIf { it.isNotEmpty() }

	private fun onMainThread(block: () -> Unit) {
		if (Looper.myLooper() == Looper.getMainLooper()) {
			block()
		} else {
			Handler(Looper.getMainLooper()).post(block)
		}
	}
}
