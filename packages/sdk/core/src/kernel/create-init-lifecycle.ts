/**
 * The init lifecycle: everything that starts the kernel in a browser and
 * keeps it current over time.
 *
 * - `start()` marks the lifecycle started (once: browser GPC detection) and
 *   arms the deadline timer. `init()` and `hydrate()` call it; construction
 *   never does.
 * - `init()` runs one attempt against the transport, folds the complete
 *   `/v1/consent/init` response into one commit, and on failure applies the safe
 *   fallback and schedules a retry with exponential backoff and jitter.
 *   A 402 (payment required) is not retried.
 *   Every explicit `init()` fences older attempts: a response that resolves
 *   after a newer `init()` started applies nothing. Records the response
 *   carries apply only when the records generation, subject and user are
 *   still the ones the request was made for.
 * - The deadline timer re-evaluates when `snapshot.nextDeadline` passes.
 *   The runtime calls `armDeadline()` whenever a commit moves the deadline,
 *   so writers never re-arm by hand.
 * - One `visibilitychange` listener serves both the deadline (re-evaluate
 *   on resume, since background timers are throttled) and a retry that came
 *   due while the page was hidden. One `online` listener retries init and
 *   replays the save outbox. Both are installed only while needed.
 * - `dispose()` stops retries, the timer and the listeners. An explicit
 *   `init()` re-arms everything; `hydrate()` re-arms the timer only.
 */
import { readPolicyResolutionWire } from '@inth/sdk-schema/types';
import type { PolicyResolution } from '@inth/sdk-schema/types';
import type { Translations } from '@inth/sdk-translations';
import { deepMergeTranslations } from '@inth/sdk-translations';

import type {
	ConsentSnapshot,
	InitContext,
	InitResponse,
	InitResult,
	KernelConfig,
	KernelIABState,
	KernelTranslations,
	KernelTransport,
	OptOutAnswer,
} from '../consent-kernel.model';
import { ownScriptRegistry } from '../libs/freeze-data.model';
import { isProductionBuild } from '../libs/is-production';
import { hasGlobalPrivacyControlSignal } from '../libs/read-global-privacy-control';
import { runFSM } from '../libs/run-fsm';
import type { StateScope } from '../libs/run-fsm';
import { resolveVendors, withoutManifestVendors } from '../libs/vendors';
import { isRegistryUnavailable } from '../modules/script-loader/remembered-registry.store';
import type { RecordIssue } from '../session/legacy-read/record-validation.model';
import { applyTranslationOverrides } from '../translations';
import type { TranslationOverrides } from '../translations';
import { createFSM } from '../vendor/xstate-fsm';
import type {
	AccountConsentLayer,
	BrowserConsentRecords,
} from './account-layer';
import type { KernelRuntime } from './create-runtime';
import type { SnapshotPatch } from './kernel-patch.model';
import {
	foldServerRecords,
	syncAdoptedServerOptOutReceipt,
} from './kernel-records.model';
import { DEFAULT_IAB } from './kernel-snapshot.model';
import { validateHydrationRecords } from './record-validation.model';
import type { SaveOutbox } from './save-outbox';

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BASE_DELAY_MS = 1000;
const DEFAULT_MAX_DELAY_MS = 30_000;
/** Longest delay `setTimeout` honors without overflowing to zero. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

interface InitRetryPolicy {
	maxAttempts: number;
	baseDelayMs: number;
	maxDelayMs: number;
}

const normalizeNonNegativeNumber = function normalizeNonNegativeNumber(
	value: number | undefined,
	fallback: number
): number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? value
		: fallback;
};

const resolveInitRetryPolicy = function resolveInitRetryPolicy(
	config: KernelConfig['initRetry']
): InitRetryPolicy | null {
	if (config === false) {
		return null;
	}

	return {
		baseDelayMs: normalizeNonNegativeNumber(
			config?.baseDelayMs,
			DEFAULT_BASE_DELAY_MS
		),
		maxAttempts: Math.max(
			1,
			Math.floor(
				normalizeNonNegativeNumber(config?.maxAttempts, DEFAULT_MAX_ATTEMPTS)
			)
		),
		maxDelayMs: normalizeNonNegativeNumber(
			config?.maxDelayMs,
			DEFAULT_MAX_DELAY_MS
		),
	};
};

const getRetryDelay = function getRetryDelay(
	policy: InitRetryPolicy,
	attempt: number
): number {
	const exponentialDelay = policy.baseDelayMs * 2 ** (attempt - 1);
	const cappedDelay = Math.min(exponentialDelay, policy.maxDelayMs);
	const jitterMultiplier = 0.5 + Math.random() * 0.5;
	return Math.floor(cappedDelay * jitterMultiplier);
};

/**
 * Whether a failed init is worth retrying soon. A backend that answered
 * 402 wants payment first, which seconds of backoff will not bring.
 */
