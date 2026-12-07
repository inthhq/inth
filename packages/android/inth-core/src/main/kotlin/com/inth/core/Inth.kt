package com.inth.core

import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentDecision
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.KernelError
import com.inth.core.model.KernelOverrides
import com.inth.core.model.KernelUser
import com.inth.core.policies.ActSource
import com.inth.core.policies.Activity
import com.inth.core.policies.AgeInput
import com.inth.core.policies.Envelope
import com.inth.core.policies.Purpose
import com.inth.core.session.ConfirmOptions
import com.inth.core.session.ConsentSession
import com.inth.core.session.PendingOptBackInRequest
import com.inth.core.session.PolicyTransport
import com.inth.core.session.PressOptions
import com.inth.core.session.PressResult
import com.inth.core.session.SessionGateResult
import com.inth.core.session.SessionSlotText
import com.inth.core.spi.Clock
import com.inth.core.spi.TaskExecutor
import com.inth.core.store.InthStore
import com.inth.core.tc.GlobalVendorList
import com.inth.core.transport.InthTransport
import kotlinx.serialization.json.JsonObject
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicReference

/**
 * The process-wide entry point for Inth on Android / JVM.
 *
 * Every read path ([snapshot], [isAllowed], [decision], [isReady], [gate], [gateDecision],
 * [gateOperation], [envelope]) works before [bootstrap] and answers deny-all / pending so
 * an optional SDK starting ahead of Inth never receives a permissive answer.
 */
object Inth {
	private val kernel = AtomicReference<ConsentCore?>()
	private val installLock = Any()
	private val uninstallListeners = CopyOnWriteArrayList<(ConsentCore) -> Unit>()

	/** The active kernel, or `null` before [bootstrap]. */
	val current: ConsentCore?
		get() = kernel.get()

	/** The active policy [ConsentSession], or `null` before [bootstrap]. */
	val session: ConsentSession?
		get() = kernel.get()?.session

	/** Install and start the core with a schema-3 [PolicyTransport]. */
	@InthInternalApi
	fun bootstrap(
		config: NativeConfig,
		store: InthStore,
		clock: Clock = Clock.SYSTEM,
		policyTransport: PolicyTransport = PolicyTransport.NONE,
		executor: TaskExecutor? = null,
		logger: (KernelError) -> Unit = {},
	): ConsentCore =
		synchronized(installLock) {
			kernel.get()?.let { return it }
			val created = ConsentCore(
				config = config,
				store = store,
				clock = clock,
				policyTransport = policyTransport,
				executor = executor,
				logger = logger,
			)
			kernel.set(created)
			start(created)
		}

	/** Compatibility overload kept only for React Native Android bridge contract-1 tests. */
	@Deprecated("Use bootstrap(config, store, clock, policyTransport = ...) for schema-3 policies.")
	@InthInternalApi
	fun bootstrap(
		config: NativeConfig,
		store: InthStore,
		clock: Clock = Clock.SYSTEM,
		transport: InthTransport,
		executor: TaskExecutor? = null,
		logger: (KernelError) -> Unit = {},
	): ConsentCore =
		synchronized(installLock) {
			kernel.get()?.let { return it }
			@Suppress("DEPRECATION")
			val created = ConsentCore(
				config = config,
				store = store,
				clock = clock,
				transport = transport,
				executor = executor,
				logger = logger,
			)
			kernel.set(created)
			start(created)
		}

	/** A core whose bootstrap threw is not left installed: the next call builds a new one. */
	private fun start(created: ConsentCore): ConsentCore {
		try {
			created.bootstrap()
		} catch (error: Throwable) {
			kernel.compareAndSet(created, null)
			created.dispose()
			throw error
		}
		return created
	}

	/**
	 * Drop and dispose the installed kernel (intended for tests and host teardown): it applies
	 * no late work and records nothing more. Clears no stored state.
	 */
	fun uninstall() {
		val dropped = kernel.getAndSet(null) ?: return
		for (listener in uninstallListeners) listener(dropped)
		dropped.dispose()
	}

	fun onUninstall(listener: (ConsentCore) -> Unit): Subscription {
		uninstallListeners += listener
		return Subscription { uninstallListeners -= listener }
	}

	/** The current projected snapshot, or a deny-all snapshot before [bootstrap]. */
	fun snapshot(): ConsentSnapshot = kernel.get()?.snapshot() ?: ConsentSnapshot.denyAll()

