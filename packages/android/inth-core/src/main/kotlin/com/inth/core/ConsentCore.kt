package com.inth.core

import com.inth.core.fsm.Scheduler
import com.inth.core.fsm.StateMachine
import com.inth.core.gpp.GppResolver
import com.inth.core.gpp.GppStorageBusProjection
import com.inth.core.iab.AdTechProvider
import com.inth.core.iab.AdditionalConsent
import com.inth.core.iab.AdditionalConsentList
import com.inth.core.iab.IabAssetPhase
import com.inth.core.iab.SessionIabGates
import com.inth.core.iab.SessionIabRestore
import com.inth.core.iab.SessionTcfAdapter
import com.inth.core.iab.adTechProviderPurposeIds
import com.inth.core.iab.IabAuthority
import com.inth.core.iab.IabChoices
import com.inth.core.iab.IabCommittedConsent
import com.inth.core.iab.IabConfiguration
import com.inth.core.iab.IabCustomVendor
import com.inth.core.iab.IabDraft
import com.inth.core.iab.IabLegalBasis
import com.inth.core.iab.allows
import com.inth.core.iab.IabLifecycleStatus
import com.inth.core.iab.IabListAvailability
import com.inth.core.iab.IabPresentation
import com.inth.core.iab.IabPublisherRestriction
import com.inth.core.iab.disclosure
import com.inth.core.iab.isCurrent
import com.inth.core.iab.encodedUnder
import com.inth.core.iab.keepingAdTechProviders
import com.inth.core.iab.sameListedRestrictions
import com.inth.core.model.ActiveUI
import com.inth.core.model.ConsentAction
import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentDecision
import com.inth.core.model.ConsentLocation
import com.inth.core.model.ConsentModel
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.ConsentState
import com.inth.core.model.ConsentSubject
import com.inth.core.model.ExplicitChoice
import com.inth.core.model.GpcSignal
import com.inth.core.model.KernelError
import com.inth.core.model.KernelIabState
import com.inth.core.model.KernelOverrides
import com.inth.core.model.KernelUser
import com.inth.core.model.OptOutHolder
import com.inth.core.model.OptOutMethod
import com.inth.core.model.OptOutRecord
import com.inth.core.model.OptOutRight
import com.inth.core.model.PolicyResolution
import com.inth.core.model.PrivacySignals
import com.inth.core.model.PromptPurpose
import com.inth.core.model.PromptReason
import com.inth.core.model.PromptRequirement
import com.inth.core.model.PromptSurface
import com.inth.core.model.SurfaceShownAt
import com.inth.core.model.Unclaimed
import com.inth.core.policies.ActAdapterRecord
import com.inth.core.policies.ActSource
import com.inth.core.policies.Activity
import com.inth.core.policies.AdapterKind
import com.inth.core.policies.AgeInput
import com.inth.core.policies.Control
import com.inth.core.policies.Envelope
import com.inth.core.policies.FirstLayer
import com.inth.core.policies.GateReason
import com.inth.core.policies.Purpose
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.Scope
import com.inth.core.policies.SignalKind
import com.inth.core.policies.SwitchValue
import com.inth.core.policies.earliestDeadline
import com.inth.core.policy.OptOutLock
import com.inth.core.policy.ResolvedOptOutState
import com.inth.core.policy.RestrictionReasons
import com.inth.core.policy.resolveCategoryOptOutLock
import com.inth.core.policy.resolveOptOutState
import com.inth.core.session.AcknowledgeOptions
import com.inth.core.session.CommittedChoiceActs
import com.inth.core.session.ConfirmOptions
import com.inth.core.session.ConsentSession
import com.inth.core.session.ConsentSessionConfig
import com.inth.core.session.DismissOptions
import com.inth.core.session.GateTarget
import com.inth.core.session.PendingOptBackInRequest
import com.inth.core.session.PolicyTransport
import com.inth.core.session.PressFailure
import com.inth.core.session.PressOptions
import com.inth.core.session.PressResult
import com.inth.core.session.SaveOptions
import com.inth.core.session.SessionClock
import com.inth.core.session.SessionGateReason
import com.inth.core.session.SessionGateResult
import com.inth.core.session.SessionSlotText
import com.inth.core.session.SessionStatus
import com.inth.core.session.formatIsoMillis
import com.inth.core.session.parseIsoToEpochMs
import com.inth.core.spi.Clock
import com.inth.core.spi.TaskExecutor
import com.inth.core.store.InthJson
import com.inth.core.store.InthStore
import com.inth.core.store.SnapshotEnvelope
import com.inth.core.tc.GlobalVendorList
import com.inth.core.tc.GlobalVendorListJson
import com.inth.core.tc.narrowToVendorIds
import com.inth.core.transport.InitContext
import com.inth.core.transport.InthProtocol
import com.inth.core.transport.InthTransport
import com.inth.core.transport.TransportOutcome
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.contracts.ExperimentalContracts
import kotlin.contracts.InvocationKind
import kotlin.contracts.contract
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/**
 * The [ConsentCore] lifecycle. [Disposed] is final: a disposed core applies no late work,
 * notifies no one and records nothing.
 */
internal sealed interface CoreLifecycle {
	/** Constructed; [ConsentCore.bootstrap] has not run. */
	data object Created : CoreLifecycle

	/** Stored state is hydrated and the first policy fetch is queued or running. */
	data object Starting : CoreLifecycle

	/** The first policy fetch finished, with a policy or without. */
	data object Running : CoreLifecycle

	/** [ConsentCore.bootstrap] threw before the fetch was queued; another call starts again. */
	data class Failed(val reason: String) : CoreLifecycle

	data object Disposed : CoreLifecycle
}

internal sealed interface CoreLifecycleEvent {
	data object Bootstrap : CoreLifecycleEvent
	data object Started : CoreLifecycleEvent
	data class BootstrapFailed(val reason: String) : CoreLifecycleEvent
	data object Dispose : CoreLifecycleEvent
}

/** The one transition function of [CoreLifecycle]. */
internal fun CoreLifecycle.next(event: CoreLifecycleEvent): CoreLifecycle = when {
	this == CoreLifecycle.Disposed -> this
	event == CoreLifecycleEvent.Dispose -> CoreLifecycle.Disposed
	event == CoreLifecycleEvent.Bootstrap -> if (this == CoreLifecycle.Created || this is CoreLifecycle.Failed) CoreLifecycle.Starting else this
	event == CoreLifecycleEvent.Started -> if (this == CoreLifecycle.Starting) CoreLifecycle.Running else this
	event is CoreLifecycleEvent.BootstrapFailed -> if (this == CoreLifecycle.Starting) CoreLifecycle.Failed(event.reason) else this
	else -> this
}

/**
 * Process-wide consent core backed by [ConsentSession] (Inth's policy-packs v2 engine
 * over `/v1/consent/init`, `/v1/consent/state`, and `/v1/consent/commands`).
 *
 * All synchronous read paths ([snapshot], [isAllowed], [decision], [isReady], [gate],
 * [gateDecision], [gateOperation], [envelope]) read cached in-memory state and never
 * block on disk or network, so vendor SDK initializers may call them before the first frame.
 */
