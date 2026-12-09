package com.margelo.nitro.inth.nitroui

import android.app.Application
import android.os.Looper
import com.inth.core.ConsentCore
import com.inth.core.Inth
import com.inth.core.Subscription
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.KernelError
import com.inth.core.model.KernelUser
import com.inth.core.webview.WebViewConsentScript
import com.inth.core.webview.WebViewConsentState
import com.inth.nitroui.InthChangePump
import com.inth.nitroui.InthEventSink
import com.inth.nitroui.InthIdentityTokenRefreshBridge
import com.inth.nitroui.InthNativeUi
import com.inth.nitroui.InthNitroActivityInitializer
import com.inth.nitroui.InthNitroBootstrap
import com.inth.nitroui.InthPayload
import com.inth.nitroui.InthPolicyGateStore
import com.inth.nitroui.InthTracking
import com.inth.nitroui.OverridesRead
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.core.createMainHandler
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

/**
 * The `InthNitro` HybridObject on Android: implements `HybridInthNitroSpec` generated
 * by Nitrogen and forwards call for call to the Kotlin consent core and `InthNativeUi`.
 */
class HybridInthNitro : HybridInthNitroSpec(), AutoCloseable {
	private val mainHandler = createMainHandler()
	private val eventSink = InthEventSink(this::publish)
	private val pump = InthChangePump(sink = eventSink)

	private val snapshotObserver: (ConsentSnapshot) -> Unit = pump::onSnapshot
	private val errorObserver: (KernelError) -> Unit = pump::onError

	private var snapshotSubscription: Subscription? = null
	private var errorSubscription: Subscription? = null

	private val listeners = ConcurrentHashMap<String, CopyOnWriteArrayList<Callback<(String) -> Unit>>>()
	private val appActiveRemovers = CopyOnWriteArrayList<() -> Unit>()

	@Volatile
	private var disposed = false

	@Volatile
	private var followed: ConsentCore? = null

	@Volatile
	private var cachedGateStore: InthPolicyGateStore? = null

	private fun getGateStore(): InthPolicyGateStore? {
		cachedGateStore?.let { return it }
		val context = InthNitroActivityInitializer.applicationContext ?: return null
		return synchronized(this) {
			cachedGateStore ?: InthPolicyGateStore.create(context).also { cachedGateStore = it }
		}
	}

	init {
		RuntimeResources.register(this)
		InthIdentityTokenRefreshBridge.shared.attach(eventSink)
		subscribeToCore()
	}

	// MARK: - Synchronous reads

	override fun getBootstrap(): String {
		ensureCore()
		return InthPayload.bootstrap(
			snapshot = Inth.snapshot(),
			hasStoredSnapshot = Inth.hasStoredSnapshot,
		)
	}

	override fun getSnapshot(): String {
		ensureCore()
		val core = Inth.current
		val (snapshot, additions) = InthPayload.consistently({ Inth.snapshot() }) {
			Triple(
				core?.iabConsent to core?.iabCustomVendors().orEmpty(),
				core?.iabAcceptAllChoices(),
				core?.iabPresentation(),
			)
		}
		return InthPayload.snapshot(
			snapshot,
			fallbackLanguage = deviceLanguage(),
			iabConsent = additions.first.first,
			iabAcceptAll = additions.second,
			iabPresentation = additions.third,
			iabCustomVendors = additions.first.second,
		)
	}

	override fun getWebViewConsent(): String {
		ensureCore()
		val core = Inth.current
		val state = if (core != null) WebViewConsentState.from(core) else WebViewConsentState.from(Inth.snapshot(), null)
		return "{\"state\":${state.toJson()},\"token\":\"${WebViewConsentScript.newToken()}\"," +
			"\"key\":\"${WebViewConsentScript.newToken()}\"}"
	}

	override fun getTrackingAuthorization(): String =
		InthPayload.trackingAuthorization(InthTracking.status)

	override fun isAppActive(): Boolean = InthNitroActivityInitializer.isAppActive

