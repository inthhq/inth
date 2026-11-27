/**
 * The contract-2 kernel (impl/sdk.md §3.2): the `ConsentKernel` shape over
 * a consent session, so framework adapters keep working. Its snapshot
 * carries the session's policy, view and gates; the contract-1 fields are
 * derived from them (`session-snapshot.model.ts`).
 *
 * Its static graph holds none of the rule evaluator. Like
 * `createConsentKernel`, construction has no side effects: the session,
 * which reads storage and listens to other tabs, is created by
 * `commands.init()`.
 */
import { isPurpose } from '@inth/policy-packs/vocabulary';
import { isV3AgeRange } from '@inth/sdk-schema/v3';

import type {
	ConsentSnapshot,
	ConsentState,
	HydrationRecords,
	InitResult,
	KernelActiveUI,
	KernelConfig,
	KernelPrivacySignals,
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
import { createDispatcher, createListenerSet } from './create-dispatcher';
import { createEventBus } from './create-event-bus';
import type { InternalKernel } from './kernel-internals.model';
import {
	nextSessionSnapshot,
	sessionSnapshotChanged,
} from './session-snapshot.model';

export interface SessionKernelConfig extends KernelConfig {
	/** The session's options (`contract: 2` is implied). */
	session: Omit<ConsentSessionOptions, 'contract'>;
}

/** @internal */
export interface SessionKernelSeams {
	createSession?: (options: ConsentSessionOptions) => ConsentSession;
}

/** A session keeps no contract-1 browser records apart from an account layer. */
const EMPTY_BROWSER_RECORDS: BrowserConsentRecords = Object.freeze({
	choice: null,
	optOut: null,
	vendorChoice: null,
});

const noopSubscribe = (): (() => void) => () => undefined;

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

const sameCategories = (
	left: readonly AllConsentNames[] | null,
	right: readonly AllConsentNames[] | null
): boolean =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.length === right.length &&
		left.every((category, index) => category === right[index]));

/** The records a contract-2 kernel hydrates may also hold a v3 opt-out record (§3.8). */
type SessionHydrationRecords = HydrationRecords & {
	optOut?: V3OptOutRecord | null;
};

/** Internal kernel returned by {@link createSessionKernel}. @internal */
export interface SessionInternalKernel extends InternalKernel {
	getSession: () => ConsentSession | null;
}

