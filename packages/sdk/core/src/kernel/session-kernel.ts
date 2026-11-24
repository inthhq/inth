/**
 * The contract-2 kernel (impl/sdk.md §3.2): the `ConsentKernel` shape over
 * a consent session, so framework adapters keep working. Its snapshot
 * carries the session's policy, view and gates; the contract-1 fields are
 * derived from them (`session-snapshot.model.ts`).
 *
 * Its static graph holds none of the rule evaluator. When `/init`
 * answers contract 1 (a TCF project, a c15t backend), it loads the
 * contract-1 kernel (`./contract-one`) and hands every call to it.
 *
 * Like `createConsentKernel`, construction has no side effects: the
 * session, which reads storage and listens to other tabs, is created by
 * `commands.init()`.
 */
import { isPurpose } from '@inth/policy-packs/vocabulary';

import type { AllConsentNames } from '../consent/consent-types';
import { pendingBootSnapshot } from '../runtime/pending-snapshot';
import type {
	ConsentSession,
	ConsentSessionOptions,
	PressOptions,
	PressResult,
	SessionView,
} from '../session/session';
import { createConsentSession } from '../session/session';
import { readGpc } from '../session/signals/gpc';
import type {
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	InitResult,
	KernelActiveUI,
	KernelConfig,
	KernelEvent,
	KernelPrivacySignals,
	Listener,
	SaveUISource,
} from '../types';
import { createDispatcher, createListenerSet } from './dispatch';
import { createEventBus } from './events';
import {
	nextSessionSnapshot,
	sessionSnapshotChanged,
} from './session-snapshot.model';

export interface SessionKernelConfig extends KernelConfig {
	/**
	 * The session's options (`contract: 2` is implied). `transport` above
	 * stays the contract-1 transport, used only when `/init` answers
	 * contract 1.
	 */
	session: Omit<ConsentSessionOptions, 'contract'>;
}

/** @internal */
export interface SessionKernelSeams {
	createSession?: (options: ConsentSessionOptions) => ConsentSession;
	/** Loads the contract-1 kernel. Defaults to a dynamic import of `./contract-one`. */
	loadContractOne?: () => Promise<{
		createKernel: (config: KernelConfig) => ConsentKernel;
	}>;
}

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