	override fun dismissNotice() {
		if (ensureCore()) {
			Inth.dismissNotice()
		}
	}

	override fun registerConsentCategories(categories: String) {
		val parsed = InthPayload.parseCategoryList(categories) ?: return
		if (ensureCore()) {
			Inth.current?.registerConsentCategories(parsed)
		}
	}

	// TalkBack has no screen-change notice to post from here, so both speak the message.
	override fun announceForAccessibility(message: String) = announce(message)

	override fun announceScreenChange(message: String) = announce(message)

	private fun announce(message: String) {
		if (message.isEmpty()) return
		onMain {
			InthNitroActivityInitializer.currentActivity?.window?.decorView?.announceForAccessibility(message)
		}
	}

	// MARK: - Async consent commands

	override fun commit(intent: String): Promise<String> {
		val parsed = InthPayload.parseCommitIntent(intent)
			?: return Promise.resolved(InthPayload.invalidIntent(intent))
		val core = if (ensureCore()) Inth.current else null
		if (core == null) {
			return Promise.resolved(InthPayload.notBootstrapped())
		}
		return try {
			Promise.resolved(InthPayload.commit(intent, core))
		} catch (error: Exception) {
			Promise.rejected(codedError(REJECT_COMMIT, error.message ?: "Commit failed", error))
		}
	}

	override fun setOverrides(overrides: String): Promise<Unit> {
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		return when (val read = InthPayload.parseOverrides(overrides, Inth.snapshot().overrides)) {
			is OverridesRead.Refused -> Promise.rejected(codedError(read.code, read.message))
			is OverridesRead.Applied -> try {
				Inth.setOverrides(read.overrides, merge = false)
				Promise.resolved(Unit)
			} catch (error: Exception) {
				Promise.rejected(codedError(REJECT_OVERRIDES, error.message ?: "Overrides failed", error))
			}
		}
	}

	override fun refresh(): Promise<Unit> {
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		// NitroUI runs Hermes on Android's main Looper, and `Inth.flushPending()` performs
		// synchronous HTTP delivery (throwing NetworkOnMainThreadException or blocking up to
		// 15s on the sender claim if called on the UI thread). Run flush off-main.
		val promise = Promise<Unit>()
		flushExecutor.execute {
			try {
				Inth.refresh()
				Inth.flushPending()
				promise.resolve(Unit)
			} catch (error: Exception) {
				promise.reject(codedError(REJECT_REFRESH, error.message ?: "Refresh failed", error))
			}
		}
		return promise
	}

	override fun identify(
		externalId: String,
		identityToken: String?,
		identityProvider: String?,
	): Promise<Unit> {
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		return try {
			val provider = identityProvider?.takeIf { it.isNotEmpty() }
			Inth.identify(KernelUser(externalId = externalId, identityProvider = provider), identityToken)
			Promise.resolved(Unit)
		} catch (error: Exception) {
			Promise.rejected(codedError(REJECT_IDENTIFY, error.message ?: "Identify failed", error))
		}
	}

	override fun setIdentityTokenRefresh(settings: String) {
		val enabled = InthPayload.parseIdentityTokenRefreshSettings(settings) ?: return
		InthIdentityTokenRefreshBridge.shared.setHandlerEnabled(enabled)
		if (enabled && ensureCore()) {
			Inth.current?.let { InthIdentityTokenRefreshBridge.shared.attachHandlerIfEnabled(it) }
		}
	}

	override fun answerIdentityTokenRefresh(requestId: String, token: String?): Promise<Unit> {
		InthIdentityTokenRefreshBridge.shared.answer(requestId, token)
		return Promise.resolved(Unit)
	}

	override fun logout(): Promise<Unit> {
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		return try {
			Inth.logout()
			Promise.resolved(Unit)
		} catch (error: Exception) {
			Promise.rejected(codedError(REJECT_LOGOUT, error.message ?: "Logout failed", error))
		}
	}