const isRetryableInitFailure = function isRetryableInitFailure(
	error: unknown
): boolean {
	return (error as { status?: unknown } | null)?.status !== 402;
};

const warnInitFailure = function warnInitFailure(
	nextRetryMs: number | null,
	error: unknown
): void {
	if (isProductionBuild()) {
		return;
	}

	const retryMessage =
		nextRetryMs === null
			? 'No retry is scheduled.'
			: `A retry is scheduled in ${nextRetryMs} ms.`;
	// The transport's error carries the backend's own explanation, when it
	// gave one, such as a closed account or a rate limit.
	const cause = (error as { message?: unknown } | null)?.message;
	const detail = typeof cause === 'string' && cause ? `\n${cause}` : '';
	console.warn(
		`[inth] Backend/manifest init failed. The consent banner is withheld and optional categories stay denied. ${retryMessage}${detail}`
	);
};

const hasDocumentListeners = function hasDocumentListeners(): boolean {
	return (
		typeof document !== 'undefined' &&
		typeof document.addEventListener === 'function' &&
		typeof document.removeEventListener === 'function'
	);
};

const isDocumentVisible = function isDocumentVisible(): boolean {
	return (
		typeof document === 'undefined' || document.visibilityState !== 'hidden'
	);
};

/**
 * Patch that clears every policy-derived field for a transport failure
 * before the safe fallback applies. A stale permissive policy must not
 * survive a failed init.
 */
const failedResolutionPatch = function failedResolutionPatch(
	current: ConsentSnapshot,
	now: number
): SnapshotPatch {
	const patch: SnapshotPatch = {
		now,
		policySnapshotToken: null,
		resolution: { policy: null, reason: 'transport', status: 'failed' },
	};
	if (current.iab?.enabled) {
		patch.iab = { ...current.iab, enabled: false };
	}
	return patch;
};

/**
 * Merge incoming init translations over the snapshot's current ones.
 * Same-language responses deep-merge so omitted keys keep their copy; a
 * language switch replaces outright.
 */
const mergeInitTranslations = function mergeInitTranslations(
	current: Readonly<KernelTranslations> | null,
	incoming: KernelTranslations
): KernelTranslations {
	if (
		!current?.translations ||
		!incoming?.translations ||
		current.language !== incoming.language
	) {
		return incoming;
	}
	return {
		...incoming,
		translations: deepMergeTranslations(
			current.translations as Translations,
			incoming.translations as Partial<Translations>
		) as KernelTranslations['translations'],
	};
};

/**
 * The policy outcome a complete transport response carries, read through
 * the versioned policy reader. A missing contract fails safely.
 */
const readInitResolution = function readInitResolution(
	response: InitResponse
): PolicyResolution {
	if (Object.hasOwn(response, 'policyResolution')) {
		return readPolicyResolutionWire(response.policyResolution);
	}
	return { policy: null, reason: 'invalid-payload', status: 'failed' };
};

/**
 * The patch for a complete init response, plus the issues of records it
 * refused. A complete init at least finalizes the resolution and the
 * provisional flag.
 *
 * `translationOverrides` are the app's code-level messages. They apply on
 * top of the response's copy for its language, so a backend supplies the
 * base and the app's keys still win.
 */
