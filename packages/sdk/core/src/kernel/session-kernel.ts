/**
 * The contract-2 kernel (impl/sdk.md §3.2): the `ConsentKernel` shape over
 * a consent session, so framework adapters keep working. Its snapshot
 * carries the session's policy, view and gates; the contract-1 fields are
 * derived from them (`session-snapshot.model.ts`).
 *
 * Its static graph holds none of the rule evaluator. When `/init`
 * answers contract 1 (a TCF project, a c15t backend), it loads the
 * contract-1 kernel (`./contract-one`), which adopts that answer, takes
 * every input set while `/init` was in flight, and answers every call
 * from then on.
 *
 * Like `createConsentKernel`, construction has no side effects: the
 * session, which reads storage and listens to other tabs, is created by
 * `commands.init()`.
 */
import { isPurpose } from '@inth/policy-packs/vocabulary';
import { isV3AgeRange } from '@inth/sdk-schema/v3';

import type {
	ConsentSnapshot,
	ConsentState,
	HydrationRecords,
	InitResponse,
	InitResult,
	KernelActiveUI,
	KernelConfig,
	KernelEvent,
	KernelPrivacySignals,
	Listener,
	OptInResult,
	OptOutRecord,
	OptOutResult,
	SaveUISource,
	SiteAge,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { EMPTY_OPT_OUT_RECEIPT_DATA } from '../libs/opt-out-state.model';
import { pendingBootSnapshot } from '../runtime/pending-snapshot';
import { registerContractTwoHas } from '../session/contract-two-has';
import { gateHas } from '../session/gate-has';
import type { V3OptOutRecord, V3Records } from '../session/legacy-import.model';
import type {
	ConsentSession,
	ConsentSessionOptions,
	PressOptions,
	PressResult,
	SessionView,
} from '../session/session';
import { createConsentSession } from '../session/session';
import { readGpc } from '../session/signals/gpc';
import { registerContractTwoTap } from '../surface-actions/contract-two-tap';
import { contractTwoTapApplies } from '../surface-actions/contract-two-tap-applies';
import type { BrowserConsentRecords } from './account-layer';
import type * as ContractOne from './contract-one';
import { createDispatcher, createListenerSet } from './create-dispatcher';
import { createEventBus } from './create-event-bus';
import type { InternalKernel } from './kernel-internals.model';
import {
	nextSessionSnapshot,
	sessionSnapshotChanged,
} from './session-snapshot.model';

export interface SessionKernelConfig extends KernelConfig {
	/**
	 * The session's options (`contract: 2` is implied). `transport` above
	 * is the contract-1 transport, used only when `/init` answers contract
	 * 1; without it the contract-1 kernel uses the `/v1` routes at
	 * `session.backendURL`.
	 */
	session: Omit<ConsentSessionOptions, 'contract'>;
}

/** @internal */
export interface SessionKernelSeams {
	createSession?: (options: ConsentSessionOptions) => ConsentSession;
	/** Loads the contract-1 chunk. Defaults to a dynamic import of `./contract-one`. */
	loadContractOne?: () => Promise<typeof ContractOne>;
}

/** A session keeps no contract-1 browser records apart from an account layer. */
const EMPTY_BROWSER_RECORDS: BrowserConsentRecords = Object.freeze({
	choice: null,
	optOut: null,
	vendorChoice: null,
});

const privacySignalsOf = function privacySignalsOf(
	detected: boolean,
	override: boolean | undefined
): KernelPrivacySignals {
	return Object.freeze({
		gpc: Object.freeze({ active: override ?? detected, detected, override }),
	});
};

const sourceOf = function sourceOf(
	ui: SaveUISource | undefined
): NonNullable<PressOptions['source']> {
	return ui === 'banner' || ui === 'dialog' || ui === 'widget'
		? ui
		: 'custom-ui';
};

const sortedCategories = (
	categories: readonly AllConsentNames[]
): AllConsentNames[] | null =>
	categories.length > 0 ? [...new Set(categories)].sort() : null;

type CarriedCall = (kernel: InternalKernel) => void;

/** The records a contract-2 kernel hydrates may also hold a v3 opt-out record (§3.8). */
type SessionHydrationRecords = HydrationRecords & {
	optOut?: V3OptOutRecord | null;
};

interface ForwardedListener {
	readonly type: KernelEvent['type'];
	readonly listener: Listener<KernelEvent>;
	/** Removes it from the contract-1 kernel, once there is one. */
	off: (() => void) | null;
}

/**
 * Create a contract-2 kernel. Pure: no I/O until `commands.init()`.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure keeps the kernel's state private, as `createKernel` does.
export const createSessionKernel = function createSessionKernel(
	config: SessionKernelConfig,
	seams: SessionKernelSeams = {}
): InternalKernel {
	registerContractTwoHas(gateHas);
	registerContractTwoTap(contractTwoTapApplies);
	const createSession = seams.createSession ?? createConsentSession;
	const loadContractOne =
		seams.loadContractOne ?? (() => import('./contract-one'));
	const dispatcher = createDispatcher();
	const listeners = createListenerSet<ConsentSnapshot>();
	const eventBus = createEventBus(dispatcher);
	const forwarded = new Set<ForwardedListener>();
	const codeServices = config.session.codeServices ?? null;
	/** Calls made before the contract is known, replayed in order on the contract-1 kernel. */
	const carried: CarriedCall[] = [];

	let privacySignals = privacySignalsOf(
		config.initialPrivacySignals?.gpc === true,
		config.initialOverrides?.gpc
	);
	let session: ConsentSession | null = null;
	let view: SessionView | null = null;
	let activeUI: KernelActiveUI | undefined;
	let starting: Promise<void> | null = null;
	let delegate: InternalKernel | null = null;
	let handingOver: Promise<InitResult> | null = null;
	let unsubscribeSession: (() => void) | null = null;
	let provisionalSubject: string | null = null;
	/** An age set before `init()` created the session. */
	let pendingAge: SiteAge | undefined;
	/** v3 records hydrated before `init()` created the session, which imports them (§3.8). */
	const pendingV3: V3Records = {};
	/** A recorded subject id hydrated or set before `init()` created the session. */
	let pendingSubjectId: string | undefined;
	let disposed = false;
	let now = config.now ?? Date.now();

	const input = () => ({
		activeUI,
		codeServices,
		now,
		privacySignals,
		session,
		view,
	});
	const boot = pendingBootSnapshot({
		consentCategories: [
			...(config.consentCategories ?? []),
			...(config.inferredConsentCategories ?? []),
		],
		gpc: privacySignals.gpc.detected,
		overrides: config.initialOverrides,
	});
	let snapshot: ConsentSnapshot = Object.freeze({
		...nextSessionSnapshot(boot, input(), {
			user: config.initialUser ? { ...config.initialUser } : null,
		}),
		revision: 0,
	});
	const serverSnapshot = snapshot;

	const commit = function commit(
		patch: Parameters<typeof nextSessionSnapshot>[2] = {}
	): void {
		if (delegate) {
			return;
		}
		const next = nextSessionSnapshot(snapshot, input(), patch);
		if (sessionSnapshotChanged(snapshot, next)) {
			snapshot = next;
			dispatcher.deliver(listeners, snapshot);
		}
	};

	/** Contract 2 is settled once the session holds a contract-2 view. */
	const contractTwo = (): boolean => session !== null && session.view !== null;

	/** Keeps a call for the contract-1 kernel while the contract is not known. */
	const carry = function carry(call: CarriedCall): void {
		if (!contractTwo()) {
			carried.push(call);
		}
	};

	/** Gates read the signal again before the flag is published, so both change in one snapshot. */
	/**
	 * Listeners for contract-1 state the session has no equivalent of (the
	 * opt-out receipt, GPC report and opt-out requests): held until a
	 * contract-1 kernel takes over, then attached to it.
	 */
	const relays: ((kernel: InternalKernel) => void)[] = [];
	const createRelay = function createRelay<L>(
		attach: (kernel: InternalKernel, listener: L) => () => void
	): (listener: L) => () => void {
		const entries = new Set<{ listener: L; off: (() => void) | null }>();
		relays.push((kernel) => {
			for (const entry of entries) {
				entry.off = attach(kernel, entry.listener);
			}
		});
		return (listener) => {
			const entry = {
				listener,
				off: delegate ? attach(delegate, listener) : null,
			};
			entries.add(entry);
			return () => {
				entries.delete(entry);
				entry.off?.();
			};
		};
	};
	const onOptOutGpcReportedChange = createRelay<(reported: boolean) => void>(
		(kernel, listener) => kernel.onOptOutGpcReportedChange(listener)
	);
	const onOptOutReceiptDataChange = createRelay<
		Parameters<InternalKernel['onOptOutReceiptDataChange']>[0]
	>((kernel, listener) => kernel.onOptOutReceiptDataChange(listener));
	const onOptOutRequestsChange = createRelay<(inFlight: number) => void>(
		(kernel, listener) => kernel.onOptOutRequestsChange(listener)
	);
	// A signed-in user's account consent layer (`userConsent`) is contract-1
	// state: the session has none, so these follow the contract-1 kernel.
	const onAccountLayerChange = createRelay<
		Parameters<InternalKernel['onAccountLayerChange']>[0]
	>((kernel, listener) => kernel.onAccountLayerChange(listener));

	const observeSignals = function observeSignals(): void {
		if (session) {
			session.observeSignals();
		} else {
			commit();
		}
	};

	const purposeSwitches = () =>
		(session?.envelope?.controls ?? []).filter(
			(c) => c.kind === 'purpose-switch' && c.purposes?.length === 1
		);

	/** Stages purpose values on the envelope's purpose switches. */
	const stage = function stage(values: Partial<ConsentState>): void {
		const switches = purposeSwitches();
		for (const [purpose, value] of Object.entries(values)) {
			if (!isPurpose(purpose) || typeof value !== 'boolean') {
				continue;
			}
			const control = switches.find((c) => c.purposes?.[0] === purpose);
			if (control) {
				session?.set(control.id, value);
			}
		}
	};

	/**
	 * `save('all' | 'none')`: the first layer's accept-all or reject-all
	 * while it shows, else every purpose switch on or off, as the settings
	 * layer saves them.
	 */
	const saveAll = function saveAll(
		current: ConsentSession,
		value: boolean,
		options: PressOptions
	): Promise<PressResult> {
		const control = value ? 'accept-all' : 'reject-all';
		if (current.envelope?.controls.some((c) => c.kind === control)) {
			return current.press(control, options);
		}
		for (const c of purposeSwitches()) {
			current.set(c.id, value);
		}
		return current.save(options);
	};

	const handOver = async function handOver(
		answer: { body: unknown } | { response: InitResponse }
	): Promise<InitResult> {
		const contractOne = await loadContractOne();
		if (disposed) {
			return { error: new Error('The kernel was disposed'), ok: false };
		}
		if (contractTwo()) {
			handingOver = null;
			// oxlint-disable-next-line no-use-before-define -- Runs only after the kernel is assembled.
			return init();
		}
		const { backendURL, fetch } = config.session;
		const kernel = contractOne.createKernel({
			...config,
			transport: contractOne.contractOneTransport(
				answer,
				config.transport,
				backendURL ? { fetch, projectUrl: backendURL } : null
			),
		});
		delegate = kernel;
		unsubscribeSession?.();
		unsubscribeSession = null;
		// A contract-1 answer adopted while the session's `/init` was in flight.
		session?.dispose();
		for (const entry of forwarded) {
			entry.off = kernel.events.on(entry.type, entry.listener);
		}
		for (const attach of relays) {
			attach(kernel);
		}
		kernel.subscribe((next) => {
			dispatcher.deliver(listeners, next);
		});
		for (const call of carried.splice(0)) {
			call(kernel);
		}
		dispatcher.deliver(listeners, kernel.getSnapshot());
		// Served from `answer`: no second `/init`.
		return kernel.commands.init();
	};

	const ensureSession = function ensureSession(): ConsentSession {
		if (session) {
			return session;
		}
		if (config.initialPrivacySignals?.gpc === undefined && readGpc()) {
			privacySignals = privacySignalsOf(true, privacySignals.gpc.override);
		}
		const created = createSession({
			...config.session,
			age: pendingAge ?? config.session.age,
			contract: 2,
			language: config.session.language ?? config.initialOverrides?.language,
			readGpc: config.session.readGpc ?? (() => privacySignals.gpc.active),
			subjectId: pendingSubjectId ?? config.session.subjectId,
			v3: { ...config.session.v3, ...pendingV3 },
		});
		session = created;
		unsubscribeSession = created.subscribe((next) => {
			if (next.firstLayer !== view?.firstLayer) {
				activeUI = undefined;
			}
			view = next;
			now = Date.now();
			commit();
		});
		commit();
		return created;
	};

	const init = async function init(): Promise<InitResult> {
		if (delegate) {
			return delegate.commands.init();
		}
		if (handingOver) {
			return handingOver;
		}
		if (disposed) {
			return { error: new Error('The kernel was disposed'), ok: false };
		}
		const current = ensureSession();
		starting ??= current.start();
		await starting;
		if (handingOver) {
			return handingOver;
		}
		if (current.contract === 1) {
			handingOver ??= handOver({ body: current.contractOneAnswer });
			return handingOver;
		}
		if (contractTwo()) {
			carried.length = 0;
		}
		now = Date.now();
		commit();
		return current.status === 'failed'
			? { error: new Error('Consent init failed'), ok: false }
			: { ok: true };
	};

	const flushQuietly = async function flushQuietly(): Promise<void> {
		try {
			await session?.flush();
		} catch {
			// The session retries a failed batch with backoff.
		}
	};

	/** The envelope's right links, with the rights each still offers or holds. */
	const rightLinks = () =>
		session?.envelope?.controls.filter((c) => c.kind === 'right-link') ?? [];

	/**
	 * `optOut()` under contract 2: exercise every right a right link offers
	 * and the person has not exercised yet. The session's restrictions are
	 * the record; the returned one names no rights, as a local record does
	 * before the backend answers.
	 */
	const optOutAll = async function optOutAll(context: {
		uiSource?: SaveUISource;
		actionAt?: number;
	}): Promise<OptOutResult> {
		const links = rightLinks();
		if (!session || links.length === 0) {
			return { ok: false, reason: 'not-available' };
		}
		const options: PressOptions = {
			actionAt: context.actionAt,
			source: sourceOf(context.uiSource ?? snapshot.activeUI),
		};
		let changed = false;
		for (const link of links) {
			for (const right of link.rights ?? []) {
				if (link.exercised?.includes(right) || link.disabled === true) {
					continue;
				}
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(link.id, { ...options, right });
				changed ||= result.ok && result.acts.length > 0;
			}
		}
		commit();
		const optOut: OptOutRecord = {
			heldBy: 'device',
			method: 'button',
			recordedAt: context.actionAt ?? Date.now(),
			rights: [],
		};
		return { changed, ok: true, optOut };
	};

	/**
	 * `optIn()` under contract 2: lift every exercised right. The caller has
	 * shown the opt-in confirmation (the two-step lift's second step), so a
	 * lift that asks for confirmation is confirmed here.
	 */
	const optInAll = async function optInAll(context: {
		uiSource?: SaveUISource;
		actionAt?: number;
	}): Promise<OptInResult> {
		const held = rightLinks().filter((c) => (c.exercised?.length ?? 0) > 0);
		if (!session || held.length === 0) {
			return { ok: false, reason: 'not-opted-out' };
		}
		if (held.some((c) => c.lockReason === 'signal-active')) {
			return { ok: false, reason: 'gpc-active' };
		}
		const options: PressOptions = {
			actionAt: context.actionAt,
			source: sourceOf(context.uiSource ?? snapshot.activeUI),
		};
		for (const link of held) {
			for (const right of link.exercised ?? []) {
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(link.id, {
					...options,
					lift: true,
					right,
				});
				if (result.ok && result.confirmationRequired) {
					// oxlint-disable-next-line no-await-in-loop -- Step 2 follows step 1.
					await session.confirm(result.confirmationRequired.requestId, options);
				}
			}
		}
		commit();
		return rightLinks().some((c) => (c.exercised?.length ?? 0) > 0)
			? { ok: false, reason: 'held-by-account' }
			: { ok: true, optOut: null };
	};

	const pressResult = function pressResult(result: PressResult) {
		commit();
		return result.ok
			? { ok: true, subjectId: session?.subjectId }
			: { ok: false, subjectId: session?.subjectId };
	};

	return {
		adoptInit(response, afterStart) {
			if (delegate) {
				delegate.adoptInit(response, afterStart);
				return;
			}
			// Only a contract-2 `/init` answer decides the contract; a plain v1 prefetch does not.
			if (response.contract === 1 && !contractTwo()) {
				handingOver ??= handOver({ response });
			}
		},
		bumpAccountSyncGeneration() {
			if (delegate) {
				return delegate.bumpAccountSyncGeneration();
			}
			carry((kernel) => kernel.bumpAccountSyncGeneration());
			return 0;
		},
		clearIdentity() {
			if (delegate) {
				delegate.clearIdentity();
				return;
			}
			carry((kernel) => kernel.clearIdentity());
			if (snapshot.user) {
				commit({ user: null });
			}
		},
		commands: {
			async dismissNotice(context = {}) {
				if (delegate) {
					return delegate.commands.dismissNotice(context);
				}
				if (!session || snapshot.firstLayer !== 'notice') {
					return { ok: false, reason: 'not-required' };
				}
				const result = await session.acknowledge({
					actionAt: context.actionAt,
					source: 'banner',
				});
				commit();
				return result.ok
					? {
							dismissal: {
								dismissedAt: context.actionAt ?? Date.now(),
								fingerprint: view?.policy ?? '',
								version: 1,
							},
							ok: true,
						}
					: { ok: false, reason: 'not-required' };
			},
			async identify(user) {
				if (delegate) {
					return delegate.commands.identify(user);
				}
				carry((kernel) => {
					void kernel.commands.identify(user);
				});
				commit({ user: { ...user } });
				if (session && user.identityToken) {
					await session.identify(user.identityToken);
					commit();
				}
			},
			init,
			optIn(context = {}) {
				return delegate ? delegate.commands.optIn(context) : optInAll(context);
			},
			optOut(context = {}) {
				return delegate
					? delegate.commands.optOut(context)
					: optOutAll(context);
			},
			async save(saveInput, context = {}) {
				if (delegate) {
					return delegate.commands.save(saveInput, context);
				}
				if (!session) {
					return { ok: false };
				}
				const options: PressOptions = {
					actionAt: context.actionAt,
					source: sourceOf(context.uiSource ?? snapshot.activeUI),
				};
				if (saveInput === 'all' || saveInput === 'none') {
					return pressResult(
						await saveAll(session, saveInput === 'all', options)
					);
				}
				if (saveInput) {
					stage(saveInput);
				}
				return pressResult(await session.save(options));
			},
		},
		dispose() {
			disposed = true;
			unsubscribeSession?.();
			unsubscribeSession = null;
			session?.dispose();
			delegate?.dispose();
		},
		events: {
			emit(event) {
				(delegate?.events ?? eventBus).emit(event);
			},
			on(type, listener) {
				const entry: ForwardedListener = {
					listener: listener as Listener<KernelEvent>,
					off: delegate?.events.on(type, listener) ?? null,
					type,
				};
				forwarded.add(entry);
				const off = eventBus.on(type, listener);
				return () => {
					forwarded.delete(entry);
					off();
					entry.off?.();
				};
			},
		},
		getAccountLayer: () => delegate?.getAccountLayer() ?? null,
		getAccountLayerSource: () =>
			delegate?.getAccountLayerSource() ?? 'incoming',
		getAccountSyncGeneration: () => delegate?.getAccountSyncGeneration() ?? 0,
		getBrowserRecords: () =>
			delegate?.getBrowserRecords() ?? EMPTY_BROWSER_RECORDS,
		getOptOutReceiptData: () =>
			delegate?.getOptOutReceiptData() ?? EMPTY_OPT_OUT_RECEIPT_DATA,
		getOptOutRequestsInFlight: () => delegate?.getOptOutRequestsInFlight() ?? 0,
		getProvisionalSubject: () =>
			delegate ? delegate.getProvisionalSubject() : provisionalSubject,
		getRecordsGeneration: () => delegate?.getRecordsGeneration() ?? 0,
		getSavesHold: () => delegate?.getSavesHold(),
		getServerOptOutReceiptData: () =>
			delegate?.getServerOptOutReceiptData() ?? EMPTY_OPT_OUT_RECEIPT_DATA,
		getServerSnapshot: () => delegate?.getServerSnapshot() ?? serverSnapshot,
		getSnapshot: () => (delegate ? delegate.getSnapshot() : snapshot),
		holdSaves(until) {
			if (delegate) {
				delegate.holdSaves(until);
				return;
			}
			carry((kernel) => kernel.holdSaves(until));
		},
		hydrate(records: SessionHydrationRecords) {
			if (delegate) {
				return delegate.hydrate(records);
			}
			carry((kernel) => kernel.hydrate(records));
			// The session imports v3 records once, when it is created; later reads also see the v3 projection it writes.
			if (session) {
				return { changed: false, ok: true };
			}
			if (records.choice !== undefined) {
				pendingV3.envelope = records.choice;
			}
			if (records.vendorChoice !== undefined) {
				pendingV3.vendors = records.vendorChoice;
			}
			if (records.optOut !== undefined) {
				pendingV3.optOut = records.optOut;
			}
			const id = records.subject?.subjectId;
			// A provisional id is not recorded: a new device asks no `/state` (§2.3 case 1).
			if (records.subject !== undefined && id !== provisionalSubject) {
				pendingSubjectId = id;
			}
			return { changed: false, ok: true };
		},
		isOptOutGpcReported: () => delegate?.isOptOutGpcReported() ?? false,
		markLive(at) {
			if (delegate) {
				delegate.markLive(at);
				return;
			}
			carry((kernel) => kernel.markLive(at));
			// The runtime marks a kernel live in place of `init()` when a server
			// prefetch answered it. That is a contract-1 answer, not a contract-2
			// `/init` answer: ask `/init`.
			void init();
		},
		markProvisionalSubject(id) {
			if (delegate) {
				delegate.markProvisionalSubject(id);
				return;
			}
			provisionalSubject = id;
			carry((kernel) => kernel.markProvisionalSubject(id));
		},
		onAccountLayerChange,
		onOptOutGpcReportedChange,
		onOptOutReceiptDataChange,
		onOptOutRequestsChange,
		refresh(at = Date.now()) {
			if (delegate) {
				return delegate.refresh(at);
			}
			now = at;
			observeSignals();
			return snapshot;
		},
		replaySaves() {
			if (delegate) {
				delegate.replaySaves();
				return;
			}
			void flushQuietly();
		},
		set: {
			activeUI(ui) {
				if (delegate) {
					return delegate.set.activeUI(ui);
				}
				carry((kernel) => kernel.set.activeUI(ui));
				activeUI = ui ?? undefined;
				commit();
			},
			age(age) {
				if (age !== 'unknown' && !isV3AgeRange(age)) {
					throw new RangeError('Age must be whole years with a bound');
				}
				if (delegate) {
					return;
				}
				pendingAge = age;
				void session?.setAge(age);
			},
			consentCategories(categories) {
				if (delegate) {
					return delegate.set.consentCategories(categories);
				}
				carry((kernel) => kernel.set.consentCategories(categories));
				commit({ consentCategories: sortedCategories(categories ?? []) });
			},
			draft(values) {
				if (delegate) {
					return delegate.set.draft(values);
				}
				carry((kernel) => kernel.set.draft(values));
				stage(values);
			},
			experiment(assignment, gate) {
				if (delegate) {
					return delegate.set.experiment(assignment, gate);
				}
				carry((kernel) => kernel.set.experiment(assignment, gate));
				commit({
					experiment: assignment ? { ...assignment } : null,
					experimentPending: false,
				});
			},
			externalPermissions(permissions) {
				if (delegate) {
					return delegate.set.externalPermissions(permissions);
				}
				if (contractTwo()) {
					throw new TypeError(
						'External CMP permissions are not available under contract 2.'
					);
				}
				carry((kernel) => kernel.set.externalPermissions(permissions));
			},
			iab(patch) {
				if (delegate) {
					return delegate.set.iab(patch);
				}
				// TCF runs on contract 1 only (impl/sdk.md §3.11).
				carry((kernel) => kernel.set.iab(patch));
			},
			language(code) {
				if (delegate) {
					return delegate.set.language(code);
				}
				carry((kernel) => kernel.set.language(code));
				commit({ overrides: { ...snapshot.overrides, language: code } });
				void session?.setLanguage(code);
			},
			overrides(overrides) {
				if (delegate) {
					return delegate.set.overrides(overrides);
				}
				carry((kernel) => kernel.set.overrides(overrides));
				const languageChanged =
					overrides.language !== undefined &&
					overrides.language !== snapshot.overrides.language;
				privacySignals = privacySignalsOf(
					privacySignals.gpc.detected,
					overrides.gpc
				);
				observeSignals();
				commit({ overrides: { ...overrides } });
				if (languageChanged && overrides.language) {
					void session?.setLanguage(overrides.language);
				}
			},
			privacySignals(signals) {
				if (delegate) {
					return delegate.set.privacySignals(signals);
				}
				carry((kernel) => kernel.set.privacySignals(signals));
				privacySignals = privacySignalsOf(
					signals.gpc === true,
					privacySignals.gpc.override
				);
				observeSignals();
			},
			registerConsentCategories(categories) {
				if (delegate) {
					return delegate.set.registerConsentCategories(categories);
				}
				carry((kernel) => kernel.set.registerConsentCategories(categories));
				commit({
					consentCategories: sortedCategories([
						...(snapshot.consentCategories ?? []),
						...categories,
					]),
				});
			},
			subjectId(id) {
				if (delegate) {
					return delegate.set.subjectId(id);
				}
				carry((kernel) => kernel.set.subjectId(id));
				// The session owns the subject id once it is created.
				if (!session) {
					pendingSubjectId = id ?? undefined;
				}
			},
			user(user) {
				if (delegate) {
					return delegate.set.user(user);
				}
				carry((kernel) => kernel.set.user(user));
				if (user !== snapshot.user) {
					commit({ user: user ? { ...user } : null });
				}
			},
			vendors(patch, options) {
				if (delegate) {
					return delegate.set.vendors(patch, options);
				}
				// Services come from the policy under contract 2.
				carry((kernel) => kernel.set.vendors(patch, options));
			},
		},
		setUserConsentPending(pending) {
			if (delegate) {
				delegate.setUserConsentPending(pending);
				return;
			}
			carry((kernel) => kernel.setUserConsentPending(pending));
		},
		setUserWithPending(user, options) {
			if (delegate) {
				delegate.setUserWithPending(user, options);
				return;
			}
			carry((kernel) => kernel.setUserWithPending(user, options));
			if (user !== snapshot.user) {
				commit({ user: user ? { ...user } : null });
			}
		},
		settleUserConsent(value, options) {
			if (delegate) {
				return delegate.settleUserConsent(value, options);
			}
			carry((kernel) => kernel.settleUserConsent(value, options));
			return false;
		},
		subscribe: (listener) => listeners.add(listener),
		syncUserConsent(value) {
			if (delegate) {
				return delegate.syncUserConsent(value);
			}
			carry((kernel) => kernel.syncUserConsent(value));
			return false;
		},
	};
};