	override fun reset(): Promise<Unit> {
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		val kernel = Inth.current
			?: return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		return try {
			kernel.reset()
			Promise.resolved(Unit)
		} catch (error: Exception) {
			Promise.rejected(codedError(REJECT_RESET, error.message ?: "Reset failed", error))
		}
	}

	// MARK: - Platform tracking (unsupported on Android)

	override fun requestTrackingAuthorization(): Promise<String> =
		Promise.rejected(codedError(InthTracking.REJECT_UNSUPPORTED, InthTracking.MESSAGE_UNSUPPORTED))

	override fun requestTrackingAuthorizationWithOptions(options: String): Promise<String> =
		Promise.rejected(codedError(InthTracking.REJECT_UNSUPPORTED, InthTracking.MESSAGE_UNSUPPORTED))

	// MARK: - Stock native UI presenters

	override fun presentConsentPrompt(privacyPolicyURL: String): Promise<String> =
		presentNative(preferences = false, privacyPolicyURL = privacyPolicyURL)

	override fun presentPreferences(privacyPolicyURL: String): Promise<String> =
		presentNative(preferences = true, privacyPolicyURL = privacyPolicyURL)

	private fun presentNative(preferences: Boolean, privacyPolicyURL: String): Promise<String> {
		if (!InthNativeUi.AVAILABLE) {
			return Promise.rejected(codedError(InthPayload.REJECT_NATIVE_UI_EXCLUDED, InthPayload.MESSAGE_NATIVE_UI_EXCLUDED))
		}
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		val promise = Promise<String>()
		onMain {
			val activity = InthNitroActivityInitializer.currentActivity
			val core = Inth.current
			if (disposed || activity == null || activity.isFinishing || core == null) {
				promise.reject(codedError("INTH_PRESENTER_UNAVAILABLE", "Native presenter needs an active Activity and installed core"))
				return@onMain
			}
			try {
				val session = InthNativeUi.present(activity, core, preferences, privacyPolicyURL, owner = this) {
					publish(InthPayload.EVENT_PRESENTER_OUTCOME, it)
				}
				promise.resolve(session)
			} catch (error: IllegalArgumentException) {
				promise.reject(codedError("INTH_PRESENTER_INVALID_URL", error.message ?: "Invalid privacy-policy URL", error))
			} catch (error: Exception) {
				promise.reject(codedError("INTH_PRESENTER_UNAVAILABLE", error.message ?: "Native presenter unavailable", error))
			}
		}
		return promise
	}

	override fun closeConsentPresenter(sessionId: String): Promise<Unit> {
		val promise = Promise<Unit>()
		onMain {
			InthNativeUi.close(sessionId)
			promise.resolve(Unit)
		}
		return promise
	}