/**
 * Create a contract-2 kernel. Pure: no I/O until `commands.init()`.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure keeps the kernel's state private, as `createKernel` does.
export const createSessionKernel = function createSessionKernel(
	config: SessionKernelConfig,
	seams: SessionKernelSeams = {}
): ConsentKernel {
	const createSession = seams.createSession ?? createConsentSession;
	const loadContractOne =
		seams.loadContractOne ?? (() => import('./contract-one'));
	const dispatcher = createDispatcher();
	const listeners = createListenerSet<ConsentSnapshot>();
	const eventBus = createEventBus(dispatcher);
	const forwarded = new Set<[KernelEvent['type'], Listener<KernelEvent>]>();
	const codeServices = config.session.codeServices ?? null;

	let privacySignals = privacySignalsOf(
		config.initialPrivacySignals?.gpc === true,
		config.initialOverrides?.gpc
	);
	let session: ConsentSession | null = null;
	let view: SessionView | null = null;
	let activeUI: KernelActiveUI | undefined;
	let starting: Promise<void> | null = null;
	let delegate: ConsentKernel | null = null;
	let unsubscribeSession: (() => void) | null = null;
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

	const handOver = async function handOver(): Promise<ConsentKernel> {
		const { createKernel } = await loadContractOne();
		if (delegate) {
			return delegate;
		}
		const contractOne = createKernel(config);
		delegate = contractOne;
		unsubscribeSession?.();
		unsubscribeSession = null;
		for (const [type, listener] of forwarded) {
			contractOne.events.on(type, listener);
		}
		contractOne.subscribe((next) => {
			snapshot = next;
			dispatcher.deliver(listeners, next);
		});
		snapshot = contractOne.getSnapshot();
		dispatcher.deliver(listeners, snapshot);
		return contractOne;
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
			contract: 2,
			language: config.session.language ?? config.initialOverrides?.language,
			readGpc: config.session.readGpc ?? (() => privacySignals.gpc.active),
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
		if (disposed) {
			return { error: new Error('The kernel was disposed'), ok: false };
		}
		const current = ensureSession();
		starting ??= current.start();
		await starting;
		if (current.contract === 1) {
			return (await handOver()).commands.init();
		}
		now = Date.now();
		commit();
		return current.status === 'failed'
			? { error: new Error('Consent init failed'), ok: false }
			: { ok: true };
	};

	const pressResult = function pressResult(result: PressResult) {
		commit();
		return result.ok
			? { ok: true, subjectId: session?.subjectId }
			: { ok: false, subjectId: session?.subjectId };
	};

	return {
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
				commit({ user: { ...user } });
				if (session && user.identityToken) {
					await session.identify(user.identityToken);
					commit();
				}
			},
			init,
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
			delegate?.dispose();
		},
		events: {
			on(type, listener) {
				const entry: [KernelEvent['type'], Listener<KernelEvent>] = [
					type,
					listener as Listener<KernelEvent>,
				];
				forwarded.add(entry);
				const off = eventBus.on(type, listener);
				const offDelegate = delegate?.events.on(type, listener);
				return () => {
					forwarded.delete(entry);
					off();
					offDelegate?.();
				};
			},
		},
		getRecordsGeneration: () => delegate?.getRecordsGeneration() ?? 0,
		getServerSnapshot: () => delegate?.getServerSnapshot() ?? serverSnapshot,
		getSnapshot: () => snapshot,
		refresh(at = Date.now()) {
			if (delegate) {
				return delegate.refresh(at);
			}
			now = at;
			commit();
			return snapshot;
		},
		set: {
			activeUI(ui) {
				if (delegate) {
					return delegate.set.activeUI(ui);
				}
				activeUI = ui ?? undefined;
				commit();
			},
			consentCategories(categories) {
				if (delegate) {
					return delegate.set.consentCategories(categories);
				}
				commit({ consentCategories: sortedCategories(categories ?? []) });
			},
			draft(values) {
				if (delegate) {
					return delegate.set.draft(values);
				}
				stage(values);
			},
			experiment(assignment, gate) {
				if (delegate) {
					return delegate.set.experiment(assignment, gate);
				}
				commit({
					experiment: assignment ? { ...assignment } : null,
					experimentPending: false,
				});
			},
			externalPermissions(permissions) {
				if (delegate) {
					return delegate.set.externalPermissions(permissions);
				}
				throw new TypeError(
					'External CMP permissions are not available under contract 2.'
				);
			},
			iab(patch) {
				// TCF runs on contract 1 only (impl/sdk.md §3.11).
				delegate?.set.iab(patch);
			},
			language(code) {
				if (delegate) {
					return delegate.set.language(code);
				}
				commit({ overrides: { ...snapshot.overrides, language: code } });
				void session?.setLanguage(code);
			},
			overrides(overrides) {
				if (delegate) {
					return delegate.set.overrides(overrides);
				}
				const languageChanged =
					overrides.language !== undefined &&
					overrides.language !== snapshot.overrides.language;
				privacySignals = privacySignalsOf(
					privacySignals.gpc.detected,
					overrides.gpc
				);
				commit({ overrides: { ...overrides } });
				if (languageChanged && overrides.language) {
					void session?.setLanguage(overrides.language);
				}
			},
			privacySignals(signals) {
				if (delegate) {
					return delegate.set.privacySignals(signals);
				}
				privacySignals = privacySignalsOf(
					signals.gpc === true,
					privacySignals.gpc.override
				);
				commit();
			},
			registerConsentCategories(categories) {
				if (delegate) {
					return delegate.set.registerConsentCategories(categories);
				}
				commit({
					consentCategories: sortedCategories([
						...(snapshot.consentCategories ?? []),
						...categories,
					]),
				});
			},
			subjectId(id) {
				// The session owns the subject id under contract 2.
				delegate?.set.subjectId(id);
			},
			vendors(patch, options) {
				// Services come from the policy under contract 2.
				delegate?.set.vendors(patch, options);
			},
		},
		subscribe: (listener) => listeners.add(listener),
	};
};