// oxlint-disable-next-line complexity -- One pass over every response field keeps the fold order visible.
const foldInitResponse = function foldInitResponse(
	current: ConsentSnapshot,
	response: InitResponse,
	now: number,
	translationOverrides?: TranslationOverrides,
	browser?: BrowserConsentRecords,
	activeAccount?: AccountConsentLayer | null
): {
	incomingServerOptOut: OptOutAnswer | null;
	nextAccount?: AccountConsentLayer;
	patch: SnapshotPatch;
	recordIssues: RecordIssue[] | null;
} {
	const patch: SnapshotPatch = { now, policyPending: false };

	if (response.resolvedOverrides) {
		patch.overrides = {
			...current.overrides,
			...response.resolvedOverrides,
		};
	}
	if (response.location !== undefined) {
		patch.location = response.location;
	}
	if (response.translations !== undefined) {
		patch.translations = response.translations
			? applyTranslationOverrides(
					mergeInitTranslations(current.translations, response.translations),
					translationOverrides
				)
			: response.translations;
	}
	if (response.branding !== undefined) {
		patch.branding = response.branding;
	}
	if (response.hosting !== undefined) {
		patch.hosting = response.hosting;
	}
	patch.unclaimed = response.unclaimed ?? null;
	// Set unless the registry was unavailable (with no list beside it):
	// an init without a list means the backend has none now, so a list a
	// prefetch or cache carried must not outlive it. When the backend
	// could not read the registry, keep any list the kernel already holds,
	// or store the `{ unavailable: true }` marker when it holds none yet
	// so the script loader can read the browser's remembered list.
	if (
		!isRegistryUnavailable(response.scriptRegistry) ||
		current.scriptRegistry === null
	) {
		patch.scriptRegistry = ownScriptRegistry(response.scriptRegistry);
	}

	const resolution = readInitResolution(response);
	patch.resolution = resolution;
	patch.policySnapshotToken =
		resolution.status === 'matched'
			? (response.policySnapshotToken ?? null)
			: null;

	let nextIab: KernelIABState | null | undefined;
	if (
		response.gvlReference !== undefined ||
		response.gvl !== undefined ||
		response.customVendors !== undefined ||
		response.adTechProviders !== undefined ||
		response.cmpId !== undefined
	) {
		const baseline = current.iab ?? DEFAULT_IAB;
		nextIab = {
			...baseline,
			cmpId: response.cmpId === undefined ? baseline.cmpId : response.cmpId,
			customVendors:
				response.customVendors === undefined
					? baseline.customVendors
					: response.customVendors,
			gvl: response.gvl === undefined ? baseline.gvl : response.gvl,
			gvlReference:
				response.gvl === undefined
					? baseline.gvlReference
					: response.gvlReference,
		};
		// Absent keeps the providers held, as for custom vendors.
		if (response.adTechProviders !== undefined) {
			nextIab.adTechProviders = response.adTechProviders;
		}
		if (response.gvlReference !== undefined) {
			nextIab.gvl = response.gvl ?? null;
			nextIab.gvlReference = response.gvlReference;
		}
		// Server explicitly returned `gvl: null` → IAB disabled for this request.
		if (response.gvlReference) {
			nextIab.enabled = true;
		} else if (response.gvl === null) {
			nextIab.enabled = false;
		}
	}
	if (resolution.status !== 'matched') {
		const baseline = nextIab ?? current.iab;
		if (baseline?.enabled) {
			nextIab = { ...baseline, enabled: false };
		}
	}
	if (nextIab !== undefined) {
		patch.iab = nextIab;
	}

	if (response.resolvedPrivacySignals?.gpc !== undefined) {
		patch.privacyDetected = response.resolvedPrivacySignals.gpc === true;
	}

	// Backend vendor declarations join whatever the client declared in code.
	// Presentation from code wins; the backend fills the gaps.
	if (
		response.vendors !== undefined ||
		response.vendorListVersion !== undefined
	) {
		// A new backend list replaces the previous one outright, so an edit or
		// removal on the backend lands; code and script declarations survive.
		const existing = current.vendors?.declared ?? [];
		const resolved = resolveVendors({
			existing:
				response.vendors === undefined
					? existing
					: withoutManifestVendors(existing),
			manifest: response.vendors ?? [],
		});
		// A replacement list carries its own version or none: the previous
		// label described the previous list. Only a version-only response
		// keeps the current declarations under a new label.
		const listVersion =
			response.vendorListVersion ??
			(response.vendors === undefined
				? (current.vendors?.listVersion ?? null)
				: null);
		patch.vendors =
			resolved.length === 0 && listVersion === null
				? null
				: { declared: resolved, listVersion };
	}

	let recordIssues: RecordIssue[] | null = null;
	let incomingServerOptOut: OptOutAnswer | null = null;
	let nextAccount: AccountConsentLayer | undefined;
	if (response.records) {
		const validated = validateHydrationRecords(response.records, now);
		if (validated.ok === true) {
			// Server receipts merge by newest confirmation per category so a
			// local action made before init resolved is never overwritten.
			const foldedRecords = foldServerRecords(
				current,
				validated.records,
				now,
				browser,
				activeAccount ?? null
			);
			Object.assign(patch, foldedRecords.patch);
			({ nextAccount } = foldedRecords);
			incomingServerOptOut = validated.records.optOut ?? null;
			// Adopting stored records is not the visitor's choice: a dialog they
			// opened while init was in flight stays open until they save.
			if (current.activeUI === 'dialog') {
				patch.activeUI = 'dialog';
			}
		} else {
			recordIssues = validated.issues;
		}
	}
	if (response.subjectId !== undefined) {
		const subject =
			patch.subject === undefined ? current.subject : patch.subject;
		patch.subject = { ...subject, subjectId: response.subjectId };
	}

	return { incomingServerOptOut, nextAccount, patch, recordIssues };
};