	override fun configureAutoPresent(settings: String): Promise<Unit> {
		val parsed = InthPayload.parseAutoPresentSettings(settings)
			?: return Promise.rejected(
				codedError(
					REJECT_SETTINGS,
					"configureAutoPresent needs {\"autoPresent\": boolean, \"privacyPolicyURL\": string | null}",
				)
			)
		if (!InthNativeUi.AVAILABLE) {
			return if (parsed.autoPresent) {
				Promise.rejected(codedError(InthPayload.REJECT_NATIVE_UI_EXCLUDED, InthPayload.MESSAGE_NATIVE_UI_EXCLUDED))
			} else {
				Promise.resolved(Unit)
			}
		}
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		val promise = Promise<Unit>()
		onMain {
			val core = Inth.current
			val application = InthNitroActivityInitializer.applicationContext as? Application
			if (disposed || core == null || application == null) {
				promise.reject(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
				return@onMain
			}
			try {
				InthNativeUi.usePresentation(parsed.presentation)
				InthNativeUi.useTheme(parsed.themeJson)
				InthNativeUi.configure(
					application,
					InthNitroActivityInitializer.currentActivity,
					core,
					parsed.autoPresent,
					parsed.privacyPolicyUrl,
					owner = this,
					emit = ::publish,
				)
				followed = core
				promise.resolve(Unit)
			} catch (error: IllegalArgumentException) {
				promise.reject(codedError("INTH_PRESENTER_INVALID_URL", error.message ?: "Invalid privacy-policy URL", error))
			}
		}
		return promise
	}

	// MARK: - Contract 2 (Policies) gate & native screens

	override fun setSessionGateState(state: String): Promise<Unit> {
		val store = getGateStore()
			?: return Promise.rejected(
				codedError(
					REJECT_SESSION_GATE_STATE_NOT_STORED,
					"The session gate state could not be stored, so the pre-JS gate reads closed until the next write.",
				)
			)
		if (InthPolicyGateStore.parse(state) == null) {
			store.clear()
			return Promise.rejected(
				codedError(
					REJECT_SESSION_GATE_STATE,
					"The session gate state could not be read, so the stored one was dropped and the pre-JS gate reads closed.",
				)
			)
		}
		if (!store.save(state)) {
			store.clear()
			return Promise.rejected(
				codedError(
					REJECT_SESSION_GATE_STATE_NOT_STORED,
					"The session gate state could not be stored, so the pre-JS gate reads closed until the next write.",
				)
			)
		}
		return Promise.resolved(Unit)
	}

	override fun clearSessionGateState(): Promise<Unit> {
		val store = getGateStore() ?: return Promise.resolved(Unit)
		if (!store.clear()) {
			return Promise.rejected(
				codedError(
					REJECT_SESSION_GATE_STATE_NOT_CLEARED,
					"The stored session gate state could not be removed, so the pre-JS gate may still read contract 2.",
				)
			)
		}
		return Promise.resolved(Unit)
	}

	override fun showSessionScreen(screen: String): Promise<Unit> {
		if (!InthNativeUi.AVAILABLE) {
			return Promise.rejected(codedError(InthPayload.REJECT_NATIVE_UI_EXCLUDED, InthPayload.MESSAGE_NATIVE_UI_EXCLUDED))
		}
		if (!ensureCore()) {
			return Promise.rejected(codedError(REJECT_NOT_BOOTSTRAPPED, InthPayload.MESSAGE_NOT_BOOTSTRAPPED))
		}
		val promise = Promise<Unit>()
		onMain {
			val activity = InthNitroActivityInitializer.currentActivity
			val core = Inth.current
			if (disposed || activity == null || activity.isFinishing || core == null) {
				promise.reject(codedError("INTH_PRESENTER_UNAVAILABLE", "Native presenter needs an active Activity and installed core"))
				return@onMain
			}
			try {
				if (InthNativeUi.showSession(activity, core, screen, ::publish)) {
					promise.resolve(Unit)
				} else {
					promise.reject(codedError(REJECT_SESSION_SCREEN, "The session screen could not be read."))
				}
			} catch (error: IllegalArgumentException) {
				promise.reject(codedError("INTH_PRESENTER_INVALID_URL", error.message ?: "Invalid privacy-policy URL", error))
			}
		}
		return promise
	}

	override fun closeSessionScreen(): Promise<Unit> {
		val promise = Promise<Unit>()
		onMain {
			InthNativeUi.closeSession()
			promise.resolve(Unit)
		}
		return promise
	}

	override fun answerSessionIntent(id: String, payload: String): Promise<Unit> {
		val promise = Promise<Unit>()
		onMain {
			InthNativeUi.answerSession(id, payload)
			promise.resolve(Unit)
		}
		return promise
	}

	// MARK: - Events & lifecycle

	override fun addListener(
		eventName: String,
		listener: Callback<(payload: String) -> Unit>,
	): InthEventSubscription {
		val bucket = listeners.computeIfAbsent(eventName) { CopyOnWriteArrayList() }
		bucket.add(listener)
		ensureCore()
		val remove: Callback<() -> Unit> = Callback.native {
			bucket.remove(listener)
			Unit
		}
		return InthEventSubscription(remove)
	}

	override fun addAppActiveListener(
		listener: Callback<() -> Unit>,
	): InthEventSubscription {
		val unsubscribe = InthNitroActivityInitializer.addAppActiveListener {
			if (!disposed) {
				listener.callAndForget()
			}
		}
		appActiveRemovers.add(unsubscribe)
		val remove: Callback<() -> Unit> = Callback.native {
			unsubscribe()
			appActiveRemovers.remove(unsubscribe)
			Unit
		}
		return InthEventSubscription(remove)
	}

	override fun close() {
		if (disposed) return
		disposed = true
		InthIdentityTokenRefreshBridge.shared.detach(eventSink)
		RuntimeResources.unregister(this)
		listeners.clear()
		for (remove in appActiveRemovers) {
			remove()
		}
		appActiveRemovers.clear()
		onMain { InthNativeUi.detach(this) }
		snapshotSubscription?.close()
		errorSubscription?.close()
		snapshotSubscription = null
		errorSubscription = null
	}

	override fun dispose() {
		close()
		super.dispose()
	}

	// MARK: - Internal helpers

	private fun onMain(action: () -> Unit) {
		if (Looper.myLooper() === mainHandler.looper) action() else mainHandler.post(action)
	}

	private fun ensureCore(): Boolean {
		val context = InthNitroActivityInitializer.applicationContext ?: return Inth.current != null
		val started = InthNitroBootstrap.ensure(context)
		if (started && !disposed) {
			subscribeToCore()
			followPrompt()
			Inth.current?.let { InthIdentityTokenRefreshBridge.shared.attachHandlerIfEnabled(it) }
		}
		return started
	}

	private fun followPrompt() {
		val core = Inth.current ?: return
		val previous = followed ?: return
		if (previous === core) return
		followed = core
		onMain { InthNativeUi.follow(core) }
	}

	private fun subscribeToCore() {
		if (disposed || Inth.current == null || snapshotSubscription != null) {
			return
		}
		synchronized(this) {
			if (disposed || snapshotSubscription != null) {
				return
			}
			snapshotSubscription = Inth.onChange(snapshotObserver)
			errorSubscription = Inth.onError(errorObserver)
		}
		pump.onSnapshot(Inth.snapshot())
	}

	private fun publish(event: String, payload: String) {
		if (disposed) return
		val targets = listeners[event] ?: return
		for (target in targets) {
			target.callAndForget(payload)
		}
	}

	private fun deviceLanguage(): String = Locale.getDefault().language
		.takeIf { it.isNotBlank() }
		?: InthPayload.DEFAULT_LANGUAGE

	private fun codedError(code: String, message: String, cause: Throwable? = null): RuntimeException =
		IllegalStateException("[$code] $message", cause)

	companion object : HybridInthNitroSpec.Companion {
		override fun constructor() = HybridInthNitro()

		private val flushExecutor = Executors.newSingleThreadExecutor { runnable ->
			Thread(runnable, "inth-nitro-flush").apply { isDaemon = true }
		}

		private const val REJECT_COMMIT = "INTH_COMMIT_FAILED"
		private const val REJECT_OVERRIDES = InthPayload.REJECT_OVERRIDES
		private const val REJECT_REFRESH = "INTH_REFRESH_FAILED"
		private const val REJECT_IDENTIFY = "INTH_IDENTIFY_FAILED"
		private const val REJECT_LOGOUT = "INTH_LOGOUT_FAILED"
		private const val REJECT_RESET = "INTH_RESET_FAILED"
		private const val REJECT_NOT_BOOTSTRAPPED = "INTH_NOT_BOOTSTRAPPED"
		private const val REJECT_SETTINGS = "INTH_INVALID_SETTINGS"
		private const val REJECT_SESSION_GATE_STATE = "INTH_SESSION_GATE_STATE_REJECTED"
		private const val REJECT_SESSION_GATE_STATE_NOT_STORED = "INTH_SESSION_GATE_STATE_NOT_STORED"
		private const val REJECT_SESSION_GATE_STATE_NOT_CLEARED = "INTH_SESSION_GATE_STATE_NOT_CLEARED"
		private const val REJECT_SESSION_SCREEN = "INTH_SESSION_SCREEN_REJECTED"
	}
}
