package com.inth.core.session

import com.inth.core.SubjectIdGenerator
import com.inth.core.Subscription
import com.inth.core.fsm.Scheduler
import com.inth.core.fsm.StateMachine
import com.inth.core.fsm.StateScope
import com.inth.core.policies.Act
import com.inth.core.policies.ActAdapterRecord
import com.inth.core.policies.ActSource
import com.inth.core.policies.Action
import com.inth.core.policies.Activity
import com.inth.core.policies.Actor
import com.inth.core.policies.ActorInfo
import com.inth.core.policies.ActorType
import com.inth.core.policies.AdapterKind
import com.inth.core.policies.AgeInput
import com.inth.core.policies.Authorization
import com.inth.core.policies.AuthorizationKind
import com.inth.core.policies.CommandTarget
import com.inth.core.policies.Control
import com.inth.core.policies.ControlLayer
import com.inth.core.policies.Deliveries
import com.inth.core.policies.ENGINE_VERSION
import com.inth.core.policies.Envelope
import com.inth.core.policies.EnvelopeInput
import com.inth.core.policies.FirstLayer
import com.inth.core.policies.GateInput
import com.inth.core.policies.GateReason
import com.inth.core.policies.NoticePlacement
import com.inth.core.policies.Observed
import com.inth.core.policies.Purpose
import com.inth.core.policies.ROOT_REVISION
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.RightScope
import com.inth.core.policies.SETTINGS_LINK_NOTICE
import com.inth.core.policies.Scope
import com.inth.core.policies.ScopeRevisions
import com.inth.core.policies.SessionState
import com.inth.core.policies.SignalKind
import com.inth.core.policies.SignalTargetBinding
import com.inth.core.policies.SwitchValue
import com.inth.core.policies.TransitionContext
import com.inth.core.policies.ViewContext
import com.inth.core.policies.allows as engineAllows
import com.inth.core.policies.applyCommand
import com.inth.core.policies.canonicalize
import com.inth.core.policies.compareCodeUnits
import com.inth.core.policies.compareInstants
import com.inth.core.policies.coveringRestrictions
import com.inth.core.policies.digest
import com.inth.core.policies.encodeEnvelope
import com.inth.core.policies.envelope as buildEnvelope
import com.inth.core.policies.firstLayer as engineFirstLayer
import com.inth.core.policies.gate as engineGate
import com.inth.core.policies.isSyntheticKey
import com.inth.core.policies.syntheticKey
import com.inth.core.spi.KeyValueStore
import com.inth.core.spi.TaskExecutor
import com.inth.core.store.InthStoreKeys
import com.inth.core.transport.InthProtocol
import kotlinx.serialization.json.JsonObject
import java.io.IOException
import java.text.Normalizer
import java.util.IdentityHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.CopyOnWriteArrayList

/** Lifecycle status of a [ConsentSession]. */
public enum class SessionStatus(public val wire: String) {
	PENDING("pending"),
	READY("ready"),
	REFRESHING("refreshing"),
	FAILED("failed"),
}

/** Lightweight status summary emitted to session subscribers. */
public data class SessionView(
	val status: SessionStatus,
	val contract: Int = 2,
	val revision: String,
	val pending: Int,
	val firstLayer: FirstLayer,
	val policy: String?,
	val held: Boolean,
)

/** Gate reason: either an engine [GateReason] or session-level [PolicyPending]. */
public sealed class SessionGateReason {
	public data class Engine(val reason: GateReason) : SessionGateReason()
	public data object PolicyPending : SessionGateReason()

	/** A code-declared service the person switched off on this device. */
	public data object RefusedOnDevice : SessionGateReason()

	public val kind: String
		get() = when (this) {
			is Engine -> reason.kind
			PolicyPending -> "policy-pending"
			RefusedOnDevice -> "refused-on-device"
		}
}

/** Gate outcome for one operation or purpose. */
public data class SessionGateResult(
	val open: Boolean,
	val reasons: List<SessionGateReason>,
	val nextChangeAt: String?,
)

/** Why a press, save, confirm, dismiss, or acknowledge was refused before queuing. */
public enum class PressFailure(public val wire: String) {
	STALE_VIEW("stale-view"),
	NOT_IN_ENVELOPE("not-in-envelope"),
	LOCKED("locked"),
	NEEDS_PERSON("needs-person"),
	NEEDS_GUARDIAN("needs-guardian"),
	NEEDS_SELF("needs-self"),
	POLICY_PENDING("policy-pending"),
	STEP_EXPIRED("step-expired"),
	QUEUE_WRITE_FAILED("queue-write-failed"),
}

/** One act queued by a press or save. */
public data class PressedAct(
	val requestId: String,
	val action: Action,
	/** `null` when pending server confirmation (hosted mode); boolean in offline/local-only mode. */
	val effective: Boolean?,
) {
	public val isPending: Boolean get() = effective == null
}

/**
 * Optional purpose decisions committed by one press, save or dismiss: TypeScript's
 * `CommittedChoiceActs`. [controlKind] is the pressed control's `kind`, `save` for
 * [ConsentSession.save], or the `how` of [ConsentSession.dismiss]. [confirmed] is sorted
 * and never holds `necessary`.
 */
public data class CommittedChoiceActs(
	val acts: List<V3WireCommand>,
	val controlKind: String,
	val confirmed: List<Purpose>,
	val source: ActSource,
	val actionAt: Long,
)

/** Two-step lift step-2 confirmation metadata returned by step 1. */
public data class ConfirmationRequired(
	val control: String,
	val step: Int = 2,
	val requestId: String,
	val expiresAt: String,
)

/** Pending two-step lift waiting for [ConsentSession.confirm]. */
public data class PendingOptBackInRequest(
	val requestId: String,
	val control: String?,
	val right: String,
	val scope: Scope,
	val expiresAt: String,
)

/** Outcome of [ConsentSession.press], [ConsentSession.save], [ConsentSession.dismiss], [ConsentSession.acknowledge], or [ConsentSession.confirm]. */
public sealed class PressResult {
	public data class Ok(
		val acts: List<PressedAct>,
		val confirmationRequired: ConfirmationRequired? = null,
	) : PressResult()

	public data class Failed(val reason: PressFailure) : PressResult()

	public val ok: Boolean get() = this is Ok
}

/** Snapshot of what the visitor saw when making a choice. */
public data class SessionCapture(
	val envelope: Envelope,
	val expected: String,
	val observed: Observed,
	val restrictions: List<String>,
	val policy: String?,
	val templateSet: String?,
	val language: String?,
	val account: String?,
	val authority: String?,
	val subjectId: String,
	val resets: Int,
)

/** One formatted wording slot as shown to the visitor. */
public data class SessionSlotText(
	val text: String,
	val locked: Boolean,
	val lang: String,
)

/** Accepted Close or Continue dismissal on this process launch. */
public data class SessionDismissal(
	val policy: String,
	val firstLayer: FirstLayer,
	val how: String,
)

/** Options passed to [ConsentSession.press]. */
public data class PressOptions(
	val source: ActSource = ActSource.CUSTOM_UI,
	val actionAt: Long? = null,
	val value: Boolean? = null,
	val right: String? = null,
	val lift: Boolean = false,
	val viewRevision: String? = null,
	val view: SessionCapture? = null,
	val adapters: List<ActAdapterRecord>? = null,
)

/** Options passed to [ConsentSession.save]. */
public data class SaveOptions(
	val source: ActSource = ActSource.CUSTOM_UI,
	val actionAt: Long? = null,
	val viewRevision: String? = null,
	val view: SessionCapture? = null,
	val draft: Map<String, Boolean>? = null,
	val views: Map<String, SessionCapture>? = null,
	val adapters: List<ActAdapterRecord>? = null,
	/** Control kind a committed choice reports, such as `accept-all` for an accept saved as switches. Defaults to `save`. */
	val controlKind: String? = null,
	/** The optional purposes this save decides. Overrides the purposes read from its acts; empty reports no choice. */
	val choiceCategories: List<Purpose>? = null,
)

/** Options passed to [ConsentSession.acknowledge]. */
public data class AcknowledgeOptions(
	val source: ActSource = ActSource.CUSTOM_UI,
	val actionAt: Long? = null,
	val viewRevision: String? = null,
	val view: SessionCapture? = null,
	val notice: String? = null,
)

/** Options passed to [ConsentSession.dismiss]. */
public data class DismissOptions(
	val source: ActSource = ActSource.CUSTOM_UI,
	val actionAt: Long? = null,
	val view: SessionCapture? = null,
)

/** Options passed to [ConsentSession.confirm]. */
public data class ConfirmOptions(
	val source: ActSource = ActSource.CUSTOM_UI,
	val actionAt: Long? = null,
	val adapters: List<ActAdapterRecord>? = null,
)

/** Guardian actor passed to [ConsentSession.asActor]. */
public data class GuardianActor(
	val ref: String,
) {
	internal fun toActorInfo(): ActorInfo =
		ActorInfo(
			type = ActorType.GUARDIAN,
			authorization = Authorization(kind = AuthorizationKind.GUARDIAN, ref = ref),
		)
}

/** Query target for [ConsentSession.gate] and [ConsentSession.has]. */
public sealed class GateTarget {
	public data class ByPurpose(val purpose: Purpose) : GateTarget()
	public data class ByService(val service: String) : GateTarget()
	public data class ByOperation(val service: String, val operation: String) : GateTarget()
	public data class ByKey(val key: String) : GateTarget()

	internal fun toOperationKey(): String =
		when (this) {
			is ByPurpose -> syntheticKey(purpose)
			is ByService -> service
			is ByOperation -> "$service/$operation"
			is ByKey -> key
		}
}

/** Configuration for [ConsentSession]. */
public data class ConsentSessionConfig(
	val transport: PolicyTransport? = null,
	val offlinePolicy: ((V3InitQuery) -> V3InitOutput)? = null,
	val property: String? = null,
	val subjectId: String? = null,
	val registration: String? = null,
	val age: AgeInput = AgeInput.Unknown,
	val language: String? = null,
	/** The country and region overrides the first `/init` sends. */
	val country: String? = null,
	val region: String? = null,
	val storage: KeyValueStore? = null,
	val readGpc: () -> Boolean = { false },
	val clock: SessionClock = SessionClock(),
	val uuid: () -> String = { SubjectIdGenerator.generate() },
	val sdk: String = "@inth/android@${InthProtocol.DEFAULT_SDK_VERSION}+${ENGINE_VERSION.substringAfter('+', "e1")}",
	val autoFlush: Boolean = true,
	val executor: TaskExecutor? = null,
	val onDiagnostic: (String, Any?) -> Unit = { _, _ -> },
	val formatWording: ((template: String, variables: Map<String, V3WordingVariable>, lang: String) -> String)? = null,
	val dryRun: Boolean = false,
	/** Hydrate the cached `/init` synchronously on construction so gates answer before first frame. */
	val hydrateCachedInit: Boolean = true,
	/**
	 * Called at most once per request when `/v1/consent/state` or `/v1/consent/commands`
	 * rejects `identityToken` with HTTP 401 (`identity_token_invalid`). Return a fresh
	 * token to retry once, or `null`/empty to drop signed-in state and keep device scope.
	 */
	val onIdentityTokenExpired: (() -> String?)? = null,
	/** Optional A/B experiment on look (`theme`); invalid configurations throw at init. */
	val experiment: ConsentExperiment? = null,
	/** Injectable random source in `[0.0, 1.0)` for deterministic experiment arm assignment. */
	val random: () -> Double = { Math.random() },
	/** Signed test context header (`x-inth-test-context`); when non-empty, skips experiment persistence. */
	val testContext: String? = null,
	/** Optional consent-choice purpose scope for category-only, non-IAB policies. */
	val choicePurposes: List<Purpose>? = null,
	/**
	 * Where the session's timers run: the backoff between `/state` attempts and the
	 * retries of a first `/state` read that failed. `null` turns timers off, as
	 * TypeScript's `setTimer: null`: attempts follow at once and nothing retries later.
	 */
	val scheduler: Scheduler? = Scheduler.default,
	/**
	 * Called once a press, save or dismiss has queued only locally effective acts that
	 * decided at least one optional purpose. TypeScript's `onActsCommitted`; the core turns
	 * it into `choiceRecorded`. Runs on the caller's thread, before the session's listeners
	 * hear the change, so a listener that changes consent again cannot alter what this
	 * choice reports.
	 */
	val onActsCommitted: ((CommittedChoiceActs) -> Unit)? = null,
	/**
	 * Services declared in code with the purpose each falls under. A gate the policy does not
	 * hold reads its purpose's gate instead: TypeScript's `codeServices`.
	 */
	val codeServices: Map<String, Purpose> = emptyMap(),
	/** Services switched off on this device (TypeScript's `codeVendors.refused`). Read without the session's lock. */
	val refusedServices: () -> Collection<String> = { emptyList() },
)

/**
 * The subject a request was made for: the clear generation ([ConsentSession.clear]
 * counts them) and the subject id, which a 409 `subject_conflict` also replaces. An
 * answer, a dismissal or a retry made for an earlier one applies nothing.
 */
private data class SubjectEpoch(val resets: Int, val subjectId: String)

private data class LiftMemory(
	val requestId: String,
	val at: Long,
	val scope: Scope,
	val actor: ActorType,
	val authority: String?,
	val observed: Observed,
	var resultingRevision: String? = null,
)

private data class DraftView(
	val env: Envelope,
	val expectedRevision: String,
	val observed: Observed,
)

private data class SubmittedDraft(
	val draft: ActDraft,
	val view: DraftView? = null,
)

private data class ViewCheck(
	val capture: SessionCapture,
	val drafts: List<ActDraft>? = null,
)

private data class PressedView(
	val policy: String?,
	val templateSet: String?,
	val language: String?,
	val account: String?,
	val resets: Int,
	val subjectId: String,
)

private data class BuildContext(
	val actor: ActorInfo,
	val scope: Scope,
	val env: Envelope?,
	val source: ActSource,
	val actionAt: Long? = null,
	val requestId: String? = null,
	val expectedRevision: String? = null,
	val observed: Observed? = null,
	val notice: Pair<String, String>? = null,
	val pressed: Control? = null,
	val surface: ControlLayer? = null,
	val views: List<ViewCheck> = emptyList(),
	val expiresAt: Long? = null,
	val stepOnePending: (() -> Boolean)? = null,
	val adapters: List<ActAdapterRecord>? = null,
	/**
	 * [adapters] are the session's held records, of these kinds or of every kind when `null`,
	 * not ones the caller supplied. Acts built after a wait read them again.
	 */
	val heldAdapterKinds: Set<AdapterKind>? = null,
	val adaptersHeld: Boolean = false,
	val explicitNotExpanding: List<SubmittedDraft>? = null,
	val gpc: Boolean = false,
	/** Set for a press, save or dismiss, whose committed choice the session reports. */
	val choice: ChoiceCommitMeta? = null,
	/** Capture a restriction kept in memory so submit can notify listeners outside the lock. */
	val onRetainedRestriction: ((SessionView?) -> Unit)? = null,
)

/** Operation switches and separate switches a save names explicitly, as TypeScript's `ExplicitVendorDecisions`. */
private class ExplicitVendorDecisions(
	val operations: Set<String>,
	val separate: Set<String>,
)

/** What a choice reports once committed. [committed] collects each queued act and whether it took effect locally. */
private class ChoiceCommitMeta(
	val actionAt: Long,
	val controlKind: String,
	val choiceCategories: List<Purpose>? = null,
	val explicitVendors: ExplicitVendorDecisions? = null,
) {
	val committed: MutableList<Pair<V3WireCommand, Boolean>> = mutableListOf()
	/** Set once the choice went to [ConsentSessionConfig.onActsCommitted]. */
	var reported: Boolean = false
}

private val CHOICE_ACTIONS: Set<Action> = setOf(Action.GRANT, Action.REFUSE, Action.WITHDRAW)

private val BULK_CHOICE_KINDS: Set<String> = setOf("accept-all", "reject-all", "close", "continue")

private fun isExcludedVendorDecision(decision: V3Decision, excluded: ExplicitVendorDecisions?): Boolean =
	excluded != null && (
		decision.operation in excluded.operations ||
			"${decision.operation}|${decision.activity?.wire ?: ""}" in excluded.separate
		)

/** The optional purposes a choice's acts decided: TypeScript's `confirmedCategoriesFromActs`. */
private fun confirmedPurposesFromActs(
	commands: List<V3WireCommand>,
	controlKind: String,
	explicitVendors: ExplicitVendorDecisions?,
): Set<Purpose> {
	val out = LinkedHashSet<Purpose>()
	val bulk = controlKind in BULK_CHOICE_KINDS
	for (command in commands) {
		if (command.action !in CHOICE_ACTIONS) continue
		for (decision in command.decisions.orEmpty()) {
			if (bulk) {
				if (decision.purpose != Purpose.NECESSARY) out += decision.purpose
			} else if (decision.operation.startsWith("purpose:")) {
				val purpose = Purpose.fromWireOrNull(decision.operation.removePrefix("purpose:"))
				if (purpose != null && purpose != Purpose.NECESSARY) out += purpose
			} else if (
				controlKind == "save" &&
				decision.purpose != Purpose.NECESSARY &&
				!isExcludedVendorDecision(decision, explicitVendors)
			) {
				out += decision.purpose
			}
		}
	}
	return out
}

private val TERMINAL_BATCH_STATUSES = setOf(400, 401, 404, 409, 413, 422)
private const val MAX_STALE_VIEW_RETRIES = 2
private const val MAX_BODY_RETRIES = 1
private const val PREVIEW_UUID = "00000000-0000-0000-0000-000000000000"

/** Adapter kinds whose readers narrow stored records against session gates on read. */
private val NARROWABLE_ADAPTER_KINDS: Set<AdapterKind> = setOf(AdapterKind.IAB_TCF)

/** How long a `start()` made while start-up runs waits for it. Start-up's requests have their own timeouts. */
private const val START_JOIN_TIMEOUT_MS = 30_000L

/** How long a flush waits for the batch in flight to settle before it gives up for now. */
private const val SENDER_WAIT_MS = 15_000L

/** A send loop's follow-up that stops it. */
private val STOP: () -> Boolean = { false }

/** Tries of one `/state` read. */
private const val STATE_ATTEMPTS = 3

/**
 * Tries of a first `/state` read that failed, each after the outbox's backoff
 * (1 s doubling: about half a minute in all), before the device's own acts count without it.
 */
private const val FIRST_STATE_RETRIES = 5

/** At most this many `/init` rounds chase inputs the site changed while each was in flight. */
private const val MAX_INIT_ROUNDS = 8

/** The scheduler of a session whose timers are off: nothing it schedules runs. */
private val NO_TIMERS = com.inth.core.fsm.Scheduler { _, _ -> {} }

/**
 * Inth's policy-driven consent session for Kotlin / Android.
 *
 * Mirrors `packages/sdk/core/src/session/session.ts`:
 * - Hydrates synchronously from persisted Record v4 and cached `/v1/consent/init` so
 *   [gate] and [has] can answer before the first frame.
 * - Imports old Android SDK choices (`com.inth.snapshot`) once on first upgrade.
 * - Turns presses and saves into immutable schema-3 wire commands, applies them to the
 *   local mirror at once via [applyCommand], stores them in a persistent [SessionOutbox],
 *   and delivers them to `/v1/consent/commands` with retry/backoff and error handling.
 */