export interface InitLifecycleOptions {
	runtime: KernelRuntime;
	transport: KernelTransport | undefined;
	initRetry: KernelConfig['initRetry'];
	/** App message overrides applied over every init response's copy. */
	translationOverrides?: KernelConfig['translationOverrides'];
	/** Replayed after every completed init and when the browser is online. */
	outbox: Pick<SaveOutbox, 'replay'>;
}

export interface InitLifecycle {
	init: () => Promise<InitResult>;
	/** See `InternalKernel.adoptInit`. */
	adopt: (response: InitResponse, afterStart: boolean) => void;
	/** See `InternalKernel.replaySaves`. */
	replaySaves: () => void;
	/**
	 * Mark the lifecycle started and arm the deadline timer. The first call
	 * reads the browser's GPC signal. Re-arms the timer after `dispose()`.
	 */
	start: () => void;
	/** Re-evaluate at `at` (default now) and re-arm the deadline timer. */
	refresh: (at?: number) => ConsentSnapshot;
	/** Install or re-arm the deadline timer from the current snapshot. */
	armDeadline: () => void;
	/** Replay the save outbox once the browser is back online. */
	retryWhenOnline: () => void;
	dispose: () => void;
}

/**
 * The lifecycle of one kernel.
 *
 * - `idle`: built, not started. Retries and the `online` listener may run.
 * - `live`: started. The deadline timer runs and init retries.
 * - `timerOnly`: hydrated again after `dispose()`. The deadline stays
 *   current, but init does not retry and saves do not replay. React
 *   StrictMode disposes and reuses the same kernel; only an explicit
 *   `init()` brings it back to `live`.
 * - `disposed`: nothing runs.
 *
 * `online` in context is whether the `online` listener is wanted.
 */
const lifecycleMachine = createFSM<
	{ online: boolean },
	| { type: 'start' }
	| { type: 'init' }
	| { type: 'dispose' }
	| { type: 'watchOnline' },
	Record<'disposed' | 'idle' | 'live' | 'timerOnly', unknown>