/**
 * Create a contract-2 kernel. Pure: no I/O until `commands.init()`.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure keeps the kernel's state private, as `createKernel` does.
export const createSessionKernel = function createSessionKernel(
	config: SessionKernelConfig,
	seams: SessionKernelSeams = {}
): SessionInternalKernel {
	registerContractTwoHas(gateHas);
	registerContractTwoTap(contractTwoTapApplies);
	const createSession = seams.createSession ?? createConsentSession;
	const dispatcher = createDispatcher();
	const listeners = createListenerSet<ConsentSnapshot>();
	const eventBus = createEventBus(dispatcher);
	const codeServices = config.session.codeServices ?? null;

	let privacySignals = privacySignalsOf(
		config.initialPrivacySignals?.gpc === true,
		config.initialOverrides?.gpc
	);
	let session: ConsentSession | null = null;
	let view: SessionView | null = null;
	let activeUI: KernelActiveUI | undefined;
	let starting: Promise<void> | null = null;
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
	const revocationListeners = new Set<(flushing: Promise<void> | null) => void>();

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
		const next = nextSessionSnapshot(snapshot, input(), patch);
		if (sessionSnapshotChanged(snapshot, next)) {
			snapshot = next;
			dispatcher.deliver(listeners, snapshot);
		}
	};

	/** Gates read the signal again before the flag is published, so both change in one snapshot. */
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

	/** Envelope switches that can express an individual decision for `vendor`. */
	const vendorSwitchesFor = (current: ConsentSession, vendor: string) =>
		(current.envelope?.controls ?? []).filter(
			(c) =>
				(c.kind === 'operation-switch' || c.kind === 'objection-switch') &&
				c.operation === vendor &&
				c.disabled !== true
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
	 * Validate and translate purpose and vendor decisions into a single save
	 * draft before anything is staged. Fails if any vendor has no control in
	 * the active envelope that can express an individual decision.
	 */
	const planSaveDraft = function planSaveDraft(
		current: ConsentSession,
		values: Partial<ConsentState> | undefined,
		vendors: Readonly<Record<string, boolean>> | undefined
	):
		| { ok: true; draft: Map<string, boolean> }
		| { ok: false; error: Error; vendor: string } {
		const vendorControls: { id: string; value: boolean }[] = [];
		if (vendors) {
			for (const [vendor, value] of Object.entries(vendors)) {
				if (typeof value !== 'boolean') {
					continue;
				}
				const controls = vendorSwitchesFor(current, vendor);
				if (controls.length === 0) {
					return {
						error: new Error(
							`Cannot save decision for vendor "${vendor}": the active policy has no individual control for it.`
						),
						ok: false,
						vendor,
					};
				}
				for (const control of controls) {
					vendorControls.push({ id: control.id, value });
				}
			}
		}
		const draft = new Map<string, boolean>();
		if (values) {
			const switches = purposeSwitches();
			for (const [purpose, value] of Object.entries(values)) {
				if (!isPurpose(purpose) || typeof value !== 'boolean') {
					continue;
				}
				const control = switches.find((c) => c.purposes?.[0] === purpose);
				if (control) {
					draft.set(control.id, value);
				}
			}
		}
		for (const entry of vendorControls) {
			draft.set(entry.id, entry.value);
		}
		return { draft, ok: true };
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
			onDiagnostic: (code, detail) => {
				config.session.onDiagnostic?.(code, detail);
				if (disposed) {
					return;
				}
				if (code === 'act-rejected') {
					const reason =
						typeof (detail as { code?: unknown } | undefined)?.code === 'string'
							? (detail as { code: string }).code
							: 'rejected';
					eventBus.emit({
						command: 'save',
						error: new Error(`Consent command rejected: ${reason}`),
						type: 'command:error',
					});
				} else if (code === 'act-undelivered') {
					const reason =
						typeof (detail as { reason?: unknown } | undefined)?.reason ===
						'string'
							? (detail as { reason: string }).reason
							: 'undelivered';
					eventBus.emit({
						command: 'save',
						error: new Error(`Consent command undelivered: ${reason}`),
						type: 'command:error',
					});
				} else if (
					code === 'policies-not-configured' &&
					(detail as { route?: unknown } | undefined)?.route === 'commands'
				) {
					const message =
						typeof (detail as { message?: unknown } | undefined)?.message ===
						'string'
							? (detail as { message: string }).message
							: 'policies-not-configured';
					eventBus.emit({
						command: 'save',
						error: new Error(message),
						type: 'command:error',
					});
				}
			},
			onRevocation: (flushing) => {
				config.session.onRevocation?.(flushing);
				if (disposed) {
					return;
				}
				commit();
				for (const listener of revocationListeners) {
					listener(flushing);
				}
			},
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
		if (disposed) {
			return { error: new Error('The kernel was disposed'), ok: false };
		}
		if (
			!seams.createSession &&
			!config.session.backendURL &&
			!config.session.transport &&
			!config.session.policy
		) {
			const error = new Error(
				'Inth: `projectUrl` is required for a policies session.'
			);
			eventBus.emit({ command: 'init', error, type: 'command:error' });
			return { error, ok: false };
		}
		const current = ensureSession();
		let run = starting;
		if (run === null) {
			let attempt: Promise<void> | null = null;
			attempt = (async () => {
				try {
					await current.start();
				} finally {
					if (starting === attempt && current.status === 'failed') {
						starting = null;
					}
				}
				if (disposed) {
					return;
				}
				now = Date.now();
				commit();
				if (current.status === 'failed') {
					eventBus.emit({
						command: 'init',
						error: new Error('Consent init failed'),
						type: 'command:error',
					});
				} else {
					eventBus.emit({ snapshot, type: 'init:applied' });
				}
			})();
			starting = attempt;
			run = attempt;
		}
		await run;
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
		if (result.ok) {
			return { ok: true, subjectId: session?.subjectId };
		}
		const error = new Error(
			`Consent save rejected: ${result.reason ?? 'unknown'}`
		);
		eventBus.emit({ command: 'save', error, type: 'command:error' });
		return { error, ok: false, subjectId: session?.subjectId };
	};

	return {
		adoptInit() {
			// Contract 2 ignores contract-1 prefetches and reads `/v1/consent/init` itself.
		},
		bumpAccountSyncGeneration: () => 0,
		clearIdentity() {
			if (snapshot.user) {
				commit({ user: null });
			}
		},
		commands: {
			async dismissNotice(context = {}) {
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
				commit({ user: { ...user } });
				if (session && user.identityToken) {
					await session.identify(user.identityToken);
					commit();
				}
			},
			init,
			optIn: (context = {}) => optInAll(context),
			optOut: (context = {}) => optOutAll(context),
			async save(saveInput, context = {}) {
				if (!session) {
					const error = new Error('Consent save rejected: policy-pending');
					eventBus.emit({ command: 'save', error, type: 'command:error' });
					return { error, ok: false };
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
				const vendors =
					saveInput?.vendors || context.vendors
						? { ...saveInput?.vendors, ...context.vendors }
						: undefined;
				if (saveInput || vendors) {
					const planned = planSaveDraft(session, saveInput, vendors);
					if (!planned.ok) {
						eventBus.emit({
							command: 'save',
							error: planned.error,
							type: 'command:error',
						});
						return {
							error: planned.error,
							issues: [{ code: 'out-of-scope', path: `vendors.${planned.vendor}` }],
							ok: false,
							subjectId: session.subjectId,
						};
					}
					return pressResult(
						await session.save({ ...options, draft: planned.draft })
					);
				}
				return pressResult(await session.save(options));
			},
		},
		dispose() {
			disposed = true;
			revocationListeners.clear();
			unsubscribeSession?.();
			unsubscribeSession = null;
			session?.dispose();
			session = null;
		},
		events: {
			emit: (event) => eventBus.emit(event),
			on: (type, listener) => eventBus.on(type, listener),
		},
		getAccountLayer: () => null,
		getAccountLayerSource: () => 'incoming',
		getAccountSyncGeneration: () => 0,
		getBrowserRecords: () => EMPTY_BROWSER_RECORDS,
		getOptOutReceiptData: () => EMPTY_OPT_OUT_RECEIPT_DATA,
		getOptOutRequestsInFlight: () => 0,
		getProvisionalSubject: () => provisionalSubject,
		getRecordsGeneration: () => 0,
		getSavesHold: () => undefined,
		getServerOptOutReceiptData: () => EMPTY_OPT_OUT_RECEIPT_DATA,
		getServerSnapshot: () => serverSnapshot,
		getSession: () => session,
		getSnapshot: () => snapshot,
		holdSaves() {
			// Contract-1 save hold has no session equivalent.
		},
		hydrate(records: SessionHydrationRecords) {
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
		isOptOutGpcReported: () => false,
		markLive() {
			// The runtime marks a kernel live in place of `init()` when a server
			// prefetch answered it. That is a contract-1 answer, not a contract-2
			// `/init` answer: ask `/init`.
			void init();
		},
		markProvisionalSubject(id) {
			provisionalSubject = id;
		},
		onAccountLayerChange: noopSubscribe,
		onOptOutGpcReportedChange: noopSubscribe,
		onOptOutReceiptDataChange: noopSubscribe,
		onOptOutRequestsChange: noopSubscribe,
		onSessionRevocation(listener) {
			revocationListeners.add(listener);
			return () => {
				revocationListeners.delete(listener);
			};
		},
		refresh(at = Date.now()) {
			now = at;
			observeSignals();
			return snapshot;
		},
		replaySaves() {
			void flushQuietly();
		},
		set: {
			activeUI(ui) {
				activeUI = ui ?? undefined;
				commit();
			},
			age(age) {
				if (age !== 'unknown' && !isV3AgeRange(age)) {
					throw new RangeError('Age must be whole years with a bound');
				}
				pendingAge = age;
				void session?.setAge(age);
			},
			consentCategories(categories) {
				const next = sortedCategories(categories ?? []);
				if (!sameCategories(snapshot.consentCategories, next)) {
					commit({ consentCategories: next });
				}
			},
			draft(values) {
				stage(values);
			},
			experiment(assignment) {
				commit({
					experiment: assignment ? { ...assignment } : null,
					experimentPending: false,
				});
			},
			externalPermissions() {
				throw new TypeError(
					'External CMP permissions are not available under contract 2.'
				);
			},
			iab() {
				// TCF runs on contract 1 only (impl/sdk.md §3.11).
			},
			language(code) {
				commit({ overrides: { ...snapshot.overrides, language: code } });
				void session?.setLanguage(code);
			},
			overrides(overrides) {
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
				privacySignals = privacySignalsOf(
					signals.gpc === true,
					privacySignals.gpc.override
				);
				observeSignals();
			},
			registerConsentCategories(categories) {
				if (categories.length === 0) {
					return;
				}
				const next = sortedCategories([
					...(snapshot.consentCategories ?? []),
					...categories,
				]);
				if (!sameCategories(snapshot.consentCategories, next)) {
					commit({ consentCategories: next });
				}
			},
			subjectId(id) {
				// The session owns the subject id once it is created.
				if (!session) {
					pendingSubjectId = id ?? undefined;
				}
			},
			user(user) {
				if (user !== snapshot.user) {
					commit({ user: user ? { ...user } : null });
				}
			},
			vendors() {
				// Services come from the policy under contract 2.
			},
		},
		setUserConsentPending() {
			// Contract-1 account sync has no session equivalent.
		},
		setUserWithPending(user) {
			if (user !== snapshot.user) {
				commit({ user: user ? { ...user } : null });
			}
		},
		settleUserConsent: () => false,
		subscribe: (listener) => listeners.add(listener),
		syncUserConsent: () => false,
	};
};