	/** The current UI [Envelope], or `null` before [bootstrap] or before a policy resolves. */
	fun envelope(): Envelope? = kernel.get()?.envelope()

	/** Full engine [SessionGateResult] for an operation key, closed before [bootstrap]. */
	fun gateOperation(operationKey: String): SessionGateResult =
		kernel.get()?.gateOperation(operationKey) ?: SessionGateResult(
			open = false,
			reasons = listOf(com.inth.core.session.SessionGateReason.PolicyPending),
			nextChangeAt = null,
		)

	/** Full engine [SessionGateResult] for a [Purpose], closed before [bootstrap]. */
	fun gatePurpose(purpose: Purpose): SessionGateResult =
		kernel.get()?.gatePurpose(purpose) ?: SessionGateResult(
			open = purpose == Purpose.NECESSARY,
			reasons = if (purpose == Purpose.NECESSARY) emptyList() else listOf(com.inth.core.session.SessionGateReason.PolicyPending),
			nextChangeAt = null,
		)

	/** Advisory activity check against exercised rights and active signals. */
	fun allowsActivity(activity: Activity): Boolean = kernel.get()?.allowsActivity(activity) ?: false

	/** Press a control in the current [Envelope]. */
	fun press(control: String, options: PressOptions = PressOptions()): PressResult =
		kernel.get()?.press(control, options) ?: PressResult.Failed(com.inth.core.session.PressFailure.POLICY_PENDING)

	/** Confirm step 2 of a pending two-step lift. */
	fun confirmOptBackIn(requestId: String, options: ConfirmOptions = ConfirmOptions()): PressResult =
		kernel.get()?.confirmOptBackIn(requestId, options) ?: PressResult.Failed(com.inth.core.session.PressFailure.POLICY_PENDING)

	/** Cancel a pending two-step lift. */
	fun cancelOptBackIn(requestId: String) {
		kernel.get()?.cancelOptBackIn(requestId)
	}

	/** Pending two-step lifts awaiting confirmation. */
	fun pendingOptBackIns(): List<PendingOptBackInRequest> = kernel.get()?.pendingOptBackIns().orEmpty()

	/** Assigned experiment arm for the active session, or `null` before [bootstrap] or when none is configured. */
	fun experiment(): com.inth.core.session.ExperimentAssignment? = kernel.get()?.experiment()

	/** Theme overrides of the assigned experiment arm, or `null` for `control` or unset. */
	fun experimentTheme(): Map<String, Any?>? = kernel.get()?.experimentTheme()

	/** Mark a notice version or objection route as delivered. */
	fun markDelivered(target: String) {
		kernel.get()?.markDelivered(target)
	}

	/** Update visitor age input and refresh policy. */
	fun setAge(age: AgeInput) {
		kernel.get()?.setAge(age)
	}

	/** Update preferred language tag and refresh policy. */
	fun setLanguage(tag: String?) {
		kernel.get()?.setLanguage(tag)
	}

	/** Formatted server wording slot text, or `null`. */
	fun slotText(slot: String): SessionSlotText? = kernel.get()?.slotText(slot)

	fun vendorList(): GlobalVendorList? = kernel.get()?.vendorList

	fun vendorListBody(): String? = kernel.get()?.vendorListBody()

	fun vendorListJson(): JsonObject? = kernel.get()?.vendorListJson()

	/** Whether [category] may run; `false` for every optional category until ready. */
	fun isAllowed(category: ConsentCategory): Boolean = kernel.get()?.isAllowed(category) ?: !category.optional

	/** Three-state permission (`GRANTED`, `DENIED`, `PENDING`) for [category]. */
	fun decision(category: ConsentCategory): ConsentDecision = kernel.get()?.decision(category)
		?: if (category.optional) ConsentDecision.PENDING else ConsentDecision.GRANTED

	/** Whether a resolved policy is active. `false` before [bootstrap]. */
	fun isReady(): Boolean = kernel.get()?.isReady() ?: false

	/** Observe one category's boolean permission, firing immediately on the calling thread. */
	fun gate(
		category: ConsentCategory,
		onChange: (Boolean) -> Unit,
	): Subscription {
		val active = kernel.get()
		if (active == null) {
			onChange(isAllowed(category))
			return Subscription {}
		}
		return active.gate(category, onChange)
	}