>({
	context: { online: false },
	initial: 'idle',
	states: {
		disposed: {
			on: { init: { target: 'live' }, start: { target: 'timerOnly' } },
		},
		idle: {
			on: {
				dispose: { context: { online: false }, target: 'disposed' },
				init: { target: 'live' },
				start: { target: 'live' },
				watchOnline: { context: { online: true } },
			},
		},
		live: {
			on: {
				dispose: { context: { online: false }, target: 'disposed' },
				watchOnline: { context: { online: true } },
			},
		},
		timerOnly: {
			on: { dispose: { target: 'disposed' }, init: { target: 'live' } },
		},
	},
});

/** Any state moves to `waiting` when a failed attempt schedules a retry. */
const toWaiting = ({
	event,
}: {
	event: { attempt: number; delayMs: number };
}): { context: { attempt: number; delayMs: number }; target: 'waiting' } => ({
	context: { attempt: event.attempt, delayMs: event.delayMs },
	target: 'waiting',
});

/**
 * The init retry of one kernel. `waiting` holds the backoff timer,
 * `hidden` waits for the page to be visible, and `running` owns one
 * attempt. Leaving a state cancels what it started, so an attempt a newer
 * `init()` replaced can no longer block the next retry.
 */
const retryMachine = createFSM<
	{ attempt: number; delayMs: number },
	| { type: 'schedule'; attempt: number; delayMs: number }
	| { type: 'due'; visible: boolean }
	| { type: 'settled' }
	| { type: 'cancel' },
	Record<'hidden' | 'idle' | 'running' | 'waiting', unknown>
>({
	context: { attempt: 0, delayMs: 0 },
	initial: 'idle',
	states: {
		hidden: {
			on: {
				cancel: { target: 'idle' },
				due: ({ event }) => (event.visible ? { target: 'running' } : undefined),
				schedule: toWaiting,
			},
		},
		idle: {
			on: {
				schedule: toWaiting,
			},
		},
		running: {
			on: {
				cancel: { target: 'idle' },
				schedule: toWaiting,
				settled: { target: 'idle' },
			},
		},
		waiting: {
			on: {
				cancel: { target: 'idle' },
				due: ({ event }) => ({ target: event.visible ? 'running' : 'hidden' }),
				schedule: toWaiting,
			},
		},
	},
});

/**
 * Create the init lifecycle of one kernel.
 */