class ConsentCore private constructor(
	val config: NativeConfig,
	sourceStore: InthStore,
	private val clock: Clock,
	policyTransport: PolicyTransport?,
	private val legacyTransport: InthTransport?,
	executor: TaskExecutor?,
	private val logger: (KernelError) -> Unit,
	private val subjectIdGenerator: () -> String = { SubjectIdGenerator.generate() },
	private val scheduler: Scheduler = Scheduler.default,
) {
	private val store = if (config.dryRun) sourceStore.forDryRun() else sourceStore

	/**
	 * Primary constructor backed by schema-3 [PolicyTransport].
	 */
	@InthInternalApi
	constructor(
		config: NativeConfig,
		store: InthStore,
		clock: Clock = Clock.SYSTEM,
		policyTransport: PolicyTransport = PolicyTransport.NONE,
		executor: TaskExecutor? = null,
		logger: (KernelError) -> Unit = {},
		subjectIdGenerator: () -> String = { SubjectIdGenerator.generate() },
		scheduler: Scheduler = Scheduler.default,
	) : this(
		config = config,
		sourceStore = store,
		clock = clock,
		policyTransport = policyTransport,
		legacyTransport = null,
		executor = executor,
		logger = logger,
		subjectIdGenerator = subjectIdGenerator,
		scheduler = scheduler,
	)

	/**
	 * Compatibility constructor kept solely for the React Native Android bridge contract-1
	 * unit tests (`packages/react-native/android`) until React Native removes contract 1.
	 */
	@Deprecated(
		message = "Use ConsentCore(config, store, clock, policyTransport = ...) for schema-3 policies.",
	)
	@InthInternalApi
	constructor(
		config: NativeConfig,
		store: InthStore,
		clock: Clock = Clock.SYSTEM,
		transport: InthTransport,
		executor: TaskExecutor? = null,
		logger: (KernelError) -> Unit = {},
	) : this(
		config = config,
		sourceStore = store,
		clock = clock,
		policyTransport = null,
		legacyTransport = transport,
		executor = executor,
		logger = logger,
	)

	private val mutationLock = Any()
	private val revisionCounter = AtomicLong(0L)
	private val hydratedStored = AtomicBoolean(false)

	/** A snapshot or event queued under [mutationLock], delivered in order once it is released. */
	private sealed interface Notification {
		data class Snapshot(val snapshot: ConsentSnapshot) : Notification
		data class Choice(val event: ChoiceRecordedEvent) : Notification
		data class Shown(val event: SurfaceShownEvent) : Notification
		data class Permissions(val event: PermissionsChangedEvent) : Notification
	}

	/**
	 * Snapshots and events changed under [mutationLock], by the thread that changed them. Each
	 * thread delivers its own, in order, once it releases the lock. See [flushNotifications].
	 */
	private val pendingNotifications = HashMap<Thread, ArrayDeque<Notification>>()
	/** This thread is delivering queued notifications. See [flushNotifications]. */
	private val delivering = ThreadLocal.withInitial { false }

	/** Queue [notification] for the thread holding [mutationLock]. */
	private fun queueLocked(notification: Notification) {
		if (disposed) return
		pendingNotifications.getOrPut(Thread.currentThread()) { ArrayDeque() }.addLast(notification)
	}

	/** Take this thread's next queued notification, if any. */
	private fun nextNotification(): Notification? = synchronized(mutationLock) {
		val thread = Thread.currentThread()
		val queue = pendingNotifications[thread] ?: return@synchronized null
		val next = queue.removeFirstOrNull()
		if (queue.isEmpty()) pendingNotifications.remove(thread)
		next
	}

	/**
	 * Run [block] under [mutationLock], then tell observers what it changed with the lock
	 * released, so an observer (a vendor SDK call, say) that waits on another thread needing
	 * the lock cannot deadlock the core.
	 */
	@OptIn(ExperimentalContracts::class)
	private inline fun <T> locked(block: () -> T): T {
		contract { callsInPlace(block, InvocationKind.EXACTLY_ONCE) }
		try {
			return synchronized(mutationLock, block)
		} finally {
			flushNotifications()
		}
	}

	private fun flushNotifications() {
		// A nested call delivers nothing: the outermost holder delivers once it lets go.
		if (Thread.holdsLock(mutationLock)) return
		// An observer that reads the core re-enters here on the delivering thread. It must not
		// deliver the next notification while this one's observers are still running; the outer
		// loop delivers it once they return. A thread delivers only what it queued: another
		// thread's events wait for that thread's observers to finish with their snapshot, and
		// a withdrawal is not held up by an observer blocked in a vendor call on another thread.
		if (delivering.get()) return
		delivering.set(true)
		try {
			while (true) {
				val next = nextNotification() ?: return
				when (next) {
					is Notification.Snapshot -> notifySnapshotObservers(next.snapshot)
					is Notification.Choice -> deliver(choiceRecordedObservers, next.event)
					is Notification.Shown -> deliver(surfaceShownObservers, next.event)
					is Notification.Permissions -> deliver(permissionsChangedObservers, next.event)
				}
			}
		} finally {
			delivering.set(false)
		}
	}

	private val lifecycleLock = Any()

	/** The lifecycle, run by the fsm runner. Entering [CoreLifecycle.Disposed] releases what the core holds. */
	private val lifecycle = StateMachine<CoreLifecycle, CoreLifecycleEvent>(
		CoreLifecycle.Created,
		transition = { state, event -> state.next(event) },
		scheduler = scheduler,
		onEnter = { state, _ -> if (state == CoreLifecycle.Disposed) releaseOnDispose() },
	)

	private val disposed: Boolean
		get() = lifecycle.state == CoreLifecycle.Disposed

	/**
	 * Bumped by [logout] and [reset]: an identify queued before either finds it moved and
	 * does not sign the visitor back in.
	 */
	private val identityEpoch = AtomicLong(0L)

	/** Bumped by each language or territory change: a queued one finds it moved when a later one ran first. */
	private val languageEpoch = AtomicLong(0L)

	/** The next time a gate, the vendor list or the IAB decision changes by itself, and its timer. */
	private var deadlineAt: Long? = null
	private var cancelDeadline: () -> Unit = {}

	private var ownPool: java.util.concurrent.ExecutorService? = null
	private val snapshotRef = AtomicReference(ConsentSnapshot.denyAll(now = clock.nowMillis()))

	private val snapshotObservers = CopyOnWriteArrayList<(ConsentSnapshot) -> Unit>()
	private val errorObservers = CopyOnWriteArrayList<(KernelError) -> Unit>()
	private val choiceRecordedObservers = CopyOnWriteArrayList<(ChoiceRecordedEvent) -> Unit>()
	private val surfaceShownObservers = CopyOnWriteArrayList<(SurfaceShownEvent) -> Unit>()
	private val permissionsChangedObservers = CopyOnWriteArrayList<(PermissionsChangedEvent) -> Unit>()

	/** First impressions this core's lifetime has seen, stamped onto every snapshot. Under [mutationLock]. */
	private var surfaceShownAt = SurfaceShownAt()

	private val effectiveExecutor: TaskExecutor = executor ?: run {
		val pool = Executors.newSingleThreadExecutor { r ->
			Thread(r, "inth-core").apply { isDaemon = true }
		}
		ownPool = pool
		TaskExecutor { task -> pool.execute(task) }
	}

	@Volatile
	private var overrides: KernelOverrides = config.overrides

	@Volatile
	private var externalId: String? = null

	@Volatile
	private var promptOwedSince: Long? = null

	/**
	 * The held TCF decision was dropped because it no longer stands, as web IAB's `askAgain`:
	 * the session owes no first-layer choice, so the snapshot asks until a new decision is
	 * held. Under [mutationLock].
	 */
	private var iabAskAgain = false

	// Optional local choice used only in RN contract-1 compat mode when no policy is resolved yet
	private var compatLocalChoice: ExplicitChoice? = null
	private var compatGvl: GlobalVendorList? = null
	private var compatAdditionalConsentList: AdditionalConsentList? = null
	// The app's own on the policy session (`NativeConfig.customVendors`); the legacy body's on contract 1.
	private var compatCustomVendors: List<IabCustomVendor> = config.customVendors
	private var compatIabConsent: IabCommittedConsent? = null
	private var compatIabMaxDays: Int? = null
	@Volatile
	private var compatIabModel: Boolean = false
	private var compatIabListFetchedAt: Long? = null
	private var compatIabListFromCache: Boolean = false
	private var compatIabListOffline: Boolean = false

	/** The committed IAB decision while it can stand: the list is usable and the decision has not expired. */
	private fun activeIabLocked(): IabCommittedConsent? =
		compatIabConsent?.takeIf { listIsUsableLocked() && it.isCurrent(clock.nowMillis(), iabConsentMaxAgeMs(it)) }

	private fun listIsUsableLocked(): Boolean {
		if (compatGvl == null) return false
		val fetched = compatIabListFetchedAt ?: return false
		val now = clock.nowMillis()
		return fetched >= 0 && now >= fetched && now - fetched < config.iabListMaxAgeMs
	}

	// Declared before [session], whose initializer reads them.
	private val categoryLock = Any()
	private val registeredConsentCategories = LinkedHashSet<ConsentCategory>()
	private val undeclaredCategoryWarnings = HashSet<ConsentCategory>()
	private val pendingRuntimeCategories = LinkedHashSet<ConsentCategory>()
	/** [NativeConfig.codeVendors] with a usable id, the first declaration of each id kept, as web `resolveVendors`. */
	private val codeVendors: List<CodeVendor> = config.codeVendors
		.filter { vendor ->
			CodeVendor.isValidId(vendor.id).also { valid ->
				if (!valid) logger(KernelError("invalid-vendor-id", "Vendor id \"${vendor.id}\" is not a lowercase slug of up to 64 characters; it is ignored."))
			}
		}
		.distinctBy { it.id }

	/** Vendors switched off on this device, sorted. Read by the session's gates without a lock; written under [mutationLock]. */
	private val refusedServicesRef = AtomicReference<List<String>>(emptyList())
	// -----------------------------------------------------------------------
	// Session IAB lists: the vendor list and Google ATP list an `iab-tcf` policy needs,
	// fetched and cached as `ConsentCore+Session.swift` does.

	/** Fetches the lists; the session's own transport. */
	private val listTransport: PolicyTransport? = policyTransport

	/** The session's vendor list as fetched or cached, before the adapter's vendor scope. */
	private var sessionBaseGvl: GlobalVendorList? = null
	/** What [sessionBaseGvl] was fetched for. A list without one is not reused. */
	private var sessionGvlSource: ListSource? = null
	/** What the held Google ATP list was fetched for. A list without one is not reused. */
	private var sessionAtpSource: ListSource? = null
	private var sessionListsHydrated = false

	/** What [compatGvl] was narrowed from, so an unchanged list is not narrowed and hashed again. */
	private var narrowedFrom: Pair<GlobalVendorList, List<Int>?>? = null
	/** [IabAuthority.listIdentity] of [compatGvl] on a session core. */
	private var compatGvlIdentity: String? = null

	private fun narrowSessionListLocked(vendors: List<Int>?) {
		val base = sessionBaseGvl
		if (base == null) {
			compatGvl = null
			compatGvlIdentity = null
			narrowedFrom = null
			return
		}
		val from = narrowedFrom
		if (compatGvl != null && from != null && from.first === base && from.second == vendors) return
		val narrowed = base.narrowToVendorIds(vendors)
		compatGvl = narrowed
		compatGvlIdentity = IabAuthority.listIdentity(narrowed)
		narrowedFrom = base to vendors
	}

	/** The vendor list's and the ATP list's last failed fetch, kept across plans until it is retried. */
	private var gvlRetry: ListRetry? = null
	private var atpRetry: ListRetry? = null

	/**
	 * The scope ([ids]; `null` asks for the whole list) and [url] a list was fetched for,
	 * stored beside it so a policy that changes either fetches again.
	 */
	private data class ListSource(val ids: List<Long>?, val url: String?) {
		/** A vendor list fetched for this source serves [other]: the same URL, and a scope that holds [other]'s. */
		fun servesVendors(other: ListSource): Boolean =
			url == other.url && (ids == null || (other.ids != null && ids.toSet().containsAll(other.ids)))

		fun toJson(): JsonObject = buildJsonObject {
			put("ids", ids?.let { list -> JsonArray(list.map(::JsonPrimitive)) } ?: JsonNull)
			put("url", url?.let(::JsonPrimitive) ?: JsonNull)
		}

		companion object {
			/** `null` for a cache written before sources were stored: that cache is a miss. */
			fun read(value: kotlinx.serialization.json.JsonElement?): ListSource? {
				val obj = value as? JsonObject ?: return null
				if ("ids" !in obj || "url" !in obj) return null
				val ids = (obj["ids"] as? JsonArray)?.map { (it as JsonPrimitive).content.toLong() }
				val url = (obj["url"] as? JsonPrimitive)?.takeIf { it.isString }?.content
				return ListSource(ids, url)
			}
		}
	}

	/** A list fetch for [source] failed on [attempt]; it is not asked for again before [retryAt]. */
	private class ListRetry(val source: ListSource, val attempt: Int, val retryAt: Long)

	private fun waitingLocked(retry: ListRetry?, source: ListSource): Boolean =
		retry != null && retry.source == source && clock.nowMillis() < retry.retryAt

	private fun nextRetryLocked(previous: ListRetry?, source: ListSource): ListRetry {
		val attempt = if (previous?.source == source) previous.attempt + 1 else 1
		return ListRetry(source, attempt, clock.nowMillis() + IabAssetPhase.delay(attempt))
	}
	/** The CMP settings of the current `iab-tcf` adapter, over `NativeConfig.iab`; `null` outside one. */
	private var sessionIabConfig: IabConfiguration? = null

	/** What the held IAB decision was last restored from, so an unchanged session does not redo it. */
	private var sessionIabRestoreKey: String? = null

	/** A save's IAB decision waits on the session: the stored record is not yet the one being saved. */
	/** Saves that staged an IAB decision and have not finished; a sync waits for none. */
	private var iabSavesInFlight = 0

	/** The decision held before the first save in flight staged its own: what the bus carries meanwhile. */
	private var iabPreSaveConsent: IabCommittedConsent? = null

	/** A save that staged an IAB decision has finished, whether the session took it or not. */
	private fun endIabSaveLocked() {
		iabSavesInFlight -= 1
		if (iabSavesInFlight == 0) iabPreSaveConsent = null
	}

	/** The held IAB decision changed outside a save: the next projection republishes the storage bus. */
	private var iabBusDirty = false

	/**
	 * The CMP settings saves and the storage bus use: the policy adapter's on a session core,
	 * as Swift and the web read them, and `NativeConfig.iab` on the RN contract-1 path.
	 */
	/** The app's CMP ID: the policy adapter's, else `NativeConfig.iab`'s. Read by the WebView state. */
	internal val appCmpId: Int?
		get() = locked { (iabConfigLocked() ?: config.iab)?.cmpId }

	private fun iabConfigLocked(): IabConfiguration? =
		if (legacyTransport != null) config.iab else sessionIabConfig

	private val iabAssets: StateMachine<IabAssetPhase, IabAssetPhase.Event> by lazy {
		StateMachine(
			initial = IabAssetPhase.Idle,
			transition = IabAssetPhase::transition,
			scheduler = scheduler,
			onEnter = { state, scope ->
				// The timer opens the way for the next plan and fetches nothing.
				if (state is IabAssetPhase.Failed) {
					scope.schedule(state.delayMs) { iabAssets.send(IabAssetPhase.Event.RetryDue(state.key)) }
				}
			},
		)
	}

	private val gvlCacheKey: String
		get() = if (config.testContext.isNullOrEmpty()) IAB_GVL_CACHE_KEY else TEST_IAB_GVL_CACHE_KEY

	private val atpCacheKey: String
		get() = if (config.testContext.isNullOrEmpty()) IAB_ATP_CACHE_KEY else TEST_IAB_ATP_CACHE_KEY

	private class IabListPlan(
		val key: String,
		val transport: PolicyTransport,
		val needGvl: Boolean,
		val vendors: List<Int>?,
		val gvlUrl: String?,
		val needAtp: Boolean,
		val atpProviders: List<Long>,
		val atpUrl: String?,
		val gvlSource: ListSource,
		val atpSource: ListSource,
	)

	/** Restores the cached lists once, before the first plan. */
	private fun hydrateSessionListsLocked() {
		if (sessionListsHydrated) return
		sessionListsHydrated = true
		val kv = store.keyValueStore
		val cachedGvl = runCatching {
			val root = InthJson.storage.parseToJsonElement(kv.read(gvlCacheKey) ?: return@runCatching null) as JsonObject
			val fetchedAt = (root["fetchedAt"] as JsonPrimitive).content.toLong()
			val source = ListSource.read(root["source"]) ?: return@runCatching null
			GlobalVendorListJson.read(root["gvl"])?.let { Triple(fetchedAt, it, source) }
		}.getOrNull()
		if (cachedGvl != null) {
			sessionBaseGvl = cachedGvl.second
			sessionGvlSource = cachedGvl.third
			compatIabListFetchedAt = cachedGvl.first
			compatIabListFromCache = true
			iabAssets.send(IabAssetPhase.Event.Hydrated(fromCache = true))
		}
		if (compatAdditionalConsentList == null) {
			runCatching {
				val root = InthJson.storage.parseToJsonElement(kv.read(atpCacheKey) ?: return@runCatching) as JsonObject
				val source = ListSource.read(root["source"]) ?: return@runCatching
				compatAdditionalConsentList = InthJson.storage.decodeFromJsonElement(AdditionalConsentList.serializer(), root["list"]!!)
				sessionAtpSource = source
			}
		}
	}

	/**
	 * Narrows the held vendor list to the current `iab-tcf` adapter, and plans a fetch when
	 * the list is missing or stale, or the adapter names Google ATPs and none are held.
	 * `syncSessionIABLocked` in Swift.
	 */
	private fun syncSessionListsLocked(): IabListPlan? {
		if (legacyTransport != null || disposed) return null
		val view = session.view ?: return null
		if (session.status == SessionStatus.FAILED) return null
		hydrateSessionListsLocked()
		val lists = SessionTcfAdapter.find(view.adapters)
		if (lists == null) {
			compatGvl = null
			// The bus still names the adapter's CMP: the next projection takes it off.
			if (sessionIabConfig != null) iabConfigUnpublished = true
			sessionIabConfig = null
			if (iabSavesInFlight == 0) setRestoredIabLocked(null, key = null)
			return null
		}
		val resolved = lists.resolveConfiguration(config.iab, view.wording.language)
		// The bus carries the CMP settings: a change publishes it even when no list is fetched.
		if (resolved != sessionIabConfig) iabConfigUnpublished = true
		sessionIabConfig = resolved
		// An empty scope names no scope, as `narrowToVendorIds` and the fetch read it: the whole list.
		val vendors = (lists.vendors ?: config.vendors)?.takeIf { it.isNotEmpty() }
		val gvlSource = ListSource(vendors?.map { it.toLong() }, lists.gvlUrl)
		val atpSource = ListSource(lists.adTechProviders.distinct().sorted(), lists.adTechProvidersUrl)
		// A list fetched for another scope or URL is not this policy's list.
		if (sessionBaseGvl != null && sessionGvlSource?.servesVendors(gvlSource) != true) {
			sessionBaseGvl = null
			sessionGvlSource = null
		}
		if (compatAdditionalConsentList != null && sessionAtpSource != atpSource) {
			compatAdditionalConsentList = null
			sessionAtpSource = null
		}
		narrowSessionListLocked(vendors)
		restoreSessionIabLocked(view.hashes.policy, view.policy)
		// A decision made against other disclosures is not this list's: it is dropped and asked again.
		val decision = compatIabConsent
		val heldBefore = decision
		if (decision != null && listIsUsableLocked() && decision.listIdentity != compatGvlIdentity) {
			compatIabConsent = null
			iabAskAgain = true
			iabBusDirty = true
		}
		// A provider the policy or Google's list no longer discloses keeps no grant. Until the list
		// for this policy lands, the policy's own provider IDs bound what stands.
		compatIabConsent = compatIabConsent?.keepingAdTechProviders(
			(compatAdditionalConsentList?.providers?.map { it.id } ?: lists.adTechProviders).toSet(),
		)
		// A decision saved under other CMP settings. Other publisher restrictions change what the
		// person agreed to, so it is asked again, as the web resets on `restrictionsChanged`. Other
		// settings carry the same choices into a TC String under the settings now in force.
		val held = compatIabConsent
		val gvl = compatGvl
		if (held != null && resolved != null && gvl != null && held.listIdentity == compatGvlIdentity && held.configuration != resolved) {
			// Choices the new settings cannot encode, such as a custom purpose no longer offered, are asked again too.
			val carried = if (held.configuration.sameListedRestrictions(resolved, gvl)) held.encodedUnder(resolved, gvl) else null
			if (carried != null) {
				compatIabConsent = carried
			} else {
				compatIabConsent = null
				iabAskAgain = true
			}
		}
		// The storage bus still carries the decision as it was: the next projection republishes it,
		// whether or not a list is fetched.
		if (compatIabConsent != heldBefore) iabBusDirty = true
		// A list whose last fetch failed waits out its own backoff, whatever the other list did.
		val needGvl = !listIsUsableLocked() && !waitingLocked(gvlRetry, gvlSource)
		// The ATP list ages out as the vendor list does.
		val needAtp = lists.adTechProviders.isNotEmpty() &&
			compatAdditionalConsentList?.isCurrent(clock.nowMillis(), config.iabListMaxAgeMs) != true &&
			!waitingLocked(atpRetry, atpSource)
		val transport = listTransport ?: return null
		if (!needGvl && !needAtp) return null
		val key = listOf(
			if (needGvl) 1 else 0,
			vendors?.joinToString(",").orEmpty(),
			lists.gvlUrl.orEmpty(),
			if (needAtp) 1 else 0,
			lists.adTechProviders.joinToString(","),
			lists.adTechProvidersUrl.orEmpty(),
		).joinToString("|")
		// One fetch per key, and none for a key still waiting out a failure's backoff.
		val before = iabAssets.state
		iabAssets.send(IabAssetPhase.Event.Plan(key))
		val after = iabAssets.state
		if (after == before || after !is IabAssetPhase.Loading) return null
		return IabListPlan(key, transport, needGvl, vendors, lists.gvlUrl, needAtp, lists.adTechProviders, lists.adTechProvidersUrl, gvlSource, atpSource)
	}

	/**
	 * Holds the decision the session's stored `iab-tcf` record carries, narrowed to the gates
	 * open now, so a restart, a state fetch or a withdrawal is reflected in the TC String:
	 * the restore in Swift's `syncSessionIABLocked`. Without a record there is no decision.
	 */
	private fun restoreSessionIabLocked(fingerprint: String, policy: ResolvedPolicy) {
		if (iabSavesInFlight > 0) return
		val record = session.state.adapters[Scope.DEVICE][AdapterKind.IAB_TCF]
		val configuration = sessionIabConfig
		val gvl = compatGvl
		if (record == null || configuration == null || gvl == null) {
			setRestoredIabLocked(null, key = null)
			return
		}
		val gates = session.gates
		val key = listOf(
			record.output,
			record.nativeInput.orEmpty(),
			gates.entries.sortedBy { it.key }.joinToString("|") { "${it.key}:${if (it.value.open) 1 else 0}" },
			configuration.toString(),
			gvl.vendorListVersion.toString(),
			gvl.vendors.keys.sorted().joinToString(","),
			compatAdditionalConsentList?.disclosureID.orEmpty(),
			compatCustomVendors.joinToString(",") { it.id },
			session.subjectId,
			externalId.orEmpty(),
			fingerprint,
		).joinToString("\u0000")
		if (key == sessionIabRestoreKey) return
		// The restored decision keeps the identity of the list it was made against, not the list held now.
		val restored = SessionIabRestore.restore(
			record = record,
			configuration = configuration,
			gvl = gvl,
			gates = gates,
			policy = policy,
			subjectId = session.subjectId,
			externalId = externalId,
			fingerprint = fingerprint,
			additionalConsentList = compatAdditionalConsentList,
			customVendors = compatCustomVendors,
			previous = compatIabConsent,
		)?.copy(listIdentity = storedListIdentitiesLocked()[record.output])
		// A stored decision that no longer stands, such as one confirmed under other publisher
		// restrictions, is asked again, as on the web.
		if (restored == null) iabAskAgain = true
		setRestoredIabLocked(restored, key)
	}

	private val listIdentitiesKey: String
		get() = if (config.testContext.isNullOrEmpty()) IAB_LIST_IDENTITIES_KEY else TEST_IAB_LIST_IDENTITIES_KEY

	/** The list identity of each recently saved TC String, so a restored decision keeps its own. */
	private fun storedListIdentitiesLocked(): Map<String, String> = runCatching {
		val root = InthJson.storage.parseToJsonElement(store.keyValueStore.read(listIdentitiesKey) ?: return emptyMap()) as JsonObject
		root.mapValues { (it.value as JsonPrimitive).content }
	}.getOrDefault(emptyMap())

	/** Remembers [consent]'s list identity under its TC String, beside the last few saved. */
	private fun rememberListIdentityLocked(consent: IabCommittedConsent) {
		val identity = consent.listIdentity ?: return
		val kept = (storedListIdentitiesLocked() - consent.tcString).entries.toList().takeLast(MAX_LIST_IDENTITIES - 1)
		val next = JsonObject(kept.associate { it.key to JsonPrimitive(it.value) } + (consent.tcString to JsonPrimitive(identity)))
		runCatching { store.keyValueStore.write(listIdentitiesKey, next.toString()) }
	}

	private fun setRestoredIabLocked(consent: IabCommittedConsent?, key: String?) {
		sessionIabRestoreKey = key
		if (consent == compatIabConsent) return
		compatIabConsent = consent
		iabBusDirty = true
	}

	private fun runListPlan(plan: IabListPlan) {
		effectiveExecutor.execute {
			if (disposed) return@execute
			var gvl: GlobalVendorList? = null
			var atp: List<AdTechProvider>? = null
			var failure: String? = null
			if (plan.needGvl) {
				try {
					gvl = plan.transport.fetchGvl(plan.vendors, plan.gvlUrl)
				} catch (error: Exception) {
					failure = "The vendor list could not be fetched: ${error.message ?: error}"
				}
			}
			if (plan.needAtp) {
				try {
					atp = plan.transport.fetchAdTechProviders(plan.atpProviders, plan.atpUrl)
				} catch (error: Exception) {
					failure = listOfNotNull(failure, "The Google ATP list could not be fetched: ${error.message ?: error}").joinToString(" ")
				}
			}
			// A list asked for and not served is a failed fetch too: without one the next
			// session change would ask again at once.
			if (failure == null && plan.needGvl && gvl == null) {
				failure = "The vendor list fetch answered with no list."
			} else if (failure == null && plan.needAtp && atp == null) {
				failure = "The Google ATP list fetch answered with no list."
			}
			locked {
				if (disposed) return@locked
				// A refresh that changed the lists' scope or source started a newer plan: this
				// one's lists are for the old one, so none of them is installed or cached.
				val active = iabAssets.state
				if (active !is IabAssetPhase.Loading || active.key != plan.key) return@locked
				iabAssets.send(
					if (failure != null) IabAssetPhase.Event.FetchFailed(plan.key) else IabAssetPhase.Event.Fetched(plan.key, fromCache = false),
				)
				val now = clock.nowMillis()
				val kv = store.keyValueStore
				if (plan.needGvl) gvlRetry = if (gvl == null) nextRetryLocked(gvlRetry, plan.gvlSource) else null
				if (plan.needAtp) atpRetry = if (atp == null) nextRetryLocked(atpRetry, plan.atpSource) else null
				if (gvl != null) {
					sessionBaseGvl = gvl
					sessionGvlSource = plan.gvlSource
					compatIabListFetchedAt = now
					compatIabListFromCache = false
					compatIabListOffline = false
					kv.write(
						gvlCacheKey,
						buildJsonObject {
							put("fetchedAt", now)
							put("source", plan.gvlSource.toJson())
							put("gvl", GlobalVendorListJson.toJsonElement(gvl))
						}.toString(),
					)
				}
				if (atp != null) {
					val list = AdditionalConsentList(providers = atp, fetchedAt = now)
					compatAdditionalConsentList = list
					sessionAtpSource = plan.atpSource
					kv.write(
						atpCacheKey,
						buildJsonObject {
							put("source", plan.atpSource.toJson())
							put("list", InthJson.storage.encodeToJsonElement(AdditionalConsentList.serializer(), list))
						}.toString(),
					)
				}
				if (gvl != null || atp != null) {
					publishBusLocked(publishProjectedSnapshotLocked())
				}
			}
			failure?.let { emitError(KernelError("iab-assets-unavailable", it)) }
		}
	}

	/**
	 * `false` while the stored refusals could not be read. Until they are, every switchable
	 * declared vendor counts as refused, in memory only. Under [mutationLock].
	 */
	private var refusalsRead = false

	/**
	 * The save that last set each vendor's device switch, so a save whose session press fails
	 * rolls back only the switches no later save or reset has set since. Under [mutationLock].
	 */
	private val deviceVendorOwners = HashMap<String, Any>()

	/** The underlying schema-3 policy consent session. */
	public val session: ConsentSession = ConsentSession(
		ConsentSessionConfig(
			transport = policyTransport,
			property = config.resolvedProperty,
			age = config.age,
			language = config.overrides.language,
			country = config.overrides.country,
			region = config.overrides.region,
			registration = config.registration,
			storage = store.keyValueStore,
			readGpc = { currentGpcSignal().active },
			clock = SessionClock(clock),
			uuid = subjectIdGenerator,
			sdk = "@inth/${config.platform ?: InthProtocol.PLATFORM_ANDROID}@${config.sdkVersion}+e1",
			autoFlush = true,
			executor = effectiveExecutor,
			dryRun = config.dryRun,
			onDiagnostic = { code, detail -> handleSessionDiagnostic(code, detail) },
			onIdentityTokenExpired = config.onIdentityTokenExpired,
			experiment = config.experiment,
			testContext = config.testContext,
			// The declared categories; nothing declared offers `necessary` alone.
			choicePurposes = declaredChoicePurposes(),
			onActsCommitted = { committed -> choiceCommitted(committed) },
			codeServices = codeVendors.associate { it.id to it.category.toPurpose() },
			refusedServices = { refusedServicesRef.get() },
		),
	)

	private val sessionSub: Subscription = session.subscribe {
		publishProjectedSnapshot()
		flushPendingRuntimeCategoryWarnings()
	}

	// -----------------------------------------------------------------------
	// Declared consent categories
	//
	// On a category-only policy the choice controls offer the categories the app
	// declares in [NativeConfig.consentCategories] plus the ones its integrations
	// register, as `baseChoicePurposes` in `packages/sdk/core/src/kernel/session-kernel.ts`
	// does on the web. Nothing declared or registered offers `necessary` alone. A
	// category used at runtime that is neither gets a debug-build warning
	// (`warnUndeclaredRuntimeCategories`).

	/**
	 * Where debug-build warnings go, or `null` for none. `InthAndroid` sets it to
	 * `Log.w` in a debuggable app; tests capture it.
	 */
	@InthInternalApi
	@Volatile
	var developmentWarning: ((String) -> Unit)? = null

	/**
	 * Declare categories the app uses at runtime, so the choice controls offer them.
	 *
	 * The vendor integrations in `inth-android` call this for the categories they bind
	 * before they subscribe, as the web counts a loaded script's category. Call it
	 * yourself for an SDK you gate by hand, before the first prompt shows. A category
	 * registered after the prompt is built updates the controls of the next prompt.
	 * `necessary` is always offered and needs no declaration.
	 */
	fun registerConsentCategories(categories: List<ConsentCategory>) {
		// One registration at a time from the union to the session, so an older list cannot
		// land after a newer one. Not [categoryLock]: the session notifies observers that may
		// read the declared categories on other threads.
		synchronized(categoryRegistrationLock) {
			val changed = synchronized(categoryLock) {
				registeredConsentCategories.addAll(categories.filter { it.optional })
			}
			if (!changed) return
			val purposes = declaredChoicePurposes()
			choicePurposesWillApply?.invoke()
			session.setChoicePurposes(purposes)
		}
	}

	/** Held from a registration's union until the session has its category list. */
	private val categoryRegistrationLock = Any()

	/** Test seam: runs after a registration builds its category list, before the session receives it. */
	@Volatile
	internal var choicePurposesWillApply: (() -> Unit)? = null

	private fun declaredCategories(): Set<ConsentCategory> = synchronized(categoryLock) {
		buildSet {
			add(ConsentCategory.NECESSARY)
			addAll(config.consentCategories.orEmpty())
			addAll(registeredConsentCategories)
			// A declared vendor offers its category, as web `declaredVendorCategories`.
			codeVendors.forEach { add(it.category) }
		}
	}

	private fun declaredChoicePurposes(): List<Purpose> = declaredCategories().map { it.toPurpose() }

	/**
	 * Warn once, through [developmentWarning], when app code uses a category that is
	 * not declared and the policy offers only declared categories. Before a policy
	 * resolves, the category waits until one does.
	 */
	private fun noteRuntimeCategory(category: ConsentCategory) {
		if (!category.optional || developmentWarning == null) return
		val message = synchronized(categoryLock) {
			if (category in undeclaredCategoryWarnings || category in declaredCategories()) return
			val policy = session.policy
			if (policy == null) {
				pendingRuntimeCategories.add(category)
				return
			}
			undeclaredCategoryWarningLocked(category, policy)
		}
		message?.let { developmentWarning?.invoke(it) }
	}

	private fun flushPendingRuntimeCategoryWarnings() {
		val messages = synchronized(categoryLock) {
			if (pendingRuntimeCategories.isEmpty()) return
			val policy = session.policy ?: return
			val declared = declaredCategories()
			val queued = pendingRuntimeCategories.toList()
			pendingRuntimeCategories.clear()
			queued.filter { it !in declared && it !in undeclaredCategoryWarnings }
				.mapNotNull { undeclaredCategoryWarningLocked(it, policy) }
		}
		val sink = developmentWarning ?: return
		messages.forEach(sink)
	}

	/** The warning for [category], or `null` when [policy] does not narrow to declared categories. */
	private fun undeclaredCategoryWarningLocked(category: ConsentCategory, policy: ResolvedPolicy): String? {
		val categoryOnly = policy.operations.all { it.key.startsWith("purpose:") } &&
			policy.adapters?.any { it.kind == AdapterKind.IAB_TCF } != true
		if (!categoryOnly) return null
		undeclaredCategoryWarnings.add(category)
		return "[inth] \"${category.wireName}\" is used at runtime but not declared in consentCategories " +
			"or by an integration; add it to consentCategories or call registerConsentCategories " +
			"so visitors can grant consent."
	}

	// -----------------------------------------------------------------------
	// Lifecycle

	/** Hydrates stored state synchronously, then fetches policy and state on [executor]. */
	fun bootstrap() {
		synchronized(lifecycleLock) {
			val state = lifecycle.state
			if (state != CoreLifecycle.Created && state !is CoreLifecycle.Failed) return
			lifecycle.send(CoreLifecycleEvent.Bootstrap)
		}
		try {
			hydrateAndStart()
		} catch (error: Throwable) {
			lifecycle.send(CoreLifecycleEvent.BootstrapFailed(error.message ?: error.toString()))
			throw error
		}
	}

	private fun hydrateAndStart() {
		locked {
			loadRefusedServicesLocked()
			store.initializeTcStorageBus(config.iab)
			if (legacyTransport != null) {
				// RN contract-1 compat path: check stored legacy envelope for retired-field refusal
				val legacyEnv = store.readEnvelope()
				if (legacyEnv != null) {
					hydratedStored.set(true)
					compatGvl = legacyEnv.gvl
					compatAdditionalConsentList = legacyEnv.additionalConsentList
					compatCustomVendors = legacyEnv.customVendors.orEmpty()
					// The list identity stays out of the envelope; the core keeps it beside each saved TC String.
					compatIabConsent = legacyEnv.iabConsent?.let { it.copy(listIdentity = storedListIdentitiesLocked()[it.tcString]) }
					compatIabListFetchedAt = legacyEnv.iabListFetchedAt
					compatIabModel = legacyEnv.snapshot.model == ConsentModel.IAB
					compatLocalChoice = legacyEnv.snapshot.explicitChoice
					compatIabListFromCache = legacyEnv.gvl != null
					compatIabListOffline = false
				} else {
					hydratedStored.set(session.hasStoredState)
				}
				val initial = publishProjectedSnapshotLocked()
				if (legacyEnv == null) {
					// RN bridge tests inspect com.inth.snapshot after first bootstrap
					store.writeEnvelope(SnapshotEnvelope(snapshot = initial), publishBus = false)
				} else {
					publishBusLocked(initial)
				}
			} else {
				hydratedStored.set(session.hasStoredState)
				publishProjectedSnapshotLocked()
			}
		}

		effectiveExecutor.execute {
			if (disposed) return@execute
			if (legacyTransport != null) {
				runLegacyCompatInit()
			} else {
				session.start()
				if (disposed) return@execute
				locked {
					publishProjectedSnapshotLocked()
				}
			}
			lifecycle.send(CoreLifecycleEvent.Started)
		}
	}

	/**
	 * Stop for good: no queued or late work is applied, no observer is called again, and
	 * every write is refused with `disposed`. Clears no stored state. [Inth.uninstall] calls it.
	 */
	fun dispose() {
		lifecycle.send(CoreLifecycleEvent.Dispose)
	}

	/** Effects of entering [CoreLifecycle.Disposed]; runs once, under the lifecycle's lock. */
	private fun releaseOnDispose() {
		sessionSub.close()
		session.dispose()
		synchronized(mutationLock) {
			cancelDeadline()
			cancelDeadline = {}
			deadlineAt = null
			pendingNotifications.clear()
		}
		snapshotObservers.clear()
		errorObservers.clear()
		choiceRecordedObservers.clear()
		surfaceShownObservers.clear()
		permissionsChangedObservers.clear()
		ownPool?.shutdown()
	}

	val isBootstrapped: Boolean
		get() = lifecycle.state.let { it == CoreLifecycle.Starting || it == CoreLifecycle.Running }

	val hasStoredSnapshot: Boolean
		get() = hydratedStored.get() || session.hasStoredState

	// -----------------------------------------------------------------------
	// Synchronous read API (before-first-frame safe)

	private fun readableSnapshotLocked(snap: ConsentSnapshot = snapshotRef.get()): ConsentSnapshot {
		if (compatIabModel && !listIsUsableLocked()) {
			return snap.copy(effectivePermissions = ConsentState.DENY_ALL)
		}
		return snap
	}

	/** Current projected [ConsentSnapshot]. Lock-free volatile read on the schema-3 path. */
	fun snapshot(): ConsentSnapshot {
		val snap = snapshotRef.get()
		if (compatIabModel && locked { !listIsUsableLocked() }) {
			return snap.copy(effectivePermissions = ConsentState.DENY_ALL)
		}
		return snap
	}

	/** Current UI [Envelope] from the policy session, or `null` before a policy resolves. */
	fun envelope(): Envelope? = session.envelope

	/** Full engine [SessionGateResult] for any operation or service key. */
	fun gateOperation(operationKey: String): SessionGateResult = session.gate(GateTarget.ByKey(operationKey))

	/** Full engine [SessionGateResult] for a [Purpose]. */
	fun gatePurpose(purpose: Purpose): SessionGateResult {
		ConsentCategory.fromWireName(purpose.wire)?.let(::noteRuntimeCategory)
		return session.gate(purpose)
	}

	/** Advisory activity check against exercised rights and active signals. */
	fun allowsActivity(activity: Activity): Boolean = session.allows(activity)

	/** Formatted server wording slot text, or `null` if absent. */
	fun slotText(slot: String): SessionSlotText? = session.slotText(slot)

	/** Pending two-step lifts awaiting [confirmOptBackIn]. */
	fun pendingOptBackIns(): List<PendingOptBackInRequest> = session.pendingOptBackIns

	/** Assigned experiment arm for this session, or `null` when no experiment is configured. */
	fun experiment(): com.inth.core.session.ExperimentAssignment? = session.experiment

	/** Theme overrides of the assigned experiment arm, or `null` for `control` or unset. */
	fun experimentTheme(): Map<String, Any?>? = session.experimentTheme

	/** Whether [category] may run right now; `false` for optional categories until ready. */
	fun isAllowed(category: ConsentCategory): Boolean {
		noteRuntimeCategory(category)
		return snapshot().isAllowed(category)
	}

	/** Three-state permission (`GRANTED`, `DENIED`, `PENDING`) for [category]. */
	fun decision(category: ConsentCategory): ConsentDecision = snapshot().decision(category)

	/** Whether a resolved policy is active (including hydrated from cached init on relaunch). */
	fun isReady(): Boolean = snapshotRef.get().isReady

	/** Opt-out display state derived from the session's policy and mirror. */
	fun optOutState(): ResolvedOptOutState =
		resolveOptOutState(snapshotRef.get(), session.policy, session.state)

	/** Opt-out or GPC lock reason for [category], or `null`. */
	fun categoryOptOutLock(category: ConsentCategory): OptOutLock? =
		resolveCategoryOptOutLock(snapshotRef.get(), optOutState(), category)

	/** Observe [category]'s boolean permission; fires immediately on calling thread and on every snapshot update. */
	fun gate(
		category: ConsentCategory,
		onChange: (Boolean) -> Unit,
	): Subscription {
		noteRuntimeCategory(category)
		val sub = onChange { snap -> onChange(snap.isAllowed(category)) }
		onChange(snapshot().isAllowed(category))
		return sub
	}

	/** Observe [category]'s three-state [ConsentDecision]; fires immediately on calling thread. */
	fun gateDecision(
		category: ConsentCategory,
		onDecision: (ConsentDecision) -> Unit,
	): Subscription {
		noteRuntimeCategory(category)
		val last = AtomicReference<ConsentDecision?>(null)
		fun deliver(value: ConsentDecision) {
			if (last.getAndSet(value) != value) onDecision(value)
		}
		val sub = onChange { snap -> deliver(snap.decision(category)) }
		deliver(snapshot().decision(category))
		return sub
	}

	fun onChange(observer: (ConsentSnapshot) -> Unit): Subscription {
		snapshotObservers.add(observer)
		return Subscription { snapshotObservers.remove(observer) }
	}

	fun onError(observer: (KernelError) -> Unit): Subscription {
		errorObservers.add(observer)
		return Subscription { errorObservers.remove(observer) }
	}

	/** Observe each recorded choice. Web `choice:recorded`; see [ChoiceRecordedEvent]. */
	fun onChoiceRecorded(observer: (ChoiceRecordedEvent) -> Unit): Subscription {
		choiceRecordedObservers.add(observer)
		return Subscription { choiceRecordedObservers.remove(observer) }
	}

	/** Observe each prompt impression. Web `surface:shown`; see [SurfaceShownEvent]. */
	fun onSurfaceShown(observer: (SurfaceShownEvent) -> Unit): Subscription {
		surfaceShownObservers.add(observer)
		return Subscription { surfaceShownObservers.remove(observer) }
	}

	/**
	 * Call [warn] once for each unclaimed sandbox `/init` reports, now and later, with what
	 * to do about it. `inth-android` installs it on every core it starts. It changes nothing
	 * about consent.
	 */
	@InthInternalApi
	fun warnWhileUnclaimed(warn: (String) -> Unit): Subscription {
		val warned = AtomicReference<String?>(null)
		fun check(snapshot: ConsentSnapshot) {
			val unclaimed = snapshot.unclaimed ?: return
			if (warned.getAndSet(unclaimed.expiresAt) == unclaimed.expiresAt) return
			warn(unclaimedSandboxWarning(unclaimed, clock.nowMillis()))
		}
		val sub = onChange(::check)
		check(snapshot())
		return sub
	}

	/** Observe each change of [ConsentSnapshot.effectivePermissions]. Web `permissions:changed`. */
	fun onPermissionsChanged(observer: (PermissionsChangedEvent) -> Unit): Subscription {
		permissionsChangedObservers.add(observer)
		return Subscription { permissionsChangedObservers.remove(observer) }
	}

	/** Always `false`: local bundled policy manifests are retired; the server resolves policies. */
	val isPolicyStale: Boolean
		get() = false

	// -----------------------------------------------------------------------
	// New policy-session mutation API

	/** Press a control in the current [Envelope] (`accept-all`, `reject-all`, right link, switch, etc.). */
	fun press(control: String, options: PressOptions = PressOptions()): PressResult =
		session.press(control, options)

	/** Confirm step 2 of a two-step lift started by [press]. */
	fun confirmOptBackIn(requestId: String, options: ConfirmOptions = ConfirmOptions()): PressResult =
		session.confirm(requestId, options)

	/** Cancel a pending two-step lift. */
	fun cancelOptBackIn(requestId: String) = session.cancel(requestId)

	/** Record that a notice version or objection route was visibly delivered. */
	fun markDelivered(target: String) = session.markDelivered(target)

	/** Update the visitor's age input and re-fetch `/v1/consent/init`. */
	fun setAge(age: AgeInput) {
		if (disposed) return
		// The session re-fetches /init, which blocks: never on the caller's thread.
		effectiveExecutor.execute {
			if (disposed) return@execute
			session.setAge(age)
			if (!disposed) publishProjectedSnapshot()
		}
	}

	/** Update the visitor's preferred language tag and re-fetch `/v1/consent/init`. */
	fun setLanguage(tag: String?) {
		if (disposed) return
		val epoch = locked {
			overrides = overrides.copy(language = tag)
			publishProjectedSnapshotLocked()
			// A language queued before this one is older: it must not land after.
			languageEpoch.incrementAndGet()
		}
		// The session re-fetches /init, which blocks: never on the caller's thread.
		effectiveExecutor.execute { applyLatestInitInputs(epoch) }
	}

	/**
	 * Hands the session the latest language and territory and fetches `/init` once. Only the
	 * newest queued change runs it, and it reads the overrides when it runs, so neither an older
	 * change finishing late nor a language queued behind a territory change is lost.
	 */
	private fun applyLatestInitInputs(epoch: Long) {
		if (disposed || languageEpoch.get() != epoch) return
		val latest = locked { overrides }
		session.setTerritory(latest.country, latest.region, refresh = false)
		session.setLanguage(latest.language)
		if (!disposed) publishProjectedSnapshot()
	}

	// -----------------------------------------------------------------------
	// Existing public mutation API (mapped onto ConsentSession)

	/** Record a decision via [CommitIntent], preserving `expectedRevision` optimistic concurrency. */
	fun save(intent: CommitIntent, expectedRevision: Long? = null): CommitResult {
		if (disposed) return refusedAsDisposed()
		var adapterRecords: List<ActAdapterRecord>? = null
		var env: Envelope? = null
		var useSession = false
		var compatResult: CommitResult? = null
		var previousIabConsent: IabCommittedConsent? = null
		var stagedIabConsent = false
		// What the session records: an IAB save's categories filled in from its TCF purposes.
		var resolved = intent

		locked {
			val current = snapshotRef.get()
			if (expectedRevision != null && expectedRevision != current.revision) {
				val err = KernelError("concurrent-change", "Snapshot moved from revision $expectedRevision to ${current.revision}")
				return CommitResult(
					ok = false,
					revision = current.revision,
					confirmed = emptyMap(),
					queued = false,
					delivered = false,
					error = err,
				)
			}
			// A custom IAB save records what the visitor was shown, so it must name the
			// snapshot its draft was opened on. Swift refuses the same save.
			if (intent is CommitIntent.Iab && expectedRevision == null) {
				return CommitResult(
					ok = false,
					revision = current.revision,
					confirmed = emptyMap(),
					queued = false,
					delivered = false,
					error = KernelError("iab-draft-required", "Open a native IAB draft and save its disclosure revision"),
				)
			}

			// A session policy without an `iab-tcf` adapter has no TC String to save, as in Swift.
			if (intent is CommitIntent.Iab && legacyTransport == null && session.view != null &&
				session.status != SessionStatus.FAILED && !sessionIabPolicyLocked()
			) {
				return CommitResult(
					ok = false,
					revision = current.revision,
					confirmed = emptyMap(),
					queued = false,
					delivered = false,
					error = KernelError("iab-unavailable", "The resolved policy does not use IAB"),
				)
			}
			val iabModel = iabModelLocked()
			val iabIntent: CommitIntent.Iab? = when {
				intent is CommitIntent.Iab -> {
					if (!listIsUsableLocked()) {
						return CommitResult(
							ok = false,
							revision = current.revision,
							confirmed = emptyMap(),
							queued = false,
							delivered = false,
							error = KernelError("iab-list-stale", "Global Vendor List is stale"),
						)
					}
					withPurposeCategoriesLocked(intent).also { resolved = it }
				}
				iabModel && intent is CommitIntent.All -> {
					if (!listIsUsableLocked()) {
						return CommitResult(
							ok = false,
							revision = current.revision,
							confirmed = emptyMap(),
							queued = false,
							delivered = false,
							error = KernelError("iab-list-stale", "Global Vendor List is stale"),
						)
					}
					val acceptAll = iabAcceptAllChoicesLocked()
					if (acceptAll == null) {
						return CommitResult(
							ok = false,
							revision = current.revision,
							confirmed = emptyMap(),
							queued = false,
							delivered = false,
							error = KernelError("iab-unavailable", "IAB configuration and Global Vendor List are required"),
						)
					}
					CommitIntent.Iab(acceptAll, intent.consentsByCategory)
				}
				// Without a usable list, Reject all records the category refusals alone.
				iabModel && intent is CommitIntent.Necessary && iabConfigLocked() != null && compatGvl != null && listIsUsableLocked() ->
					CommitIntent.Iab(IabChoices(), intent.consentsByCategory)
				else -> null
			}

			if (iabIntent != null) {
				// The request is checked as given first: narrowing drops IDs with no category, so an
				// unknown or repeated ID must be refused before it can disappear.
				val requested = validateAndBuildIabConsentLocked(iabIntent, current, checkRestrictions = false)
				val iabResult = if (requested.error != null) {
					requested
				} else {
					validateAndBuildIabConsentLocked(narrowToPredictedGatesLocked(intent, iabIntent), current)
				}
				if (iabResult.error != null) {
					return CommitResult(
						ok = false,
						revision = current.revision,
						confirmed = emptyMap(),
						queued = false,
						delivered = false,
						error = iabResult.error,
					)
				}
				// Kept aside until the session accepts the save: a refused one must not reach the bus.
				previousIabConsent = compatIabConsent
				stagedIabConsent = true
				compatIabConsent = iabResult.committed
				iabResult.committed?.let(::rememberListIdentityLocked)
				// A save of the decision the record already holds leaves the record, the gates and
				// the day as they were: the next sync restores it anyway, so it is narrowed again.
				if (iabResult.committed?.tcString == session.state.adapters[Scope.DEVICE][AdapterKind.IAB_TCF]?.output) {
					sessionIabRestoreKey = null
				}
				adapterRecords = iabResult.committed?.let { c ->
					listOf(
						ActAdapterRecord(
							kind = AdapterKind.IAB_TCF,
							version = "1",
							nativeInput = c.addtlConsent,
							output = c.tcString,
						),
					)
				}
			} else if (compatIabModel && intent is CommitIntent.Necessary) {
				compatIabConsent = null
			}

			env = session.envelope
			if (env != null && session.policy != null) {
				useSession = true
				// Until the session stores the record, a sync must not restore the one before it.
				if (stagedIabConsent) {
					if (iabSavesInFlight == 0) iabPreSaveConsent = previousIabConsent
					iabSavesInFlight += 1
				}
			} else if (legacyTransport != null) {
				val consents = intent.consentsByCategory.entries.associate { (k, v) -> k.wireName to v }
				val now = clock.nowMillis()
				val choiceBefore = compatLocalChoice
				compatLocalChoice = ExplicitChoice(
					consents = consents,
					action = intent.action,
					actionAt = now,
					fingerprint = current.resolution.fingerprint,
				)
				val (next, changed) = computeAndStoreSnapshotLocked()
				val envelope = SnapshotEnvelope(
					snapshot = next,
					lastIabActionAt = if (intent is CommitIntent.Iab) now else null,
					additionalConsentList = compatAdditionalConsentList,
					customVendors = compatCustomVendors.takeIf { it.isNotEmpty() },
					iabListFetchedAt = compatIabListFetchedAt,
					iabConsent = compatIabConsent,
					gvl = compatGvl,
				)
				if (!store.writeEnvelope(envelope, publishBus = false)) {
					// Nothing was recorded, so nothing changes: the choice, the TC string, the
					// published snapshot and the IABTCF_* rows all stay as they were.
					compatLocalChoice = choiceBefore
					if (stagedIabConsent) compatIabConsent = previousIabConsent
					snapshotRef.set(current)
					val err = KernelError("queue-write-failed", "The consent save could not be stored")
					emitError(err)
					return CommitResult(
						ok = false,
						revision = current.revision,
						confirmed = emptyMap(),
						queued = false,
						delivered = false,
						error = err,
					)
				}
				if (changed) queuePublishedLocked(next)
				scheduleDeadlineLocked(next)
				publishBusLocked(next)
				compatResult = CommitResult(
					ok = true,
					revision = next.revision,
					confirmed = consents,
					queued = !config.dryRun,
					delivered = false,
				)
			} else {
				if (stagedIabConsent) compatIabConsent = previousIabConsent
				val err = KernelError("policy-pending", "No resolved policy is available yet")
				emitError(err)
				return CommitResult(
					ok = false,
					revision = current.revision,
					confirmed = emptyMap(),
					queued = false,
					delivered = false,
					error = err,
				)
			}
		}

		if (compatResult != null) {
			return compatResult!!
		}

		val vendors = planVendorSave(intent, env!!)
		if (vendors.deviceOnly) {
			// Only code-declared vendors changed: web keeps those on the device and sends nothing.
			val stored = locked { commitDeviceVendorsLocked(vendors) }
			val next = publishProjectedSnapshot()
			if (stored != null) {
				return CommitResult(ok = true, revision = next.revision, confirmed = emptyMap(), queued = false, delivered = false)
			}
			val err = KernelError("queue-write-failed", "The vendor choice could not be stored")
			emitError(err)
			return CommitResult(ok = false, revision = next.revision, confirmed = emptyMap(), queued = false, delivered = false, error = err)
		}

		// The device's vendor refusals are stored before the session save, so no snapshot the save
		// publishes opens a vendor this save refuses. A store that refuses the write fails the save.
		val vendorSave = Any()
		val previousRefused = locked { commitDeviceVendorsLocked(vendors, vendorSave) }
		if (previousRefused == null) {
			if (stagedIabConsent) {
				locked {
					compatIabConsent = previousIabConsent
					endIabSaveLocked()
				}
			}
			val next = publishProjectedSnapshot()
			val err = KernelError("queue-write-failed", "The vendor choice could not be stored")
			emitError(err)
			return CommitResult(ok = false, revision = next.revision, confirmed = emptyMap(), queued = false, delivered = false, error = err)
		}
		// Execute session press/save OUTSIDE mutationLock so observer callbacks can preempt/re-enter safely!
		val res = try {
			applyIntentToSessionLocked(resolved, env!!, adapterRecords, vendors.policyDraft)
		} finally {
			if (stagedIabConsent) locked { endIabSaveLocked() }
		}
		if (res !is PressResult.Ok) {
			locked {
				if (stagedIabConsent) compatIabConsent = previousIabConsent
				// The save was refused: its device switches go too, except those a later save or reset set.
				rollBackDeviceVendorsLocked(vendorSave, previousRefused)
			}
		} else if (stagedIabConsent) {
			locked { iabAskAgain = false }
		}
		val next = publishProjectedSnapshot()
		locked {
			if (iabModelLocked() || compatIabConsent != null) publishBusLocked(next)
		}
		val confirmedMap = resolved.consentsByCategory.entries.associate { (k, v) -> k.wireName to v }
		return if (res is PressResult.Ok) {
			CommitResult(
				ok = true,
				revision = next.revision,
				confirmed = confirmedMap,
				queued = !config.dryRun,
				delivered = !config.dryRun && session.outbox.open().isEmpty(),
			)
		} else {
			val failure = (res as PressResult.Failed).reason
			val code = commitRefusalCode(failure)
			val err = KernelError(code, "Consent save refused: ${failure.wire}")
			emitError(err)
			CommitResult(
				ok = false,
				revision = next.revision,
				confirmed = emptyMap(),
				queued = false,
				delivered = false,
				error = err,
			)
		}
	}

	private fun refusedAsDisposed(): CommitResult = CommitResult(
		ok = false,
		revision = snapshotRef.get().revision,
		confirmed = emptyMap(),
		queued = false,
		delivered = false,
		error = KernelError("disposed", "This core was disposed"),
	)

	private fun commitRefusalCode(failure: PressFailure): String =
		when (failure) {
			PressFailure.QUEUE_WRITE_FAILED -> "queue-write-failed"
			PressFailure.POLICY_PENDING -> "policy-pending"
			PressFailure.STALE_VIEW, PressFailure.STEP_EXPIRED -> "concurrent-change"
			PressFailure.LOCKED,
			PressFailure.NOT_IN_ENVELOPE,
			PressFailure.NEEDS_PERSON,
			PressFailure.NEEDS_GUARDIAN,
			PressFailure.NEEDS_SELF,
			-> "invalid-intent"
		}

	/** Dismiss or acknowledge the current first-layer notice. Returns `true` when accepted. */
	fun dismissNotice(): Boolean {
		if (disposed) return false
		// The session may send inline: it is called with the core's lock free, so readers
		// never wait on a request.
		run {
			val env = session.envelope ?: return false
			val hasAck = env.controls.any { it is Control.Acknowledge }
			val res = if (hasAck) {
				session.acknowledge(AcknowledgeOptions(source = ActSource.BANNER))
			} else {
				session.dismiss("close", DismissOptions(source = ActSource.BANNER))
			}
			publishProjectedSnapshot()
			return res.ok
		}
	}

	/**
	 * Exercise every opt-out right the envelope's right links offer and the person has not
	 * exercised yet, with the core's lock free. Web `optOut()` under contract 2: a right
	 * whose press is refused is skipped, and [OptOutResult.changed] says whether any act
	 * was queued. [uiSource] is the surface the acts are attributed to; by default the
	 * snapshot's `activeUI`, else `custom-ui`.
	 */
	fun optOut(uiSource: ActSource? = null): OptOutResult =
		run {
			if (disposed) {
				return@run OptOutResult(ok = false, revision = snapshotRef.get().revision, reason = OptOutRefusalReason.NOT_AVAILABLE,
					error = KernelError("disposed", "This core was disposed"))
			}
			val rightLinks = session.envelope?.controls?.filterIsInstance<Control.RightLink>().orEmpty()
			if (rightLinks.isEmpty()) {
				return@run OptOutResult(
					ok = false,
					revision = snapshotRef.get().revision,
					reason = OptOutRefusalReason.NOT_AVAILABLE,
				)
			}
			val options = PressOptions(source = sourceOf(uiSource))
			var changed = false
			for (link in rightLinks) {
				for (rightId in link.rights) {
					if (rightId in link.exercised) continue
					val res = session.press(link.id, options.copy(right = rightId))
					changed = changed || (res is PressResult.Ok && res.acts.isNotEmpty())
				}
			}
			val next = publishProjectedSnapshot()
			OptOutResult(
				ok = true,
				revision = next.revision,
				optOut = next.optOut,
				changed = changed,
			)
		}

	/**
	 * Lift every exercised opt-out right, confirming a two-step lift's second step, with the
	 * core's lock free. Web `optIn()` under contract 2: lifts all or none, so a right Global
	 * Privacy Control holds right now refuses the whole call with `gpc-active`, and a right
	 * still exercised afterwards answers `held-by-account`. [uiSource] as in [optOut].
	 */
	fun optIn(uiSource: ActSource? = null): OptInResult =
		run {
			if (disposed) {
				return@run OptInResult(ok = false, revision = snapshotRef.get().revision, reason = OptInRefusalReason.STORAGE_FAILED,
					error = KernelError("disposed", "This core was disposed"))
			}
			val held = heldRightLinks()
			if (held.isEmpty()) {
				return@run OptInResult(
					ok = false,
					revision = snapshotRef.get().revision,
					reason = OptInRefusalReason.NOT_OPTED_OUT,
				)
			}
			if (held.any { link -> link.exercised.any(::liftRefusedBySignal) }) {
				return@run OptInResult(
					ok = false,
					revision = snapshotRef.get().revision,
					reason = OptInRefusalReason.GPC_ACTIVE,
				)
			}
			val options = PressOptions(source = sourceOf(uiSource))
			for (link in held) {
				for (rightId in link.exercised) {
					for (attempt in 0 until 2) {
						val current = heldRightLinks().firstOrNull { it.id == link.id }
						if (current == null || rightId !in current.exercised) break
						val step1 = session.press(link.id, options.copy(right = rightId, lift = true))
						if (step1 !is PressResult.Ok) break
						val conf = step1.confirmationRequired ?: continue
						if (!session.confirm(conf.requestId, ConfirmOptions(source = options.source)).ok) break
					}
				}
			}
			val next = publishProjectedSnapshot()
			if (heldRightLinks().isNotEmpty()) {
				OptInResult(ok = false, revision = next.revision, reason = OptInRefusalReason.HELD_BY_ACCOUNT)
			} else {
				OptInResult(ok = true, revision = next.revision)
			}
		}

	private fun heldRightLinks(): List<Control.RightLink> =
		session.envelope?.controls?.filterIsInstance<Control.RightLink>().orEmpty().filter { it.exercised.isNotEmpty() }

	/** Web `optBackInRefusalOf`: GPC, read live, holds [right] when the policy binds the signal to it. */
	private fun liftRefusedBySignal(right: String): Boolean =
		currentGpcSignal().active &&
			session.policy?.signals.orEmpty().any { it.signal == SignalKind.GPC && it.right == right }

	/** Web `sourceOf(uiSource ?? snapshot.activeUI)`: a surface keeps its name, anything else is `custom-ui`. */
	private fun sourceOf(uiSource: ActSource?): ActSource {
		val source = uiSource ?: when (snapshotRef.get().activeUI) {
			ActiveUI.BANNER -> ActSource.BANNER
			ActiveUI.DIALOG -> ActSource.DIALOG
			else -> null
		}
		return when (source) {
			ActSource.BANNER, ActSource.DIALOG, ActSource.WIDGET -> source
			else -> ActSource.CUSTOM_UI
		}
	}

	fun refresh() = refresh {}

	fun refresh(onComplete: () -> Unit) {
		if (disposed) return onComplete()
		effectiveExecutor.execute {
			try {
				if (disposed) return@execute
				if (legacyTransport != null) {
					runLegacyCompatInit()
				} else {
					session.refresh()
					if (!disposed) locked { publishProjectedSnapshotLocked() }
				}
			} finally {
				onComplete()
			}
		}
	}

	/**
	 * Attach [user] and, when [identityToken] is provided, identify the session in
	 * `known-person` scope (sending [identityToken] on `/v1/consent/state` and batches).
	 */
	fun identify(user: KernelUser, identityToken: String? = null) {
		if (disposed) return
		val epoch = locked {
			if (!switchIabUserLocked(user.externalId)) {
				emitError(KernelError("identity-write-failed", "Identity was not changed because its consent reset could not be persisted"))
				return
			}
			externalId = user.externalId
			publishProjectedSnapshotLocked()
			identityEpoch.get()
		}
		if (!identityToken.isNullOrBlank() && !config.dryRun) {
			effectiveExecutor.execute {
				// A logout or reset since this call ran inline and comes later: skip the sign-in.
				if (disposed || identityEpoch.get() != epoch) return@execute
				session.identify(identityToken, user.externalId, user.identityProvider)
				// One that landed while the identify was out still has the last word.
				if (identityEpoch.get() != epoch) session.signOut()
				if (!disposed) locked { publishProjectedSnapshotLocked() }
			}
		}
	}

	/**
	 * On the IAB compat path, a different user does not inherit the previous user's TC
	 * string or choice: both are dropped, durably, before the identity changes, and the
	 * IABTCF_* rows follow. Swift's `transitionIAB` does the same.
	 *
	 * @return `false` only when the reset could not be stored; nothing changed then.
	 */
	private fun switchIabUserLocked(nextExternalId: String?): Boolean {
		if (legacyTransport == null || (compatIabConsent == null && !compatIabModel)) return true
		if (externalId == nextExternalId) return true
		val before = snapshotRef.get()
		val iabBefore = compatIabConsent
		val choiceBefore = compatLocalChoice
		val externalIdBefore = externalId
		compatIabConsent = null
		compatLocalChoice = null
		externalId = nextExternalId
		val (next, changed) = computeAndStoreSnapshotLocked()
		val envelope = SnapshotEnvelope(
			snapshot = next,
			additionalConsentList = compatAdditionalConsentList,
			customVendors = compatCustomVendors.takeIf { it.isNotEmpty() },
			iabListFetchedAt = compatIabListFetchedAt,
			gvl = compatGvl,
		)
		if (!store.writeEnvelope(envelope, publishBus = false)) {
			compatIabConsent = iabBefore
			compatLocalChoice = choiceBefore
			externalId = externalIdBefore
			snapshotRef.set(before)
			return false
		}
		if (changed) queuePublishedLocked(next)
		scheduleDeadlineLocked(next)
		publishBusLocked(next)
		return true
	}

	/** Sign out locally, clearing known-person state and identity token. */
	fun logout() {
		if (disposed) return
		locked {
			identityEpoch.incrementAndGet()
			externalId = null
		}
		session.signOut()
		publishProjectedSnapshot()
	}

	/**
	 * Register or replace the callback invoked when `/v1/consent/state` or
	 * `/v1/consent/commands` rejects `identityToken` with HTTP 401 (`identity_token_invalid`).
	 * Return a fresh token to retry once, or `null`/empty to drop signed-in state cleanly.
	 */
	fun setOnIdentityTokenExpired(handler: (() -> String?)?) {
		session.setOnIdentityTokenExpired(handler)
	}

	/**
	 * Apply developer overrides (`country`, `region` and `language` update `/init`; `gpc`
	 * triggers live GPC signal check).
	 */
	fun setOverrides(overrides: KernelOverrides, merge: Boolean = true) {
		if (disposed) return
		val next: KernelOverrides
		val languageChanged: Boolean
		val territoryChanged: Boolean
		val gpcChanged: Boolean
		var epoch = 0L
		locked {
			val prev = this.overrides
			next = if (merge) {
				KernelOverrides(
					country = overrides.country ?: prev.country,
					region = overrides.region ?: prev.region,
					language = overrides.language ?: prev.language,
					gpc = overrides.gpc ?: prev.gpc,
				)
			} else {
				overrides
			}
			this.overrides = next
			languageChanged = next.language != prev.language
			territoryChanged = next.country != prev.country || next.region != prev.region
			gpcChanged = next.gpc != prev.gpc
			if (languageChanged || territoryChanged) epoch = languageEpoch.incrementAndGet()
			// A GPC change is published once the session has observed it, so the GPP string's
			// Gpc bit and its opt-outs come from the same signal state.
			if (!gpcChanged) publishProjectedSnapshotLocked()
		}
		if (gpcChanged) {
			session.observeSignals()
			locked { publishProjectedSnapshotLocked() }
		}
		if (legacyTransport != null) return
		// `/init` resolves the policy for the territory, so a new one needs a new `/init`,
		// as a new language does.
		if (languageChanged || territoryChanged) {
			effectiveExecutor.execute { applyLatestInitInputs(epoch) }
		}
	}

	/** Replay all due batches in the session's durable outbox. */
	fun flushPending(): FlushResult {
		if (disposed || config.dryRun) return FlushResult(delivered = 0, remaining = 0)
		val before = session.outbox.open().size
		session.flush()
		val after = session.outbox.open().size
		locked { publishProjectedSnapshotLocked() }
		return FlushResult(delivered = maxOf(0, before - after), remaining = after)
	}

	/** Clear consent choices and outbox, rotating away from any used subject id, then re-fetch `/init`. */
	fun reset() {
		if (disposed) return
		locked {
			identityEpoch.incrementAndGet()
			compatLocalChoice = null
			compatIabConsent = null
			iabAskAgain = false
			sessionIabRestoreKey = null
			compatGvl = null
			compatIabListFetchedAt = null
			compatIabListFromCache = false
			compatIabListOffline = false
			compatAdditionalConsentList = null
			// The app's own outlive a reset; contract 1's /init sends its list again.
			compatCustomVendors = config.customVendors
			promptOwedSince = null
			if (writeRefusedServices(emptyList())) {
				refusedServicesRef.set(emptyList())
				refusalsRead = true
			}
			deviceVendorOwners.clear()
			runCatching { store.keyValueStore.write(listIdentitiesKey, null) }
		}
		session.clear()
		locked {
			store.publishTcStorageBus(null)
			// That cleared the adapter's CMP settings too: the next projection puts them back.
			iabConfigUnpublished = true
		}
		publishProjectedSnapshot()
		if (legacyTransport == null) {
			effectiveExecutor.execute {
				if (disposed) return@execute
				session.start()
				if (!disposed) publishProjectedSnapshot()
			}
		}
	}

	fun rebuildTcStorageBus() {
		locked {
			publishBusLocked(readableSnapshotLocked())
		}
	}

	// -----------------------------------------------------------------------
	// IAB TCF accessors (preserved for TCF / React Native bridge compatibility)

	val iabConsent: IabCommittedConsent?
		get() = locked { activeIabLocked() }

	val vendorList: GlobalVendorList?
		get() = locked { compatGvl }

	fun vendorListBody(): String? = vendorList?.let { GlobalVendorListJson.toJson(it) }

	fun vendorListJson(): JsonObject? = vendorList?.let { GlobalVendorListJson.toJsonElement(it) }

	val iabPublisherRestrictions: List<IabPublisherRestriction>
		get() = locked { iabConfigLocked()?.publisherRestrictions.orEmpty() }

	fun iabCustomVendors(): List<IabCustomVendor> = locked { compatCustomVendors.toList() }

	fun isCustomVendorAllowed(id: String): Boolean =
		iabConsent?.choices?.customVendorConsents?.contains(id) == true

	fun adTechProviderDisclosures(): List<AdTechProvider>? =
		locked { compatAdditionalConsentList?.providers?.toList() }

	fun adTechProviders(): List<AdTechProvider>? = adTechProviderDisclosures()

	/**
	 * Whether ad tech provider [id] has consent. Under a policy session it also needs the
	 * category gates of TCF purposes 1, 3 and 4 open, as Swift's narrowed decision does.
	 */
	fun isAdTechProviderAllowed(id: Long): Boolean = locked {
		val consent = activeIabLocked() ?: return@locked false
		if (consent.choices.adTechProviderConsents?.contains(id) != true) return@locked false
		sessionGatesLocked()?.let { (gates, policy) ->
			adTechProviderPurposeIds.all { SessionIabGates.isCategoryOpen(gates, it, policy) }
		} ?: (legacyTransport != null)
	}

	/**
	 * Whether [vendorId] may use [purposeId] on [basis]. A vendor the current list no longer
	 * carries, or carries as deleted, has no permission, and neither does a purpose the
	 * publisher's restrictions take away from the vendor. Under a policy session, consent
	 * also needs the purpose's Inth category gate open: `evaluateVendorAllowed` in Swift.
	 */
	fun isIabAllowed(vendorId: Int, purposeId: Int, basis: IabLegalBasis): Boolean = locked {
		val consent = activeIabLocked() ?: return@locked false
		val gvl = compatGvl ?: return@locked false
		if (legacyTransport == null) {
			val (gates, policy) = sessionGatesLocked() ?: return@locked false
			if (basis == IabLegalBasis.CONSENT && !SessionIabGates.isCategoryOpen(gates, purposeId, policy)) {
				return@locked false
			}
		}
		consent.allows(vendorId, purposeId, basis, gvl)
	}

	/** Whether a resolved policy session carries an `iab-tcf` adapter. Swift's `isIABPolicy`. */
	private fun sessionIabPolicyLocked(): Boolean {
		if (legacyTransport != null) return false
		val view = session.view ?: return false
		if (session.status == SessionStatus.FAILED) return false
		return SessionTcfAdapter.find(view.adapters) != null
	}

	/** The IAB model is in force: an `iab-tcf` policy session, or an RN contract-1 IAB policy. */
	private fun iabModelLocked(): Boolean = compatIabModel || sessionIabPolicyLocked()

	/**
	 * The session's gates and policy while an `iab-tcf` policy is in force, else `null`:
	 * no vendor gate opens before the policy resolves, after it fails, or without the adapter.
	 */
	private fun sessionGatesLocked(): Pair<Map<String, SessionGateResult>, ResolvedPolicy>? {
		if (legacyTransport != null) return null
		val view = session.view ?: return null
		if (session.status == SessionStatus.FAILED) return null
		if (SessionTcfAdapter.find(view.adapters) == null) return null
		return session.gates to view.policy
	}

	fun iabStatus(): IabLifecycleStatus =
		locked {
			val avail = when {
				iabConfigLocked() == null -> IabListAvailability.UNAVAILABLE
				compatGvl == null -> IabListAvailability.MISSING
				!listIsUsableLocked() -> IabListAvailability.STALE
				compatIabListOffline -> IabListAvailability.OFFLINE
				compatIabListFromCache -> IabListAvailability.CACHED
				else -> IabListAvailability.FRESH
			}
			IabLifecycleStatus(
				availability = avail,
				requiresConsent = iabModelLocked() && activeIabLocked() == null,
				revision = snapshotRef.get().revision,
				vendorListVersion = compatGvl?.vendorListVersion,
				policyVersion = compatGvl?.tcfPolicyVersion,
			)
		}

	fun additionalConsentStatus(): IabListAvailability =
		locked {
			if (compatAdditionalConsentList != null) IabListAvailability.FRESH else IabListAvailability.UNAVAILABLE
		}

	fun iabPurposeCategories(): Map<ConsentCategory, Boolean>? = null

	fun openIabDraft(): IabDraft? =
		locked {
			if (!iabModelLocked() || compatGvl == null || iabConfigLocked() == null || !listIsUsableLocked()) return@locked null
			IabDraft(
				revision = snapshotRef.get().revision,
				choices = compatIabConsent?.choices ?: IabChoices(),
			)
		}

	fun iabPresentation(): IabPresentation? =
		locked {
			val gvl = compatGvl ?: return@locked null
			val iabCfg = iabConfigLocked() ?: return@locked null
			if (!iabModelLocked()) return@locked null
			val draft = IabDraft(
				revision = snapshotRef.get().revision,
				choices = compatIabConsent?.choices ?: IabChoices(),
			)
			val vendors = gvl.vendors
				.filterValues { it.deletedDate.isNullOrEmpty() }
				.toSortedMap()
				.mapValues { (id, vendor) -> iabCfg.disclosure(id, vendor) }
			IabPresentation(
				draft = draft,
				list = gvl,
				vendors = vendors,
				adTechProviders = compatAdditionalConsentList?.providers,
				canEdit = listIsUsableLocked(),
				language = iabCfg.consentLanguage,
				consentStorageMaxDays = compatIabMaxDays ?: clock.nowMillis().let { now ->
					consentMaxDeadlineLocked(now)?.let { IabPresentation.days(it - now) }
				},
				customVendors = compatCustomVendors,
			)
		}

	private fun iabAcceptAllChoicesLocked(): IabChoices? {
		val gvl = compatGvl ?: return null
		val iabCfg = iabConfigLocked() ?: return null
		if (!iabModelLocked() || !listIsUsableLocked()) return null
		return IabAuthority.accepting(
			gvl = gvl,
			c = iabCfg,
			adTechProviders = compatAdditionalConsentList?.providers?.map { it.id },
			customVendors = compatCustomVendors,
		)
	}

	fun iabAcceptAllChoices(): IabChoices? =
		locked { iabAcceptAllChoicesLocked() }

	fun saveIab(draft: IabDraft, categories: Map<ConsentCategory, Boolean>): CommitResult =
		save(CommitIntent.Iab(draft.choices, categories), expectedRevision = draft.revision)

	// -----------------------------------------------------------------------
	// Internal projection & helpers

	/**
	 * How a save's vendor switches land, as web `planSave`: a vendor the policy holds through
	 * an operation or objection switch goes in the session draft ([policyDraft]); a [CodeVendor] the
	 * policy does not hold is switched on this device ([device]). Accept all and reject all
	 * drop every device switch ([clearDevice]), as the web session kernel does.
	 */
	private class VendorSavePlan(
		val policyDraft: Map<String, Boolean> = emptyMap(),
		val device: Map<String, Boolean> = emptyMap(),
		val clearDevice: Boolean = false,
		val deviceOnly: Boolean = false,
	)

	private fun planVendorSave(intent: CommitIntent, env: Envelope): VendorSavePlan = when (intent) {
		is CommitIntent.All, is CommitIntent.Necessary -> VendorSavePlan(clearDevice = true)
		is CommitIntent.Custom -> {
			val policyDraft = LinkedHashMap<String, Boolean>()
			val device = LinkedHashMap<String, Boolean>()
			val switchable = codeVendors.filter { it.switchable }.map { it.id }.toSet()
			for ((id, allowed) in intent.vendors) {
				// Web `resolveVendorControls`: enabled operation and objection switches, by vendor or operation key.
				val switches = env.controls.filter { control ->
					when (control) {
						is Control.OperationSwitch -> !control.disabled && (control.vendor == id || control.operation == id)
						is Control.ObjectionSwitch -> control.vendor == id || control.operation == id
						else -> false
					}
				}
				when {
					switches.isNotEmpty() -> switches.forEach { policyDraft[it.id] = allowed }
					id in switchable && !isPolicyOwned(id) -> device[id] = allowed
				}
			}
			VendorSavePlan(
				policyDraft = policyDraft,
				device = device,
				deviceOnly = intent.consents.isEmpty() && policyDraft.isEmpty() && device.isNotEmpty(),
			)
		}
		is CommitIntent.Iab -> VendorSavePlan()
	}

	/** Web `isPolicyOwned`: the policy holds a gate under the name or one of its operations. */
	private fun isPolicyOwned(id: String): Boolean =
		session.gates.keys.any { it == id || it.startsWith("$id/") }

	/**
	 * Apply [plan]'s device switches and store them. Returns the refusals they replaced, or `null`
	 * when the store refused the write or the stored refusals this change edits cannot be read.
	 */
	private fun commitDeviceVendorsLocked(plan: VendorSavePlan, owner: Any = Any()): List<String>? {
		if (!refusalsRead && (plan.clearDevice || plan.device.isNotEmpty()) && !loadRefusedServicesLocked()) return null
		val current = refusedServicesRef.get()
		val next = if (plan.clearDevice) {
			emptyList()
		} else {
			val set = current.toMutableSet()
			for ((id, allowed) in plan.device) if (allowed) set -= id else set += id
			set.sorted()
		}
		if (next != current) {
			if (!writeRefusedServices(next)) return null
			refusedServicesRef.set(next)
		}
		for (id in if (plan.clearDevice) current else plan.device.keys) deviceVendorOwners[id] = owner
		return current
	}

	/** Undo the device switches [owner] set and still owns, back to their state in [previous]. */
	private fun rollBackDeviceVendorsLocked(owner: Any, previous: List<String>) {
		val owned = deviceVendorOwners.filterValues { it === owner }.keys
		if (owned.isEmpty()) return
		owned.forEach(deviceVendorOwners::remove)
		val current = refusedServicesRef.get()
		val set = current.toMutableSet()
		for (id in owned) if (id in previous) set += id else set -= id
		val next = set.sorted()
		if (next != current && writeRefusedServices(next)) refusedServicesRef.set(next)
	}

	/**
	 * Read the stored refusals. A store that throws is not "nothing refused", which would open a
	 * refused vendor's gate: every switchable declared vendor stays refused until a later read.
	 */
	private fun loadRefusedServicesLocked(): Boolean {
		val stored = try {
			readRefusedServices()
		} catch (_: Exception) {
			null
		}
		refusedServicesRef.set(stored ?: codeVendors.filter { it.switchable }.map { it.id }.sorted())
		refusalsRead = stored != null
		return refusalsRead
	}

	/** The stored refusals; none when nothing is stored. Throws when the store does. */
	private fun readRefusedServices(): List<String> {
		val raw = store.keyValueStore.read(REFUSED_SERVICES_KEY) ?: return emptyList()
		return runCatching {
			val denied = Json.parseToJsonElement(raw).jsonObject["denied"]?.jsonArray.orEmpty()
			denied.map { it.jsonPrimitive.content }.filter(CodeVendor::isValidId).distinct().sorted()
		}.getOrDefault(emptyList())
	}

	/** Stored as web's `VendorChoice`: `{ version: 1, denied, confirmedAt }`. */
	private fun writeRefusedServices(denied: List<String>): Boolean = runCatching {
		val value = if (denied.isEmpty()) {
			null
		} else {
			buildJsonObject {
				put("version", 1)
				put("denied", JsonArray(denied.map(::JsonPrimitive)))
				put("confirmedAt", clock.nowMillis())
			}.toString()
		}
		store.keyValueStore.writeDurably(REFUSED_SERVICES_KEY, value)
	}.getOrDefault(false)

	/** The vendors declared in [NativeConfig.codeVendors] that this core accepted. */
	fun codeVendors(): List<CodeVendor> = codeVendors

	private fun applyIntentToSessionLocked(
		intent: CommitIntent,
		env: Envelope,
		adapters: List<ActAdapterRecord>?,
		vendorDraft: Map<String, Boolean> = emptyMap(),
	): PressResult {
		return when (intent) {
			is CommitIntent.All -> {
				val accept = env.controls.filterIsInstance<Control.AcceptAll>().firstOrNull()
				if (accept != null) {
					session.press(accept.id, PressOptions(source = ActSource.CUSTOM_UI, adapters = adapters))
				} else {
					val draft = buildSwitchDraft(env) { true }
					// Still an accept-all, so its choice event reports ALL.
					session.save(SaveOptions(source = ActSource.CUSTOM_UI, draft = draft, adapters = adapters, controlKind = "accept-all"))
				}
			}
			is CommitIntent.Necessary -> {
				val reject = env.controls.filterIsInstance<Control.RejectAll>().firstOrNull()
				if (reject != null) {
					session.press(reject.id, PressOptions(source = ActSource.CUSTOM_UI, adapters = adapters))
				} else {
					val draft = buildSwitchDraft(env) { false }
					// Still a reject-all, so its choice event reports NECESSARY.
					session.save(SaveOptions(source = ActSource.CUSTOM_UI, draft = draft, adapters = adapters, controlKind = "reject-all"))
				}
			}
			is CommitIntent.Custom, is CommitIntent.Iab -> {
				val draft = LinkedHashMap(buildCategoryDraft(env, sessionCategories(intent)) + vendorDraft)
				// A TCF save whose purposes map to no category repeats the answered switches as they
				// stand, so the session still sends an act carrying the new adapter record.
				if (draft.isEmpty() && intent is CommitIntent.Iab && !adapters.isNullOrEmpty()) {
					for (ctrl in env.controls) {
						val value = when (ctrl) {
							is Control.PurposeSwitch -> ctrl.value
							is Control.OperationSwitch -> if (ctrl.disabled) null else ctrl.value
							else -> null
						}
						when (value) {
							SwitchValue.On -> draft[ctrl.id] = true
							SwitchValue.Off -> draft[ctrl.id] = false
							else -> Unit
						}
					}
				}
				session.save(SaveOptions(source = ActSource.CUSTOM_UI, draft = draft, adapters = adapters))
			}
		}
	}

	/**
	 * The category values a save records on the session. A TCF draft opens each category whose
	 * TCF purposes it all consents, then its own category values win: Swift's `saveOnSession`
	 * and the web's `buildSessionDraftFromPurposes`. A screen that shows no category switches
	 * saves none, so stale category values never close the gates of purposes turned on.
	 */
	private fun sessionCategories(intent: CommitIntent): Map<ConsentCategory, Boolean> {
		if (intent !is CommitIntent.Iab) return intent.consentsByCategory
		val derived = SessionIabGates.categoriesFor(intent.choices.purposeConsents).mapKeys { it.key.toConsentCategory() }
		return derived + intent.consents
	}

	/** The switch values a category save sends to the session for [consents]. */
	private fun buildCategoryDraft(env: Envelope, consents: Map<ConsentCategory, Boolean>): Map<String, Boolean> {
		val draft = LinkedHashMap<String, Boolean>()
		for (ctrl in env.controls) {
			when (ctrl) {
				is Control.PurposeSwitch -> {
					val q = ctrl.purposes.firstOrNull()?.toConsentCategory()
					if (q != null && q in consents) draft[ctrl.id] = consents.getValue(q)
				}
				is Control.OperationSwitch -> {
					if (!ctrl.disabled) {
						val matched = ctrl.purposes.map { it.toConsentCategory() }.filter { it in consents }
						if (matched.isNotEmpty()) {
							draft[ctrl.id] = matched.all { consents.getValue(it) }
						}
					}
				}
				else -> Unit
			}
		}
		return draft
	}

	/**
	 * Under a policy session, [iab] with every optional category its TCF purposes grant, and its
	 * own category choices over them: Swift's `saveOnSession` maps the purposes the same way, and
	 * the web session builds its draft from them. Without this, a save that names no category
	 * would leave every gate but necessary closed and narrow its TC String to purpose 1.
	 */
	private fun withPurposeCategoriesLocked(iab: CommitIntent.Iab): CommitIntent.Iab =
		if (!sessionIabPolicyLocked()) iab
		else iab.copy(consents = SessionIabGates.categories(iab.choices.purposeConsents) + iab.consents)

	/**
	 * Under a policy session, [iab] without the purposes whose category gate stays closed once
	 * the session records [intent], so the saved TC String says no more than the gates allow:
	 * the save path of Swift's `saveOnSession` and the web's `save`.
	 */
	private fun narrowToPredictedGatesLocked(intent: CommitIntent, iab: CommitIntent.Iab): CommitIntent.Iab {
		if (!sessionIabPolicyLocked()) return iab
		val env = session.envelope ?: return iab
		val view = session.view ?: return iab
		val blanket = when {
			intent is CommitIntent.All && env.controls.any { it is Control.AcceptAll } -> SessionIabGates.Blanket.ACCEPT
			intent is CommitIntent.Necessary && env.controls.any { it is Control.RejectAll } -> SessionIabGates.Blanket.REJECT
			else -> null
		}
		val draft = when {
			blanket != null -> emptyMap()
			intent is CommitIntent.All -> buildSwitchDraft(env) { true }
			intent is CommitIntent.Necessary -> buildSwitchDraft(env) { false }
			else -> buildCategoryDraft(env, iab.consents)
		}
		val predicted = SessionIabGates.predictPostSaveGates(
			session.gates, view.policy, env, blanket, draft,
			state = session.state,
			at = session.now(),
		)
		val (choices, narrowed) = SessionIabGates.narrowChoices(iab.choices, predicted, view.policy)
		return if (narrowed) iab.copy(choices = choices) else iab
	}

	private fun buildSwitchDraft(env: Envelope, valueFor: (Control) -> Boolean): Map<String, Boolean> {
		val out = LinkedHashMap<String, Boolean>()
		for (ctrl in env.controls) {
			when (ctrl) {
				is Control.PurposeSwitch -> out[ctrl.id] = valueFor(ctrl)
				is Control.OperationSwitch -> if (!ctrl.disabled) out[ctrl.id] = valueFor(ctrl)
				else -> Unit
			}
		}
		return out
	}

	private fun publishProjectedSnapshot(): ConsentSnapshot = locked { publishProjectedSnapshotLocked() }

	private fun notifySnapshotObservers(snapshot: ConsentSnapshot) {
		if (disposed) return
		for (observer in snapshotObservers) {
			observer(snapshot)
		}
	}

	/** Store the projection and queue its notification for when [mutationLock] is released. */
	private fun publishProjectedSnapshotLocked(): ConsentSnapshot {
		syncSessionListsLocked()?.let(::runListPlan)
		val (computed, changed) = computeAndStoreSnapshotLocked()
		val next = if (changed) queuePublishedLocked(computed) else computed
		scheduleDeadlineLocked(next)
		// A restored decision, or CMP settings the bus has not carried yet, publish the bus.
		// CMP detection needs only the resolved settings, so it is published with or without a list.
		if (iabBusDirty || iabConfigUnpublished) {
			iabBusDirty = false
			iabConfigUnpublished = false
			publishBusLocked(next)
		}
		return next
	}

	/** The resolved CMP settings changed since the bus last carried them. */
	private var iabConfigUnpublished = false

	/** The last snapshot queued for observers: what [PermissionsChangedEvent.previous] is measured against. */
	private var lastQueued: ConsentSnapshot = snapshotRef.get()

	/**
	 * Queue a changed [next] for observers, followed by the events it carries, as the web
	 * kernel's `commit()` does: `permissionsChanged` when the permissions moved, then
	 * `surfaceShown` the first time the banner is owed once ready. The core does not track
	 * the preferences screen, so it never reports a dialog impression. Returns the snapshot
	 * as published, with the impression stamped on [ConsentSnapshot.surfaceShownAt].
	 */
	private fun queuePublishedLocked(next: ConsentSnapshot): ConsentSnapshot {
		if (disposed) return next
		val previous = lastQueued
		var published = next
		var shown: SurfaceShownEvent? = null
		if (surfaceShownAt.banner == null && next.activeUI == ActiveUI.BANNER && next.isReady) {
			val at = clock.nowMillis()
			surfaceShownAt = surfaceShownAt.copy(banner = at)
			published = next.copy(surfaceShownAt = surfaceShownAt)
			snapshotRef.set(published)
			shown = SurfaceShownEvent(PromptSurface.BANNER, at, published, session.experiment)
		}
		lastQueued = published
		queueLocked(Notification.Snapshot(published))
		if (previous.effectivePermissions != published.effectivePermissions) {
			queueLocked(Notification.Permissions(PermissionsChangedEvent(published, previous.effectivePermissions)))
		}
		shown?.let { queueLocked(Notification.Shown(it)) }
		return published
	}

	/** Turn a committed choice into [ChoiceRecordedEvent], as the web session kernel's `choiceRecordedEventOf`. */
	private fun choiceCommitted(committed: CommittedChoiceActs) {
		if (disposed) return
		locked {
			// Accept all and reject all drop the device's vendor switches, including a press
			// from the stock screens, which goes to the session without passing through [save].
			if (committed.controlKind == "accept-all" || committed.controlKind == "reject-all") {
				commitDeviceVendorsLocked(VendorSavePlan(clearDevice = true))
			}
			val snapshot = publishProjectedSnapshotLocked()
			val uiSource = when (committed.source) {
				ActSource.CUSTOM_UI, ActSource.SIGNAL -> "none"
				else -> committed.source.wire
			}
			val consentAction = when (committed.controlKind) {
				"accept-all" -> ConsentAction.ALL
				"reject-all", "close", "continue" -> ConsentAction.NECESSARY
				else -> ConsentAction.CUSTOM
			}
			val shownAt = when (uiSource) {
				"banner" -> surfaceShownAt.banner
				"dialog" -> surfaceShownAt.dialog
				else -> null
			}
			val event = ChoiceRecordedEvent(
				snapshot = snapshot,
				confirmed = committed.confirmed.map { it.toConsentCategory() },
				actionAt = committed.actionAt,
				uiSource = uiSource,
				consentAction = consentAction,
				timeToDecisionMs = shownAt?.takeIf { committed.actionAt >= it }?.let { committed.actionAt - it },
				experiment = session.experiment?.takeIf { surfaceShownAt.banner != null },
			)
			queueLocked(Notification.Choice(event))
		}
	}

	private fun <T> deliver(observers: List<(T) -> Unit>, event: T) {
		if (disposed) return
		for (observer in observers) {
			observer(event)
		}
	}

	/**
	 * The next instant the projection changes with no event: a grant reaching its maximum age,
	 * the vendor list going stale, or the IAB decision expiring.
	 */
	private fun nextDeadlineLocked(snapshot: ConsentSnapshot): Long? {
		val candidates = ArrayList<Long>(3)
		snapshot.nextDeadline?.let(candidates::add)
		if (compatGvl != null) compatIabListFetchedAt?.let { candidates += it + config.iabListMaxAgeMs }
		compatIabConsent?.let { candidates += it.actionAt + iabConsentMaxAgeMs(it) }
		return candidates.minOrNull()
	}

	/** Keep one timer, for the earliest future deadline; it re-projects on the core's executor. */
	private fun scheduleDeadlineLocked(snapshot: ConsentSnapshot) {
		if (disposed) return
		val now = clock.nowMillis()
		val at = nextDeadlineLocked(snapshot)?.takeIf { it > now }
		if (at == deadlineAt) return
		cancelDeadline()
		cancelDeadline = {}
		deadlineAt = at
		if (at == null) return
		// Weak: a deadline a year out must not keep an abandoned core alive until then.
		val core = java.lang.ref.WeakReference(this)
		cancelDeadline = scheduler.schedule(at - now + 1) { core.get()?.deadlineReached(at) }
	}

	private fun deadlineReached(at: Long) {
		effectiveExecutor.execute {
			if (disposed) return@execute
			locked { if (deadlineAt == at) deadlineAt = null }
			// The session recomputes its gates against the clock, then the projection follows.
			if (legacyTransport == null) session.observeSignals()
			locked {
				val next = publishProjectedSnapshotLocked()
				if (compatIabModel || compatIabConsent != null) publishBusLocked(next)
			}
		}
	}

	/**
	 * How long [consent] stays valid: until the session policy's `consentMax` deadline from its
	 * action, else the contract-1 policy's storage days, else 13 months.
	 */
	private fun iabConsentMaxAgeMs(consent: IabCommittedConsent): Long =
		consentMaxDeadlineLocked(consent.actionAt)?.let { it - consent.actionAt }
			?: ((compatIabMaxDays?.takeIf { it > 0 } ?: DEFAULT_IAB_CONSENT_DAYS).toLong() * 86_400_000L)

	/**
	 * When a decision made at [at] reaches the session policy's `consentMax`, or null when the
	 * policy sets none: the deadline its gates close at, which Swift's `SessionIAB.consentMaxDays`
	 * also reads.
	 */
	private fun consentMaxDeadlineLocked(at: Long): Long? {
		val periods = session.policy?.settings?.consentMax.orEmpty()
		if (periods.isEmpty()) return null
		return earliestDeadline(formatIsoMillis(at), periods)?.let(::parseIsoToEpochMs)
	}

	private fun computeAndStoreSnapshotLocked(): Pair<ConsentSnapshot, Boolean> {
		val previous = snapshotRef.get()
		val view = session.view
		val policy = session.policy
		val env = session.envelope
		val st = session.state
		val now = clock.nowMillis()
		val gpc = currentGpcSignal()
		val subject = ConsentSubject(id = session.subjectId, externalId = externalId)

		val nextSnapshot = if (policy != null && view != null) {
			val ready = session.status != SessionStatus.FAILED
			val policyPending = session.status == SessionStatus.FAILED
			val permissions = if (ready) {
				ConsentState(
					necessary = true,
					functionality = session.has(Purpose.FUNCTIONALITY),
					experience = session.has(Purpose.EXPERIENCE),
					analytics = session.has(Purpose.ANALYTICS),
					marketing = session.has(Purpose.MARKETING),
				)
			} else {
				ConsentState.DENY_ALL
			}

			val firstLayer = session.firstLayer
			val hasChoice = st.grants.isNotEmpty() || st.refusals.isNotEmpty()
			val hasExpired = session.gates.values.any { g ->
				g.reasons.any { it is SessionGateReason.Engine && it.reason is GateReason.GrantExpired }
			}
			val promptReq = when (firstLayer) {
				FirstLayer.CHOICE -> PromptRequirement(
					notice = true,
					acknowledge = true,
					purpose = if (hasChoice) PromptPurpose.UPDATE else PromptPurpose.INITIAL,
					reason = when {
						hasExpired -> PromptReason.EXPIRED
						hasChoice -> PromptReason.POLICY_CHANGED
						else -> PromptReason.MISSING
					},
				)
				FirstLayer.NOTICE -> PromptRequirement(
					notice = true,
					acknowledge = false,
					purpose = PromptPurpose.INITIAL,
					reason = PromptReason.MISSING,
				)
				// A TCF decision that no longer stands is asked again, though the session owes nothing.
				FirstLayer.NONE -> if (iabAskAgain && compatIabConsent == null) {
					PromptRequirement(
						notice = true,
						acknowledge = true,
						purpose = PromptPurpose.UPDATE,
						reason = PromptReason.POLICY_CHANGED,
					)
				} else {
					PromptRequirement.NONE
				}
			}
			val isOwed = promptReq.notice || promptReq.acknowledge
			val wasOwed = previous.promptRequirement.notice || previous.promptRequirement.acknowledge

			val model = when {
				policy.adapters?.any { it.kind == AdapterKind.IAB_TCF } == true -> ConsentModel.IAB
				policy.rights.isNotEmpty() && policy.constraints.none { it.requirement == Requirement.CONSENT } -> ConsentModel.OPT_OUT
				else -> ConsentModel.OPT_IN
			}

			val restrictions = LinkedHashMap<String, List<String>>()
			for (cat in ConsentCategory.OPTIONAL) {
				val res = session.gate(cat.toPurpose())
				val tags = res.reasons.mapNotNull { r ->
					when (r) {
						is SessionGateReason.Engine -> when (r.reason) {
							is GateReason.SignalActive -> RestrictionReasons.GPC
							is GateReason.RightExercised -> RestrictionReasons.OPT_OUT
							is GateReason.Prohibited -> RestrictionReasons.EXPLICIT_DENIAL
							else -> null
						}
						SessionGateReason.PolicyPending, SessionGateReason.RefusedOnDevice -> null
					}
				}.distinct()
				if (tags.isNotEmpty()) restrictions[cat.wireName] = tags
			}

			val territory = view.resolution.place.territory
			val (country, region) = splitTerritory(territory)
			val categories = if (env != null) {
				val fromEnv = env.controls
					.filterIsInstance<Control.PurposeSwitch>()
					.flatMap { it.purposes }
					.map { it.wire }
					.toSet()
				listOf(ConsentCategory.NECESSARY.wireName) +
					ConsentCategory.OPTIONAL.map { it.wireName }.filter { it in fromEnv }
			} else {
				val declared = declaredCategories()
				listOf(ConsentCategory.NECESSARY.wireName) +
					ConsentCategory.OPTIONAL.filter { it in declared }.map { it.wireName }
			}

			val explicitChoice = buildExplicitChoiceFromMirror(st, env, policy.hash)
			val optOut = buildOptOutRecordFromMirror(st, policy)
			val nextDeadline = session.gates.values
				.mapNotNull { it.nextChangeAt }
				.mapNotNull { runCatching { parseIsoToEpochMs(it) }.getOrNull() }
				.minOrNull()

			val resolution = if (session.status == SessionStatus.FAILED) {
				PolicyResolution.failed(PolicyResolution.REASON_TRANSPORT)
			} else {
				PolicyResolution(
					status = PolicyResolution.STATUS_MATCHED,
					policyId = view.hashes.policy,
					fingerprint = view.hashes.policy,
				)
			}

			val candidate = ConsentSnapshot(
				revision = previous.revision,
				policyPending = policyPending,
				ready = ready,
				model = model,
				activeUI = if (isOwed) ActiveUI.BANNER else ActiveUI.NONE,
				promptRequirement = promptReq,
				effectivePermissions = permissions,
				explicitChoice = explicitChoice,
				consentCategories = categories,
				restrictions = restrictions,
				resolution = resolution,
				subject = subject,
				location = ConsentLocation(country = country, region = region, language = view.wording.language),
				overrides = overrides,
				privacySignals = PrivacySignals(gpc = gpc),
				nextDeadline = nextDeadline,
				evaluatedAt = now,
				iab = compatGvl?.let { KernelIabState(it, compatAdditionalConsentList?.disclosureID) },
				optOut = optOut,
				surfaceShownAt = surfaceShownAt,
				unclaimed = view.rawInit.unclaimed?.let { Unclaimed(it.expiresAt) },
				refusedServices = refusedServicesRef.get().takeIf { it.isNotEmpty() },
				branding = view.rawInit.branding ?: previous.branding,
			)
			val gpp = GppResolver.resolve(candidate, session, activeIabLocked()?.tcString, config.gpp)
			val withGpp = candidate.copy(gppString = gpp?.gppString)
			val forcedEpisode = isOwed && promptOwedSince == null
			val changed = forcedEpisode || withGpp.copy(evaluatedAt = previous.evaluatedAt) != previous.copy(promptOwedSince = null)
			val nextRev = if (changed) revisionCounter.incrementAndGet() else previous.revision
			val owedSince = when {
				!isOwed -> null
				!wasOwed || promptOwedSince == null -> nextRev
				else -> promptOwedSince
			}
			promptOwedSince = owedSince
			withGpp.copy(revision = nextRev, promptOwedSince = owedSince)
		} else {
			// Policy pending / RN compat path
			val ready = compatIabModel && compatGvl != null
			val nextPermissions = if (ready && compatLocalChoice != null && (!compatIabModel || activeIabLocked() != null)) {
				ConsentState(
					necessary = true,
					functionality = compatLocalChoice!!.consents["functionality"] == true,
					experience = compatLocalChoice!!.consents["experience"] == true,
					analytics = compatLocalChoice!!.consents["analytics"] == true,
					marketing = compatLocalChoice!!.consents["marketing"] == true,
				)
			} else {
				ConsentState.DENY_ALL
			}
			val candidate = ConsentSnapshot(
				revision = previous.revision,
				policyPending = !ready,
				ready = ready,
				model = if (compatIabModel) ConsentModel.IAB else ConsentModel.OPT_IN,
				activeUI = if (ready && compatLocalChoice == null) ActiveUI.BANNER else ActiveUI.NONE,
				promptRequirement = if (ready && compatLocalChoice == null) {
					PromptRequirement(notice = true, acknowledge = true, purpose = PromptPurpose.INITIAL, reason = PromptReason.MISSING)
				} else {
					PromptRequirement.NONE
				},
				effectivePermissions = nextPermissions,
				explicitChoice = compatLocalChoice,
				consentCategories = (config.consentCategories ?: ConsentCategory.entries).map { it.wireName },
				resolution = if (ready) {
					PolicyResolution(status = PolicyResolution.STATUS_MATCHED, policyId = "compat-iab", fingerprint = "compat-iab")
				} else if (session.status == SessionStatus.FAILED) {
					PolicyResolution.failed(PolicyResolution.REASON_TRANSPORT)
				} else {
					PolicyResolution()
				},
				subject = subject,
				overrides = overrides,
				privacySignals = PrivacySignals(gpc = gpc),
				evaluatedAt = now,
				iab = compatGvl?.let { KernelIabState(it, compatAdditionalConsentList?.disclosureID) },
				surfaceShownAt = surfaceShownAt,
				refusedServices = refusedServicesRef.get().takeIf { it.isNotEmpty() },
				branding = previous.branding,
			)
			val changed = candidate.copy(evaluatedAt = previous.evaluatedAt) != previous.copy(promptOwedSince = null)
			val nextRev = if (changed) revisionCounter.incrementAndGet() else previous.revision
			candidate.copy(revision = nextRev)
		}

		val prevRev = previous.revision
		snapshotRef.set(nextSnapshot)
		return nextSnapshot to (nextSnapshot.revision != prevRev)
	}

	private fun publishBusLocked(snapshot: ConsentSnapshot) {
		val readable = readableSnapshotLocked(snapshot)
		// A staged decision reaches the bus only once the session has taken its save.
		val activeIab = if (iabSavesInFlight > 0) {
			iabPreSaveConsent?.takeIf { listIsUsableLocked() && it.isCurrent(clock.nowMillis(), iabConsentMaxAgeMs(it)) }
		} else {
			activeIabLocked()
		}
		val gpp = GppResolver.resolve(readable, session, activeIab?.tcString, config.gpp)
		val gppValues = GppStorageBusProjection.values(gpp, activeIab)
		val env = SnapshotEnvelope(
			snapshot = readable,
			iabConsent = activeIab,
			gvl = compatGvl,
		)
		store.publishTcStorageBus(env, gppValues, iabConfigLocked())
	}

	private fun buildExplicitChoiceFromMirror(
		state: com.inth.core.policies.SessionState,
		env: Envelope?,
		fingerprint: String,
	): ExplicitChoice? {
		if (state.grants.isEmpty() && state.refusals.isEmpty()) return null
		val consents = LinkedHashMap<String, Boolean>()
		val confirmedAt = LinkedHashMap<String, Long>()
		var latestAt = 0L
		for (cat in ConsentCategory.OPTIONAL) {
			val p = cat.toPurpose()
			val sw = env?.controls?.filterIsInstance<Control.PurposeSwitch>()?.firstOrNull { p in it.purposes }
			if (sw != null && sw.value != SwitchValue.Unanswered) {
				consents[cat.wireName] = sw.value == SwitchValue.On
			}
			val target = "purpose:${p.wire}"
			val latestGrant = state.grants.filter { it.target == target && it.activity == null }.maxByOrNull { it.seq }
			val latestRefusal = state.refusals.filter { it.target == target && it.activity == null }.maxByOrNull { it.seq }
			val winner = when {
				latestGrant == null && latestRefusal == null -> null
				latestGrant != null && (latestRefusal == null || latestGrant.seq >= latestRefusal.seq) -> true to latestGrant.at
				else -> false to latestRefusal!!.at
			}
			if (winner != null) {
				consents.putIfAbsent(cat.wireName, winner.first)
				val ms = runCatching { parseIsoToEpochMs(winner.second) }.getOrDefault(0L)
				confirmedAt[cat.wireName] = ms
				if (ms > latestAt) latestAt = ms
			}
		}
		if (consents.isEmpty()) return null
		val action = when {
			consents.values.all { it } -> ConsentAction.ALL
			consents.values.all { !it } -> ConsentAction.NECESSARY
			else -> ConsentAction.CUSTOM
		}
		return ExplicitChoice(
			consents = consents,
			action = action,
			actionAt = latestAt,
			fingerprint = fingerprint,
			confirmedAt = confirmedAt,
		)
	}

	private fun buildOptOutRecordFromMirror(
		state: com.inth.core.policies.SessionState,
		policy: com.inth.core.policies.ResolvedPolicy,
	): OptOutRecord? {
		val activeSignal = state.signals.firstOrNull { it.optedBackInAt == null }
		val liveRightIds = policy.rights.map { it.id }.toHashSet()
		val liveRights = state.rights.filter { it.right in liveRightIds }
		val exercisedRight = liveRights.lastOrNull()
		if (activeSignal == null && exercisedRight == null) return null
		val heldBy = when {
			liveRights.any { it.scope == Scope.KNOWN_PERSON } && liveRights.any { it.scope == Scope.DEVICE } -> OptOutHolder.BOTH
			liveRights.any { it.scope == Scope.KNOWN_PERSON } -> OptOutHolder.PERSON
			else -> OptOutHolder.DEVICE
		}
		val at = exercisedRight?.at ?: activeSignal!!.firstSeenAt
		val recordedAt = runCatching { parseIsoToEpochMs(at) }.getOrDefault(clock.nowMillis())
		val method = if (activeSignal != null && exercisedRight == null) OptOutMethod.GPC else OptOutMethod.BUTTON
		return OptOutRecord(
			rights = listOf(OptOutRight.SALE, OptOutRight.SHARE, OptOutRight.TARGETED_ADS),
			recordedAt = recordedAt,
			method = method,
			heldBy = heldBy,
		)
	}

	private fun currentGpcSignal(): GpcSignal =
		GpcSignal.derive(override = overrides.gpc, detected = config.detectedGpc ?: false)

	private fun splitTerritory(territory: String?): Pair<String?, String?> {
		if (territory.isNullOrBlank()) return null to null
		val dash = territory.indexOf('-')
		return if (dash > 0) {
			territory.substring(0, dash) to territory
		} else {
			territory to null
		}
	}

	private fun handleSessionDiagnostic(code: String, detail: Any?) {
		val errCode = when (code) {
			"init-failed" -> "init-failed"
			"policies-not-configured" -> "policies-not-configured"
			"state-failed" -> "state-failed"
			"act-rejected", "batch-rejected" -> "save-rejected"
			"send-failed" -> "transport-unavailable"
			"identity-token-invalid" -> "identity-token-invalid"
			"identity-token-refresh-failed" -> "identity-token-refresh-failed"
			"impression-rejected" -> "impression-rejected"
			// The session's own failures, reported to the host under the session's names.
			"state-unconfirmed", "storage-write-failed", "clear-write-failed", "listener-failed",
			"act-move-refused", "send-wait-timeout", "start-wait-timeout",
			-> code
			else -> return
		}
		val err = KernelError(errCode, detail?.toString() ?: code)
		emitError(err)
	}

	private fun emitError(error: KernelError) {
		logger(error)
		for (observer in errorObservers) {
			observer(error)
		}
	}

	// -----------------------------------------------------------------------
	// React Native contract-1 IAB compat init (only when constructed via deprecated InthTransport)

	private fun handleLegacyCompatInitFailureLocked() {
		if (compatGvl != null) compatIabListOffline = true
		if (compatIabModel && !listIsUsableLocked()) {
			val next = publishProjectedSnapshotLocked()
			publishBusLocked(next)
		}
	}

	private fun runLegacyCompatInit() {
		val lt = legacyTransport ?: return
		val outcome = try {
			lt.init(InitContext(overrides = overrides, subject = snapshotRef.get().subject, gpc = currentGpcSignal().active, vendors = config.vendors))
		} catch (e: Exception) {
			locked {
				handleLegacyCompatInitFailureLocked()
			}
			emitError(KernelError("transport-unavailable", e.message ?: "init failed"))
			return
		}
		if (outcome !is TransportOutcome.Success) {
			locked {
				handleLegacyCompatInitFailureLocked()
			}
			return
		}
		val body = outcome.body as? JsonObject ?: return
		locked {
			val parsedGvl = GlobalVendorListJson.fromInitBody(body)
			if (parsedGvl != null) {
				compatGvl = parsedGvl.narrowToVendorIds(config.vendors)
				compatIabListFetchedAt = clock.nowMillis()
				compatIabListFromCache = false
				compatIabListOffline = false
			}
			val providers = AdditionalConsent.providers(body["adTechProviders"])
			if (providers != null) {
				compatAdditionalConsentList = AdditionalConsentList(providers = providers, fetchedAt = clock.nowMillis())
			}
			IabCustomVendor.list(body["customVendors"])?.let { compatCustomVendors = it }
			val policyRes = body["policyResolution"] as? JsonObject
			val policyObj = policyRes?.get("policy") as? JsonObject
			val modelStr = (policyObj?.get("model") as? JsonPrimitive)?.content
			compatIabModel = modelStr == "iab"
			compatIabMaxDays = (policyObj?.get("consentStorageMaxDays") as? JsonPrimitive)?.intOrNull
				?: ((policyObj?.get("validity") as? JsonObject)?.get("choiceDays") as? JsonPrimitive)?.intOrNull
				?: ((policyObj?.get("validity") as? JsonObject)?.get("choiceMs") as? JsonPrimitive)?.content?.toLongOrNull()
					?.let { (it / 86_400_000L).toInt().takeIf { d -> d > 0 } }
			val next = publishProjectedSnapshotLocked()
			publishBusLocked(next)
		}
	}

	private data class IabBuildResult(val committed: IabCommittedConsent?, val error: KernelError?)

	private fun validateAndBuildIabConsentLocked(
		intent: CommitIntent.Iab,
		snapshot: ConsentSnapshot,
		/** `false` checks the IDs only, for choices that narrowing can still change. */
		checkRestrictions: Boolean = true,
	): IabBuildResult {
		val iabCfg = iabConfigLocked() ?: return IabBuildResult(null, KernelError("iab-unavailable", "IAB configuration is required"))
		val gvl = compatGvl ?: return IabBuildResult(null, KernelError("iab-unavailable", "Global Vendor List not loaded"))
		val presentation = iabPresentation()
		if (checkRestrictions && presentation != null && presentation.restrictionConflicts(intent.choices).isNotEmpty()) {
			return IabBuildResult(null, KernelError("invalid-iab-choices", "Choices contradict publisher restrictions"))
		}
		return try {
			val committed = IabAuthority.build(
				c = iabCfg,
				requested = intent.choices,
				gvl = gvl,
				subjectId = session.subjectId,
				externalId = externalId,
				fingerprint = snapshot.resolution.fingerprint ?: "iab",
				actionAt = clock.nowMillis(),
				// A decision dated after this one cannot start its chain, as in Swift.
				previous = compatIabConsent?.takeIf { clock.nowMillis() >= it.createdAt },
				additionalConsentList = compatAdditionalConsentList,
				customVendors = compatCustomVendors,
			)
			IabBuildResult(committed, null)
		} catch (e: Exception) {
			IabBuildResult(null, KernelError("invalid-iab-choices", e.message ?: "Invalid IAB choices"))
		}
	}
}