	/** Observe one category's [ConsentDecision], firing immediately on the calling thread. */
	fun gateDecision(
		category: ConsentCategory,
		onDecision: (ConsentDecision) -> Unit,
	): Subscription {
		val active = kernel.get()
		if (active == null) {
			onDecision(decision(category))
			return Subscription {}
		}
		return active.gateDecision(category, onDecision)
	}

	fun onChange(observer: (ConsentSnapshot) -> Unit): Subscription =
		kernel.get()?.onChange(observer) ?: Subscription {}

	fun onError(observer: (KernelError) -> Unit): Subscription =
		kernel.get()?.onError(observer) ?: Subscription {}

	/** [ConsentCore.onChoiceRecorded] on the installed core; a no-op before [bootstrap]. */
	fun onChoiceRecorded(observer: (ChoiceRecordedEvent) -> Unit): Subscription =
		kernel.get()?.onChoiceRecorded(observer) ?: Subscription {}

	/** [ConsentCore.onSurfaceShown] on the installed core; a no-op before [bootstrap]. */
	fun onSurfaceShown(observer: (SurfaceShownEvent) -> Unit): Subscription =
		kernel.get()?.onSurfaceShown(observer) ?: Subscription {}

	/** [ConsentCore.onPermissionsChanged] on the installed core; a no-op before [bootstrap]. */
	fun onPermissionsChanged(observer: (PermissionsChangedEvent) -> Unit): Subscription =
		kernel.get()?.onPermissionsChanged(observer) ?: Subscription {}

	/** Record a decision via [CommitIntent], or fail cleanly before [bootstrap]. */
	fun save(intent: CommitIntent): CommitResult {
		val active = kernel.get() ?: return CommitResult(
			ok = false,
			revision = 0,
			confirmed = emptyMap(),
			queued = false,
			delivered = false,
			error = KernelError("not-bootstrapped", "Inth: no core is installed. Call InthAndroid.install first"),
		)
		return active.save(intent)
	}

	/** Acknowledge or dismiss the first-layer notice. */
	fun dismissNotice() {
		kernel.get()?.dismissNotice()
	}

	/** Exercise the policy's opt-out right(s). */
	fun optOut(uiSource: ActSource? = null): OptOutResult {
		val active = kernel.get() ?: return OptOutResult(
			ok = false,
			revision = 0,
			reason = OptOutRefusalReason.NOT_BOOTSTRAPPED,
			error = KernelError("not-bootstrapped", "Inth: no core is installed. Call InthAndroid.install first"),
		)
		return active.optOut(uiSource)
	}

	/** Lift exercised opt-out right(s). */
	fun optIn(uiSource: ActSource? = null): OptInResult {
		val active = kernel.get() ?: return OptInResult(
			ok = false,
			revision = 0,
			reason = OptInRefusalReason.NOT_BOOTSTRAPPED,
			error = KernelError("not-bootstrapped", "Inth: no core is installed. Call InthAndroid.install first"),
		)
		return active.optIn(uiSource)
	}

	/** Re-run `/v1/consent/init`. */
	fun refresh() {
		kernel.get()?.refresh()
	}

	/** Identify the visitor; with [identityToken], restores known-person state and sends the token on batches. */
	fun identify(user: KernelUser, identityToken: String? = null) {
		kernel.get()?.identify(user, identityToken)
	}

	/** Sign out locally and return to device scope. */
	fun logout() {
		kernel.get()?.logout()
	}

	/**
	 * Register or replace the callback invoked when `/v1/consent/state` or
	 * `/v1/consent/commands` rejects `identityToken` with HTTP 401 (`identity_token_invalid`).
	 * Return a fresh token to retry once, or `null`/empty to drop signed-in state cleanly.
	 */
	fun setOnIdentityTokenExpired(handler: (() -> String?)?) {
		kernel.get()?.setOnIdentityTokenExpired(handler)
	}

	/** Apply developer overrides (`language`, `gpc`). */
	fun setOverrides(overrides: KernelOverrides, merge: Boolean = true) {
		kernel.get()?.setOverrides(overrides, merge)
	}

	/** Whether stored consent state was hydrated on launch. */
	val hasStoredSnapshot: Boolean
		get() = kernel.get()?.hasStoredSnapshot ?: false

	/** Replay the offline outbox. */
	fun flushPending(): FlushResult = kernel.get()?.flushPending() ?: FlushResult(delivered = 0, remaining = 0)
}