public class ConsentSession(
	private val config: ConsentSessionConfig,
) {
	private val stateLock = Any()
	private val storeWriter = StoreWriter(config.storage)
	/** Keys a [clear] could not delete yet ([SessionStoreKeys.OUTBOX] for the whole queue); see [retryClearLocked]. */
	private val unstoredClear = LinkedHashSet<String>()
	/** One batch in flight at a time; see [SendClaim]. */
	private val sender = SendClaim()
	/** Views a sender produced while it held the claim, told to listeners once it gives the claim back. */
	private val deferredViews: ThreadLocal<ArrayList<SessionView>> = ThreadLocal.withInitial { ArrayList() }

	private val transport: PolicyTransport? = if (config.dryRun) null else config.transport
	private val clock: SessionClock = config.clock
	private val store: KeyValueStore? = config.storage
	private val isTestSession: Boolean = !config.testContext.isNullOrEmpty()
	private val experimentAssignmentValue: ExperimentAssignment?
	private val experimentThemeValue: Map<String, Any?>?
	private val experimentReported = LinkedHashSet<String>()
	private var experimentImpressionWarned: Boolean = false
	private var experimentStored: Boolean = false
	private val pendingImpressions = ArrayDeque<V3ImpressionRequest>()

	public val outbox: SessionOutbox = SessionOutbox(store).also { ob ->
		ob.onDrop = { act, reason -> diagnostic(reason, act.command.idempotencyKey) }
		ob.onRefusedMove = { act, to ->
			diagnostic("act-move-refused", mapOf("from" to act.status.wire, "to" to to.wire, "idempotencyKey" to act.command.idempotencyKey))
		}
	}

	private val listeners = CopyOnWriteArrayList<(SessionView) -> Unit>()

	/**
	 * The session's lifecycle, TypeScript's `sessionMachine` ([SessionPhase]). Its
	 * events are sent only under [stateLock]; its handlers take no other lock.
	 */
	private val phaseMachine: StateMachine<SessionPhase, PhaseEvent> = StateMachine(
		initial = SessionPhase(),
		transition = ::sessionTransition,
		scheduler = config.scheduler ?: NO_TIMERS,
		onEnter = { phase, scope -> onPhaseEnter(phase, scope) },
	)
	private val phase: SessionPhase get() = phaseMachine.state
	private val statusValue: SessionStatus get() = phase.status
	private val policiesUnconfigured: Boolean get() = phase.unconfigured
	private val disposed: Boolean get() = phase.disposed

	/** The running start-up's scope (the `starting` state's): inactive once that state ends. */
	private var startScope: StateScope? = null
	/** Counts down when the running start-up returns; a `start()` meanwhile waits on it. */
	private var startUpDone: CountDownLatch? = null
	private var startUpThread: Thread? = null

	/** `/state` reads in flight; a first-read retry waits for none to be. */
	private var statePending: Int = 0
	/** The waits between `/state` attempts in progress; [dispose] ends them. */
	private val pauses: MutableSet<CountDownLatch> = java.util.concurrent.ConcurrentHashMap.newKeySet()
	/** The timer that sends again once the soonest act waiting on backoff falls due, and that instant. */
	private var retryTimer: Pair<Long, () -> Unit>? = null

	/** Numbers each `/init`: only the latest request's answer is applied. */
	private var initSeq: Int = 0
	private var viewValue: PolicyView? = null
	private var initAgeKey: String? = null
	private var initLanguage: String? = null
	/** The country and region the current view's `/init` asked for; `null` until one answers. */
	private var initTerritory: Pair<String?, String?>? = null
	private var age: AgeInput = config.age
	private var language: String? = config.language
	private var country: String? = config.country
	private var region: String? = config.region

	private var subjectIdValue: String = ""
	private var mintedSubject: Boolean = false
	private var externalId: String? = null
	private var identityProvider: String? = null
	private var identityToken: String? = null
	private var account: String? = null
	private var knownPersonUnavailable: Boolean = false

	private var deviceState: V3State? = null
	private var personState: V3State? = null
	private var serverState: V3State? = null
	private var stateConfirmed: Boolean = true
	private val awaiting: MutableSet<Scope> = LinkedHashSet()

	private var mirrorState: SessionState = SessionState.initial()
	private var mirrorPending: List<String> = emptyList()
	private var gatesMap: Map<String, SessionGateResult> = emptyMap()
	private val envelopes = LinkedHashMap<Scope, Envelope>()
	/** The consent-choice purposes, from [ConsentSessionConfig.choicePurposes] until [setChoicePurposes] replaces them. */
	private var choicePurposes: List<Purpose>? = config.choicePurposes?.let(::canonicalChoicePurposes)
	private val envelopeObserved = IdentityHashMap<Envelope, Observed>()

	private var recordValue: StoredStateV4 = StoredStateV4.empty()
	private var importRestrictions: MutableList<Act> = ArrayList()
	private var legacyDecisions: MutableMap<String, StoredDecision> = LinkedHashMap()
	private var legacyRecordsPendingImport: LegacyRecords? = null
	private var legacyImported: Boolean = false
	private var serverDiscarded: Boolean = false
	private var subjectOnlyFromLegacySlot: Boolean = false

	private val deliveredNotices = LinkedHashMap<String, String>()
	private val deliveredRoutes = LinkedHashSet<String>()
	private val lifts = LinkedHashMap<String, LiftMemory>()
	private val cancelledOptBackIns = LinkedHashMap<String, Long>()
	private val resulting = LinkedHashMap<String, String>()
	private val events = LinkedHashMap<String, String>()
	private val receipts = LinkedHashMap<String, String>()
	private val actReceipts = LinkedHashMap<String, String>()
	private val localEffective = LinkedHashMap<String, Boolean>()
	private val sentBodies = LinkedHashSet<String>()
	private val alone = LinkedHashSet<String>()
	private val draft = LinkedHashMap<String, Boolean>()

	private var dismissedValue: SessionDismissal? = null
	private var staleRejectionsValue: Int = 0
	private var resets: Int = 0
	private var stateSeq: Int = 0
	private var formatWording: ((String, Map<String, V3WordingVariable>, String) -> String)? = config.formatWording
	private var onIdentityTokenExpiredHandler: (() -> String?)? = config.onIdentityTokenExpired

	init {
		if (config.experiment != null) {
			validateSessionExperiment(config.experiment)
			experimentAssignmentValue = assignSessionExperiment(config.experiment, store, config.random)
			experimentThemeValue = experimentThemeFor(config.experiment, experimentAssignmentValue)
		} else {
			experimentAssignmentValue = null
			experimentThemeValue = null
		}
		restoreFromStorage()
	}

	// -----------------------------------------------------------------------
	// Public read-only properties

	public val status: SessionStatus get() = synchronized(stateLock) { statusValue }
	public val contract: Int get() = 2
	public val policy: ResolvedPolicy? get() = synchronized(stateLock) { viewValue?.policy }
	public val view: PolicyView? get() = synchronized(stateLock) { viewValue }
	public val state: SessionState get() = synchronized(stateLock) { mirrorState }
	/** The instant the session evaluates its gates at, on the server's timeline. */
	internal fun now(): String = clock.now()
	public val subjectId: String get() = synchronized(stateLock) { subjectIdValue }
	public val record: StoredStateV4 get() = synchronized(stateLock) { recordValue }
	public val staleRejections: Int get() = synchronized(stateLock) { staleRejectionsValue }
	/** Assigned experiment arm for this session, or `null` when no experiment is configured. */
	public val experiment: ExperimentAssignment? get() = experimentAssignmentValue
	/** Theme overrides of the assigned experiment arm, or `null` for `control` or unset. */
	public val experimentTheme: Map<String, Any?>? get() = experimentThemeValue

	public val firstLayer: FirstLayer
		get() = synchronized(stateLock) { currentFirstLayerLocked() }

	public val envelope: Envelope?
		get() = synchronized(stateLock) { if (ageHeldLocked()) null else envelopeForLocked(Scope.DEVICE) }

	public val dismissed: SessionDismissal?
		get() = synchronized(stateLock) {
			val d = dismissedValue
			if (d != null && d.policy == viewValue?.policy?.hash) d else null
		}

	public val gates: Map<String, SessionGateResult>
		get() = synchronized(stateLock) { gatesMap }

	public val pendingOptBackIns: List<PendingOptBackInRequest>
		get() = synchronized(stateLock) {
			if (identityToken != null) {
				pendingOptBackInsLocked(Scope.DEVICE) + pendingOptBackInsLocked(Scope.KNOWN_PERSON)
			} else {
				pendingOptBackInsLocked(Scope.DEVICE)
			}
		}

	/** True when a stored record v4 (or imported legacy record) was hydrated on startup. */
	public val hasStoredState: Boolean
		get() = synchronized(stateLock) {
			recordValue.server != null ||
				recordValue.decisions.isNotEmpty() ||
				recordValue.context != null ||
				importRestrictions.isNotEmpty() ||
				outbox.all().isNotEmpty()
		}

	// -----------------------------------------------------------------------
	// Scoped / Guardian view

	public class ScopedSession internal constructor(
		private val session: ConsentSession,
		private val actor: ActorInfo,
		private val scope: Scope,
	) {
		public val envelope: Envelope?
			get() = session.synchronizedEnvelope(scope)

		public val pendingOptBackIns: List<PendingOptBackInRequest>
			get() = session.synchronizedPendingLifts(scope)

		public fun capture(): SessionCapture? = session.captureFor(actor, scope)

		public fun allows(activity: Activity): Boolean = session.allowsFor(activity, scope)

		public fun press(control: String, options: PressOptions = PressOptions()): PressResult =
			session.pressFor(actor, scope, control, options)

		public fun save(options: SaveOptions = SaveOptions()): PressResult =
			session.saveFor(actor, scope, options)

		public fun dismiss(how: String, options: DismissOptions = DismissOptions()): PressResult =
			session.dismissFor(actor, scope, how, options)

		public fun acknowledge(options: AcknowledgeOptions = AcknowledgeOptions()): PressResult =
			session.acknowledgeFor(actor, scope, options)

		public fun confirm(requestId: String, options: ConfirmOptions = ConfirmOptions()): PressResult =
			session.confirmFor(actor, scope, requestId, options)
	}

	/** Returns a view bound to [actor] in `known-person` scope, matching `session.as(guardian)`. */
	public fun asActor(actor: GuardianActor): ScopedSession =
		ScopedSession(this, actor.toActorInfo(), Scope.KNOWN_PERSON)

	// -----------------------------------------------------------------------
	// Hydration & lifecycle

	private fun restoreFromStorage() {
		synchronized(stateLock) {
			val rawRecord = readStore(SessionStoreKeys.RECORD)
			val stored = StoredStateV4.decode(rawRecord)
			val legacy = if (stored?.legacyImported == true) null else store?.let(::readLegacyAndroidRecords)

			// Subject id priority: explicit config -> stored record -> legacy subject/snapshot -> minted UUIDv7.
			// Do not write the subject id to storage here: a fresh visitor who has not acted leaves no identifier behind.
			val storedSubjectId = stored?.subject?.subjectId?.takeIf { it.isNotBlank() }
			val legacySubjectId = legacy?.subjectId?.takeIf { it.isNotBlank() }
			subjectIdValue = config.subjectId
				?: storedSubjectId
				?: legacySubjectId
				?: config.uuid().also { mintedSubject = true }
			externalId = stored?.subject?.externalId ?: legacy?.externalId
			identityProvider = stored?.subject?.identityProvider
			subjectOnlyFromLegacySlot = stored == null && legacySubjectId != null && legacy?.hasChoices != true

			if (stored != null && (stored.property == null || stored.property == config.property)) {
				recordValue = stored
				if (stored.serverDiscardedOnDecode) {
					serverDiscarded = true
				}
				legacyImported = stored.legacyImported
				deviceState = stored.server
				refreshServerLocked()
				stateConfirmed = stored.server != null
				importRestrictions.clear()
				importRestrictions.addAll(stored.imported)
				legacyDecisions.clear()
				for ((k, d) in stored.decisions) {
					if (d.status == StoredDecisionStatus.LEGACY) {
						legacyDecisions[k] = d
					}
				}
				deliveredNotices.clear()
				for ((_, d) in stored.deliveries) {
					deliveredNotices[d.version] = d.at
				}
				deliveredRoutes.clear()
				deliveredRoutes.addAll(stored.objectionRoutes)
				events.clear()
				events.putAll(stored.events)
				receipts.clear()
				receipts.putAll(stored.receipts)
				actReceipts.clear()
				actReceipts.putAll(stored.receipts)
				lifts.clear()
				cancelledOptBackIns.clear()
				for ((k, entry) in stored.lifts) {
					when (entry) {
						is StoredLiftEntry.Cancelled -> cancelledOptBackIns[entry.requestId] = entry.at
						is StoredLiftEntry.Active -> lifts[k] = LiftMemory(
							requestId = entry.requestId,
							at = entry.at,
							scope = entry.scope,
							actor = entry.actor,
							authority = entry.authority,
							observed = entry.observed,
							resultingRevision = entry.resultingRevision,
						)
					}
				}
			} else if (rawRecord != null && stored == null) {
				serverDiscarded = true
			}

			if (!legacyImported && legacy != null && legacy.hasChoices) {
				legacyRecordsPendingImport = legacy
			}

			// Reclaim any acts left SENT from a killed process
			outbox.reclaimSent()

			// Synchronously hydrate cached /init so gates answer before first frame!
			if (config.hydrateCachedInit) {
				val rawInit = readStore(SessionStoreKeys.CACHED_INIT)
				// The cached /init answers the territory it was fetched for; one for another
				// territory is not restored. A cache from before the territory was stored had none.
				val cachedTerritory = readStore(SessionStoreKeys.CACHED_INIT_TERRITORY) ?: territoryKey(null, null)
				if (!rawInit.isNullOrBlank() && cachedTerritory == territoryKey(country, region)) {
					try {
						val normalizedInit = if (rawInit.contains("measurement")) {
							normalizeLegacyCachedInitJson(rawInit)
						} else {
							rawInit
						}
						val cachedInit = V3InitOutput.decode(normalizedInit)
						viewValue = toPolicyView(cachedInit)
						initAgeKey = ageKey(cachedInit.resolution.age.input)
						initLanguage = cachedInit.wording.language
						initTerritory = country to region
						applyPendingLegacyImportLocked()
						recomputeLocked(persist = false)
					} catch (_: Exception) {
						// Corrupt cached init: stay policy-pending until start() fetches /init
					}
				}
			}
		}
	}

	/**
	 * Starts the session: fetches `/v1/consent/init`, restores `/v1/consent/state` if needed,
	 * imports legacy once, and flushes queued acts.
	 *
	 * A call while start-up runs waits for it instead of running it twice. A call after
	 * start-up ended runs it again; one during a refresh or after [dispose] does nothing.
	 */
	public fun start() {
		var join: CountDownLatch? = null
		var scope: StateScope? = null
		var done: CountDownLatch? = null
		synchronized(stateLock) {
			when (phase.state) {
				PhaseState.IDLE, PhaseState.START_FAILED, PhaseState.READY, PhaseState.FAILED -> {
					phaseMachine.send(PhaseEvent.START)
					scope = startScope
					done = startUpDone
					startUpThread = Thread.currentThread()
				}
				PhaseState.STARTING -> {
					// Start-up's own thread (a listener, say) does not wait for itself.
					if (startUpThread === Thread.currentThread()) return
					join = startUpDone
				}
				PhaseState.REFRESHING, PhaseState.DISPOSED -> return
			}
		}
		join?.let {
			if (!it.await(START_JOIN_TIMEOUT_MS, TimeUnit.MILLISECONDS)) diagnostic("start-wait-timeout", null)
			return
		}
		try {
			startUp(scope ?: return)
		} finally {
			synchronized(stateLock) {
				if (startUpThread === Thread.currentThread()) startUpThread = null
			}
			done?.countDown()
		}
	}

	/** The machine entered [phase]: each state owns the work it starts in [scope]. */
	private fun onPhaseEnter(phase: SessionPhase, scope: StateScope) {
		when (phase.state) {
			PhaseState.STARTING -> {
				startScope = scope
				startUpDone = CountDownLatch(1)
			}
			PhaseState.READY -> retryFirstStateLocked(scope, 1)
			PhaseState.DISPOSED -> {
				// Wakes the waits between /state attempts: nothing waits for a disposed session.
				for (latch in pauses) latch.countDown()
			}
			else -> Unit
		}
	}

	/**
	 * Start-up, owned by the `starting` state: once that state ends (a 404, or
	 * [dispose]), what is still in flight stops here and applies nothing more.
	 */
	private fun startUp(scope: StateScope) {
		var needState: Boolean
		var currentSubjectId: String
		synchronized(stateLock) {
			if (!scope.active) return
			retryClearLocked()
			val withoutMirror = recordValue.server == null
			val knownWithoutMirror = withoutMirror && (
				config.subjectId != null ||
					legacyRecordsPendingImport != null ||
					subjectOnlyFromLegacySlot ||
					(!mintedSubject && serverDiscarded)
				)
			needState = knownWithoutMirror && transport != null
			if (needState) {
				awaiting.add(Scope.DEVICE)
				stateConfirmed = false
			}
			currentSubjectId = subjectIdValue
		}

		// 1. Fetch /state if known subject without stored mirror (started before /init, matching TS session.ts)
		if (needState) {
			fetchState(Scope.DEVICE, currentSubjectId, null)
		}
		// A 404 on /state ended start-up.
		if (!scope.active) return

		// 2. Fetch /init, then again for an age or language the site set meanwhile.
		var initFailed = false
		try {
			if (runInit()) initForCurrentInputs(scope)
		} catch (error: Exception) {
			initFailed = true
			var ended = false
			val notifyView = synchronized(stateLock) {
				if (!scope.active) return
				if (isPoliciesUnconfiguredError(error)) {
					markPoliciesUnconfiguredLocked("init", error as ConsentRequestError)
				} else {
					diagnostic("init-failed", error)
					// Native: a cached /init hydrated at launch carries start-up on offline. Without
					// one, start-up failed; a refresh runs it again.
					if (viewValue == null) phaseMachine.send(PhaseEvent.START_FAILED)
				}
				ended = !scope.active
				recomputeLocked(persist = true)
			}
			notifyListeners(notifyView)
			if (ended) return
		}

		// 3. One-time legacy import & recompute
		var notifyView = synchronized(stateLock) {
			if (!scope.active) return
			applyPendingLegacyImportLocked()
			recomputeLocked(persist = true)
		}
		notifyListeners(notifyView)

		// 4. Signals, then ready: the first ready view shows the server's answer and the observed signals together.
		notifyView = synchronized(stateLock) {
			if (!scope.active) return
			queueSignalsLocked()
			phaseMachine.send(PhaseEvent.STARTED)
			recomputeLocked(persist = true)
		}
		notifyListeners(notifyView)
		dispatchPendingImpressions()

		// An age or language set after start-up's last /init: no refresh ran for it.
		if (!initFailed && synchronized(stateLock) { !disposed && !viewCurrentLocked() }) {
			refresh()
		}

		// 5. Auto-flush any queued acts (including startup signal observations). Start-up's own send stops after dispose().
		if (transport != null && config.autoFlush && !disposed && openActs().isNotEmpty()) {
			runFlushQuietly()
		}
	}

	/**
	 * Refreshes `/v1/consent/init` for the current age and language. After a
	 * start-up that failed, runs start-up again: `/init` alone would skip the
	 * `/state` read, the legacy import, signals and the first flush. Before
	 * [start], while start-up runs, and after [dispose], does nothing.
	 */
	public fun refresh() {
		var rerun = false
		val v1 = synchronized(stateLock) {
			when (phase.state) {
				PhaseState.START_FAILED -> {
					rerun = true
					null
				}
				PhaseState.READY, PhaseState.REFRESHING, PhaseState.FAILED -> {
					phaseMachine.send(PhaseEvent.REFRESH)
					recomputeLocked(persist = false)
				}
				PhaseState.IDLE, PhaseState.STARTING, PhaseState.DISPOSED -> return
			}
		}
		if (rerun) {
			start()
			return
		}
		notifyListeners(v1)
		val v2 = try {
			// A later refresh owns the status; after dispose() nothing does.
			if (!runInit()) return
			synchronized(stateLock) {
				if (awaiting.isEmpty()) {
					// A binding the new policy requires applies before the view is published.
					queueSignalsLocked()
				}
				phaseMachine.send(PhaseEvent.REFRESHED)
				recomputeLocked(persist = true)
			}
		} catch (error: Exception) {
			synchronized(stateLock) {
				if (isPoliciesUnconfiguredError(error)) {
					markPoliciesUnconfiguredLocked("init", error as ConsentRequestError)
				} else {
					diagnostic("init-failed", error)
					phaseMachine.send(PhaseEvent.REFRESH_FAILED)
				}
				recomputeLocked(persist = true)
			}
		}
		notifyListeners(v2)
		dispatchPendingImpressions()
	}

	// -----------------------------------------------------------------------
	// Gates, allows, wording, capture

	public fun gate(target: GateTarget): SessionGateResult =
		synchronized(stateLock) {
			val key = target.toOperationKey()
			gatesMap[key] ?: codeDeclaredGateLocked(key) ?: SessionGateResult(
				open = false,
				reasons = listOf(SessionGateReason.Engine(GateReason.UnknownOperation(key))),
				nextChangeAt = null,
			)
		}

	/**
	 * TypeScript's `serviceGate` and `operationGate` for a name the policy holds no gate for:
	 * closed while switched off on this device, else the declared purpose's gate. A policy
	 * compiled from a code registration that omitted the name (`registration: known`) gives
	 * it no gate.
	 */
	private fun codeDeclaredGateLocked(key: String): SessionGateResult? {
		if (config.codeServices.isEmpty() || isSyntheticKey(key)) return null
		val slash = key.indexOf('/')
		val service = if (slash == -1) key else key.substring(0, slash)
		if (slash != -1 && gatesMap.containsKey(service)) return null
		if (service in config.refusedServices()) {
			return SessionGateResult(open = false, reasons = listOf(SessionGateReason.RefusedOnDevice), nextChangeAt = null)
		}
		if (viewValue?.registration == "known") return null
		val purpose = config.codeServices[key] ?: config.codeServices[service] ?: return null
		return gatesMap["site-${purpose.wire}"] ?: gatesMap[syntheticKey(purpose)]
	}

	public fun gate(purpose: Purpose): SessionGateResult = gate(GateTarget.ByPurpose(purpose))

	public fun gate(operationKey: String): SessionGateResult = gate(GateTarget.ByKey(operationKey))

	public fun has(target: GateTarget): Boolean =
		synchronized(stateLock) {
			if (viewValue == null || ageHeldLocked()) return@synchronized false
			gate(target).open
		}

	public fun has(purpose: Purpose): Boolean = has(GateTarget.ByPurpose(purpose))

	public fun allows(activity: Activity): Boolean = allowsFor(activity, Scope.DEVICE)

	internal fun allowsFor(activity: Activity, scope: Scope): Boolean =
		synchronized(stateLock) {
			val p = viewValue?.policy ?: return@synchronized false
			if (ageHeldLocked() || policiesUnconfigured) return@synchronized false
			engineAllows(activity, gateInputLocked(p, scope))
		}

	public fun slotText(slot: String): SessionSlotText? =
		synchronized(stateLock) { slotTextLocked(slot) }

	public fun setWordingFormatter(formatter: (String, Map<String, V3WordingVariable>, String) -> String) {
		val view = synchronized(stateLock) {
			formatWording = formatter
			currentSessionViewLocked()
		}
		notifyListeners(view)
	}

	public fun capture(): SessionCapture? = captureFor(ActorInfo(type = ActorType.SUBJECT), Scope.DEVICE)

	internal fun captureFor(actor: ActorInfo, scope: Scope): SessionCapture? =
		synchronized(stateLock) { captureLocked(actor, scope) }

	internal fun synchronizedEnvelope(scope: Scope): Envelope? =
		synchronized(stateLock) { if (ageHeldLocked()) null else envelopeForLocked(scope) }

	internal fun synchronizedPendingLifts(scope: Scope): List<PendingOptBackInRequest> =
		synchronized(stateLock) { pendingOptBackInsLocked(scope) }

	// -----------------------------------------------------------------------
	// Interactive operations

	public fun press(control: String, options: PressOptions = PressOptions()): PressResult =
		pressFor(ActorInfo(type = ActorType.SUBJECT), Scope.DEVICE, control, options)

	public fun set(control: String, value: Boolean) {
		synchronized(stateLock) {
			draft[control] = value
		}
	}

	public fun save(options: SaveOptions = SaveOptions()): PressResult =
		saveFor(ActorInfo(type = ActorType.SUBJECT), Scope.DEVICE, options)

	public fun dismiss(how: String, options: DismissOptions = DismissOptions()): PressResult =
		dismissFor(ActorInfo(type = ActorType.SUBJECT), Scope.DEVICE, how, options)

	public fun acknowledge(options: AcknowledgeOptions = AcknowledgeOptions()): PressResult =
		acknowledgeFor(ActorInfo(type = ActorType.SUBJECT), Scope.DEVICE, options)

	public fun confirm(requestId: String, options: ConfirmOptions = ConfirmOptions()): PressResult {
		val targetScope = synchronized(stateLock) {
			if (
				identityToken != null &&
				pendingOptBackInsLocked(Scope.DEVICE).none { it.requestId == requestId } &&
				pendingOptBackInsLocked(Scope.KNOWN_PERSON).any { it.requestId == requestId }
			) {
				Scope.KNOWN_PERSON
			} else {
				Scope.DEVICE
			}
		}
		return confirmFor(ActorInfo(type = ActorType.SUBJECT), targetScope, requestId, options)
	}

	public fun cancel(requestId: String) {
		synchronized(stateLock) {
			val pending = mirrorState.pendingOptBackIns.firstOrNull { it.requestId == requestId }
			var at = pending?.let { parseIsoToEpochMs(it.at) } ?: clock.nowMs()
			val it = lifts.entries.iterator()
			while (it.hasNext()) {
				val entry = it.next()
				if (entry.value.requestId == requestId) {
					at = entry.value.at
					it.remove()
				}
			}
			cancelledOptBackIns[requestId] = at
			recomputeLocked(persist = true)
		}
	}

	public fun markDelivered(target: String) {
		synchronized(stateLock) {
			val p = viewValue?.policy
			val at = clock.now()
			when {
				target.startsWith("notice:") -> deliveredNotices.putIfAbsent(target, at)
				target.startsWith("operation:") -> deliveredRoutes.add(target.removePrefix("operation:"))
				p != null -> {
					for (n in p.notices) {
						if (n.id == target) deliveredNotices.putIfAbsent(n.version, at)
					}
				}
			}
			recomputeLocked(persist = true)
		}
	}

	/**
	 * Replaces the consent-choice purposes and recomputes the envelope.
	 *
	 * `setChoicePurposes` in `packages/sdk/core/src/session/session.ts`. `null` stops
	 * narrowing; a list narrows a category-only policy to it, `necessary` always
	 * included. An unchanged list does nothing.
	 */
	public fun setChoicePurposes(purposes: List<Purpose>?) {
		val next = purposes?.let(::canonicalChoicePurposes)
		val view = synchronized(stateLock) {
			if (choicePurposes == next) return
			choicePurposes = next
			envelopes.clear()
			recomputeLocked(persist = false)
		}
		notifyListeners(view)
		// A first layer the new purposes bring up queues its experiment impression.
		dispatchPendingImpressions()
	}

	public fun setAge(nextAge: AgeInput) {
		if (nextAge is AgeInput.Range && !isValidAgeRange(nextAge)) {
			throw IllegalArgumentException("Age must be whole years with a bound")
		}
		var shouldRefresh = false
		val view = synchronized(stateLock) {
			age = nextAge
			shouldRefresh = !phase.pending
			// Pending: start() asks for this age's view; gates published meanwhile close at once.
			if (shouldRefresh) null else recomputeLocked(persist = false)
		}
		notifyListeners(view)
		if (shouldRefresh) refresh()
	}

	public fun setLanguage(tag: String?) {
		val shouldRefresh: Boolean
		synchronized(stateLock) {
			language = tag
			// Pending: start() asks for this language's view.
			shouldRefresh = !phase.pending
		}
		if (shouldRefresh) refresh()
	}

	/**
	 * Sets the country and region overrides `/init` sends, then refreshes `/init` unless
	 * start-up has not asked yet. `refresh = false` only stores them, for a caller that
	 * refreshes next anyway.
	 */
	public fun setTerritory(country: String?, region: String?, refresh: Boolean = true) {
		val shouldRefresh: Boolean
		synchronized(stateLock) {
			this.country = country
			this.region = region
			shouldRefresh = refresh && !phase.pending
		}
		if (shouldRefresh) refresh()
	}

	/** Identifies the visitor with [identityToken], fetches known-person `/v1/consent/state`, and attaches the token to batches. */
	public fun identify(identityToken: String, externalId: String? = null, identityProvider: String? = null) {
		val currentSubjectId: String
		val sentEpoch: SubjectEpoch
		val beforeView: SessionView?
		synchronized(stateLock) {
			if (policiesUnconfigured) return
			if (knownPersonUnavailable) {
				diagnostic("known-person-not-available", null)
				return
			}
			val nextAccount = accountOf(identityToken)
			if (nextAccount != account && personState != null) {
				personState = V3State.empty().copy(revision = personState!!.revision)
				refreshServerLocked()
			}
			this.identityToken = identityToken
			this.account = nextAccount
			if (externalId != null) this.externalId = externalId
			if (identityProvider != null) this.identityProvider = identityProvider
			awaiting.add(Scope.KNOWN_PERSON)
			beforeView = recomputeLocked(persist = true)
			currentSubjectId = subjectIdValue
			sentEpoch = epochLocked()
		}
		notifyListeners(beforeView)
		// The answer can clear a GPC binding and queue its opt-out: send it now, as start-up does.
		val queuedSignals = fetchState(Scope.KNOWN_PERSON, currentSubjectId, identityToken)
		val afterView = synchronized(stateLock) {
			if (!currentLocked(sentEpoch)) return
			recomputeLocked(persist = true)
		}
		notifyListeners(afterView)
		dispatchPendingImpressions()
		if (queuedSignals) autoFlush()
	}

	/** Detaches the signed-in identity locally and returns to device scope. */
	public fun signOut() {
		val notifyView = synchronized(stateLock) {
			if (identityToken == null && personState == null && externalId == null && identityProvider == null) {
				return
			}
			externalId = null
			identityProvider = null
			clearIdentityStateLocked()
			recomputeLocked(persist = true)
		}
		notifyListeners(notifyView)
		dispatchPendingImpressions()
	}

	/**
	 * Registers or replaces the callback invoked when `/v1/consent/state` or
	 * `/v1/consent/commands` rejects `identityToken` with HTTP 401.
	 */
	public fun setOnIdentityTokenExpired(handler: (() -> String?)?) {
		synchronized(stateLock) {
			onIdentityTokenExpiredHandler = handler
		}
	}

	/** Re-reads GPC signal; closes gates immediately and queues `signal.applied` if ready. */
	public fun observeSignals() {
		val shouldFlush: Boolean
		synchronized(stateLock) {
			recomputeLocked(persist = true)
			val queued = if (statusValue == SessionStatus.READY && awaiting.isEmpty()) {
				queueSignalsLocked()
			} else {
				emptySet()
			}
			shouldFlush = queued.isNotEmpty() && transport != null && config.autoFlush
		}
		if (shouldFlush) autoFlush()
	}

	/** Sends all due batches in the outbox to `/v1/consent/commands`. */
	public fun flush() {
		if (transport == null) return
		runFlush()
	}

	/**
	 * Drops queued acts and local stored state, rotating to a new provisional subject id
	 * when the app did not supply a fixed [ConsentSessionConfig.subjectId] and the current
	 * subject had any stored, synced, or acted state.
	 */
	public fun clear() {
		val notifyView = synchronized(stateLock) {
			val hadUsedSubject = hasUsedSubjectLocked()
			resets += 1
			stateSeq += 1
			if (config.subjectId == null && hadUsedSubject) {
				subjectIdValue = config.uuid()
				mintedSubject = true
			}
			val outboxCleared = outbox.clear()
			deviceState = null
			personState = null
			serverState = null
			serverDiscarded = false
			subjectOnlyFromLegacySlot = false
			stateConfirmed = true
			awaiting.clear()
			importRestrictions.clear()
			legacyDecisions.clear()
			legacyRecordsPendingImport = null
			legacyImported = true
			deliveredNotices.clear()
			deliveredRoutes.clear()
			lifts.clear()
			cancelledOptBackIns.clear()
			resulting.clear()
			events.clear()
			receipts.clear()
			actReceipts.clear()
			localEffective.clear()
			sentBodies.clear()
			alone.clear()
			draft.clear()
			dismissedValue = null
			staleRejectionsValue = 0
			recordValue = StoredStateV4.empty().copy(
				property = config.property,
				legacyImported = true,
			)
			unstoredClear.clear()
			if (!outboxCleared) unstoredClear.add(SessionStoreKeys.OUTBOX)
			for (key in listOf(SessionStoreKeys.RECORD, InthStoreKeys.SUBJECT, InthStoreKeys.SNAPSHOT)) {
				if (!writeStore(key, null)) unstoredClear.add(key)
			}
			if (unstoredClear.isNotEmpty()) diagnostic("clear-write-failed", unstoredClear.toList())
			recomputeLocked(persist = false)
		}
		notifyListeners(notifyView)
		dispatchPendingImpressions()
	}

	private fun hasStateToPersistLocked(): Boolean =
		!mintedSubject ||
			identityToken != null ||
			personState != null ||
			deviceState != null ||
			importRestrictions.isNotEmpty() ||
			legacyDecisions.isNotEmpty() ||
			deliveredNotices.isNotEmpty() ||
			deliveredRoutes.isNotEmpty() ||
			lifts.isNotEmpty() ||
			cancelledOptBackIns.isNotEmpty() ||
			actReceipts.isNotEmpty() ||
			receipts.isNotEmpty() ||
			mirrorState.grants.isNotEmpty() ||
			mirrorState.refusals.isNotEmpty() ||
			mirrorState.objections.isNotEmpty() ||
			mirrorState.rights.isNotEmpty() ||
			mirrorState.signals.isNotEmpty() ||
			mirrorState.pendingOptBackIns.isNotEmpty() ||
			outbox.all().any { isMirrored(it) && belongsLocked(it) }

	private fun hasUsedSubjectLocked(): Boolean =
		hasStateToPersistLocked() ||
			serverState != null ||
			outbox.all().isNotEmpty()

	public fun subscribe(listener: (SessionView) -> Unit): Subscription {
		listeners.add(listener)
		return Subscription { listeners.remove(listener) }
	}

	/**
	 * Ends the session: no timer runs, and nothing in flight or new is applied, stored
	 * or published. Acts the person made are still sent by a later [flush].
	 */
	public fun dispose() {
		synchronized(stateLock) {
			phaseMachine.send(PhaseEvent.DISPOSE)
			retryTimer?.second?.invoke()
			retryTimer = null
		}
		listeners.clear()
	}

	// -----------------------------------------------------------------------
	// Internal press / save / confirm / dismiss / acknowledge implementations

	private fun pressFor(
		actor: ActorInfo,
		scope: Scope,
		controlId: String,
		options: PressOptions,
	): PressResult {
		val p: ResolvedPolicy
		val env: Envelope
		val control: Control
		val capturedObserved: Observed?
		val pressEpoch: SubjectEpoch
		synchronized(stateLock) {
			p = viewValue?.policy ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			val current = envelopeForLocked(scope) ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			pressEpoch = epochLocked()
			val rev = serverState?.revision ?: ROOT_REVISION
			if (options.viewRevision != null && options.viewRevision != rev) {
				return PressResult.Failed(PressFailure.STALE_VIEW)
			}
			capturedObserved = options.view?.let { v -> envelopeObserved[v.envelope] ?: v.observed }
			env = options.view?.envelope ?: current
			control = findControl(env, controlId) ?: return PressResult.Failed(PressFailure.NOT_IN_ENVELOPE)
			if (isControlDisabled(control)) {
				return PressResult.Failed(PressFailure.LOCKED)
			}
		}

		val views = if (options.view != null) {
			listOf(
				if (control is Control.AcceptAll) {
					ViewCheck(capture = options.view, drafts = acceptAllActs(p, control))
				} else {
					ViewCheck(capture = options.view)
				},
			)
		} else {
			emptyList()
		}

		val base = BuildContext(
			actor = actor,
			scope = scope,
			env = env,
			source = options.source,
			actionAt = options.actionAt,
			expectedRevision = options.view?.expected,
			observed = capturedObserved,
			pressed = control,
			views = views,
			adapters = options.adapters,
			choice = ChoiceCommitMeta(actionAt = options.actionAt ?: clock.wallMs(), controlKind = control.kind),
		)

		return when (control) {
			is Control.AcceptAll -> submit(acceptAllActs(p, control).map { SubmittedDraft(it) }, base)
			is Control.RejectAll -> {
				val drafts = synchronized(stateLock) { rejectAllActs(p, mirrorState, env, control) }
				submit(drafts.map { SubmittedDraft(it) }, base)
			}
			is Control.ObjectionSwitch -> {
				val v = options.value ?: !control.value
				submit(objectionActs(control, v).map { SubmittedDraft(it) }, base)
			}
			is Control.ConsentStep -> {
				val wrong = wrongActor(control.actor, actor)
				if (wrong != null) return PressResult.Failed(wrong)
				submit(consentStepActs(p, control, options.value ?: true).map { SubmittedDraft(it) }, base)
			}
			is Control.PurposeSwitch,
			is Control.OperationSwitch,
			is Control.SeparateSwitch,
			-> {
				val curVal = when (control) {
					is Control.PurposeSwitch -> control.value == SwitchValue.On || (control.value == SwitchValue.Unanswered && control.preselected == true)
					is Control.OperationSwitch -> control.value == SwitchValue.On || (control.value == SwitchValue.Unanswered && control.preselected == true)
					is Control.SeparateSwitch -> control.value == SwitchValue.On
					else -> false
				}
				val nextVal = options.value ?: !curVal
				if (control is Control.SeparateSwitch && nextVal) {
					val wrong = wrongActor(control.actor, actor)
					if (wrong != null) return PressResult.Failed(wrong)
				}
				val drafts = synchronized(stateLock) {
					saveActs(p, mirrorState, env, mapOf(control.id to nextVal), controlId = control.id, includeUntouched = false)
				}
				submit(drafts.map { SubmittedDraft(it) }, base)
			}
			is Control.RightLink -> pressRight(p, env, control, options, base)
			is Control.Close -> {
				val drafts = synchronized(stateLock) { dismissActs(p, mirrorState, env, "close") }
				dismissing(env, "close", submit(drafts.map { SubmittedDraft(it) }, base), pressEpoch)
			}
			is Control.Acknowledge -> submit(
				listOf(SubmittedDraft(ActDraft(action = Action.ACKNOWLEDGE, target = "notice:${scope.wire}", control = control.id))),
				base.copy(notice = control.notice.id to control.notice.version),
			)
			else -> {
				synchronized(stateLock) {
					if (ageHeldLocked()) return PressResult.Failed(PressFailure.POLICY_PENDING)
					noteDeliveredLocked(env, control)
					recomputeLocked(persist = true)
				}
				PressResult.Ok(acts = emptyList())
			}
		}
	}

	/**
	 * Chooses the scope for a right opt-out/limit/lift press:
	 * - explicit `known-person` facade stays `known-person`;
	 * - anonymous sessions and `device`-only rights stay `device`;
	 * - signed-in sessions exercise `both`/`known-person` rights at `known-person` scope
	 *   so opt-outs follow the person;
	 * - signed-in lifts target `known-person` when exercised or pending there, and fall
	 *   back to `device` when only the device right/signal/pending lift is active.
	 */
	private fun rightActionScopeLocked(
		policy: ResolvedPolicy,
		baseScope: Scope,
		right: String,
		lift: Boolean,
	): Scope {
		if (baseScope == Scope.KNOWN_PERSON) return Scope.KNOWN_PERSON
		if (identityToken == null) return Scope.DEVICE
		val def = policy.rights.firstOrNull { it.id == right }
		if (def == null || def.scope == RightScope.DEVICE) return Scope.DEVICE
		if (lift) {
			val hasKnownPerson =
				mirrorState.rights.any { it.right == right && it.scope == Scope.KNOWN_PERSON } ||
					mirrorState.pendingOptBackIns.any { it.right == right && it.scope == Scope.KNOWN_PERSON }
			if (hasKnownPerson) return Scope.KNOWN_PERSON
			val hasDevice =
				mirrorState.rights.any { it.right == right && it.scope == Scope.DEVICE } ||
					mirrorState.signals.any { it.right == right && it.scope == Scope.DEVICE && it.optedBackInAt == null } ||
					mirrorState.pendingOptBackIns.any { it.right == right && it.scope == Scope.DEVICE }
			if (hasDevice) return Scope.DEVICE
		}
		return Scope.KNOWN_PERSON
	}

	private fun pressRight(
		policy: ResolvedPolicy,
		env: Envelope,
		control: Control.RightLink,
		options: PressOptions,
		base: BuildContext,
	): PressResult {
		val right = if (options.right != null && options.right in control.rights) {
			options.right
		} else {
			control.rights.firstOrNull()
		} ?: return PressResult.Failed(PressFailure.NOT_IN_ENVELOPE)

		val targetScope = synchronized(stateLock) {
			rightActionScopeLocked(policy, base.scope, right, options.lift)
		}
		val scopedBase = if (targetScope == base.scope) {
			base
		} else {
			val (promotedAuthority, currentAccount) = synchronized(stateLock) {
				authorityForLocked(base.actor, targetScope) to account
			}
			base.copy(
				scope = targetScope,
				views = base.views.map { entry ->
					if (
						entry.capture.authority == null &&
						entry.capture.account != null &&
						entry.capture.account == currentAccount
					) {
						entry.copy(capture = entry.capture.copy(authority = promotedAuthority))
					} else {
						entry
					}
				},
			)
		}

		if (!options.lift) {
			val held = synchronized(stateLock) {
				lifts.remove(liftKey(right, targetScope))
				heldAdapterRecordsLocked(targetScope, NARROWABLE_ADAPTER_KINDS)
			}
			return submit(
				exerciseRightActs(policy, control, right).map { SubmittedDraft(it) },
				scopedBase.copy(
					adapters = scopedBase.adapters ?: held,
					adaptersHeld = scopedBase.adapters == null,
					heldAdapterKinds = NARROWABLE_ADAPTER_KINDS,
				),
			)
		}

		val waiting = synchronized(stateLock) { stepOneOfLocked(right, targetScope) }
		if (waiting != null && clock.nowMs() - waiting.at <= TWO_STEP_WINDOW_MS) {
			return PressResult.Ok(
				acts = emptyList(),
				confirmationRequired = confirmationOf(control, waiting),
			)
		}

		val definition = policy.rights.firstOrNull { it.id == right }
		val heldForLift = synchronized(stateLock) { heldAdapterRecordsLocked(targetScope) }
		if (definition?.twoStepOptBackIn != true) {
			return submit(
				liftRightActs(control, right).map { SubmittedDraft(it) },
				scopedBase.copy(adapters = scopedBase.adapters ?: heldForLift, adaptersHeld = scopedBase.adapters == null),
			)
		}

		val requestId = config.uuid()
		val now = clock.nowMs()
		val fallbackObserved = synchronized(stateLock) {
			scopedBase.observed ?: envelopeObserved[env] ?: currentObservedLocked()
		}
		val result = submit(
			liftRightActs(control, right, step = 1).map { SubmittedDraft(it) },
			scopedBase.copy(
				requestId = requestId,
				adapters = scopedBase.adapters ?: heldForLift,
				adaptersHeld = scopedBase.adapters == null,
			),
		)
		if (result !is PressResult.Ok) return result

		val memory = synchronized(stateLock) {
			val queuedStepOne = outbox.all().firstOrNull {
				it.command.requestId == requestId && it.command.action == Action.OPT_BACK_IN && it.command.step == 1
			}
			val mem = LiftMemory(
				requestId = requestId,
				at = now,
				scope = targetScope,
				actor = scopedBase.actor.type,
				authority = authorityForLocked(scopedBase.actor, targetScope),
				observed = queuedStepOne?.observed ?: fallbackObserved,
			)
			lifts[liftKey(right, targetScope)] = mem
			recomputeLocked(persist = true)
			mem
		}
		return result.copy(confirmationRequired = confirmationOf(control, memory))
	}

	private fun confirmFor(
		actor: ActorInfo,
		scope: Scope,
		requestId: String,
		options: ConfirmOptions,
	): PressResult {
		val env: Envelope
		val pending: PendingOptBackInRequest
		val memory: LiftMemory
		val control: Control
		val viewed: PressedView
		synchronized(stateLock) {
			if (viewValue == null) return PressResult.Failed(PressFailure.POLICY_PENDING)
			env = envelopeForLocked(scope) ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			pending = pendingOptBackInsLocked(scope).firstOrNull { it.requestId == requestId }
				?: return PressResult.Failed(PressFailure.STEP_EXPIRED)
			memory = stepOneOfLocked(pending.right, scope)
				?: return PressResult.Failed(PressFailure.STEP_EXPIRED)
			if (memory.actor != actor.type || memory.authority != authorityForLocked(actor, scope)) {
				return PressResult.Failed(PressFailure.STALE_VIEW)
			}
			control = pending.control?.let { findControl(env, it) }
				?: return PressResult.Failed(PressFailure.NOT_IN_ENVELOPE)
			viewed = viewAtPressLocked()
		}

		val expectedRevision = resolveStepTwoRevision(memory)

		val held = synchronized(stateLock) {
			if (!stillViewedLocked(viewed)) return PressResult.Failed(PressFailure.STALE_VIEW)
			if (stepOneOfLocked(pending.right, scope)?.requestId != requestId) {
				return PressResult.Failed(PressFailure.STEP_EXPIRED)
			}
			heldAdapterRecordsLocked(scope)
		}

		val result = submit(
			liftRightActs(control, pending.right, step = 2).map { SubmittedDraft(it) },
			BuildContext(
				actor = actor,
				scope = scope,
				env = env,
				source = options.source,
				actionAt = options.actionAt,
				requestId = requestId,
				expectedRevision = expectedRevision,
				observed = memory.observed,
				pressed = control,
				expiresAt = memory.at + TWO_STEP_WINDOW_MS,
				stepOnePending = { synchronized(stateLock) { stepOneOfLocked(pending.right, scope)?.requestId == requestId } },
				adapters = options.adapters ?: held,
				adaptersHeld = options.adapters == null,
			),
		)
		if (result is PressResult.Ok) {
			synchronized(stateLock) {
				lifts.remove(liftKey(pending.right, scope))
				recomputeLocked(persist = true)
			}
		}
		return result
	}

	private fun saveFor(
		actor: ActorInfo,
		scope: Scope,
		options: SaveOptions,
	): PressResult {
		val p: ResolvedPolicy
		val current: Envelope
		val submitted: Map<String, Boolean>
		synchronized(stateLock) {
			p = viewValue?.policy ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			current = envelopeForLocked(scope) ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			val rev = serverState?.revision ?: ROOT_REVISION
			if (options.viewRevision != null && options.viewRevision != rev) {
				return PressResult.Failed(PressFailure.STALE_VIEW)
			}
			submitted = (options.draft ?: draft).toMap()
			for ((id, value) in submitted) {
				if (!value) continue
				val seenEnv = (options.views?.get(id) ?: options.view)?.envelope ?: current
				val ctrl = findControl(seenEnv, id)
				if (ctrl is Control.SeparateSwitch) {
					val wrong = wrongActor(ctrl.actor, actor)
					if (wrong != null) return PressResult.Failed(wrong)
				}
			}
		}

		// Group switches by captured view
		val groups = LinkedHashMap<SessionCapture?, MutableMap<String, Boolean>>()
		for ((id, value) in submitted) {
			val seen = options.views?.get(id) ?: options.view
			groups.getOrPut(seen) { LinkedHashMap() }[id] = value
		}

		val plannedDrafts: List<SubmittedDraft>
		val plannedExplicitNotExpanding: List<SubmittedDraft>
		val env: Envelope
		val expectedRevision: String?
		val observed: Observed?
		val views: List<ViewCheck>

		synchronized(stateLock) {
			if (groups.size > 1 || (groups.size == 1 && !groups.containsKey(options.view))) {
				val restrictive = ArrayList<SubmittedDraft>()
				val explicitNotExpanding = ArrayList<SubmittedDraft>()
				val expanding = ArrayList<SubmittedDraft>()
				val offDecisions = ArrayList<V3Decision>()
				val entries = ArrayList<Pair<SessionCapture?, Map<String, Boolean>>>()
				for ((k, v) in groups) entries.add(k to v)
				if (!groups.containsKey(options.view)) {
					entries.add(options.view to emptyMap())
				}
				for ((seen, groupDraft) in entries) {
					val dv = seen?.let { s ->
						DraftView(
							env = s.envelope,
							expectedRevision = s.expected,
							observed = envelopeObserved[s.envelope] ?: s.observed,
						)
					}
					val groupEnv = seen?.envelope ?: current
					val includeUntouched = seen == options.view && (seen == null || stillViewedLocked(seen))
					if (groupDraft.isNotEmpty()) {
						for (d in saveActs(p, mirrorState, groupEnv, groupDraft, "save", includeUntouched = false)) {
							if (!isExpandingAction(d.action)) {
								explicitNotExpanding.add(SubmittedDraft(d, dv))
							}
						}
					}
					for (d in saveActs(p, mirrorState, groupEnv, groupDraft, "save", includeUntouched, submitted.keys, at = clock.now())) {
						val tagged = SubmittedDraft(d, dv)
						if (isExpandingAction(d.action)) {
							expanding.add(tagged)
						} else {
							offDecisions.addAll(d.decisions.orEmpty())
							restrictive.add(tagged)
						}
					}
				}
				val filtered = expanding.mapNotNull { sd ->
					val decs = sd.draft.decisions ?: return@mapNotNull sd
					val kept = dropCoveredByRefusals(p, decs, offDecisions)
					if (kept.isEmpty()) null else sd.copy(draft = sd.draft.copy(decisions = kept))
				}
				val viewChecks = ArrayList<ViewCheck>()
				for ((seen, _) in entries) {
					if (seen == null) continue
					val groupExp = filtered.filter { it.view?.env == seen.envelope }.map { it.draft }
					if (groupExp.isNotEmpty()) viewChecks.add(ViewCheck(seen, groupExp))
				}
				plannedDrafts = restrictive + filtered
				plannedExplicitNotExpanding = explicitNotExpanding
				env = current
				expectedRevision = null
				observed = null
				views = viewChecks
			} else {
				val only = groups.keys.firstOrNull()
				val seen = only ?: if (submitted.isEmpty()) options.view else null
				if (submitted.isEmpty() && seen != null && !stillViewedLocked(seen)) {
					return PressResult.Failed(PressFailure.STALE_VIEW)
				}
				env = seen?.envelope ?: current
				val includeUntouched = seen == null || stillViewedLocked(seen)
				plannedExplicitNotExpanding =
					if (submitted.isEmpty()) {
						emptyList()
					} else {
						saveActs(p, mirrorState, env, submitted, "save", includeUntouched = false)
							.filter { !isExpandingAction(it.action) }
							.map { SubmittedDraft(it) }
					}
				var drafts = saveActs(p, mirrorState, env, submitted, "save", includeUntouched, at = clock.now())
				// An adapter-only change (TCF choices under unchanged categories) still sends an act,
				// so the command carries the new adapter record.
				if (drafts.isEmpty() && !options.adapters.isNullOrEmpty() && submitted.isNotEmpty()) {
					drafts = repeatSaveActs(p, mirrorState, env, submitted)
				}
				val exp = drafts.filter { isExpandingAction(it.action) }
				plannedDrafts = drafts.map { SubmittedDraft(it) }
				expectedRevision = seen?.expected
				observed = seen?.let { envelopeObserved[it.envelope] ?: it.observed }
				views = if (seen != null && exp.isNotEmpty()) listOf(ViewCheck(seen, exp)) else emptyList()
			}
		}

		val result = submit(
			plannedDrafts,
			BuildContext(
				actor = actor,
				scope = scope,
				env = env,
				source = options.source,
				actionAt = options.actionAt,
				expectedRevision = expectedRevision,
				observed = observed,
				surface = ControlLayer.SETTINGS,
				views = views,
				adapters = options.adapters,
				explicitNotExpanding = plannedExplicitNotExpanding,
				choice = ChoiceCommitMeta(
					actionAt = options.actionAt ?: clock.wallMs(),
					controlKind = options.controlKind ?: "save",
					choiceCategories = options.choiceCategories,
					explicitVendors = if (options.choiceCategories == null) {
						explicitVendorDecisions(submitted, current, options)
					} else {
						null
					},
				),
			),
		)

		if (result is PressResult.Ok && options.draft == null) {
			synchronized(stateLock) {
				for ((id, value) in submitted) {
					if (draft[id] == value) draft.remove(id)
				}
			}
		}
		return result
	}

	private fun dismissFor(
		actor: ActorInfo,
		scope: Scope,
		how: String,
		options: DismissOptions,
	): PressResult {
		val p: ResolvedPolicy
		val env: Envelope
		val capturedObserved: Observed?
		val drafts: List<ActDraft>
		val sentEpoch: SubjectEpoch
		synchronized(stateLock) {
			p = viewValue?.policy ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			val current = envelopeForLocked(scope) ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			sentEpoch = epochLocked()
			capturedObserved = options.view?.let { envelopeObserved[it.envelope] ?: it.observed }
			env = options.view?.envelope ?: current
			drafts = dismissActs(p, mirrorState, env, how)
		}
		val result = submit(
			drafts.map { SubmittedDraft(it) },
			BuildContext(
				actor = actor,
				scope = scope,
				env = env,
				source = options.source,
				actionAt = options.actionAt,
				expectedRevision = options.view?.expected,
				observed = capturedObserved,
				surface = if (options.source == ActSource.DIALOG) ControlLayer.SETTINGS else ControlLayer.FIRST,
				choice = ChoiceCommitMeta(actionAt = options.actionAt ?: clock.wallMs(), controlKind = how),
			),
		)
		return dismissing(env, how, result, sentEpoch)
	}

	private fun acknowledgeFor(
		actor: ActorInfo,
		scope: Scope,
		options: AcknowledgeOptions,
	): PressResult {
		val env: Envelope
		val control: Control.Acknowledge
		val notice: Pair<String, String>
		val capturedObserved: Observed?
		synchronized(stateLock) {
			val current = envelopeForLocked(scope) ?: return PressResult.Failed(PressFailure.POLICY_PENDING)
			val rev = serverState?.revision ?: ROOT_REVISION
			if (options.viewRevision != null && options.viewRevision != rev) {
				return PressResult.Failed(PressFailure.STALE_VIEW)
			}
			capturedObserved = options.view?.let { envelopeObserved[it.envelope] ?: it.observed }
			env = options.view?.envelope ?: current
			control = env.controls.filterIsInstance<Control.Acknowledge>().firstOrNull()
				?: return PressResult.Failed(PressFailure.NOT_IN_ENVELOPE)
			notice = noticeForLocked(env, scope, options.notice)
				?: return PressResult.Failed(PressFailure.NOT_IN_ENVELOPE)
			if (notice.second != control.notice.version) {
				return PressResult.Failed(PressFailure.NOT_IN_ENVELOPE)
			}
			val validNotice = viewValue?.policy?.notices?.any {
				it.scope == scope && it.id == notice.first && it.version == notice.second
			} == true
			if (!validNotice) {
				return PressResult.Failed(PressFailure.STALE_VIEW)
			}
		}
		return submit(
			listOf(SubmittedDraft(ActDraft(action = Action.ACKNOWLEDGE, target = "notice:${scope.wire}", control = control.id))),
			BuildContext(
				actor = actor,
				scope = scope,
				env = env,
				source = options.source,
				actionAt = options.actionAt,
				expectedRevision = options.view?.expected,
				observed = capturedObserved,
				notice = notice,
				pressed = control,
			),
		)
	}

	/**
	 * Remembers the prompt's dismissal once its acts are queued. [sentEpoch] is the
	 * subject it was made for: a [clear] while its acts were sent forgets it.
	 */
	private fun dismissing(env: Envelope, how: String, result: PressResult, sentEpoch: SubjectEpoch): PressResult {
		if (result is PressResult.Ok) {
			val view = synchronized(stateLock) {
				val policyHash = viewValue?.policy?.hash
				if (disposed || policyHash == null || !currentLocked(sentEpoch)) {
					null
				} else {
					dismissedValue = SessionDismissal(policy = policyHash, firstLayer = env.firstLayer, how = how)
					currentSessionViewLocked()
				}
			}
			notifyListeners(view)
		}
		return result
	}

	// -----------------------------------------------------------------------
	// Submit & enqueue

	private fun submit(drafts: List<SubmittedDraft>, ctx: BuildContext): PressResult {
		var retainedView: SessionView? = null
		val result = submitActs(drafts, ctx.copy(onRetainedRestriction = { retainedView = it }))
		notifyListeners(retainedView)
		// Paths that tell listeners nothing report the choice here.
		if (result is PressResult.Ok) reportChoice(ctx)
		return result
	}

	/** Report [ctx]'s committed choice once, before listeners hear the change. Never under [stateLock]. */
	private fun reportChoice(ctx: BuildContext) {
		val choice = ctx.choice ?: return
		if (choice.reported || disposed) return
		choice.reported = true
		notifyChoiceCommitted(choice, ctx.source)
	}

	/** TypeScript's `notifyChoiceCommitted`: report a choice only when every act it queued took effect. */
	private fun notifyChoiceCommitted(meta: ChoiceCommitMeta, source: ActSource) {
		val hook = config.onActsCommitted ?: return
		val committed = synchronized(stateLock) { meta.committed.toList() }
		if (committed.isEmpty() || committed.any { !it.second }) return
		val commands = committed.map { it.first }
		val confirmed = meta.choiceCategories?.filter { it != Purpose.NECESSARY }?.toSet()
			?: confirmedPurposesFromActs(commands, meta.controlKind, meta.explicitVendors)
		if (confirmed.isEmpty()) return
		val payload = CommittedChoiceActs(
			acts = commands,
			controlKind = meta.controlKind,
			confirmed = confirmed.sortedBy { it.wire },
			source = if (source == ActSource.SIGNAL) ActSource.CUSTOM_UI else source,
			actionAt = meta.actionAt,
		)
		try {
			hook(payload)
		} catch (error: Exception) {
			diagnostic("listener-failed", error)
		}
	}

	/** TypeScript's `explicitVendorDecisions`: the vendor switches a save names, so their purposes are not reported. */
	private fun explicitVendorDecisions(
		submitted: Map<String, Boolean>,
		current: Envelope,
		options: SaveOptions,
	): ExplicitVendorDecisions {
		val operations = HashSet<String>()
		val separate = HashSet<String>()
		for (id in submitted.keys) {
			val seenEnv = (options.views?.get(id) ?: options.view)?.envelope ?: current
			when (val control = findControl(seenEnv, id)) {
				is Control.OperationSwitch ->
					if (!control.disabled && control.value != SwitchValue.Unanswered) operations += control.operation
				is Control.SeparateSwitch ->
					if (!control.disabled && control.value != SwitchValue.Unanswered) {
						separate += "${control.operation}|${control.activity.wire}"
					}
				else -> Unit
			}
		}
		return ExplicitVendorDecisions(operations, separate)
	}

	private fun submitActs(drafts: List<SubmittedDraft>, ctx: BuildContext): PressResult {
		val observed: Observed
		val expanding: Boolean
		val notExpanding: List<SubmittedDraft>
		val remaining: List<SubmittedDraft>
		val viewed: PressedView
		val pressedIn: SessionCapture?
		val waits: Boolean
		synchronized(stateLock) {
			if (viewValue == null) return PressResult.Failed(PressFailure.POLICY_PENDING)
			observed = ctx.observed ?: ctx.env?.let { envelopeObserved[it] } ?: currentObservedLocked()
			expanding = drafts.any { isExpandingAction(it.draft.action) }
			notExpanding = drafts.filter { !isExpandingAction(it.draft.action) }
			remaining = drafts.filter { isExpandingAction(it.draft.action) }
			if (ageHeldLocked()) {
				return refuseForAgeLocked(drafts, ctx.copy(observed = observed))
			}
			if (ctx.scope == Scope.KNOWN_PERSON && identityToken == null) {
				val deviceCtx = ctx.copy(scope = Scope.DEVICE, observed = observed)
				if (notExpanding.size == drafts.size) {
					return PressResult.Ok(enqueueLocked(notExpanding, deviceCtx) ?: return PressResult.Failed(PressFailure.QUEUE_WRITE_FAILED))
				}
				enqueueLocked(ctx.explicitNotExpanding ?: notExpanding, deviceCtx)
				return PressResult.Failed(
					if (ctx.actor.type == ActorType.GUARDIAN) PressFailure.NEEDS_GUARDIAN else PressFailure.NEEDS_PERSON,
				)
			}
			viewed = viewAtPressLocked()
			pressedIn = captureLocked(ctx.actor, ctx.scope, ctx.env)
			waits = expanding && transport != null && openActsLocked().isNotEmpty()
		}

		fun checkStale(): Boolean = synchronized(stateLock) {
			queueSignalsLocked()
			val checks = ArrayList<ViewCheck>(ctx.views.size + 1)
			checks.addAll(ctx.views)
			if (pressedIn != null) checks.add(ViewCheck(pressedIn))
			val expDrafts = remaining.map { it.draft }
			checks.any { check -> overtakenLocked(check.drafts ?: expDrafts, check.capture, ctx) }
		}

		fun checkExpired(): Boolean {
			if (ctx.expiresAt != null && clock.nowMs() > ctx.expiresAt) return true
			return ctx.stepOnePending?.invoke() == false
		}

		val preRefusal = if (expanding) {
			when {
				checkStale() -> PressFailure.STALE_VIEW
				checkExpired() -> PressFailure.STEP_EXPIRED
				else -> null
			}
		} else {
			null
		}

		if (!waits || preRefusal != null) {
			if (preRefusal != null) {
				val refused = ctx.explicitNotExpanding ?: notExpanding
				val shouldFlush = synchronized(stateLock) {
					if (draftsFitBatchLocked(refused, ctx, observed)) {
						!enqueueLocked(refused, ctx.copy(observed = observed)).isNullOrEmpty()
					} else {
						false
					}
				}
				if (shouldFlush) autoFlush()
				return PressResult.Failed(preRefusal)
			}
			val fits = synchronized(stateLock) { draftsFitBatchLocked(drafts, ctx, observed) }
			if (!fits) {
				runFlushQuietly()
				return PressResult.Failed(PressFailure.STALE_VIEW)
			}
			val viewAfter = synchronized(stateLock) {
				val acts = enqueueLocked(drafts, ctx.copy(observed = observed))
					?: return PressResult.Failed(PressFailure.QUEUE_WRITE_FAILED)
				acts to currentSessionViewLocked()
			}
			reportChoice(ctx)
			notifyListeners(viewAfter.second)
			autoFlush()
			return PressResult.Ok(viewAfter.first)
		}

		// Wait path: enqueue explicit restrictive part immediately (deferring implicit refusals when
		// no explicit non-expanding edits exist), flush open acts, then re-verify and enqueue remaining acts.
		val deferImplicit = ctx.explicitNotExpanding != null && ctx.explicitNotExpanding.isEmpty()
		val earlyDrafts = if (deferImplicit) emptyList() else notExpanding
		val deferredDrafts = if (deferImplicit) drafts else remaining
		val earlyFits = synchronized(stateLock) { draftsFitBatchLocked(earlyDrafts, ctx, observed) }
		if (!earlyFits) {
			runFlushQuietly()
			return PressResult.Failed(PressFailure.STALE_VIEW)
		}
		val earlyPair = synchronized(stateLock) {
			val acts = enqueueLocked(earlyDrafts, ctx.copy(observed = observed))
				?: return PressResult.Failed(PressFailure.QUEUE_WRITE_FAILED)
			acts to currentSessionViewLocked()
		}
		val early = earlyPair.first
		if (early.isNotEmpty()) notifyListeners(earlyPair.second)
		val expected = ctx.expectedRevision ?: early.lastOrNull()?.let { "pending:${it.requestId}" } ?: pressedIn?.expected
		runFlushQuietly()

		val afterWaitFailure: PressResult? = synchronized(stateLock) {
			if (ageHeldLocked()) return@synchronized refuseForAgeLocked(remaining, ctx.copy(observed = observed))
			if (!stillViewedLocked(viewed)) return@synchronized PressResult.Failed(PressFailure.STALE_VIEW)
			null
		}
		if (afterWaitFailure != null) return afterWaitFailure
		if (checkStale()) return PressResult.Failed(PressFailure.STALE_VIEW)
		if (checkExpired()) return PressResult.Failed(PressFailure.STEP_EXPIRED)

		// A save during the wait can have committed a newer record than the one held at the press.
		val nextCtx = synchronized(stateLock) {
			ctx.copy(
				expectedRevision = expected,
				observed = observed,
				adapters = if (ctx.adaptersHeld) heldAdapterRecordsLocked(ctx.scope, ctx.heldAdapterKinds) else ctx.adapters,
			)
		}
		val remFits = synchronized(stateLock) { draftsFitBatchLocked(deferredDrafts, nextCtx, observed) }
		if (!remFits) return PressResult.Failed(PressFailure.STALE_VIEW)

		val latePair = synchronized(stateLock) {
			val acts = enqueueLocked(deferredDrafts, nextCtx)
				?: return PressResult.Failed(PressFailure.QUEUE_WRITE_FAILED)
			acts to currentSessionViewLocked()
		}
		reportChoice(ctx)
		notifyListeners(latePair.second)
		autoFlush()
		return PressResult.Ok(early + latePair.first)
	}

	private fun refuseForAgeLocked(drafts: List<SubmittedDraft>, ctx: BuildContext): PressResult {
		val restrictive = drafts.filter { isRestrictiveAction(it.draft.action) }
		val scoped = ctx.copy(
			scope = if (ctx.scope == Scope.KNOWN_PERSON && identityToken == null) Scope.DEVICE else ctx.scope,
		)
		if (restrictive.size == drafts.size) {
			return PressResult.Ok(enqueueLocked(restrictive, scoped) ?: return PressResult.Failed(PressFailure.QUEUE_WRITE_FAILED))
		}
		val explicit = (ctx.explicitNotExpanding ?: restrictive).filter { isRestrictiveAction(it.draft.action) }
		enqueueLocked(explicit, scoped)
		return PressResult.Failed(PressFailure.POLICY_PENDING)
	}

	private fun enqueueLocked(drafts: List<SubmittedDraft>, ctx: BuildContext): List<PressedAct>? {
		if (drafts.isEmpty()) return emptyList()
		queueSignalsLocked()
		val gpc = readGpcSafe()
		// Held records are read under the lock that queues the act: a save committed since
		// the press can hold a newer record than the one read then.
		val heldCtx = if (ctx.adaptersHeld) {
			ctx.copy(adapters = heldAdapterRecordsLocked(ctx.scope, ctx.heldAdapterKinds))
		} else {
			ctx
		}
		val built = ArrayList<QueuedAct>(drafts.size)
		val saved = outbox.commitChoice { tx ->
			for ((index, item) in drafts.withIndex()) {
				val itemCtx = if (index == drafts.lastIndex) heldCtx.copy(gpc = gpc) else heldCtx.copy(gpc = gpc, adapters = null)
				val act = buildActLocked(item, itemCtx, preview = false)
				val envBody = item.view?.env ?: ctx.env
				tx.append(act, if (act.envelopeHash != null) envBody else null)
				built.add(act)
			}
		}
		if (!saved) {
			if (built.any(::isRestrictive)) {
				val view = recomputeLocked(persist = false)
				ctx.onRetainedRestriction?.invoke(view)
			}
			return null
		}
		if (ctx.env != null && !ageHeldLocked()) {
			noteDeliveredLocked(ctx.env, ctx.pressed, ctx.surface ?: ctx.pressed?.layer ?: ControlLayer.FIRST)
		}
		recomputeLocked(persist = true)
		val hosted = transport != null
		ctx.choice?.committed?.let { sink ->
			for (act in built) sink += act.command to (localEffective[act.command.idempotencyKey] == true)
		}
		return built.map { act ->
			PressedAct(
				requestId = act.command.requestId,
				action = act.command.action,
				effective = if (hosted) null else (localEffective[act.command.idempotencyKey] == true),
			)
		}
	}

	private fun buildActLocked(
		submitted: SubmittedDraft,
		ctx: BuildContext,
		preview: Boolean,
	): QueuedAct {
		val draft = submitted.draft
		val actCtx = if (submitted.view == null) {
			ctx
		} else {
			ctx.copy(
				env = submitted.view.env,
				expectedRevision = submitted.view.expectedRevision,
				observed = submitted.view.observed,
			)
		}
		val requestId = actCtx.requestId ?: if (preview) PREVIEW_UUID else config.uuid()
		val occurredAt = if (actCtx.actionAt == null) clock.now() else formatIsoMillis(actCtx.actionAt)
		val actObserved = actCtx.observed ?: actCtx.env?.let { envelopeObserved[it] } ?: currentObservedLocked()
		val expectedRaw = actCtx.expectedRevision ?: expectedRevisionForLocked(draft.action)
		val expected = resolveExpectedLocked(expectedRaw, actObserved.revisions[actCtx.scope])

		val env = actCtx.env
		val isInteractive = actCtx.source != ActSource.SIGNAL && env != null
		val viewRevision = if (isInteractive) {
			(findControl(env!!, draft.control) ?: env.controls.firstOrNull())?.viewRevision
				?: serverState?.revision
				?: ROOT_REVISION
		} else {
			null
		}
		val wording = if (isInteractive) wordingForLocked(draft.control, env!!) else null

		val command = V3WireCommand(
			kind = commandKind(draft.action, draft.target, draft.control),
			action = draft.action,
			target = draft.target,
			scope = actCtx.scope,
			idempotencyKey = if (preview) PREVIEW_UUID else config.uuid(),
			requestId = requestId,
			expectedRevision = expected,
			occurredAt = occurredAt,
			actor = actCtx.actor,
			source = actCtx.source,
			control = if (isInteractive) draft.control else null,
			envelope = if (isInteractive) env!!.hash else null,
			viewRevision = viewRevision,
			decisions = draft.decisions,
			wording = wording,
			notice = if (draft.action == Action.ACKNOWLEDGE) actCtx.notice?.second else null,
			right = draft.right,
			step = draft.step,
			signal = if (draft.bindings != null) SignalKind.GPC else null,
			bindings = draft.bindings,
			adapters = actCtx.adapters?.takeIf { it.isNotEmpty() },
		)

		val view = requireNotNull(viewValue) { "Cannot build an act without a policy view" }
		val shown = QueuedActView(
			artifact = view.hashes.artifact,
			policy = view.hashes.policy,
			territory = view.resolution.place.territory,
			age = shownAgeParam(view),
			language = view.wording.language,
		)

		return QueuedAct(
			v = 2,
			command = command,
			digest = if (preview) "command:preview" else digest("command", command.toJsonElement()),
			observed = actObserved,
			shown = shown,
			observedSignals = if (actCtx.gpc) listOf(SignalKind.GPC) else emptyList(),
			envelopeHash = command.envelope,
			noticeId = if (draft.action == Action.ACKNOWLEDGE) actCtx.notice?.first else null,
			localOnly = transport == null,
			subjectId = subjectIdValue,
			property = config.property,
			account = account,
			experiment = experimentAssignmentValue?.let { V3CommandBatchExperiment(id = it.id, arm = it.arm) },
			createdAt = clock.nowMs(),
			attempts = 0,
			nextAt = 0L,
			status = QueuedActStatus.QUEUED,
		)
	}

	private fun draftsFitBatchLocked(
		drafts: List<SubmittedDraft>,
		ctx: BuildContext,
		observed: Observed,
	): Boolean {
		if (transport == null || drafts.isEmpty()) return true
		val gpc = readGpcSafe()
		for (draft in drafts) {
			val act = buildActLocked(draft, ctx.copy(gpc = gpc, observed = observed), preview = true)
			if (act.observed.pending.size > V3_SHOWN_MAX_PENDING) return false
			val (req, _) = batchRequestLocked(listOf(act), act)
			val env = draft.view?.env ?: ctx.env
			val withBody = if (req.envelopeBody == null && env != null && (needsBodyLocked(env.hash) || act.observed.pending.isNotEmpty())) {
				req.copy(envelopeBody = encodeEnvelope(env))
			} else {
				req
			}
			if (jsonBytes(withBody.toJsonElement()) > V3_BATCH_MAX_BYTES) return false
		}
		return true
	}

	// -----------------------------------------------------------------------
	// Sending & response handling

	private fun autoFlush() {
		if (transport == null || !config.autoFlush) return
		val exec = config.executor
		if (exec != null) {
			exec.execute { runFlushQuietly() }
		} else {
			runFlushQuietly()
		}
	}

	private fun runFlushQuietly() {
		try {
			runFlush()
		} catch (error: Exception) {
			diagnostic("flush-failed", error)
		}
	}

	/** The retry budgets one flush spends across its batches. */
	private class FlushLoop {
		val bodyRetries = LinkedHashMap<String, Int>()
		val refreshedArtifacts = LinkedHashSet<String>()
		var staleRetries = 0
		var subjectRotations = 0
		var tokenRefreshes = 0
		var first = true
		var refetch: StateRefetch? = null
	}

	/**
	 * Sends every due batch, one at a time. Each batch holds the [sender] claim for its
	 * request and the settlement of its answer only: listeners hear the change, and any
	 * `/init` refresh or `/state` read the answer asks for runs, after it is given back.
	 */
	private fun runFlush() {
		val t = transport ?: return
		val loop = FlushLoop()
		while (true) {
			if (!sender.acquire(SENDER_WAIT_MS)) {
				diagnostic("send-wait-timeout", null)
				break
			}
			val followUp = try {
				sendBatch(t, loop)
			} finally {
				releaseSender()
			}
			if (!followUp()) break
		}
		synchronized(stateLock) { armRetryLocked() }
	}

	/**
	 * Sends again once the soonest act this session sends falls due off its backoff
	 * (`retryLater` in session.ts arms the same timer). Armed when a send pass ends, so a
	 * failed send, a replay that found the act still waiting (foreground, a network
	 * gained) and a relaunch all leave one behind. One timer at a time; [dispose] stops it.
	 */
	private fun armRetryLocked() {
		val scheduler = config.scheduler ?: return
		if (transport == null || !config.autoFlush || disposed) return
		val now = clock.nowMs()
		val at = outbox.all()
			.filter { it.status == QueuedActStatus.QUEUED && it.nextAt > now && belongsLocked(it) }
			.minOfOrNull { it.nextAt } ?: return
		retryTimer?.let { (armed, _) -> if (armed in (now + 1)..at) return }
		retryTimer?.second?.invoke()
		val cancel = scheduler.schedule(at - now) {
			synchronized(stateLock) {
				if (retryTimer?.first != at) return@schedule
				retryTimer = null
				if (disposed) return@schedule
			}
			// The scheduler's thread is shared: the send runs on the session's executor when it has one.
			autoFlush()
		}
		retryTimer = at to cancel
	}

	/**
	 * Takes, sends and settles one batch under the claim. Returns the work left for
	 * after the claim is given back, which says whether to send the next batch.
	 */
	private fun sendBatch(t: PolicyTransport, loop: FlushLoop): () -> Boolean {
		val taken: Pair<List<QueuedAct>, Pair<V3CommandBatch, String?>>?
		val sentIdentity: String?
		val sentEpoch: SubjectEpoch
		synchronized(stateLock) {
			// Not stopped by dispose(): a press made before it is still delivered.
			if (policiesUnconfigured) return STOP
			if (loop.first) {
				retryClearLocked()
				outbox.reclaimSent()
				val present = outbox.all().map { it.command.idempotencyKey }.toHashSet()
				alone.retainAll(present)
				loop.first = false
			}
			taken = takeBatchLocked()
			sentIdentity = taken?.second?.first?.identityToken
			sentEpoch = epochLocked()
		}
		if (taken == null) return STOP
		val (batch, pair) = taken
		val (request, bodyHash) = pair

		val response: V3CommandsResponse = try {
			t.commands(request)
		} catch (error: Exception) {
			return handleSendError(
				batch = batch,
				bodyHash = bodyHash,
				sentIdentity = sentIdentity,
				sentEpoch = sentEpoch,
				error = error,
				loop = loop,
			)
		}

		var staleRefusedInBatch = 0
		val viewAfterSettle = synchronized(stateLock) {
			if (!currentLocked(sentEpoch)) {
				diagnostic("response-dropped", null)
				return STOP
			}
			val (staleRefused, staleNonRestrictive) = settleBatchLocked(batch, bodyHash, sentIdentity, response, loop.bodyRetries)
			staleRefusedInBatch = staleRefused
			if (staleNonRestrictive > 0) {
				staleRejectionsValue += staleNonRestrictive
			}
			recomputeLocked(persist = true)
		}
		notifyListeners(viewAfterSettle)
		return fun(): Boolean {
			dispatchPendingImpressions()
			refreshMovedRelease(response.currentArtifact, loop.refreshedArtifacts)
			if (staleRefusedInBatch > 0 && response.currentArtifact == null) {
				val shouldRefresh = synchronized(stateLock) {
					!disposed && currentLocked(sentEpoch) && loop.staleRetries < MAX_STALE_VIEW_RETRIES
				}
				if (shouldRefresh) {
					loop.staleRetries += 1
					transport?.invalidate()
					refresh()
				}
			}
			return true
		}
	}

	/** Gives the claim back and, once this thread holds it no more, tells listeners what changed under it. */
	private fun releaseSender() {
		if (!sender.release()) return
		val views = deferredViews.get()
		if (views.isEmpty()) return
		val pending = views.toList()
		views.clear()
		for (view in pending) notifyListeners(view)
	}

	/**
	 * When a kept late save answers with `currentArtifact` different from the
	 * session's artifact, invalidates any cached policy and refetches `/init` once
	 * per advertised digest while keeping the saved choice.
	 */
	private fun refreshMovedRelease(
		currentArtifact: String?,
		refreshedArtifacts: MutableSet<String>,
	) {
		if (currentArtifact == null) return
		val shouldRefresh = synchronized(stateLock) {
			!disposed &&
				viewValue != null &&
				currentArtifact != viewValue!!.hashes.artifact &&
				refreshedArtifacts.add(currentArtifact)
		}
		if (!shouldRefresh) return
		transport?.invalidate()
		refresh()
	}

	private enum class SendErrorOutcome { CONTINUE, CONTINUE_SUBJECT, CONTINUE_TOKEN_REFRESH, DONE }

	/** A `/state` read a send failure asks for, run after the claim is given back. */
	private data class StateRefetch(val scope: Scope, val subjectId: String, val token: String?, val epoch: SubjectEpoch)

	private fun takeBatchLocked(): Pair<List<QueuedAct>, Pair<V3CommandBatch, String?>>? {
		while (true) {
			val planned = planBatch(
				acts = outbox.all(),
				nowMs = clock.nowMs(),
				needsBody = ::needsBodyLocked,
				sendable = ::sendableLocked,
				queued = ::belongsLocked,
				requestBytes = { acts ->
					if (acts.isEmpty()) 0 else jsonBytes(batchRequestLocked(acts, acts[0]).first.toJsonElement())
				},
				sendAs = ::sendAsLocked,
				alone = { it.command.idempotencyKey in alone },
			)
			val batch = planned.acts
			val first = batch.firstOrNull() ?: return null
			val (request, bodyHash) = batchRequestLocked(batch, first)
			if (first.observed.pending.size > V3_SHOWN_MAX_PENDING ||
				jsonBytes(request.toJsonElement()) > V3_BATCH_MAX_BYTES
			) {
				rejectActLocked(first, "too_large")
				outbox.releaseUnusedBodies(listOf(first.envelopeHash))
				continue
			}
			for (act in batch) {
				outbox.move(act.command.idempotencyKey, QueuedActStatus.SENT)
			}
			return batch to (request to bodyHash)
		}
	}

	private fun batchRequestLocked(
		batch: List<QueuedAct>,
		first: QueuedAct,
	): Pair<V3CommandBatch, String?> {
		val bodyHash = batch.mapNotNull { it.envelopeHash }.firstOrNull(::needsBodyLocked)
		val token = if (identityToken != null && sendAsLocked(first) != null) identityToken else null
		val envBody = bodyHash?.let { outbox.bodyOf(it) }?.let(::encodeEnvelope)
		val request = V3CommandBatch(
			subjectId = first.subjectId,
			property = first.property,
			shown = V3Shown(
				age = first.shown.age,
				artifact = first.shown.artifact,
				language = first.shown.language,
				pending = first.observed.pending.toList(),
				policy = first.shown.policy,
				revisions = first.observed.revisions,
				territory = first.shown.territory,
			),
			sdk = config.sdk,
			identityToken = token,
			experiment = first.experiment,
			observedSignals = first.observedSignals.toList(),
			envelopeBody = envBody,
			commands = batch.map { it.command },
		)
		return request to bodyHash
	}

	private fun settleBatchLocked(
		batch: List<QueuedAct>,
		bodyHash: String?,
		sentIdentity: String?,
		response: V3CommandsResponse,
		bodyRetries: MutableMap<String, Int>,
	): Pair<Int, Int> {
		if (bodyHash != null) {
			sentBodies.add(bodyHash)
		}
		val retryHashes = LinkedHashSet<String>()
		for (res in response.results) {
			if (res is V3CommandResult.Refused && res.code == "envelope_required") {
				val hash = batch.firstOrNull { it.command.idempotencyKey == res.idempotencyKey }?.envelopeHash
				if (hash != null && outbox.bodyOf(hash) != null && (bodyRetries[hash] ?: 0) < MAX_BODY_RETRIES) {
					retryHashes.add(hash)
				}
			}
		}
		for (h in retryHashes) {
			bodyRetries[h] = (bodyRetries[h] ?: 0) + 1
			sentBodies.remove(h)
		}

		var staleRefused = 0
		var staleNonRestrictive = 0
		for (res in response.results) {
			val act = batch.firstOrNull { it.command.idempotencyKey == res.idempotencyKey } ?: continue
			when (res) {
				is V3CommandResult.Refused -> {
					if (res.code == "stale-view") {
						staleRefused += 1
						if (!isRestrictive(act)) {
							staleNonRestrictive += 1
						}
					}
					val wantsBody = res.code == "envelope_required" && act.envelopeHash != null
					if (wantsBody && act.envelopeHash in retryHashes) {
						outbox.move(act.command.idempotencyKey, QueuedActStatus.QUEUED)
					} else {
						rejectActLocked(act, res.code)
					}
				}
				is V3CommandResult.Recorded -> {
					outbox.move(act.command.idempotencyKey, QueuedActStatus.ACKNOWLEDGED) {
						it.copy(
							effective = res.effective,
							eventId = res.eventId,
							receipt = res.receipt,
							resultingRevision = res.resultingRevision,
						)
					}
					resulting[act.command.requestId] = res.resultingRevision
					events[res.eventId] = act.command.requestId
					rememberStepOneLocked(act, res.resultingRevision)
					if (res.receipt != null) {
						receipts[act.command.requestId] = res.receipt
						receipts[res.eventId] = res.receipt
						actReceipts[act.command.idempotencyKey] = res.receipt
					}
				}
			}
		}

		// Supersede any refused restrictive acts answered by effective acknowledgements
		dropSupersededRejectionsLocked()

		// Any command omitted from results goes back to QUEUED
		for (act in batch) {
			val current = outbox.find(act.command.idempotencyKey)
			if (current?.status == QueuedActStatus.SENT) {
				outbox.move(act.command.idempotencyKey, QueuedActStatus.QUEUED)
			}
		}

		commitStateLocked(response.state, sentIdentity)
		stateConfirmed = true
		awaiting.remove(Scope.DEVICE)
		if (sentIdentity != null && sentIdentity == identityToken) {
			awaiting.remove(Scope.KNOWN_PERSON)
		}

		outbox.prune { isMirrored(it) }
		outbox.releaseUnusedBodies(batch.map { it.envelopeHash })
		return staleRefused to staleNonRestrictive
	}

	private fun handleSendError(
		batch: List<QueuedAct>,
		bodyHash: String?,
		sentIdentity: String?,
		sentEpoch: SubjectEpoch,
		error: Exception,
		loop: FlushLoop,
	): () -> Boolean {
		// 1. 422 stale-view (e.g. moved release)
		if (isStaleViewError(error)) {
			var rejectedNonRestrictive = 0
			var staleShown: QueuedActView? = null
			val settled = synchronized(stateLock) {
				if (!currentLocked(sentEpoch)) return STOP
				diagnostic("batch-stale-view", error)
				for (act in batch) {
					rejectActLocked(act, "stale-view")
					alone.remove(act.command.idempotencyKey)
					if (!isRestrictive(act)) rejectedNonRestrictive += 1
				}
				outbox.releaseUnusedBodies(batch.map { it.envelopeHash })
				staleShown = batch.firstOrNull()?.shown
				val done = staleShown == null || disposed
				if (done && rejectedNonRestrictive > 0) {
					staleRejectionsValue += rejectedNonRestrictive
				}
				recomputeLocked(persist = true)
			}
			notifyListeners(settled)
			// No view to refresh for, or disposed: the rejections were counted above.
			val shown = staleShown
			if (shown == null || disposed) return STOP
			// The /init refresh runs after the claim is given back.
			return fun(): Boolean {
				transport?.invalidate()
				refresh()
				var shouldContinue = false
				val view = synchronized(stateLock) {
					if (!currentLocked(sentEpoch)) return false
					val v = viewValue
					val refreshed = v != null && !policiesUnconfigured &&
						(v.hashes.artifact != shown.artifact || v.hashes.policy != shown.policy)
					if (refreshed && loop.staleRetries < MAX_STALE_VIEW_RETRIES && !disposed) {
						shouldContinue = true
					}
					if (rejectedNonRestrictive > 0) {
						staleRejectionsValue += rejectedNonRestrictive
						currentSessionViewLocked()
					} else {
						null
					}
				}
				notifyListeners(view)
				if (shouldContinue) loop.staleRetries += 1
				return shouldContinue
			}
		}

		return followUpOf(handleSendFailure(batch, bodyHash, sentIdentity, sentEpoch, error, loop), loop)
	}

	/** After the claim: a `/state` read the failure asked for, then the next batch or not. */
	private fun followUpOf(outcome: SendErrorOutcome, loop: FlushLoop): () -> Boolean = fun(): Boolean {
		loop.refetch?.let { refetch ->
			loop.refetch = null
			fetchState(refetch.scope, refetch.subjectId, refetch.token)
			val view = synchronized(stateLock) {
				if (currentLocked(refetch.epoch)) recomputeLocked(persist = true) else null
			}
			notifyListeners(view)
		}
		return when (outcome) {
			SendErrorOutcome.CONTINUE -> true
			SendErrorOutcome.CONTINUE_SUBJECT -> {
				loop.subjectRotations += 1
				true
			}
			SendErrorOutcome.CONTINUE_TOKEN_REFRESH -> {
				loop.tokenRefreshes += 1
				true
			}
			SendErrorOutcome.DONE -> false
		}
	}

	/** Every send failure but a stale view, settled under the claim. */
	private fun handleSendFailure(
		batch: List<QueuedAct>,
		bodyHash: String?,
		sentIdentity: String?,
		sentEpoch: SubjectEpoch,
		error: Exception,
		loop: FlushLoop,
	): SendErrorOutcome {
		val subjectRotations = loop.subjectRotations
		// 1b. 401 identity_token_invalid: refresh once via callback and retry once; else drop signed-in state
		if (isIdentityTokenError(error)) {
			return handleIdentityTokenBatch(batch, sentIdentity, sentEpoch, error as ConsentRequestError, loop.tokenRefreshes)
		}

		// 2. 404 policies not configured
		if (isPoliciesUnconfiguredError(error)) {
			synchronized(stateLock) {
				if (currentLocked(sentEpoch)) {
					val cre = error as ConsentRequestError
					markPoliciesUnconfiguredLocked("commands", cre)
					for (act in batch) {
						rejectActLocked(act, cre.code ?: "not_found")
						alone.remove(act.command.idempotencyKey)
					}
					outbox.releaseUnusedBodies(batch.map { it.envelopeHash })
					recomputeLocked(persist = true)
				}
			}
			return SendErrorOutcome.DONE
		}

		// 3. 422 known-person-not-available
		if (isKnownPersonUnavailableError(error)) {
			var shouldContinue = false
			val notifyView = synchronized(stateLock) {
				if (!currentLocked(sentEpoch)) return SendErrorOutcome.DONE
				val clearedAccount = account
				markKnownPersonUnavailableLocked(error as ConsentRequestError)
				val (requeued, rebuilt) = settleAccountUnavailableLocked(
					batch = batch,
					sentIdentity = sentIdentity,
					code = "known-person-not-available",
					sweepAccount = true,
					clearedAccount = clearedAccount,
				)
				shouldContinue = requeued || rebuilt
				recomputeLocked(persist = true)
			}
			notifyListeners(notifyView)
			return if (shouldContinue) SendErrorOutcome.CONTINUE else SendErrorOutcome.DONE
		}

		// 4. 409 subject_conflict
		if (isSubjectConflictError(error)) {
			var shouldContinue = false
			synchronized(stateLock) {
				if (currentLocked(sentEpoch)) {
					val restrictive = batch.filter(::isRestrictive)
					val restrictiveBodies = captureBodiesLocked(restrictive)
					for (act in batch) {
						rejectActLocked(act, "subject_conflict")
						alone.remove(act.command.idempotencyKey)
					}
					outbox.releaseUnusedBodies(batch.map { it.envelopeHash })
					rotateDeadSubjectLocked(error as ConsentRequestError)
					if (subjectRotations < 1 && restrictive.isNotEmpty() && !disposed) {
						rebuildRestrictiveActsLocked(restrictive, freshSubject = true, bodies = restrictiveBodies)
						shouldContinue = true
					}
					recomputeLocked(persist = true)
				}
			}
			return if (shouldContinue) SendErrorOutcome.CONTINUE_SUBJECT else SendErrorOutcome.DONE
		}

		// 5. 409 identity_conflict
		if (isIdentityConflictError(error)) {
			synchronized(stateLock) {
				if (currentLocked(sentEpoch)) {
					diagnostic("identity-conflict", error)
					for (act in batch) {
						rejectActLocked(act, "identity_conflict")
						alone.remove(act.command.idempotencyKey)
					}
					outbox.releaseUnusedBodies(batch.map { it.envelopeHash })
					recomputeLocked(persist = true)
				}
			}
			return SendErrorOutcome.DONE
		}

		// 6. Other terminal 4xx vs retryable error
		val terminal = error is ConsentRequestError && error.status in TERMINAL_BATCH_STATUSES
		val view = synchronized(stateLock) {
			if (!currentLocked(sentEpoch)) return SendErrorOutcome.DONE
			if (terminal) {
				val cre = error as ConsentRequestError
				val code = cre.reason ?: cre.code ?: "http_${cre.status}"
				diagnostic("batch-rejected", cre)
				val body = bodyHash?.let { outbox.bodyOf(it) }
				val oversized = cre.reason == "envelope-body-too-large" ||
					(body != null && jsonBytes(encodeEnvelope(body)) > V3_ENVELOPE_BODY_MAX_BYTES)
				for (act in batch) {
					val key = act.command.idempotencyKey
					if (batch.size == 1 || (oversized && act.envelopeHash == bodyHash)) {
						rejectActLocked(act, code)
						alone.remove(key)
					} else {
						if (!oversized) alone.add(key)
						outbox.move(key, QueuedActStatus.QUEUED)
					}
				}
				outbox.releaseUnusedBodies(batch.map { it.envelopeHash })
			} else {
				diagnostic("send-failed", error)
				val now = clock.nowMs()
				for (act in batch) {
					val nextAttempts = act.attempts + 1
					if (!isRestrictive(act) && now - act.createdAt > EXPANDING_RETRY_WINDOW_MS) {
						outbox.move(act.command.idempotencyKey, QueuedActStatus.UNDELIVERED) {
							it.copy(attempts = nextAttempts)
						}
						outbox.releaseUnusedBodies(listOf(act.envelopeHash))
					} else {
						val nextAt = now + backoffMs(nextAttempts)
						outbox.move(act.command.idempotencyKey, QueuedActStatus.QUEUED) {
							it.copy(attempts = nextAttempts, nextAt = nextAt)
						}
					}
				}
			}
			if (isKeyConflictError(error) && batch.size == 1) {
				// The /state read runs after the claim is given back.
				val token = identityToken
				loop.refetch = StateRefetch(
					scope = if (token == null) Scope.DEVICE else Scope.KNOWN_PERSON,
					subjectId = subjectIdValue,
					token = token,
					epoch = sentEpoch,
				)
			}
			recomputeLocked(persist = true)
		}
		notifyListeners(view)
		return if (terminal) SendErrorOutcome.CONTINUE else SendErrorOutcome.DONE
	}

	private fun handleIdentityTokenBatch(
		batch: List<QueuedAct>,
		sentIdentity: String?,
		sentEpoch: SubjectEpoch,
		error: ConsentRequestError,
		tokenRefreshes: Int,
	): SendErrorOutcome {
		val canRefresh = synchronized(stateLock) {
			sentIdentity != null && tokenRefreshes < 1 && currentLocked(sentEpoch) && !disposed
		}
		if (canRefresh) {
			val fresh = tryRefreshIdentityToken(sentIdentity)
			if (fresh != null && !disposed) {
				val notifyView = synchronized(stateLock) {
					if (!currentLocked(sentEpoch)) return SendErrorOutcome.DONE
					for (act in batch) {
						outbox.move(act.command.idempotencyKey, QueuedActStatus.QUEUED)
					}
					recomputeLocked(persist = true)
				}
				notifyListeners(notifyView)
				return SendErrorOutcome.CONTINUE_TOKEN_REFRESH
			}
		}

		var shouldContinue = false
		val notifyView = synchronized(stateLock) {
			if (!currentLocked(sentEpoch)) return SendErrorOutcome.DONE
			val clearedIdentity = sentIdentity != null && sentIdentity == identityToken
			val clearedAccount = if (clearedIdentity) account else null
			if (clearedIdentity) {
				failIdentityTokenLocked(error)
			}
			val code = error.code ?: "identity_token_invalid"
			val (requeued, rebuilt) = settleAccountUnavailableLocked(
				batch = batch,
				sentIdentity = sentIdentity,
				code = code,
				sweepAccount = clearedIdentity,
				clearedAccount = clearedAccount,
			)
			shouldContinue = requeued || rebuilt
			recomputeLocked(persist = true)
		}
		notifyListeners(notifyView)
		return if (shouldContinue) SendErrorOutcome.CONTINUE else SendErrorOutcome.DONE
	}

	private fun settleAccountUnavailableLocked(
		batch: List<QueuedAct>,
		sentIdentity: String?,
		code: String,
		sweepAccount: Boolean,
		clearedAccount: String?,
	): Pair<Boolean, Boolean> {
		val batchKeys = batch.map { it.command.idempotencyKey }.toHashSet()
		var requeued = false
		val restrictiveKnownPerson = ArrayList<QueuedAct>()
		val extraBodies = ArrayList<String?>()
		val rejectedKeys = ArrayList<String>()
		val rebuilt = outbox.transact { tx ->
			for (act in batch) {
				val key = act.command.idempotencyKey
				if (act.command.scope == Scope.DEVICE && sentIdentity != null) {
					tx.move(key, QueuedActStatus.QUEUED)
					requeued = true
				} else {
					tx.move(key, QueuedActStatus.REJECTED) { it.copy(code = code) }
					rejectedKeys.add(key)
					alone.remove(key)
					if (act.command.scope == Scope.KNOWN_PERSON && isRestrictive(act)) {
						restrictiveKnownPerson.add(act)
					}
				}
			}
			if (sweepAccount) {
				for (act in tx.all()) {
					val key = act.command.idempotencyKey
					if (
						key in batchKeys ||
						!isOpen(act) ||
						act.command.scope != Scope.KNOWN_PERSON ||
						act.account != clearedAccount ||
						!belongsLocked(act)
					) {
						continue
					}
					tx.move(key, QueuedActStatus.REJECTED) { it.copy(code = code) }
					rejectedKeys.add(key)
					alone.remove(key)
					extraBodies.add(act.envelopeHash)
					if (isRestrictive(act)) {
						restrictiveKnownPerson.add(act)
					}
				}
			}
			val restrictiveBodies = captureBodiesLocked(restrictiveKnownPerson)
			val didRebuild = restrictiveKnownPerson.isNotEmpty() && !disposed
			if (didRebuild) {
				val revisions = confirmedRevisionsLocked()
				for (act in restrictiveKnownPerson) {
					val rebuiltAct = buildRebuiltRestrictiveActLocked(
						act = act,
						revisions = revisions,
						freshSubject = false,
						scopeOverride = Scope.DEVICE,
					)
					val body = rebuiltAct.envelopeHash?.let { restrictiveBodies[it] ?: outbox.bodyOf(it) }
					tx.append(rebuiltAct, body)
				}
			}
			if (!requeued) {
				tx.releaseUnusedBodies(batch.map { it.envelopeHash })
			}
			if (extraBodies.isNotEmpty()) {
				tx.releaseUnusedBodies(extraBodies)
			}
			didRebuild
		}
		for (key in rejectedKeys) {
			diagnostic("act-rejected", mapOf("code" to code, "idempotencyKey" to key))
		}
		return requeued to rebuilt
	}

	private fun captureBodiesLocked(acts: List<QueuedAct>): Map<String, Envelope> {
		val captured = LinkedHashMap<String, Envelope>()
		for (act in acts) {
			val hash = act.envelopeHash ?: continue
			if (hash !in captured) {
				outbox.bodyOf(hash)?.let { captured[hash] = it }
			}
		}
		return captured
	}

	private fun buildRebuiltRestrictiveActLocked(
		act: QueuedAct,
		revisions: ScopeRevisions,
		freshSubject: Boolean,
		scopeOverride: Scope? = null,
	): QueuedAct {
		val scope = scopeOverride ?: act.command.scope
		val actor = if (scope == Scope.DEVICE && act.command.actor.authorization?.kind == AuthorizationKind.ACCOUNT) {
			act.command.actor.copy(authorization = null)
		} else {
			act.command.actor
		}
		val requestId = config.uuid()
		val idempotencyKey = config.uuid()
		val expectedRevision = if (freshSubject) ROOT_REVISION else (serverState?.revision ?: ROOT_REVISION)
		val observed = Observed(revisions = revisions, pending = emptyList())
		// Rebuilt at another scope, the act carries that scope's held records, not the ones it
		// was built with: a known-person TCF record must not land on the device.
		val adapters = if (scope != act.command.scope && act.command.adapters != null) {
			heldAdapterRecordsLocked(scope, NARROWABLE_ADAPTER_KINDS).takeIf { it.isNotEmpty() }
		} else {
			act.command.adapters
		}
		val command = act.command.copy(
			scope = scope,
			actor = actor,
			idempotencyKey = idempotencyKey,
			requestId = requestId,
			expectedRevision = expectedRevision,
			adapters = adapters,
		)
		return QueuedAct(
			v = 2,
			command = command,
			digest = digest("command", command.toJsonElement()),
			observed = observed,
			shown = act.shown,
			observedSignals = act.observedSignals,
			envelopeHash = act.envelopeHash,
			noticeId = act.noticeId,
			localOnly = transport == null,
			subjectId = subjectIdValue,
			property = config.property,
			account = account,
			experiment = act.experiment,
			createdAt = clock.nowMs(),
			attempts = 0,
			nextAt = 0L,
			status = QueuedActStatus.QUEUED,
		)
	}

	private fun rebuildRestrictiveActsLocked(
		acts: List<QueuedAct>,
		freshSubject: Boolean,
		scopeOverride: Scope? = null,
		recompute: Boolean = true,
		bodies: Map<String, Envelope> = emptyMap(),
	) {
		if (acts.isEmpty()) return
		val revisions = if (freshSubject) ScopeRevisions() else confirmedRevisionsLocked()
		for (act in acts) {
			val rebuilt = buildRebuiltRestrictiveActLocked(
				act = act,
				revisions = revisions,
				freshSubject = freshSubject,
				scopeOverride = scopeOverride,
			)
			val body = rebuilt.envelopeHash?.let { bodies[it] ?: outbox.bodyOf(it) }
			outbox.append(rebuilt, body)
		}
		if (recompute) {
			recomputeLocked(persist = true)
		}
	}

	// -----------------------------------------------------------------------
	// Init & state requests

	/**
	 * One `/init`. Only the latest request's answer is applied, so a slower answer for
	 * an earlier age or language never replaces the view. Returns false when a later
	 * request superseded this one, or the session was disposed meanwhile; a failure of
	 * the latest request throws.
	 */
	private fun runInit(): Boolean {
		val query: V3InitQuery
		val requestedAgeKey: String
		val requestedLang: String?
		val requestedTerritory: Pair<String?, String?>
		val seq: Int
		synchronized(stateLock) {
			initSeq += 1
			seq = initSeq
			val ageBounds = viewValue?.ageBounds ?: recordValue.context?.ageBounds
			query = V3InitQuery(
				b = config.registration,
				age = encodeAgeParam(wireAge(age, ageBounds)),
				lang = language,
				country = country,
				region = region,
			)
			requestedAgeKey = ageKey(age)
			requestedLang = language
			requestedTerritory = country to region
		}
		// Dry runs still need the hosted rules. Only init has access to this
		// transport, leaving state, identity and command delivery disabled.
		val initTransport = config.transport
		val init: V3InitOutput = if (initTransport != null) {
			try {
				initTransport.init(query)
			} catch (error: Exception) {
				synchronized(stateLock) {
					if (seq != initSeq || disposed) return false
					// Keep a cached hosted policy ahead of a dry-run fallback.
					if (!config.dryRun || viewValue != null || error !is IOException) throw error
				}
				config.offlinePolicy?.invoke(query) ?: throw error
			}
		} else {
			val offline = config.offlinePolicy ?: throw IllegalStateException("An offline session needs offlinePolicy")
			offline(query)
		}
		synchronized(stateLock) {
			// A later request owns the view; after dispose() nothing does.
			if (disposed || (initTransport != null && seq != initSeq)) return false
			val anchor = initTransport != null || viewValue == null
			if (anchor) {
				clock.anchor(init.serverTime)
			}
			// An /init without branding keeps the last one, in the view as in the cache a relaunch
			// reads, so a second /init without it still finds it.
			val keptBranding = viewValue?.rawInit?.branding
			val kept = if (init.branding == null && keptBranding != null) init.copy(branding = keptBranding) else init
			val nextView = toPolicyView(kept)
			viewValue = nextView
			initAgeKey = requestedAgeKey
			initLanguage = requestedLang
			initTerritory = requestedTerritory
			val cov = nextView.policy.coverage
			if (cov.status == com.inth.core.policies.CoverageKind.FALLBACK ||
				cov.status == com.inth.core.policies.CoverageKind.UNKNOWN
			) {
				diagnostic("coverage-gap", cov)
			}
			// Persist cached init for synchronous cold-start gate evaluation before first frame
			writeStore(SessionStoreKeys.CACHED_INIT, canonicalize(kept.toJsonElement()))
			// Stored only for a territory override, so the default keeps one key.
			val territory = territoryKey(requestedTerritory.first, requestedTerritory.second)
			writeStore(SessionStoreKeys.CACHED_INIT_TERRITORY, territory.takeIf { it != territoryKey(null, null) })
		}
		return true
	}

	/**
	 * Owned by `ready`: while the first `/state` read failed (`device` still awaited),
	 * reads it again on a timer, after the outbox's backoff (1 s doubling: about half a
	 * minute in all). Grants stay hidden and no signal is recorded until it answers.
	 * Once every try failed, the device's own acts count without it
	 * (`state-unconfirmed`). Returns a view to tell listeners, if it changed one.
	 */
	private fun retryFirstStateLocked(scope: StateScope, attempt: Int): SessionView? {
		if (Scope.DEVICE !in awaiting || transport == null || statePending > 0 || !scope.active) return null
		if (attempt > FIRST_STATE_RETRIES) {
			awaiting.remove(Scope.DEVICE)
			diagnostic("state-unconfirmed", null)
			return recomputeLocked(persist = true)
		}
		scope.schedule(backoffMs(attempt)) {
			val run = { retryFirstState(scope, attempt) }
			// The scheduler's thread is shared: the request runs on the session's executor when it has one.
			config.executor?.execute(run) ?: run()
		}
		return null
	}

	private fun retryFirstState(scope: StateScope, attempt: Int) {
		val (subject, token) = synchronized(stateLock) {
			if (!scope.active) return
			subjectIdValue to identityToken
		}
		// One attempt per timer: the timers are the backoff.
		fetchState(if (token == null) Scope.DEVICE else Scope.KNOWN_PERSON, subject, token, attempts = 1)
		var answered = false
		val view = synchronized(stateLock) {
			if (!scope.active) return
			if (Scope.DEVICE in awaiting) {
				retryFirstStateLocked(scope, attempt + 1)
			} else {
				// The answer queued any deferred signal (requestState).
				answered = true
				recomputeLocked(persist = true)
			}
		}
		notifyListeners(view)
		if (answered) autoFlush()
	}

	/** Blocks for [ms] on the session's scheduler; at once when timers are off, or once disposed. */
	private fun pause(ms: Long) {
		val scheduler = config.scheduler ?: return
		val latch = CountDownLatch(1)
		pauses.add(latch)
		val cancel = scheduler.schedule(ms) { latch.countDown() }
		try {
			if (!disposed) latch.await()
		} catch (_: InterruptedException) {
			Thread.currentThread().interrupt()
		} finally {
			pauses.remove(latch)
			cancel()
		}
	}

	private fun territoryKey(country: String?, region: String?): String = "${country.orEmpty()}|${region.orEmpty()}"

	/** Hosted: the view answers the site's current age, language and territory. */
	private fun viewCurrentLocked(): Boolean =
		transport == null ||
			(viewValue != null && !ageHeldLocked() && initLanguage == language && initTerritory == (country to region))

	/** `/init` until the view answers the inputs the site set while each was in flight. */
	private fun initForCurrentInputs(scope: StateScope) {
		var rounds = 0
		while (rounds < MAX_INIT_ROUNDS && synchronized(stateLock) { scope.active && !disposed && !viewCurrentLocked() }) {
			rounds += 1
			runInit()
		}
	}

	/**
	 * `/state` with up to [attempts] tries, each after the outbox's backoff (1 s, then 2 s).
	 * On failure unconfirmed grants keep not counting. An answer that a later read, a
	 * clear or a subject change superseded is dropped.
	 */
	private fun fetchState(scope: Scope, subjectId: String, token: String?, attempts: Int = STATE_ATTEMPTS): Boolean {
		val t = transport
		if (t == null) {
			synchronized(stateLock) { awaiting.remove(scope) }
			return false
		}
		synchronized(stateLock) { statePending += 1 }
		try {
			return requestState(t, scope, subjectId, token, attempts)
		} finally {
			synchronized(stateLock) { statePending -= 1 }
		}
	}

	private fun requestState(t: PolicyTransport, scope: Scope, subjectId: String, token: String?, attempts: Int): Boolean {
		val (seq, sentEpoch) = synchronized(stateLock) {
			stateSeq += 1
			stateSeq to epochLocked()
		}
		var body = V3StateRequest(
			subjectId = subjectId,
			property = config.property,
			identityToken = if (scope == Scope.KNOWN_PERSON) token else null,
		)
		var attempt = 1
		var tokenRefreshed = false
		while (attempt <= attempts) {
			if (disposed || policiesUnconfigured) return false
			try {
				val state = t.state(body)
				return synchronized(stateLock) {
					if (disposed) return false
					if (seq != stateSeq || !currentLocked(sentEpoch) || body.subjectId != subjectIdValue) {
						diagnostic("state-superseded", null)
						return false
					}
					commitStateLocked(state, body.identityToken)
					stateConfirmed = true
					awaiting.remove(scope)
					if (scope == Scope.KNOWN_PERSON) {
						awaiting.remove(Scope.DEVICE)
					}
					// A signal observed while this scope was awaited was deferred: queue it now,
					// from a mirror rebuilt on this answer, which may have cleared a binding.
					if (awaiting.isEmpty() && phase.state == PhaseState.READY) {
						recomputeLocked(persist = false)
						queueSignalsLocked().isNotEmpty()
					} else {
						false
					}
				}
			} catch (error: Exception) {
				if (isIdentityTokenError(error)) {
					val failedIdentity = body.identityToken
					val canRefresh = synchronized(stateLock) {
						!tokenRefreshed && failedIdentity != null && seq == stateSeq && currentLocked(sentEpoch) && !disposed
					}
					if (canRefresh) {
						val fresh = tryRefreshIdentityToken(failedIdentity)
						if (fresh != null && synchronized(stateLock) { seq == stateSeq && currentLocked(sentEpoch) && !disposed }) {
							body = body.copy(identityToken = fresh)
							tokenRefreshed = true
							continue
						}
					}
					val notifyView = synchronized(stateLock) {
						if (seq != stateSeq || !currentLocked(sentEpoch) || body.subjectId != subjectIdValue) {
							diagnostic("state-superseded", null)
							return false
						}
						if (failedIdentity != null && failedIdentity == identityToken) {
							failIdentityTokenLocked(error as ConsentRequestError)
						} else {
							awaiting.remove(Scope.KNOWN_PERSON)
						}
						recomputeLocked(persist = true)
					}
					notifyListeners(notifyView)
					return false
				}
				val retryable = synchronized(stateLock) {
					if (seq != stateSeq || !currentLocked(sentEpoch) || body.subjectId != subjectIdValue) {
						diagnostic("state-superseded", null)
						return false
					}
					when {
						isPoliciesUnconfiguredError(error) -> {
							markPoliciesUnconfiguredLocked("state", error as ConsentRequestError)
							recomputeLocked(persist = true)
							false
						}
						isKnownPersonUnavailableError(error) -> {
							markKnownPersonUnavailableLocked(error as ConsentRequestError)
							recomputeLocked(persist = true)
							false
						}
						isSubjectConflictError(error) -> {
							rotateDeadSubjectLocked(error as ConsentRequestError)
							recomputeLocked(persist = true)
							false
						}
						isIdentityConflictError(error) -> {
							diagnostic("identity-conflict", error)
							false
						}
						else -> {
							diagnostic("state-failed", error)
							isRetryableStateError(error)
						}
					}
				}
				if (!retryable || attempt >= attempts || synchronized(stateLock) { seq != stateSeq || !currentLocked(sentEpoch) }) return false
				pause(backoffMs(attempt))
				attempt += 1
			}
		}
		return false
	}

	// -----------------------------------------------------------------------
	// Mirror recompute, gates, envelope, signals

	private fun recomputeLocked(persist: Boolean): SessionView? {
		if (persist) retryClearLocked()
		val p = viewValue?.policy
		if (p == null) {
			// No record write without a policy (persistRecordLocked).
			gatesMap = emptyMap()
			envelopes.clear()
			return currentSessionViewLocked()
		}

		val stepOnes = lifts.values.associate { m ->
			m.requestId to StepOneSeed(
				actor = m.actor,
				authority = m.authority,
				observed = m.observed,
				resultingRevision = m.resultingRevision,
			)
		}
		var st = seedFromServer(serverState ?: V3State.empty(), stepOnes)

		if (stateConfirmed) {
			importRestrictions.removeAll { importAnswered(serverState, it) }
		}
		for (act in importRestrictions) {
			val narrowed = narrowImport(p, serverState, act).copy(
				expectedRevision = st.revisions.device,
				observed = Observed(revisions = st.revisions, pending = emptyList()),
			)
			st = applyCommand(st, narrowed, TransitionContext(policy = p)).state
		}

		val applied = HashSet<String>()
		val pendingApplied = ArrayList<String>()
		val pendingSeen = HashSet<String>()
		localEffective.clear()

		for (queued in overlayLocked()) {
			var effective = false
			for (act in overlayActsLocked(st, queued, applied)) {
				val res = applyCommand(st, act, TransitionContext(policy = p))
				st = res.state
				if (res.effective) effective = true
			}
			val reqId = queued.command.requestId
			applied.add(reqId)
			if (effective && isRestrictive(queued) && isOpen(queued) && pendingSeen.add(reqId)) {
				pendingApplied.add(reqId)
			}
			localEffective[queued.command.idempotencyKey] = effective
		}

		mirrorState = st
		mirrorPending = pendingApplied
		// A step one the mirror no longer holds (refused, cancelled, answered) is forgotten
		// here, where the session changes, and never when something reads it.
		lifts.values.removeAll { !liveStepOneLocked(it) }
		computeGatesLocked(p)
		envelopes.clear()
		if (persist && hasStateToPersistLocked()) {
			persistRecordLocked()
		}
		prepareExperimentFirstLayerLocked()
		return currentSessionViewLocked()
	}

	private fun prepareExperimentFirstLayerLocked() {
		val assignment = experimentAssignmentValue ?: return
		val view = viewValue ?: return
		if (statusValue != SessionStatus.READY) return
		val key = "${assignment.id}\u0000${assignment.arm}"
		if (key in experimentReported || currentFirstLayerLocked() == FirstLayer.NONE) return
		experimentReported.add(key)
		if (!experimentStored && !isTestSession && !config.dryRun) {
			experimentStored = true
			persistSessionExperimentArm(assignment, store)
		}
		pendingImpressions.addLast(
			V3ImpressionRequest(
				subjectId = subjectIdValue,
				property = config.property,
				experiment = V3CommandBatchExperiment(id = assignment.id, arm = assignment.arm),
				shown = V3ImpressionShown(
					age = shownAgeParam(view),
					artifact = view.hashes.artifact,
					language = view.wording.language,
					policy = view.hashes.policy,
					territory = view.resolution.place.territory,
				),
				sdk = config.sdk.takeIf { it.isNotEmpty() },
			),
		)
	}

	private fun dispatchPendingImpressions() {
		val t = transport ?: run {
			synchronized(stateLock) { pendingImpressions.clear() }
			return
		}
		val toSend = synchronized(stateLock) {
			if (pendingImpressions.isEmpty()) return
			val copy = ArrayList<V3ImpressionRequest>(pendingImpressions.size)
			while (pendingImpressions.isNotEmpty()) copy.add(pendingImpressions.removeFirst())
			copy
		}
		for (impression in toSend) {
			val exec = config.executor
			if (exec != null) {
				exec.execute { sendExperimentImpression(t, impression) }
			} else {
				sendExperimentImpression(t, impression)
			}
		}
	}

	private fun sendExperimentImpression(transport: PolicyTransport, impression: V3ImpressionRequest) {
		for (attempt in 0 until 2) {
			if (attempt > 0 && disposed) return
			try {
				transport.impressions(impression)
				return
			} catch (error: Exception) {
				if (error is ConsentRequestError) {
					if (error.status in WARNED_IMPRESSION_STATUSES) {
						val shouldWarn = synchronized(stateLock) {
							if (disposed || experimentImpressionWarned) {
								false
							} else {
								experimentImpressionWarned = true
								true
							}
						}
						if (shouldWarn) {
							diagnostic(
								"impression-rejected",
								mapOf(
									"code" to error.code,
									"experiment" to mapOf("arm" to impression.experiment.arm, "id" to impression.experiment.id),
									"reason" to error.reason,
									"status" to error.status,
								),
							)
						}
					}
					return
				}
			}
		}
	}

	private fun overlayLocked(): List<QueuedAct> =
		outbox.all().filter { act ->
			if (act.eventId != null) {
				events[act.eventId] = act.command.requestId
			}
			mirrorableLocked(act) && isMirrored(act) && !answeredAllLocked(act)
		}

	private fun overlayActsLocked(
		state: SessionState,
		act: QueuedAct,
		open: Set<String>,
	): List<Act> {
		val cmd = act.command
		var expected = builtAtLocked(cmd.expectedRevision, open)
		if (cmd.step == 2 && expectsStepOneLocked(cmd)) {
			val pendingLift = state.pendingOptBackIns.firstOrNull {
				it.right == cmd.right && it.scope == cmd.scope && it.requestId == cmd.requestId
			}
			if (pendingLift != null) expected = pendingLift.resultingRevision
		}
		val acts = localActs(
			command = cmd,
			capture = ActCapture(
				observed = act.observed,
				observedSignals = act.observedSignals,
				noticeId = act.noticeId,
			),
			expected = expected,
		)
		return acts.map { a ->
			if (a.scope == Scope.KNOWN_PERSON && identityToken != null && a.actor.authorization == null) {
				a.copy(
					actor = a.actor.copy(
						authorization = Authorization(kind = AuthorizationKind.ACCOUNT, ref = IDENTITY_TOKEN_REF),
					),
				)
			} else {
				a
			}
		}
	}

	private fun builtAtLocked(revision: String, open: Set<String>): String {
		if (!revision.startsWith("pending:")) return revision
		val ref = revision.removePrefix("pending:")
		if (ref in open) return revision
		resulting[ref]?.let { return it }
		val seq = serverSeqOf(serverState, ref)
		return if (seq == null) ROOT_REVISION else "r$seq"
	}

	private fun expectsStepOneLocked(command: V3WireCommand): Boolean {
		val expected = command.expectedRevision
		if (expected == "pending:${command.requestId}") return true
		val known = lifts.values.firstOrNull { it.requestId == command.requestId }?.resultingRevision
			?: resulting[command.requestId]
		return expected == (known ?: serverState?.revision ?: ROOT_REVISION)
	}

	private fun deliveriesLocked(): Deliveries {
		val notices = LinkedHashMap<String, String>()
		notices.putAll(serverDeliveries(serverState))
		notices.putAll(deliveredNotices)
		return Deliveries(notices = notices, objectionRoutes = deliveredRoutes.toList())
	}

	private fun gateInputLocked(policy: ResolvedPolicy, scope: Scope = Scope.DEVICE): GateInput {
		val at = clock.now()
		val baseState = if (awaiting.isEmpty()) {
			mirrorState
		} else {
			mirrorState.copy(grants = mirrorState.grants.filter { it.scope !in awaiting })
		}
		return GateInput(
			policy = policy,
			state = withObservedSignalsLocked(policy, baseState, at),
			delivered = deliveriesLocked(),
			at = at,
			scope = scope,
			semantics = SUPPORTED_SEMANTICS,
			choicePurposes = choicePurposes,
		)
	}

	private fun withObservedSignalsLocked(
		policy: ResolvedPolicy,
		state: SessionState,
		at: String,
	): SessionState {
		val apps = signalApplications(mirrorState, readGpcSafe(), policy)
		var next = state
		for (app in apps) {
			next = applyCommand(
				next,
				Act(
					requestId = "observed:${app.first}",
					action = Action.SIGNAL,
					target = CommandTarget.Signal(signal = SignalKind.GPC, bindings = app.second),
					scope = Scope.DEVICE,
					expectedRevision = next.revisions.device,
					observed = Observed(revisions = next.revisions, pending = emptyList()),
					actor = ActorInfo(type = ActorType.SUBJECT),
					verification = com.inth.core.policies.Verification.VERIFIED,
					source = ActSource.SIGNAL,
					occurredAt = at,
				),
				TransitionContext(policy = policy),
			).state
		}
		return next
	}

	private fun computeGatesLocked(policy: ResolvedPolicy) {
		val input = gateInputLocked(policy, Scope.DEVICE)
		val failed = phase.failedHold
		val held = ageHeldLocked()
		val out = LinkedHashMap<String, SessionGateResult>(policy.operations.size * 2)
		for (op in policy.operations) {
			val r = engineGate(op.key, input)
			val reasons = r.reasons.map { SessionGateReason.Engine(it) }
			if (held || (failed && !exemptOnly(policy, op.key))) {
				out[op.key] = SessionGateResult(
					open = false,
					reasons = reasons + SessionGateReason.PolicyPending,
					nextChangeAt = r.nextChangeAt,
				)
			} else {
				out[op.key] = SessionGateResult(
					open = r.open,
					reasons = reasons,
					nextChangeAt = r.nextChangeAt,
				)
			}
		}
		gatesMap = out
	}

	private fun exemptOnly(policy: ResolvedPolicy, key: String): Boolean =
		policy.constraints.filter { it.operation == key }.all { it.requirement == Requirement.EXEMPT }

	private fun currentFirstLayerLocked(): FirstLayer {
		val p = viewValue?.policy
		if (p == null || phase.failedHold || ageHeldLocked()) return FirstLayer.NONE
		return engineFirstLayer(gateInputLocked(p, Scope.DEVICE))
	}

	private fun envelopeForLocked(scope: Scope): Envelope? {
		val p = viewValue?.policy ?: return null
		envelopes[scope]?.let { return it }
		val observed = currentObservedLocked()
		val env = buildEnvelope(
			EnvelopeInput(
				policy = p,
				state = gateInputLocked(p, scope).state,
				delivered = deliveriesLocked(),
				at = clock.now(),
				view = ViewContext(
					scope = scope,
					viewRevision = serverState?.revision ?: ROOT_REVISION,
					signalsPresent = readGpcSafe(),
				),
				semantics = SUPPORTED_SEMANTICS,
				choicePurposes = choicePurposes,
			),
		)
		envelopes[scope] = env
		envelopeObserved[env] = observed
		return env
	}

	private fun queueSignalsLocked(): Set<String> {
		val queued = LinkedHashSet<String>()
		if (disposed) return queued
		val p = viewValue?.policy ?: return queued
		val gpc = readGpcSafe()
		val apps = signalApplications(mirrorState, gpc, p)
		for ((right, bindings) in apps) {
			val act = buildActLocked(
				SubmittedDraft(
					ActDraft(
						action = Action.SIGNAL,
						target = "right:$right",
						control = "signal",
						bindings = bindings,
					),
				),
				BuildContext(
					actor = ActorInfo(type = ActorType.SUBJECT),
					scope = Scope.DEVICE,
					env = null,
					source = ActSource.SIGNAL,
					observed = Observed(revisions = confirmedRevisionsLocked(), pending = emptyList()),
					gpc = gpc,
					adapters = heldAdapterRecordsLocked(Scope.DEVICE, NARROWABLE_ADAPTER_KINDS),
				),
				preview = false,
			)
			outbox.append(act, null)
			queued.add(act.command.idempotencyKey)
			recomputeLocked(persist = true)
		}
		return queued
	}

	/**
	 * The adapter records the session holds for [scope], to carry across right and
	 * signal transitions (`heldAdapterRecords` in session.ts). The engine drops a
	 * scope's records when its decisions change under a command that carries none.
	 * Exercising or lifting a right, or recording a GPC signal, narrows or restores
	 * what a right covers without withdrawing unrelated consent; restrictive
	 * transitions pass [kinds] so only narrowable records (`iab-tcf`) are carried
	 * and the others drop.
	 */
	private fun heldAdapterRecordsLocked(scope: Scope, kinds: Set<AdapterKind>? = null): List<ActAdapterRecord> =
		mirrorState.adapters[scope].entries
			.filter { kinds == null || it.key in kinds }
			.sortedBy { it.key.wire }
			.map { ActAdapterRecord(kind = it.key, version = it.value.version, nativeInput = it.value.nativeInput, output = it.value.output) }

	private fun signalApplications(
		state: SessionState,
		gpc: Boolean,
		policy: ResolvedPolicy,
	): List<Pair<String, List<SignalTargetBinding>>> {
		if (!gpc) return emptyList()
		val eligible = policy.signals.filter { binding ->
			val existing = state.signals.firstOrNull { it.activity == binding.activity && it.right == binding.right }
			existing == null || (existing.optedBackInAt != null && existing.absentAfterOptBackIn == true)
		}.map { SignalTargetBinding(activity = it.activity, right = it.right) }
			.sortedWith { a, b -> compareCodeUnits("${a.activity.wire}${a.right}", "${b.activity.wire}${b.right}") }

		val byRight = LinkedHashMap<String, MutableList<SignalTargetBinding>>()
		for (b in eligible) {
			byRight.getOrPut(b.right) { ArrayList() }.add(b)
		}
		return byRight.entries
			.sortedWith { a, b -> compareCodeUnits(a.key, b.key) }
			.map { it.key to it.value }
	}

	// -----------------------------------------------------------------------
	// State merging, legacy import & persistence

	private fun applyPendingLegacyImportLocked() {
		val legacy = legacyRecordsPendingImport ?: return
		val v = viewValue ?: return
		if (legacyImported) return
		val imported = importLegacyRecords(legacy, v.policy)
		val existingIds = importRestrictions.map { it.requestId }.toHashSet()
		if (recordValue.decisions.isEmpty()) {
			legacyDecisions.putAll(imported.legacyDecisions)
		}
		for (act in imported.restrictions) {
			if (act.requestId !in existingIds) {
				importRestrictions.add(act)
			}
		}
		if (legacy.noticeDismissedAt != null) {
			val at = formatIsoMillis(legacy.noticeDismissedAt)
			for (n in v.policy.notices) {
				if (n.scope == Scope.DEVICE && n.placement == NoticePlacement.FIRST_LAYER) {
					deliveredNotices.putIfAbsent(n.version, at)
				}
			}
		}
		legacyImported = true
		legacyRecordsPendingImport = null
	}

	private fun ofScope(state: V3State, scope: Scope): V3State =
		V3State(
			adapters = V3StateAdapters(
				device = if (scope == Scope.DEVICE) state.adapters.device else emptyList(),
				knownPerson = if (scope == Scope.KNOWN_PERSON) state.adapters.knownPerson else emptyList(),
			),
			grants = state.grants.filter { it.scope == scope },
			notices = state.notices.filter { it.scope == scope },
			objections = state.objections.filter { it.scope == scope },
			pendingOptBackIns = state.pendingOptBackIns.filter { it.scope == scope },
			refusals = state.refusals.filter { it.scope == scope },
			revision = state.revision,
			revisions = ScopeRevisions(
				device = if (scope == Scope.DEVICE) state.revisions.device else ROOT_REVISION,
				knownPerson = if (scope == Scope.KNOWN_PERSON) state.revisions.knownPerson else ROOT_REVISION,
			),
			rights = state.rights.filter { it.scope == scope },
			signals = state.signals.filter { it.scope == scope },
		)

	private fun commitStateLocked(state: V3State, identity: String?) {
		deviceState = ofScope(state, Scope.DEVICE)
		if (identity != null && identity == identityToken) {
			personState = ofScope(state, Scope.KNOWN_PERSON)
		}
		refreshServerLocked()
	}

	private fun refreshServerLocked() {
		val dev = deviceState
		val per = personState
		if (dev == null && per == null) {
			serverState = null
			return
		}
		val d = dev ?: V3State.empty()
		val p = per ?: V3State.empty()
		val devNum = revisionNumber(d.revision) ?: 0
		val perNum = revisionNumber(p.revision) ?: 0
		val rev = if (per != null && (dev == null || perNum > devNum)) p.revision else d.revision
		serverState = V3State(
			adapters = V3StateAdapters(device = d.adapters.device, knownPerson = p.adapters.knownPerson),
			grants = d.grants + p.grants,
			notices = d.notices + p.notices,
			objections = d.objections + p.objections,
			pendingOptBackIns = d.pendingOptBackIns + p.pendingOptBackIns,
			refusals = d.refusals + p.refusals,
			revision = rev,
			revisions = ScopeRevisions(device = d.revisions.device, knownPerson = p.revisions.knownPerson),
			rights = d.rights + p.rights,
			signals = d.signals + p.signals,
		)
	}

	private fun persistRecordLocked() {
		// As in TypeScript, the record is never written without a policy: a `/state` answer
		// stored then would read as a mirror, and a start-up run again would skip `/state`.
		val p = viewValue?.policy ?: return
		if (!hasStateToPersistLocked()) return
		val pendingIds = openActsLocked().map { it.command.requestId }.toHashSet()
		val currentDecisions = decisionsFromState(mirrorState, p, pendingIds, recordValue.decisions)
		val mergedDecisions = LinkedHashMap<String, StoredDecision>(legacyDecisions)
		mergedDecisions.putAll(currentDecisions)

		val deliveriesOut = LinkedHashMap<String, StoredDelivery>()
		for ((version, at) in deliveredNotices) {
			deliveriesOut[version] = StoredDelivery(version = version, at = at)
		}

		val signalsOut = LinkedHashMap<String, StoredSignal>()
		for (s in mirrorState.signals) {
			val key = "${s.activity.wire}|${s.right}|${s.scope.wire}"
			signalsOut[key] = StoredSignal(
				firstSeenAt = s.firstSeenAt,
				optedBackInAt = s.optedBackInAt,
				absentSinceOptBackIn = if (s.optedBackInAt != null) s.absentAfterOptBackIn == true else null,
			)
		}

		val now = clock.nowMs()
		val liftsOut = LinkedHashMap<String, StoredLiftEntry>()
		for ((k, mem) in lifts) {
			if (now - mem.at <= TWO_STEP_WINDOW_MS) {
				liftsOut[k] = StoredLiftEntry.Active(
					requestId = mem.requestId,
					at = mem.at,
					scope = mem.scope,
					actor = mem.actor,
					authority = mem.authority,
					observed = mem.observed,
					resultingRevision = mem.resultingRevision,
				)
			}
		}
		for ((reqId, at) in cancelledOptBackIns) {
			if (now - at <= TWO_STEP_WINDOW_MS) {
				liftsOut[reqId] = StoredLiftEntry.Cancelled(requestId = reqId, at = at)
			}
		}

		val v = viewValue
		val context = v?.let {
			StoredContext(
				artifact = it.hashes.artifact,
				policy = it.hashes.policy,
				release = it.hashes.release,
				config = it.hashes.config,
				issuedAt = it.resolution.at,
				ageBounds = it.ageBounds,
			)
		} ?: recordValue.context

		recordValue = StoredStateV4(
			v = 4,
			subject = StoredSubject(subjectId = subjectIdValue, externalId = externalId, identityProvider = identityProvider),
			property = config.property,
			revision = deviceState?.revision ?: ROOT_REVISION,
			context = context,
			decisions = mergedDecisions,
			server = deviceState,
			deliveries = deliveriesOut,
			objectionRoutes = deliveredRoutes.toList(),
			signals = signalsOut,
			hashes = StoredHashes(
				envelope = envelopes[Scope.DEVICE]?.hash ?: recordValue.hashes.envelope,
				templateSet = v?.hashes?.templateSet ?: recordValue.hashes.templateSet,
			),
			receipts = actReceipts.toMap(),
			imported = importRestrictions.toList(),
			legacyImported = legacyImported,
			lifts = liftsOut,
			events = events.toMap(),
		)
		if (writeStore(SessionStoreKeys.RECORD, recordValue.encode())) {
			unstoredClear.remove(SessionStoreKeys.RECORD)
			mintedSubject = false
			persistSubjectSlotLocked()
		}
	}

	private fun persistSubjectSlotLocked() {
		if (store == null || subjectIdValue.isBlank()) return
		// Keep com.inth.subject populated so SubjectPreservingStore preserves identity across keystore resets
		val raw = canonicalize(
			kotlinx.serialization.json.buildJsonObject {
				put("id", kotlinx.serialization.json.JsonPrimitive(subjectIdValue))
				externalId?.let { put("externalId", kotlinx.serialization.json.JsonPrimitive(it)) }
			},
		)
		if (readStore(InthStoreKeys.SUBJECT) != raw) {
			if (writeStore(InthStoreKeys.SUBJECT, raw)) unstoredClear.remove(InthStoreKeys.SUBJECT)
		} else {
			unstoredClear.remove(InthStoreKeys.SUBJECT)
		}
	}

	// -----------------------------------------------------------------------
	// Small helpers

	private fun confirmedRevisionsLocked(): ScopeRevisions =
		ScopeRevisions(
			device = deviceState?.revisions?.device ?: ROOT_REVISION,
			knownPerson = personState?.revisions?.knownPerson ?: ROOT_REVISION,
		)

	private fun currentObservedLocked(): Observed =
		Observed(revisions = confirmedRevisionsLocked(), pending = mirrorPending.toList())

	private fun belongsLocked(act: QueuedAct): Boolean =
		act.subjectId == subjectIdValue &&
			act.property == config.property &&
			act.localOnly == (transport == null)

	private fun mirrorableLocked(act: QueuedAct): Boolean =
		belongsLocked(act) &&
			(act.command.scope != Scope.KNOWN_PERSON || act.account == account)

	private fun sendableLocked(act: QueuedAct): Boolean =
		mirrorableLocked(act) &&
			(act.command.scope != Scope.KNOWN_PERSON || account != null)

	private fun sendAsLocked(act: QueuedAct): String? =
		if (act.account == null || act.account == account) account else null

	private fun openActs(): List<QueuedAct> = synchronized(stateLock) { openActsLocked() }

	private fun openActsLocked(): List<QueuedAct> =
		outbox.all().filter { isOpen(it) && belongsLocked(it) }

	private fun expectedRevisionForLocked(action: Action): String {
		val last = openActsLocked().lastOrNull(::mirrorableLocked)
		return if (last != null && (!isRestrictiveAction(action) || isRestrictive(last))) {
			"pending:${last.command.requestId}"
		} else {
			serverState?.revision ?: ROOT_REVISION
		}
	}

	private fun resolveExpectedLocked(expected: String, fallback: String): String {
		if (!expected.startsWith("pending:")) return expected
		val ref = expected.removePrefix("pending:")
		if (openActsLocked().any { it.command.requestId == ref }) return expected
		resulting[ref]?.let { return it }
		val seq = serverSeqOf(serverState, ref)
		return if (seq == null) fallback else "r$seq"
	}

	private fun needsBodyLocked(hash: String): Boolean =
		hash !in sentBodies && outbox.bodyOf(hash) != null

	private fun rejectActLocked(act: QueuedAct, code: String) {
		outbox.move(act.command.idempotencyKey, QueuedActStatus.REJECTED) { it.copy(code = code) }
		diagnostic("act-rejected", mapOf("code" to code, "idempotencyKey" to act.command.idempotencyKey))
	}

	private fun rememberStepOneLocked(act: QueuedAct, resultingRevision: String) {
		val cmd = act.command
		if (cmd.action != Action.OPT_BACK_IN || cmd.step != 1 || cmd.requestId in cancelledOptBackIns) return
		val key = liftKey(cmd.right.orEmpty(), cmd.scope)
		val mem = lifts[key] ?: LiftMemory(
			requestId = cmd.requestId,
			at = act.createdAt,
			scope = cmd.scope,
			actor = cmd.actor.type,
			authority = authorityForLocked(cmd.actor, cmd.scope),
			observed = act.observed,
		)
		if (mem.requestId == cmd.requestId) {
			mem.resultingRevision = resultingRevision
			lifts[key] = mem
		}
	}

	private fun decisionIds(command: V3WireCommand): List<String> =
		if (!command.decisions.isNullOrEmpty()) {
			command.decisions.map { d ->
				"decision|${d.operation}|${d.activity?.wire.orEmpty()}|${if (d.activity == null) "" else d.purpose.wire}|${command.scope.wire}"
			}
		} else {
			listOf("decision|${targetKey(command.target) ?: command.target}|||${command.scope.wire}")
		}

	private fun restrictionKeys(command: V3WireCommand): List<String> =
		when (command.action) {
			Action.REFUSE, Action.WITHDRAW -> decisionIds(command)
			Action.OBJECT -> listOf("object|${command.target}|${command.scope.wire}")
			Action.OPT_OUT, Action.LIMIT, Action.SIGNAL -> listOf("right|${command.target}|${command.scope.wire}")
			else -> emptyList()
		}

	private fun answeredKeys(command: V3WireCommand): List<String> =
		when (command.action) {
			Action.GRANT, Action.REFUSE, Action.WITHDRAW -> decisionIds(command)
			Action.OBJECT -> listOf("object|${command.target}|${command.scope.wire}")
			Action.OPT_OUT, Action.LIMIT, Action.SIGNAL -> listOf("right|${command.target}|${command.scope.wire}")
			Action.OPT_BACK_IN -> when {
				!command.target.startsWith("right:") -> listOf("object|${command.target}|${command.scope.wire}")
				command.step == 1 -> emptyList()
				else -> listOf("right|${command.target}|${command.scope.wire}")
			}
			else -> emptyList()
		}

	private fun ofAccount(act: QueuedAct, keys: List<String>): List<String> =
		if (act.command.scope == Scope.KNOWN_PERSON) keys.map { "$it|${act.account.orEmpty()}" } else keys

	private fun answeredAllLocked(act: QueuedAct): Boolean {
		if (act.status != QueuedActStatus.REJECTED || !isRestrictive(act)) return false
		val keys = ofAccount(act, restrictionKeys(act.command))
		val known = act.answered.orEmpty().toHashSet()
		return keys.isNotEmpty() && keys.all { it in known }
	}

	private fun dropSupersededRejectionsLocked() {
		val all = outbox.all().filter(::belongsLocked)
		for ((index, rejected) in all.withIndex()) {
			if (rejected.status != QueuedActStatus.REJECTED || !isRestrictive(rejected)) continue
			val later = all.subList(index + 1, all.size)
				.filter { it.status == QueuedActStatus.ACKNOWLEDGED && it.effective == true }
			val answers = later.flatMap { ofAccount(it, answeredKeys(it.command)) }.toHashSet()
			val stored = rejected.answered.orEmpty().toHashSet()
			val keys = ofAccount(rejected, restrictionKeys(rejected.command))
			val heard = keys.filter { it in stored || it in answers }
			if (keys.isNotEmpty() && heard.size == keys.size) {
				outbox.remove(rejected.command.idempotencyKey)
			} else if (heard.size > stored.size) {
				outbox.update(rejected.command.idempotencyKey) { it.copy(answered = heard) }
			}
		}
	}

	/** The subject an answer is for now; see [SubjectEpoch]. */
	private fun epochLocked(): SubjectEpoch = SubjectEpoch(resets = resets, subjectId = subjectIdValue)

	/** Whether an answer for [epoch] still belongs: no [clear] and no new subject since it was asked. */
	private fun currentLocked(epoch: SubjectEpoch): Boolean =
		epoch.resets == resets && epoch.subjectId == subjectIdValue

	private fun liftKey(right: String, scope: Scope): String = "$right|${scope.wire}"

	private fun authorityForLocked(actor: ActorInfo, scope: Scope): String? {
		actor.authorization?.let { return "${it.kind.wire}:${it.ref}" }
		return if (scope == Scope.KNOWN_PERSON && identityToken != null) "account:$IDENTITY_TOKEN_REF" else null
	}

	/**
	 * The step one of [right] waiting for its confirmation, if any. Reads only: a
	 * memory the mirror no longer holds is forgotten by [recomputeLocked].
	 */
	private fun stepOneOfLocked(right: String, scope: Scope): LiftMemory? {
		val key = liftKey(right, scope)
		val mem = lifts[key]
		if (mem != null && liveStepOneLocked(mem)) {
			return mem
		}
		val pending = mirrorState.pendingOptBackIns.firstOrNull {
			it.right == right && it.scope == scope && it.requestId !in cancelledOptBackIns
		} ?: return null
		val queued = outbox.all().firstOrNull {
			it.command.requestId == pending.requestId && it.command.action == Action.OPT_BACK_IN && it.command.step == 1
		}
		return LiftMemory(
			requestId = pending.requestId,
			at = parseIsoToEpochMs(pending.at),
			scope = scope,
			actor = pending.actor,
			authority = pending.authority,
			observed = queued?.observed ?: Observed(
				revisions = confirmedRevisionsLocked(),
				pending = pending.observedPending.toList(),
			),
			resultingRevision = resulting[pending.requestId],
		)
	}

	private fun liveStepOneLocked(mem: LiftMemory): Boolean =
		mem.requestId !in cancelledOptBackIns && mirrorState.pendingOptBackIns.any { it.requestId == mem.requestId }

	private fun resolveStepTwoRevision(memory: LiftMemory): String? {
		val needsFlush: Boolean
		synchronized(stateLock) {
			val open = openActsLocked()
			val stepOneOpen = open.any { it.command.requestId == memory.requestId && it.command.step == 1 }
			if (stepOneOpen) {
				if (open.lastOrNull()?.command?.requestId == memory.requestId) {
					return "pending:${memory.requestId}"
				}
				needsFlush = transport != null
			} else {
				needsFlush = false
			}
		}
		if (needsFlush) runFlushQuietly()
		synchronized(stateLock) {
			memory.resultingRevision?.let { return it }
			resulting[memory.requestId]?.let { return it }
			val stepOneOpen = openActsLocked().any { it.command.requestId == memory.requestId && it.command.step == 1 }
			return if (stepOneOpen) {
				mirrorState.pendingOptBackIns.firstOrNull { it.requestId == memory.requestId }?.resultingRevision
			} else {
				null
			}
		}
	}

	private fun pendingOptBackInsLocked(scope: Scope): List<PendingOptBackInRequest> {
		val p = viewValue?.policy ?: return emptyList()
		val env = envelopeForLocked(scope)
		val now = clock.nowMs()
		val out = ArrayList<PendingOptBackInRequest>()
		for (definition in p.rights) {
			val mem = stepOneOfLocked(definition.id, scope) ?: continue
			if (now - mem.at > TWO_STEP_WINDOW_MS) continue
			val control = env?.controls?.filterIsInstance<Control.RightLink>()?.firstOrNull { definition.id in it.rights }
			out.add(
				PendingOptBackInRequest(
					requestId = mem.requestId,
					control = control?.id,
					right = definition.id,
					scope = scope,
					expiresAt = formatIsoMillis(mem.at + TWO_STEP_WINDOW_MS),
				),
			)
		}
		return out
	}

	private fun confirmationOf(control: Control, memory: LiftMemory): ConfirmationRequired =
		ConfirmationRequired(
			control = control.id,
			step = 2,
			requestId = memory.requestId,
			expiresAt = formatIsoMillis(memory.at + TWO_STEP_WINDOW_MS),
		)

	private fun viewAtPressLocked(): PressedView =
		PressedView(
			policy = viewValue?.hashes?.policy,
			templateSet = viewValue?.hashes?.templateSet,
			language = viewValue?.wording?.language,
			account = account,
			resets = resets,
			subjectId = subjectIdValue,
		)

	private fun stillViewedLocked(viewed: PressedView): Boolean =
		viewValue?.hashes?.policy == viewed.policy &&
			viewValue?.hashes?.templateSet == viewed.templateSet &&
			viewValue?.wording?.language == viewed.language &&
			account == viewed.account &&
			subjectIdValue == viewed.subjectId &&
			resets == viewed.resets

	private fun stillViewedLocked(seen: SessionCapture): Boolean =
		stillViewedLocked(
			PressedView(
				policy = seen.policy,
				templateSet = seen.templateSet,
				language = seen.language,
				account = seen.account,
				resets = seen.resets,
				subjectId = seen.subjectId,
			),
		)

	private fun captureLocked(
		actor: ActorInfo,
		scope: Scope,
		env: Envelope? = envelopeForLocked(scope),
	): SessionCapture? {
		if (env == null) return null
		val restrictions = LinkedHashSet<String>()
		for (id in restrictionIdsOf(mirrorState)) {
			restrictions.add(id)
			events[id]?.let { restrictions.add(it) }
		}
		val vp = viewAtPressLocked()
		return SessionCapture(
			envelope = env,
			expected = expectedRevisionForLocked(Action.GRANT),
			observed = envelopeObserved[env] ?: currentObservedLocked(),
			restrictions = restrictions.toList(),
			policy = vp.policy,
			templateSet = vp.templateSet,
			language = vp.language,
			account = vp.account,
			authority = authorityForLocked(actor, scope),
			subjectId = vp.subjectId,
			resets = vp.resets,
		)
	}

	private fun restrictionIdsOf(state: SessionState): List<String> {
		val out = ArrayList<String>()
		for (r in state.refusals) out.add(r.requestId)
		for (r in state.cleared.refusals) out.add(r.requestId)
		for (o in state.objections) out.add(o.requestId)
		for (o in state.cleared.objections) out.add(o.requestId)
		for (r in state.rights) out.add(r.requestId)
		for (r in state.cleared.rights) out.add(r.requestId)
		for (s in state.signals) out.add("signal:${s.activity.wire}|${s.right}|${s.scope.wire}|${s.firstSeenAt}")
		return out
	}

	private fun overtakenLocked(
		drafts: List<ActDraft>,
		seen: SessionCapture,
		ctx: BuildContext,
	): Boolean {
		val p = viewValue?.policy ?: return true
		val viewed = PressedView(seen.policy, seen.templateSet, seen.language, seen.account, seen.resets, seen.subjectId)
		if (!stillViewedLocked(viewed) || seen.authority != authorityForLocked(ctx.actor, ctx.scope)) {
			return true
		}
		val shown = seen.restrictions.toHashSet()
		fun unseen(id: String): Boolean {
			val req = events[id]
			return id !in shown && (req == null || req !in shown)
		}
		val revision = mirrorState.revisions[ctx.scope]
		return drafts.any { draft ->
			if (!isExpandingAction(draft.action) || draft.step == 2) return@any false
			val cmd = V3WireCommand(
				kind = commandKind(draft.action, draft.target, draft.control),
				action = draft.action,
				target = draft.target,
				scope = ctx.scope,
				idempotencyKey = "view-check",
				requestId = "view-check",
				expectedRevision = revision,
				occurredAt = clock.now(),
				actor = ctx.actor,
				decisions = draft.decisions,
				right = draft.right,
				step = draft.step,
				signal = if (draft.bindings != null) SignalKind.GPC else null,
				bindings = draft.bindings,
			)
			localActs(cmd, ActCapture(currentObservedLocked(), emptyList()), revision).any { act ->
				coveringRestrictions(mirrorState, act, p).any { r -> unseen(r.id) }
			}
		}
	}

	private fun labelSlot(control: Control?): String =
		when {
			control is Control.NoticeAtCollectionLink -> "noticeAtCollection.title"
			control?.id == "links:settings" -> "settingsLink.label"
			control != null -> "control.${control.id}"
			else -> "control."
		}

	private fun wordingForLocked(controlId: String, env: Envelope): V3CommandWording? {
		val wording = viewValue?.wording ?: return null
		val ctrl = findControl(env, controlId)
		val own = if (ctrl != null) labelSlot(ctrl) else "control.$controlId"
		return V3CommandWording(
			codeLabels = emptyList(),
			language = wording.language,
			slots = wording.slots.map { it.slot }.filter { it.startsWith("firstLayer.") || it == own },
			templateSet = wording.templateSet,
			variables = emptyMap(),
		)
	}

	private fun slotTextLocked(slot: String): SessionSlotText? {
		val row = viewValue?.wording?.slots?.firstOrNull { it.slot == slot } ?: return null
		return try {
			val fmt = formatWording
			val text = if (fmt != null) {
				fmt(row.text, emptyMap(), row.lang)
			} else {
				substituteWording(row.text, emptyMap())
			}
			SessionSlotText(text = text, locked = row.locked, lang = row.lang)
		} catch (error: Exception) {
			diagnostic("wording-invalid", mapOf("slot" to slot, "error" to error))
			null
		}
	}

	private fun substituteWording(template: String, variables: Map<String, V3WordingVariable>): String {
		val regex = Regex("""\{\s*[^\s,{}]+\s*\}""")
		val replaced = regex.replace(template) { m ->
			val name = m.value.substring(1, m.value.length - 1).trim()
			when (val v = variables[name]) {
				null -> throw IllegalArgumentException("No variable '$name'")
				is V3WordingVariable.Text -> v.value
				is V3WordingVariable.Count -> v.value.toString()
				is V3WordingVariable.Date -> v.formatted
			}
		}
		if ('{' in replaced || '}' in replaced) {
			throw IllegalArgumentException("Needs the ICU formatter")
		}
		return Normalizer.normalize(replaced, Normalizer.Form.NFC)
	}

	private fun lockedTextMissingLocked(control: Control): Boolean {
		if (!control.locked) return false
		val wording = viewValue?.wording ?: return true
		val titles = (control as? Control.RightLink)?.titles
		if (titles != null && (wording.language in titles || wording.default in titles)) return false
		return slotTextLocked(labelSlot(control)) == null
	}

	private fun showsLockedTextLocked(env: Envelope, pressed: Control?, surface: ControlLayer): Boolean {
		val onSurface = if (pressed is Control.NoticeAtCollectionLink) {
			listOf(pressed)
		} else {
			env.controls.filter { it.layer == surface }
		}
		return onSurface.none(::lockedTextMissingLocked)
	}

	private fun noteDeliveredLocked(
		env: Envelope,
		pressed: Control?,
		surface: ControlLayer = pressed?.layer ?: ControlLayer.FIRST,
	) {
		if (!showsLockedTextLocked(env, pressed, surface)) return
		val at = clock.now()
		if (pressed is Control.ObjectionSwitch) {
			deliveredRoutes.add(pressed.operation)
		}
		val notices = viewValue?.policy?.notices.orEmpty()
		val linked = notices.filter { it.placement == NoticePlacement.PERSISTENT_LINK }.map { it.version }.toHashSet()
		val settingsLink = notices.filter { it.id == SETTINGS_LINK_NOTICE }.map { it.version }.toHashSet()
		val shownAck = env.controls.filterIsInstance<Control.Acknowledge>().firstOrNull()?.notice?.version
		val predicate: (String) -> Boolean = when {
			pressed is Control.NoticeAtCollectionLink -> { n -> n in linked && n !in settingsLink }
			surface == ControlLayer.FIRST && pressed?.group != "links" -> { n -> n == shownAck || n !in linked }
			else -> return
		}
		for (n in env.notices) {
			if (predicate(n)) deliveredNotices.putIfAbsent(n, at)
		}
	}

	private fun noticeForLocked(env: Envelope, scope: Scope, requested: String?): Pair<String, String>? {
		val notices = viewValue?.policy?.notices?.filter { it.scope == scope }.orEmpty()
		if (requested != null) {
			val match = notices.firstOrNull { it.id == requested }
			return match?.let { it.id to it.version }
		}
		val ack = env.controls.filterIsInstance<Control.Acknowledge>().firstOrNull()
		if (ack != null) return ack.notice.id to ack.notice.version
		val shown = notices.firstOrNull { it.placement == NoticePlacement.FIRST_LAYER } ?: notices.firstOrNull()
		return shown?.let { it.id to it.version }
	}

	private fun findControl(env: Envelope, id: String): Control? =
		env.controls.firstOrNull { it.id == id }

	private fun isControlDisabled(control: Control): Boolean =
		when (control) {
			is Control.OperationSwitch -> control.disabled
			is Control.SeparateSwitch -> control.disabled
			is Control.ConsentStep -> control.disabled
			else -> false
		}

	private fun wrongActor(required: Actor, actor: ActorInfo): PressFailure? =
		when {
			required == Actor.GUARDIAN && actor.type != ActorType.GUARDIAN -> PressFailure.NEEDS_GUARDIAN
			required == Actor.SELF && actor.type != ActorType.SUBJECT -> PressFailure.NEEDS_SELF
			else -> null
		}

	private fun ageHeldLocked(): Boolean {
		val v = viewValue ?: return false
		if (transport != null && initAgeKey == ageKey(age)) return false
		val cell = if (age is AgeInput.Unknown) AgeInput.Unknown else ageCell(age, v.ageBounds)
		return ageKey(cell) != ageKey(v.policy.age.input)
	}

	private fun ageKey(input: AgeInput): String =
		when (input) {
			AgeInput.Unknown -> "unknown"
			is AgeInput.Range -> "${input.atLeast?.toString().orEmpty()}-${input.below?.toString().orEmpty()}"
		}

	private fun shownAgeParam(view: PolicyView): String =
		encodeAgeParam(view.resolution.age.input)

	private fun readGpcSafe(): Boolean =
		try {
			config.readGpc()
		} catch (_: Exception) {
			false
		}

	private fun importAnswered(server: V3State?, act: Act): Boolean {
		if (server == null) return false
		val keys = when (val t = act.target) {
			is CommandTarget.Operations -> t.operations
			is CommandTarget.Purposes -> t.purposes.map(::syntheticKey)
			is CommandTarget.Right -> listOf("right:${t.right}")
			else -> emptyList()
		}
		return keys.all { key ->
			if (key.startsWith("right:")) {
				server.rights.any { "right:${it.right}" == key }
			} else {
				server.refusals.any { it.operation == key } ||
					server.grants.any { g ->
						g.operation == key && g.activity == null && compareInstants(g.at, act.occurredAt) > 0
					}
			}
		}
	}

	private fun narrowImport(policy: ResolvedPolicy, server: V3State?, act: Act): Act {
		val t = act.target
		if (server == null || act.action != Action.REFUSE || t !is CommandTarget.Purposes) return act
		val later = server.grants
			.filter { it.activity == null && compareInstants(it.at, act.occurredAt) > 0 }
			.map { it.operation }
			.toHashSet()
		val ofPurpose = policy.operations.filter { o -> !o.synthetic && o.purposes.any { it in t.purposes } }
		if (ofPurpose.none { it.key in later }) return act
		return act.copy(
			target = CommandTarget.Operations(ofPurpose.filter { it.key !in later }.map { it.key }),
		)
	}

	private fun markPoliciesUnconfiguredLocked(route: String, error: ConsentRequestError) {
		val first = !policiesUnconfigured
		phaseMachine.send(PhaseEvent.UNCONFIGURED)
		if (first) {
			diagnostic("policies-not-configured", mapOf("route" to route, "status" to error.status, "code" to error.code))
		}
	}

	private fun clearIdentityStateLocked() {
		stateSeq += 1
		identityToken = null
		account = null
		personState = null
		awaiting.remove(Scope.KNOWN_PERSON)
		lifts.entries.removeAll { it.value.scope == Scope.KNOWN_PERSON }
		refreshServerLocked()
	}

	private fun tryRefreshIdentityToken(failedToken: String?): String? {
		val handler = synchronized(stateLock) {
			val h = onIdentityTokenExpiredHandler
			if (h == null || failedToken == null || disposed || identityToken != failedToken) {
				null
			} else {
				h
			}
		} ?: return null

		val next = try {
			handler()
		} catch (error: Exception) {
			diagnostic("identity-token-refresh-failed", error)
			return null
		}

		return synchronized(stateLock) {
			if (disposed || identityToken != failedToken || next.isNullOrEmpty()) {
				return@synchronized null
			}
			val nextAccount = accountOf(next)
			if (nextAccount != account && personState != null) {
				personState = V3State.empty().copy(revision = personState!!.revision)
				refreshServerLocked()
			}
			identityToken = next
			account = nextAccount
			next
		}
	}

	private fun failIdentityTokenLocked(error: ConsentRequestError) {
		clearIdentityStateLocked()
		diagnostic(
			"identity-token-invalid",
			mapOf("code" to error.code, "status" to error.status),
		)
	}

	private fun markKnownPersonUnavailableLocked(error: ConsentRequestError) {
		knownPersonUnavailable = true
		clearIdentityStateLocked()
		diagnostic("known-person-not-available", error)
	}

	private fun rotateDeadSubjectLocked(error: ConsentRequestError) {
		val previous = subjectIdValue
		val next = config.uuid()
		subjectIdValue = next
		mintedSubject = false
		serverState = null
		deviceState = null
		personState = null
		stateConfirmed = true
		awaiting.clear()
		importRestrictions.clear()
		legacyDecisions.clear()
		deliveredNotices.clear()
		deliveredRoutes.clear()
		lifts.clear()
		cancelledOptBackIns.clear()
		receipts.clear()
		actReceipts.clear()
		resulting.clear()
		events.clear()
		recordValue = StoredStateV4.empty().copy(
			subject = StoredSubject(subjectId = next),
			property = config.property,
			legacyImported = true,
		)
		writeStore(SessionStoreKeys.RECORD, null)
		writeStore(
			InthStoreKeys.SUBJECT,
			canonicalize(kotlinx.serialization.json.buildJsonObject { put("id", kotlinx.serialization.json.JsonPrimitive(next)) }),
		)
		diagnostic("subject-conflict", mapOf("previousSubjectId" to previous, "subjectId" to next, "code" to error.code))
	}

	private fun reportInitFailureLocked(error: Exception) {
		if (isPoliciesUnconfiguredError(error)) {
			markPoliciesUnconfiguredLocked("init", error as ConsentRequestError)
		} else {
			diagnostic("init-failed", error)
		}
	}

	private fun isIdentityTokenError(e: Exception): Boolean =
		e is ConsentRequestError &&
			e.status == 401 &&
			(e.code == "identity_token_invalid" || e.code == "identity_token_required" || e.code == null)

	private fun isStaleViewError(e: Exception): Boolean =
		e is ConsentRequestError && e.status == 422 && e.reason == "stale-view"

	private fun isKnownPersonUnavailableError(e: Exception): Boolean =
		e is ConsentRequestError && e.status == 422 && e.reason == "known-person-not-available"

	private fun isPoliciesUnconfiguredError(e: Exception): Boolean =
		e is ConsentRequestError && e.status == 404

	private fun isSubjectConflictError(e: Exception): Boolean =
		e is ConsentRequestError && e.status == 409 && e.code == "subject_conflict"

	private fun isIdentityConflictError(e: Exception): Boolean =
		e is ConsentRequestError && e.status == 409 && e.code == "identity_conflict"

	private fun isKeyConflictError(e: Exception): Boolean =
		e is ConsentRequestError && e.status == 409 && e.code == "conflict"

	private fun isRetryableStateError(e: Exception): Boolean =
		e !is ConsentRequestError || e.status >= 500 || e.status == 408 || e.status == 429

	private fun currentSessionViewLocked(): SessionView? {
		if (disposed) return null
		return SessionView(
			status = statusValue,
			contract = 2,
			revision = serverState?.revision ?: ROOT_REVISION,
			pending = openActsLocked().size,
			firstLayer = currentFirstLayerLocked(),
			policy = viewValue?.hashes?.policy,
			held = ageHeldLocked(),
		)
	}

	/**
	 * Tells listeners [view], after the change it shows committed. Never under [stateLock]
	 * (a listener may take the app's own lock, which another thread may hold while it
	 * waits for this session), and never while this thread holds the send claim: those
	 * views wait for [releaseSender]. A listener that throws is reported and the others
	 * still hear the change.
	 */
	private fun notifyListeners(view: SessionView?) {
		if (view == null || disposed) return
		// Tests run with assertions on: a listener called under the state lock fails them.
		assert(!Thread.holdsLock(stateLock)) { "Session listeners must not run under the state lock" }
		if (sender.heldByCurrentThread()) {
			deferredViews.get().add(view)
			return
		}
		for (listener in listeners) {
			try {
				listener(view)
			} catch (error: Exception) {
				diagnostic("listener-failed", error)
			}
		}
	}

	private fun diagnostic(code: String, detail: Any?) {
		try {
			config.onDiagnostic(code, detail)
		} catch (_: Exception) {
			// Diagnostics never fail consent operations
		}
	}

	private fun readStore(key: String): String? =
		try {
			store?.read(key)
		} catch (_: Exception) {
			null
		}

	/** True when storage holds [value] at [key]; a refused write is reported, never taken for stored. */
	private fun writeStore(key: String, value: String?): Boolean {
		val stored = storeWriter.write(key, value)
		if (!stored) diagnostic("storage-write-failed", key)
		return stored
	}

	/**
	 * A [clear] whose deletes storage refused: deletes them again. Until then the old
	 * record, subject or queue would come back on the next launch. A record or subject
	 * written since replaces the old one and needs no delete.
	 */
	private fun retryClearLocked() {
		if (unstoredClear.isEmpty()) return
		val it = unstoredClear.iterator()
		while (it.hasNext()) {
			val key = it.next()
			val stored = if (key == SessionStoreKeys.OUTBOX) outbox.persist() else writeStore(key, null)
			if (stored) it.remove()
		}
	}
}

/** `necessary` plus [purposes], deduplicated and sorted, as `canonicalChoicePurposes` in `choice-purposes.model.ts`. */
internal fun canonicalChoicePurposes(purposes: List<Purpose>): List<Purpose> =
	(purposes + Purpose.NECESSARY).distinct().sortedBy { it.wire }