/** Where the device's code-vendor switches are kept: web's `<key>-vendors` record. */
private const val REFUSED_SERVICES_KEY = "com.inth.vendors"
/** Where a session core caches the vendor list and Google ATP list, as Swift's `SessionStorageKey`. */
private const val IAB_GVL_CACHE_KEY = "com.inth.v4.iab.gvl"
private const val TEST_IAB_GVL_CACHE_KEY = "com.inth.v4.test.iab.gvl"
private const val IAB_ATP_CACHE_KEY = "com.inth.v4.iab.atp"
private const val TEST_IAB_ATP_CACHE_KEY = "com.inth.v4.test.iab.atp"
/** The list identity of each recently saved TC String; see [IabCommittedConsent.listIdentity]. */
private const val IAB_LIST_IDENTITIES_KEY = "com.inth.v4.iab.lists"
private const val TEST_IAB_LIST_IDENTITIES_KEY = "com.inth.v4.test.iab.lists"
/** Saved TC Strings whose list identity is kept: the record's and the few saves that may still replace it. */
private const val MAX_LIST_IDENTITIES = 4

/** A TCF decision older than this asks again when the policy names no storage period. */
private const val DEFAULT_IAB_CONSENT_DAYS = 390

internal fun ConsentCategory.toPurpose(): Purpose =
	when (this) {
		ConsentCategory.NECESSARY -> Purpose.NECESSARY
		ConsentCategory.FUNCTIONALITY -> Purpose.FUNCTIONALITY
		ConsentCategory.EXPERIENCE -> Purpose.EXPERIENCE
		ConsentCategory.ANALYTICS -> Purpose.ANALYTICS
		ConsentCategory.MARKETING -> Purpose.MARKETING
	}