export const createInitLifecycle = function createInitLifecycle({
	runtime,
	transport,
	initRetry,
	translationOverrides,
	outbox,
}: InitLifecycleOptions): InitLifecycle {
	const { getSnapshot, commit, emit } = runtime;
	const retryPolicy = resolveInitRetryPolicy(initRetry);
	// Bumped by every explicit `init()`. An attempt that resolves after a newer
	// init started is stale: it must not apply its response, touch retry
	// state, or start a replay. `dispose()` deliberately leaves the generation
	// alone so an in-flight init still lands when React StrictMode disposes
	// and reuses the same kernel without calling init again.
	let initGeneration = 0;
	// The generation an adopted answer fenced: an attempt it superseded
	// completes as the adopted answer did.
	let adoptedGeneration = -1;
	let gpcRead = false;
	// The `live` or `timerOnly` scope the deadline timer belongs to.
	let deadlineScope: StateScope | null = null;
	let cancelDeadline: (() => void) | null = null;
	let unwatchDeadline: (() => void) | null = null;

	const retriesOff = (): boolean =>
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		lifecycle.matches('timerOnly', 'disposed');

	const armDeadline = function armDeadline(): void {
		cancelDeadline?.();
		const scope = deadlineScope;
		if (!scope?.active) {
			return;
		}
		const deadline = getSnapshot().nextDeadline;
		// Background timers are throttled; re-evaluate on resume.
		if (
			deadline !== null &&
			unwatchDeadline === null &&
			hasDocumentListeners()
		) {
			unwatchDeadline = scope.listen(document, 'visibilitychange', () => {
				if (isDocumentVisible()) {
					// oxlint-disable-next-line no-use-before-define -- Listener callbacks reference each other.
					refresh();
				}
			});
		} else if (deadline === null && unwatchDeadline !== null) {
			unwatchDeadline();
			unwatchDeadline = null;
		}
		if (deadline === null) {
			return;
		}
		// Whole milliseconds, never below one: a deadline still in the future
		// must not fire a zero-delay timer that re-evaluates before it passes.
		const delay = Math.min(
			Math.max(Math.ceil(deadline - runtime.now()), 1),
			MAX_TIMER_DELAY_MS
		);
		// oxlint-disable-next-line no-use-before-define -- The timer callback re-evaluates.
		cancelDeadline = scope.setTimeout(() => refresh(), delay);
	};

	const refresh = function refresh(
		at: number = runtime.now()
	): ConsentSnapshot {
		commit({ now: at });
		armDeadline();
		return getSnapshot();
	};

	/**
	 * Replays the save outbox. A replay that cannot read the outbox store
	 * leaves the saves queued; the next init or `online` event tries again.
	 */
	const replayOutbox = async function replayOutbox(): Promise<void> {
		try {
			await outbox.replay();
		} catch {
			// Queued saves stay queued for the next replay.
		}
	};

	const onOnline = function onOnline(): void {
		void replayOutbox();
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		retry.send({ type: 'due', visible: isDocumentVisible() });
	};

	const enterStarted = function enterStarted(
		snapshot: { value: string; context: { online: boolean } },
		scope: StateScope
	): void {
		deadlineScope = scope;
		unwatchDeadline = null;
		if (!gpcRead) {
			gpcRead = true;
			if (hasGlobalPrivacyControlSignal()) {
				commit({ privacyDetected: true });
			}
		}
		armDeadline();
		if (snapshot.value === 'live') {
			// oxlint-disable-next-line no-use-before-define -- Shared with `idle`.
			listenOnline(snapshot, scope);
		}
	};

	const listenOnline = function listenOnline(
		snapshot: { context: { online: boolean } },
		scope: StateScope
	): void {
		if (
			snapshot.context.online &&
			typeof window !== 'undefined' &&
			typeof window.addEventListener === 'function'
		) {
			scope.listen(window, 'online', onOnline);
		}
	};

	const lifecycle = runFSM(lifecycleMachine, {
		idle: listenOnline,
		live: enterStarted,
		timerOnly: enterStarted,
	});

	const start = function start(): void {
		lifecycle.send({ type: 'start' });
	};

	const clearRetry = function clearRetry(): void {
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		retry.send({ type: 'cancel' });
	};

	const replaySaves = function replaySaves(): void {
		if (!retriesOff()) {
			void replayOutbox();
		}
	};

	const complete = function complete(result: InitResult): InitResult {
		emit({ result, type: 'command:init:completed' });
		return result;
	};

	/**
	 * The result of an attempt a newer one fenced: the adopted answer's
	 * success when an adoption fenced it, otherwise a failure.
	 */
	const superseded = function superseded(error: unknown): InitResult {
		return initGeneration === adoptedGeneration
			? { ok: true }
			: { error, ok: false };
	};

	/**
	 * Whether an init request sent from `requested` (records generation
	 * `recordsGeneration`, identification generation `identity`) still owns
	 * the visitor's stored records. A sign-in and sign-out while it was out
	 * leave the user `null` as before; the identification generation tells
	 * the two anonymous visits apart.
	 */
	const ownsRecords = function ownsRecords(
		requested: ConsentSnapshot,
		recordsGeneration: number,
		identity: number
	): boolean {
		const current = getSnapshot();
		return (
			recordsGeneration === runtime.getGeneration() &&
			identity === runtime.getIdentityVersion() &&
			requested.subject?.subjectId === current.subject?.subjectId &&
			requested.user === current.user
		);
	};

	const activeAccountOf = (
		current: ConsentSnapshot
	): AccountConsentLayer | null => {
		const accountBefore = runtime.getAccountLayer();
		return accountBefore !== null &&
			current.user !== null &&
			accountBefore.externalId === current.user.externalId
			? accountBefore
			: null;
	};

	const announceInit = (
		patch: SnapshotPatch,
		nextAccount: AccountConsentLayer | undefined,
		always: boolean
	): void => {
		if (nextAccount === undefined) {
			runtime.announce(patch, 'init:applied', always);
			return;
		}
		runtime.batch(() => {
			const changed = commit(patch, {
				accountLayer: nextAccount,
				accountLayerSource: 'stored',
			});
			if (changed || always) {
				emit({ snapshot: getSnapshot(), type: 'init:applied' });
			}
		});
	};

	const applyInitAnswer = (
		snapshot: ConsentSnapshot,
		recordsGeneration: number,
		identity: number,
		response: InitResponse
	): void => {
		const current = getSnapshot();
		const streamedUserRecordsMatch =
			snapshot.user === null &&
			current.user !== null &&
			response.records?.accountLayer?.externalId === current.user.externalId;
		// A streamed answer can carry the signed-in user's account records
		// for a request sent before identify(); those still belong here.
		const recordsAreCurrent =
			ownsRecords(snapshot, recordsGeneration, identity) ||
			(streamedUserRecordsMatch &&
				recordsGeneration === runtime.getGeneration() &&
				snapshot.subject?.subjectId === current.subject?.subjectId);
		// Policy can still resolve after clear or identification changes,
		// but the old request no longer owns this subject's stored records.
		const accepted = recordsAreCurrent
			? response
			: { ...response, records: undefined, subjectId: undefined };
		const browserBefore = runtime.getBrowserRecords();
		const folded = foldInitResponse(
			current,
			accepted,
			runtime.now(),
			translationOverrides,
			browserBefore,
			activeAccountOf(current)
		);
		if (folded.recordIssues && !isProductionBuild()) {
			console.warn(
				'[inth] Ignored invalid server records on init.',
				folded.recordIssues
			);
		}
		syncAdoptedServerOptOutReceipt(
			runtime,
			browserBefore.optOut,
			folded.incomingServerOptOut,
			folded.patch.optOut
		);
		announceInit(folded.patch, folded.nextAccount, snapshot.policyPending);
	};

	const runInitAttempt = async function runInitAttempt(
		attempt: number
	): Promise<InitResult> {
		emit({ type: 'command:init:started' });
		start();
		// One clock read: the impression stamped here and a local finalize
		// evaluate at the same instant.
		const startedAt = runtime.now();
		runtime.markLive(startedAt);

		if (!transport?.init) {
			// Finalize local init while preserving its precomputed resolution.
			runtime.announce(
				{ now: startedAt, policyPending: false },
				'init:applied'
			);
			const result = complete({ ok: true });
			replaySaves();
			return result;
		}

		const generation = initGeneration;
		const recordsGeneration = runtime.getGeneration();
		const identity = runtime.getIdentityVersion();
		try {
			const snapshot = getSnapshot();
			const ctx: InitContext = {
				overrides: snapshot.overrides,
				user: snapshot.user,
			};
			// A visitor with a stored choice is not shown the banner, so only
			// an undecided visitor counts toward the arm.
			if (snapshot.experiment && snapshot.explicitChoice === null) {
				ctx.experiment = {
					arm: snapshot.experiment.arm,
					id: snapshot.experiment.id,
				};
			}
			const response = await transport.init(ctx);
			if (generation !== initGeneration) {
				return complete(
					superseded(
						new Error('inth: init attempt superseded by a newer init()')
					)
				);
			}
			applyInitAnswer(snapshot, recordsGeneration, identity, response);
			clearRetry();
			const result = complete({ ok: true });
			replaySaves();
			return result;
		} catch (error) {
			if (generation !== initGeneration) {
				return complete(superseded(error));
			}
			emit({ command: 'init', error, type: 'command:error' });
			commit(failedResolutionPatch(getSnapshot(), runtime.now()));
			const nextRetryMs =
				retryPolicy &&
				attempt < retryPolicy.maxAttempts &&
				!retriesOff() &&
				isRetryableInitFailure(error)
					? getRetryDelay(retryPolicy, attempt)
					: null;
			emit({ attempt, error, nextRetryMs, type: 'init:failed' });
			warnInitFailure(nextRetryMs, error);
			if (nextRetryMs !== null) {
				// oxlint-disable-next-line no-use-before-define -- Retry and attempt call each other.
				scheduleRetry(attempt + 1, nextRetryMs);
			}
			return complete({ error, ok: false });
		}
	};

	const retry = runFSM(retryMachine, {
		hidden: (_snapshot, scope) => {
			if (hasDocumentListeners()) {
				scope.listen(document, 'visibilitychange', () => {
					retry.send({ type: 'due', visible: isDocumentVisible() });
				});
			}
		},
		running: ({ context }, scope) => {
			const run = async () => {
				try {
					await runInitAttempt(context.attempt);
				} finally {
					if (scope.active) {
						retry.send({ type: 'settled' });
					}
				}
			};
			void run();
		},
		waiting: ({ context }, scope) => {
			scope.setTimeout(() => {
				retry.send({ type: 'due', visible: isDocumentVisible() });
			}, context.delayMs);
		},
	});

	const retryWhenOnline = function retryWhenOnline(): void {
		lifecycle.send({ type: 'watchOnline' });
	};

	const scheduleRetry = function scheduleRetry(
		attempt: number,
		delayMs: number
	): void {
		if (retriesOff()) {
			return;
		}
		retryWhenOnline();
		retry.send({ attempt, delayMs, type: 'schedule' });
	};

	const init = function init(): Promise<InitResult> {
		if (getSnapshot().externalPermissions) {
			return Promise.resolve({ ok: true });
		}
		// An explicit init re-arms a disposed kernel. React StrictMode runs
		// effect cleanup (which disposes) and then re-mounts with the same
		// memoized kernel and calls init again; retries must work after that.
		lifecycle.send({ type: 'init' });
		initGeneration += 1;
		clearRetry();
		return runInitAttempt(1);
	};
	/**
	 * Apply an init response now, in place of the attempt that would have
	 * fetched it, and fence any attempt already in flight. Before the
	 * runtime starts it only commits, as construction would have, and
	 * `start()` then treats the kernel as built from that answer; once
	 * started it announces `init:applied` as a completed attempt does.
	 */
	const adopt = function adopt(
		response: InitResponse,
		afterStart: boolean
	): void {
		initGeneration += 1;
		adoptedGeneration = initGeneration;
		clearRetry();
		const current = getSnapshot();
		const browserBefore = runtime.getBrowserRecords();
		const folded = foldInitResponse(
			current,
			response,
			runtime.now(),
			translationOverrides,
			browserBefore,
			activeAccountOf(current)
		);
		syncAdoptedServerOptOutReceipt(
			runtime,
			browserBefore.optOut,
			folded.incomingServerOptOut,
			folded.patch.optOut,
			!afterStart
		);
		if (afterStart) {
			announceInit(folded.patch, folded.nextAccount, current.policyPending);
			replaySaves();
			return;
		}
		commit(
			folded.patch,
			folded.nextAccount === undefined
				? undefined
				: { accountLayer: folded.nextAccount, accountLayerSource: 'stored' }
		);
	};

	const dispose = function dispose(): void {
		if (lifecycle.matches('disposed')) {
			return;
		}
		runtime.bumpAccountSyncGeneration();
		clearRetry();
		lifecycle.send({ type: 'dispose' });
	};
	return {
		adopt,
		armDeadline,
		dispose,
		init,
		refresh,
		replaySaves,
		retryWhenOnline,
		start,
	};
};