internal fun Purpose.toConsentCategory(): ConsentCategory =
	when (this) {
		Purpose.NECESSARY -> ConsentCategory.NECESSARY
		Purpose.FUNCTIONALITY -> ConsentCategory.FUNCTIONALITY
		Purpose.EXPERIENCE -> ConsentCategory.EXPERIENCE
		Purpose.ANALYTICS -> ConsentCategory.ANALYTICS
		Purpose.MARKETING -> ConsentCategory.MARKETING
	}

/** The web build guard's wording (`assertManifestClaimedForBuild`), for a native app at run time. */
internal fun unclaimedSandboxWarning(unclaimed: Unclaimed, nowMs: Long): String {
	val expiry = runCatching { parseIsoToEpochMs(unclaimed.expiresAt) }.getOrNull()
	return if (expiry != null && expiry <= nowMs) {
		"Inth: this temporary sandbox project has expired (${unclaimed.expiresAt}), so consent can no longer load " +
			"its policy. Run `npx inth init` to create a new project and `npx inth login` to claim it, then use its URL."
	} else {
		"Inth: this project is an unclaimed temporary sandbox (expires ${unclaimed.expiresAt}). Consent works until " +
			"then, and stops loading its policy after. Run `npx inth login` to claim it into your organization before " +
			"you release this app."
	}
}
