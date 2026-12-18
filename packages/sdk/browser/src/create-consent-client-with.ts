import {
	applyExperimentAssignment,
	applyExperimentTheme,
	contractTwoHas,
	declareOwnedVendors,
	forgetOwnedVendors,
	IABUnavailableError,
} from '@inth/sdk-core';
import type {
	AllConsentNames,
	ConsentPresentation,
	ConsentSnapshot,
	HasCondition,
	HasTarget,
	KernelActiveUI,
	KernelOverrides,
	KernelUser,
	OptOutResult,
	ResolvedVendor,
	SaveInput,
	SaveResult,
} from '@inth/sdk-core';
import type {
	ConsentRuntimeIABFactory,
	ConsentRuntimeModules,
	GPPModuleLoader,
	RuntimeContract,
	RuntimeGPPOptions,
} from '@inth/sdk-core/runtime';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import {
	assertRemovedOptionsAbsent,
	isRuntimeContract,
	isSessionIABPolicy,
	policies,
	resolveSessionDeclaredVendors,
	resolveSessionOptOut,
	resolveSessionVendorChoice,
	sameOptOutState,
} from '@inth/sdk-core/session';
import type {
	PoliciesOptions,
	saveSessionIABSurface,
} from '@inth/sdk-core/session';
import type { Theme } from '@inth/sdk-ui/theme';

import { createGatedScriptActivator } from './activate-gated-scripts';
import type {
	ConsentClient,
	ConsentClientEventMap,
	ConsentModeName,
	ConsentSaveInput,
	ConsentUIOptions,
	ScriptTagClientOptions,
} from './consent-client.model';
import type { PublishDevToolsLauncher } from './create-browser-dev-tools';
import { createDeferred } from './create-deferred';
import { createBrowserRuntime } from './create-runtime';
import {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
	PRIVACY_CHOICES_ATTRIBUTE,
} from './page-actions.model';
import type { BrowserManifestMode } from './transports/manifest';
import { mountClientSessionUI, sessionOf } from './ui/mount-client-session-ui';
import type {
	ClientSessionUIHandle,
	MountClientSessionUIHooks,
	SessionUILoader,
} from './ui/mount-client-session-ui';

export {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
	PRIVACY_CHOICES_ATTRIBUTE,
} from './page-actions.model';

/** Values `data-inth-action` accepts. */
export type PageAction =
	| 'accept'
	| 'reject'
	| 'customize'
	| 'opt-out'
	| 'dismiss'
	| 'close'
	| 'banner';

const PAGE_ACTIONS: ReadonlySet<string> = new Set<PageAction>([
	'accept',
	'reject',
	'customize',
	'opt-out',
	'close',
	'dismiss',
	'banner',
]);

/** Extra wiring the entry points hand to the client. */
export interface CreateConsentClientContext {
	/** Install entry-specific globals before runtime initialization. */
	onStart?: (options: ScriptTagClientOptions) => () => void;
	/** Optional CMP factory supplied exclusively by the IAB entry. */
	createIAB?: ConsentRuntimeIABFactory;
	/** Optional IAB runtime mounter supplied exclusively by the IAB entry. */
	mountIAB?: ConsentRuntimeModules['mountIAB'];
	/** Optional IAB surface saver supplied exclusively by the IAB entry. */
	saveIABSurface?: typeof saveSessionIABSurface;
	/** Optional manifest contract factory supplied by manifest-capable entries. */
	createManifestContract?: (
		manifest: BrowserManifestMode,
		projectUrl: string,
		onIdentityTokenExpired: PoliciesOptions['onIdentityTokenExpired'],
		sdkPackage: string
	) => RuntimeContract;
	/** Loads `@inth/sdk/iab/gpp`. Only the script-tag global supplies it. */
	loadGPP?: GPPModuleLoader;
	/**
	 * Mounts the consent tools for agents. The script-tag global supplies
	 * one that waits for `inth.agent.js`; bundled apps load them on demand.
	 */
	mountAgent?: ConsentRuntimeModules['mountAgent'];
	/** The `gpp` option when the page sets none. Off unless an entry sets it. */
	defaultGPP?: RuntimeGPPOptions | boolean;
	/** Mounts the prebuilt IAB UI. Absent in ordinary and headless builds. */
	mountUI?: (
		client: ConsentClient,
		options?: ConsentUIOptions,
		hooks?: MountClientSessionUIHooks
	) => ClientSessionUIHandle;
	/** Loads the session UI (`mountSessionUI`). Absent in headless builds. */
	loadSessionUI?: SessionUILoader;
	/** A thin banner already collected the first choice. Wait for its replay before mounting. */
	deferSessionUI?: () => boolean;
	/** DevTools launcher slot published on the script-tag global. */
	publishDevToolsLauncher?: PublishDevToolsLauncher;
	/** Package name reported on `window.inth`. */
	pkg?: string;
	/** Set by the script-tag global. */
	scriptTag?: boolean;
	/** Init telemetry can differ from the entry point used in diagnostics. */
	sdkPackage?: string;
}

/** Resolved mode selected by an entry point. */
export interface ResolvedMode {
	name: ConsentModeName | 'testing' | 'custom';
	/** Optional manifest options when running in manifest mode. */
	manifest?: BrowserManifestMode;
	/** Optional pre-resolved session contract (for example from testing mode). */
	contract?: RuntimeContract;
	/** Project URL resolved from the mode if omitted at top level. */
	projectUrl?: string;
}

const dispatchDocumentEvent = function dispatchDocumentEvent(
	name: keyof ConsentClientEventMap,
	detail: unknown
): void {
	if (typeof document === 'undefined') {
		return;
	}
	document.dispatchEvent(new CustomEvent(`inth:${name}`, { detail }));
};

const callListener = function callListener<PayloadType>(
	event: keyof ConsentClientEventMap,
	listener: (payload: PayloadType) => void,
	payload: PayloadType
): void {
	try {
		listener(payload);
	} catch (error) {
		// oxlint-disable-next-line no-console -- A page listener failed; keep dispatching.
		console.error(
			`@inth/sdk: a "${event}" listener threw; the other listeners still run.`,
			error
		);
	}
};

const NO_VENDORS: readonly ResolvedVendor[] = [];

const resolvePageAction = function resolvePageAction(
	target: EventTarget | null
): PageAction | null {
	if (!(target instanceof Element)) {
		return null;
	}
	const privacyLink = target.closest(`[${PRIVACY_CHOICES_ATTRIBUTE}]`);
	if (privacyLink?.hasAttribute('data-inth-rights')) {
		return null;
	}
	const actionElement = target.closest(`[${ACTION_ATTRIBUTE}]`);
	const action = actionElement?.getAttribute(ACTION_ATTRIBUTE);
	if (action && PAGE_ACTIONS.has(action)) {
		return action as PageAction;
	}
	const link = target.closest('a[href]');
	const href = link?.getAttribute('href') ?? '';
	return href.endsWith(PREFERENCES_HASH) ? 'customize' : null;
};

const defaultGateOpen = (key: string): boolean => key === 'purpose:necessary';

const sameGates = function sameGates(
	left: ConsentSnapshot['gates'],
	right: ConsentSnapshot['gates']
): boolean {
	if (left === right) {
		return true;
	}
	if (!(left && right)) {
		return false;
	}
	for (const [key, gate] of left) {
		if (gate.open !== (right.get(key)?.open ?? defaultGateOpen(key))) {
			return false;
		}
	}
	for (const [key, gate] of right) {
		if (!left.has(key) && gate.open !== defaultGateOpen(key)) {
			return false;
		}
	}
	return true;
};

const sameVendorDenials = function sameVendorDenials(
	left: ConsentSnapshot['vendorChoice'],
	right: ConsentSnapshot['vendorChoice']
): boolean {
	if (left === right) {
		return true;
	}
	if (!(left && right) || left.denied.length !== right.denied.length) {
		return false;
	}
	return left.denied.every((id, index) => right.denied[index] === id);
};

const hasSessionChoice = function hasSessionChoice(
	kernel: ConsentClient['kernel']
): boolean {
	const session = sessionOf(kernel);
	if (!session) {
		return false;
	}
	const { state } = session;
	return (
		state.grants.length > 0 ||
		state.refusals.length > 0 ||
		state.objections.length > 0 ||
		state.rights.length > 0
	);
};

const hasSessionConsented = function hasSessionConsented(
	kernel: ConsentClient['kernel']
): boolean {
	const session = sessionOf(kernel);
	if (!session) {
		return false;
	}
	return hasSessionChoice(kernel) || session.state.acknowledgements.length > 0;
};

const resolveClientContract = function resolveClientContract(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	mode: ResolvedMode,
	pkg: string,
	resolvedProjectUrl: string | undefined,
	{ createManifestContract, sdkPackage }: CreateConsentClientContext
): RuntimeContract {
	const { contract, onIdentityTokenExpired } = options;
	if (contract !== undefined && contract !== 'policies') {
		if (isRuntimeContract(contract)) {
			return contract;
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass 'policies' on a script tag or policies() in ES modules.`
		);
	}
	if (mode.contract) {
		return mode.contract;
	}
	if (mode.manifest && resolvedProjectUrl && createManifestContract) {
		return createManifestContract(
			mode.manifest,
			resolvedProjectUrl,
			onIdentityTokenExpired,
			sdkPackage ?? pkg
		);
	}
	return policies(
		onIdentityTokenExpired ? { onIdentityTokenExpired } : undefined
	);
};

/**
 * The lifecycle of one client.
 *
 * - `created`: built; construction has no DOM or storage effects.
 * - `starting`: `start()` runs the runtime. The events it raises wait.
 * - `replaying`: those events reach page listeners, so they hear them only
 *   after the runtime started. Events raised meanwhile wait behind them.
 * - `started`: page handlers, the gated-script observer and the UI run.
 * - `disposed`: final. The public `started` reads `false` here as in
 *   `created`; `ready()` tells the two apart, since dispose before ready
 *   rejects it with `ClientDisposedError`.
 */
const clientMachine = createFSM<
	Record<string, never>,
	| { type: 'start' }
	| { type: 'replay' }
	| { type: 'started' }
	| { type: 'dispose' },
	Record<'created' | 'disposed' | 'replaying' | 'started' | 'starting', unknown>
>({
	initial: 'created',
	states: {
		created: {
			on: { dispose: { target: 'disposed' }, start: { target: 'starting' } },
		},
		disposed: {},
		replaying: {
			on: { dispose: { target: 'disposed' }, started: { target: 'started' } },
		},
		started: { on: { dispose: { target: 'disposed' } } },
		starting: {
			on: {
				dispose: { target: 'disposed' },
				replay: { target: 'replaying' },
				// `runtime.start()` threw: nothing is held back any more.
				started: { target: 'started' },
			},
		},
	},
});

/**
 * What `ready()` answers.
 *
 * - `pending`: no init result yet; `ready()` waits.
 * - `failed`: init failed; `ready()` rejects with `error`. Not final: a
 *   later `init:applied`, such as a retry that succeeded, moves to `ready`,
 *   and `ready()` then resolves and the `ready` event fires.
 * - `ready`: final; `ready()` resolves with `snapshot`.
 */
const readyMachine = createFSM<
	{ error: Error | null; snapshot: ConsentSnapshot | null },
	{ type: 'fail'; error: Error } | { type: 'ready'; snapshot: ConsentSnapshot },
	Record<'failed' | 'pending' | 'ready', unknown>
>({
	context: { error: null, snapshot: null },
	initial: 'pending',
	states: {
		failed: {
			on: {
				fail: ({ event }) => ({ context: { error: event.error } }),
				ready: ({ event }) => ({
					context: { error: null, snapshot: event.snapshot },
					target: 'ready',
				}),
			},
		},
		pending: {
			on: {
				fail: ({ event }) => ({
					context: { error: event.error },
					target: 'failed',
				}),
				ready: ({ event }) => ({
					context: { snapshot: event.snapshot },
					target: 'ready',
				}),
			},
		},
		ready: {},
	},
});

/**
 * Create the page's policies consent client without starting it.
 *
 * Construction has no DOM or storage effects. Call {@link ConsentClient.start}
 * to hydrate legacy stored records, resolve the policy and mount the UI.
 */
const BOOT_PURPOSES: ReadonlySet<string> = new Set<AllConsentNames>([
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
]);

const readBootDomCategories = (): AllConsentNames[] => {
	if (typeof document === 'undefined') {
		return [];
	}
	const out = new Set<AllConsentNames>();
	const add = (raw: string | null) => {
		const trimmed = raw?.trim();
		if (trimmed && BOOT_PURPOSES.has(trimmed)) {
			out.add(trimmed as AllConsentNames);
		}
	};
	for (const el of document.querySelectorAll(
		'script[data-inth-purpose], script[data-inth-category]'
	)) {
		add(
			el.getAttribute('data-inth-purpose') ??
				el.getAttribute('data-inth-category')
		);
	}
	for (const el of document.querySelectorAll(
		'iframe[data-inth-purpose], iframe[data-purpose], iframe[data-inth-category], iframe[data-category]'
	)) {
		add(
			el.getAttribute('data-inth-purpose') ??
				el.getAttribute('data-purpose') ??
				el.getAttribute('data-inth-category') ??
				el.getAttribute('data-category')
		);
	}
	return [...out];
};

const initialClientConsentCategories = (
	configured: AllConsentNames[] | undefined
): AllConsentNames[] | undefined => {
	const domCategories = readBootDomCategories();
	if (domCategories.length === 0) {
		return configured;
	}
	return [...new Set([...(configured ?? []), ...domCategories])];
};

// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle: construct, start, dispose.
export const createConsentClientWith = function createConsentClientWith(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	mode: ResolvedMode,
	context: CreateConsentClientContext = {}
): ConsentClient {
	const pkg = options.pkg ?? context.pkg ?? '@inth/sdk';
	assertRemovedOptionsAbsent(options, pkg);

	const resolvedProjectUrl = options.projectUrl ?? mode.projectUrl;
	const resolvedContract = resolveClientContract(
		options,
		mode,
		pkg,
		resolvedProjectUrl,
		context
	);
	if (
		options.enabled !== false &&
		!resolvedProjectUrl &&
		!resolvedContract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL (data-project-url on a script tag), or use policies({ transport | policy | backendURL }) or testing() in tests.`
		);
	}
	if (options.iab && options.iab.enabled !== false && !context.createIAB) {
		throw new Error('@inth/sdk: IAB requires the @inth/sdk/iab-client entry.');
	}

	const iabMountsSessionUI = Boolean(context.createIAB && context.mountUI);
	const runtime = createBrowserRuntime(
		{
			callbacks: options.callbacks,
			clearOnRevocation: options.clearOnRevocation,
			consentCategories: initialClientConsentCategories(
				options.consentCategories
			),
			consentSource: options.consentSource,
			createIAB: context.createIAB,
			enabled: options.enabled,
			experiment: options.experiment,
			experimentalScriptRegistry: options.experimentalScriptRegistry,
			gpp: options.gpp ?? context.defaultGPP,
			i18n: options.i18n,
			iab: context.createIAB ? (options.iab ?? { enabled: true }) : undefined,
			iframeBlocker: options.iframeBlocker,
			loadGPP: context.loadGPP,
			networkBlocker: options.networkBlocker,
			nonce: options.nonce,
			overrides: options.overrides,
			persistence: options.persistence,
			pkg,
			presentation: options.presentation,
			reloadOnConsentRevoked: options.reloadOnConsentRevoked,
			remoteScripts: options.remoteScripts,
			scriptLoader: options.scriptLoader,
			scripts: options.scripts,
			sdkPackage: context.sdkPackage,
			storageConfig: options.storageConfig,
			theme: options.ui === false ? undefined : options.ui?.theme,
			user: options.user,
			vendors: options.vendors,
			webMCP: options.webMCP,
		},
		{ contract: resolvedContract, projectUrl: resolvedProjectUrl },
		{ mountAgent: context.mountAgent, mountIAB: context.mountIAB }
	);
	const { kernel } = runtime;
	const gatedScriptsOwnerSource = Symbol('gated-scripts');
	const gatedScripts = createGatedScriptActivator(() => kernel.getSnapshot(), {
		declareOwners: (owners) => {
			declareOwnedVendors(kernel, owners, gatedScriptsOwnerSource);
		},
		nonce: options.nonce,
		registerCategories: kernel.set.registerConsentCategories,
	});
	const lifecycle = runFSM(clientMachine);
	const isDisposed = (): boolean => lifecycle.matches('disposed');
	/** Events the runtime raised while it started, replayed once it has. */
	const pendingRuntimeEvents: (() => void)[] = [];

	const listeners: {
		[EventName in keyof ConsentClientEventMap]: Set<
			(payload: ConsentClientEventMap[EventName]) => void
		>;
	} = {
		choicesChanged: new Set(),
		consent: new Set(),
		error: new Set(),
		ready: new Set(),
		surfaceShown: new Set(),
		ui: new Set(),
		uiChanged: new Set(),
	};
	const dispatch = function dispatch<
		EventName extends keyof ConsentClientEventMap,
	>(event: EventName, payload: ConsentClientEventMap[EventName]): void {
		for (const listener of listeners[event]) {
			callListener(event, listener, payload);
		}
		dispatchDocumentEvent(event, payload);
	};
	const emit = function emit<EventName extends keyof ConsentClientEventMap>(
		event: EventName,
		payload: ConsentClientEventMap[EventName]
	): void {
		if (lifecycle.matches('starting', 'replaying')) {
			pendingRuntimeEvents.push(() => dispatch(event, payload));
			return;
		}
		dispatch(event, payload);
	};

	let ui: ClientSessionUIHandle | null = null;
	let detachPageActions: (() => void) | null = null;

	let readyDeferred: ReturnType<typeof createDeferred<ConsentSnapshot>> | null =
		null;
	const readiness = runFSM(readyMachine);
	const readySnapshot = (): ConsentSnapshot | null =>
		readiness.getSnapshot().context.snapshot;
	const completeReady = function completeReady(
		snapshot: ConsentSnapshot
	): void {
		if (readiness.matches('ready') || isDisposed()) {
			return;
		}
		readiness.send({ snapshot, type: 'ready' });
		const pending = readyDeferred;
		readyDeferred = null;
		pending?.resolve(snapshot);
		dispatch('ready', snapshot);
	};
	const failReady = function failReady(error: Error): void {
		if (readiness.matches('ready')) {
			return;
		}
		readiness.send({ error, type: 'fail' });
		const pending = readyDeferred;
		readyDeferred = null;
		pending?.reject(error);
	};
	const markReady = function markReady(snapshot: ConsentSnapshot): void {
		if (lifecycle.matches('starting', 'replaying')) {
			pendingRuntimeEvents.push(() => completeReady(snapshot));
			return;
		}
		completeReady(snapshot);
	};

	const isSnapshotIAB = isSessionIABPolicy;

	// IAB is opt-in. When a policy resolves `iab-tcf` on a page without IAB
	// configured, report `IABUnavailableError` on `'error'` and throw it outside
	// the kernel's listener loop once per client.
	const iabOn =
		context.createIAB !== undefined &&
		options.iab !== false &&
		options.iab?.enabled !== false;
	let iabReported = false;
	const reportIABUnavailable = function reportIABUnavailable(
		snapshot: ConsentSnapshot
	): void {
		if (
			iabOn ||
			iabReported ||
			!isSnapshotIAB(snapshot) ||
			snapshot.externalPermissions !== undefined
		) {
			return;
		}
		iabReported = true;
		const error = context.createIAB
			? new IABUnavailableError(
					'IAB is turned off',
					'Remove `iab: false` or `iab.enabled: false`'
				)
			: new IABUnavailableError(
					'this page loads the build without IAB',
					'Load inth.iab.js instead of inth.js, or import from @inth/sdk/iab-client'
				);
		emit('error', error);
		queueMicrotask(() => {
			throw error;
		});
	};

	const initial = kernel.getSnapshot();
	let lastActiveUI: KernelActiveUI = initial.activeUI;
	let lastConsents = initial.effectivePermissions;
	let lastGates = initial.gates;
	let lastSessionDecided = hasSessionChoice(kernel);
	let lastOptOutState = resolveSessionOptOut(sessionOf(kernel), initial);
	let lastVendorChoice = resolveSessionVendorChoice(sessionOf(kernel), initial);
	let lastVendors = initial.vendors;

	const notifyConsentIfChanged = function notifyConsentIfChanged(
		snapshot: ConsentSnapshot
	): void {
		const session = sessionOf(kernel);
		const optOutState = resolveSessionOptOut(session, snapshot);
		const vendorChoice = resolveSessionVendorChoice(session, snapshot);
		const sessionDecided = hasSessionChoice(kernel);
		if (
			snapshot.effectivePermissions === lastConsents &&
			sameGates(snapshot.gates, lastGates) &&
			sessionDecided === lastSessionDecided &&
			sameOptOutState(optOutState, lastOptOutState) &&
			sameVendorDenials(vendorChoice, lastVendorChoice) &&
			snapshot.vendors === lastVendors
		) {
			return;
		}
		lastConsents = snapshot.effectivePermissions;
		lastGates = snapshot.gates;
		lastSessionDecided = sessionDecided;
		lastOptOutState = optOutState;
		lastVendorChoice = vendorChoice;
		lastVendors = snapshot.vendors;
		// While the runtime starts, `start()` scans once it is up.
		if (lifecycle.matches('replaying', 'started')) {
			gatedScripts.scan();
		}
		emit('choicesChanged', snapshot);
		emit('consent', snapshot);
	};

	const disposers: (() => void)[] = [
		() => {
			gatedScripts.dispose();
			forgetOwnedVendors(kernel, gatedScriptsOwnerSource);
		},
		kernel.events.on('init:applied', ({ snapshot }) => {
			if (lifecycle.matches('replaying', 'started')) {
				gatedScripts.scan();
			}
			markReady(snapshot);
		}),
		kernel.events.on('command:error', ({ command, error }) => {
			emit('error', error);
			if (command === 'init') {
				failReady(error instanceof Error ? error : new Error(String(error)));
			}
		}),
		kernel.events.on('surface:shown', ({ type: _type, ...impression }) => {
			emit('surfaceShown', impression);
		}),
		kernel.subscribe((snapshot) => {
			reportIABUnavailable(snapshot);
			notifyConsentIfChanged(snapshot);
			const nextUI = ui?.getActiveUI?.() ?? snapshot.activeUI;
			if (nextUI !== lastActiveUI) {
				lastActiveUI = nextUI;
				emit('uiChanged', nextUI);
				emit('ui', nextUI);
			}
		}),
	];

	const categories = (): AllConsentNames[] => runtime.consentCategories;
	let surfaceActionToken = 0;

	const syncSessionActiveUI = (next: KernelActiveUI): void => {
		if (isDisposed()) {
			return;
		}
		if (next !== 'none' && next !== lastActiveUI) {
			surfaceActionToken += 1;
		}
		if (kernel.getSnapshot().activeUI !== next) {
			kernel.set.activeUI(next);
		}
		if (next !== lastActiveUI) {
			lastActiveUI = next;
			emit('uiChanged', next);
			emit('ui', next);
		}
	};

	const closeSurfaces = (): void => {
		if (isDisposed()) {
			return;
		}
		surfaceActionToken += 1;
		if (ui?.closeSurfaces) {
			ui.closeSurfaces();
			return;
		}
		kernel.set.activeUI('none');
	};

	const openDialog = (): void => {
		if (isDisposed()) {
			return;
		}
		if (kernel.getSnapshot().externalPermissions !== undefined) {
			kernel.set.activeUI('dialog');
			return;
		}
		surfaceActionToken += 1;
		if (ui?.openSettings) {
			ui.openSettings();
			return;
		}
		kernel.set.activeUI('dialog');
	};

	const showBanner = (): void => {
		if (isDisposed()) {
			return;
		}
		surfaceActionToken += 1;
		if (ui?.showBanner) {
			ui.showBanner();
			return;
		}
		if (kernel.getSnapshot().firstLayer === 'none') {
			kernel.set.activeUI('dialog');
			return;
		}
		kernel.set.activeUI('banner');
	};

	const optOut = async (): Promise<OptOutResult> => {
		if (isDisposed()) {
			return { ok: false, reason: 'not-available' };
		}
		const snapshot = kernel.getSnapshot();
		if (snapshot.externalPermissions !== undefined) {
			openDialog();
			return { ok: false, reason: 'not-available' };
		}
		const result = await kernel.commands.optOut({
			uiSource: snapshot.activeUI,
		});
		if (!result.ok && result.reason === 'not-available') {
			openDialog();
		}
		return result;
	};

	const saveSelection = (input: SaveInput): Promise<SaveResult> => {
		if (isDisposed()) {
			return Promise.resolve({ ok: false });
		}
		const token = surfaceActionToken;
		return kernel.commands
			.save(input, { categories: categories() })
			.then((result) => {
				if (result.ok && !isDisposed() && surfaceActionToken === token) {
					closeSurfaces();
				}
				return result;
			});
	};

	const emitError = (error: unknown): void => {
		emit('error', error instanceof Error ? error : new Error(String(error)));
	};

	const restoreIABSurface = (surface: KernelActiveUI): void => {
		if (surface === 'dialog') {
			openDialog();
		} else {
			showBanner();
		}
	};

	const saveIAB = (blanket?: 'acceptAll' | 'rejectAll') => {
		const handle = runtime.iab;
		const snapshot = kernel.getSnapshot();
		const beforeState = handle?.getState?.();
		if (
			!(
				handle &&
				beforeState?.gvl &&
				isSnapshotIAB(snapshot) &&
				context.saveIABSurface
			)
		) {
			emitError(new Error('IAB privacy settings are not ready.'));
			return Promise.resolve({ ok: false });
		}
		let closeToken = surfaceActionToken;
		return context.saveIABSurface({
			closeSurface: () => {
				closeSurfaces();
				closeToken = surfaceActionToken;
			},
			getState: () => handle.getState?.(),
			kernel,
			onError: emitError,
			restoreSurface: restoreIABSurface,
			save: async () => {
				if (blanket) {
					handle[blanket]();
				}
				await handle.save();
				return undefined;
			},
			shouldRestore: () => !isDisposed() && surfaceActionToken === closeToken,
		});
	};

	const acceptAll = (): Promise<SaveResult> =>
		isSnapshotIAB(kernel.getSnapshot())
			? saveIAB('acceptAll')
			: saveSelection('all');

	const rejectAll = (): Promise<SaveResult> =>
		isSnapshotIAB(kernel.getSnapshot())
			? saveIAB('rejectAll')
			: saveSelection('none');

	const resolvedPresentation = (): ConsentPresentation | undefined =>
		applyExperimentAssignment(
			options.presentation,
			runtime.experiment,
			kernel.getSnapshot().experiment
		);

	const dismissNotice = async () => {
		if (isDisposed()) {
			return { ok: false as const, reason: 'not-required' as const };
		}
		const token = surfaceActionToken;
		const result = await kernel.commands.dismissNotice();
		if (result.ok && !isDisposed() && surfaceActionToken === token) {
			closeSurfaces();
		}
		return result;
	};

	const onPageClick = function onPageClick(event: MouseEvent): void {
		const action = resolvePageAction(event.target);
		if (!action) {
			return;
		}
		event.preventDefault();
		switch (action) {
			case 'accept': {
				void acceptAll();
				break;
			}
			case 'reject': {
				void rejectAll();
				break;
			}
			case 'customize': {
				openDialog();
				break;
			}
			case 'opt-out': {
				const optOutLink = resolvedPresentation()?.optOutLink;
				if (
					optOutLink === 'privacy-choices' ||
					optOutLink === 'california-privacy-choices'
				) {
					openDialog();
				} else {
					void optOut();
				}
				break;
			}
			case 'dismiss': {
				void dismissNotice();
				break;
			}
			case 'banner': {
				showBanner();
				break;
			}
			default: {
				closeSurfaces();
			}
		}
	};

	const client: ConsentClient = {
		acceptAll,
		closeConsentUI: closeSurfaces,
		closeDialog: closeSurfaces,
		get consentCategories() {
			return categories();
		},
		dismissNotice,
		dispose() {
			if (isDisposed()) {
				return;
			}
			lifecycle.send({ type: 'dispose' });
			if (readiness.matches('pending')) {
				const disposedError = new Error(
					`${pkg}: client was disposed before ready.`
				);
				disposedError.name = 'ClientDisposedError';
				failReady(disposedError);
			}
			detachPageActions?.();
			detachPageActions = null;
			ui?.destroy();
			ui = null;
			for (const dispose of disposers.reverse()) {
				dispose();
			}
			disposers.length = 0;
			runtime.dispose();
		},
		getDeclaredVendors() {
			const snapshot = kernel.getSnapshot();
			return isSnapshotIAB(snapshot)
				? NO_VENDORS
				: resolveSessionDeclaredVendors(sessionOf(kernel), snapshot);
		},
		getOptOutState() {
			return resolveSessionOptOut(sessionOf(kernel), kernel.getSnapshot());
		},
		getSnapshot() {
			return kernel.getSnapshot();
		},
		getVendorChoice() {
			return resolveSessionVendorChoice(
				sessionOf(kernel),
				kernel.getSnapshot()
			);
		},
		has(target: HasTarget | HasCondition<AllConsentNames>) {
			return contractTwoHas(kernel.getSnapshot(), target);
		},
		hasConsented() {
			return hasSessionConsented(kernel);
		},
		hasDecided() {
			return hasSessionConsented(kernel);
		},
		async identify(user?: KernelUser | null) {
			await runtime.identify(user ?? undefined);
		},
		isVendorAllowed(vendorId: string) {
			return contractTwoHas(kernel.getSnapshot(), { service: vendorId });
		},
		kernel,
		mode: mode.name,
		mountUI(uiOptions?: ConsentUIOptions) {
			if (isDisposed()) {
				throw new Error(
					`${pkg}: cannot mount UI after the client has been disposed.`
				);
			}
			const resolvedUIOptions =
				uiOptions ?? (options.ui === false ? undefined : options.ui);
			let createdUI: ClientSessionUIHandle | null = null;
			const uiHooks: MountClientSessionUIHooks = {
				deferMount: context.deferSessionUI,
				onActiveUIChange: syncSessionActiveUI,
				onDestroy: () => {
					if (ui === createdUI) {
						ui = null;
					}
					syncSessionActiveUI('none');
				},
				onError: emitError,
				onSettingsOpen: () => {
					surfaceActionToken += 1;
				},
			};
			if (iabMountsSessionUI && context.mountUI) {
				ui?.destroy();
				createdUI = context.mountUI(client, resolvedUIOptions, uiHooks);
				ui = createdUI;
				return ui;
			}
			if (!context.loadSessionUI) {
				throw new Error(
					'@inth/sdk: this build is headless. Load inth.js, or import `mountSessionUI` from "@inth/sdk".'
				);
			}
			ui?.destroy();
			createdUI = mountClientSessionUI(
				client,
				resolvedUIOptions,
				context.loadSessionUI,
				uiHooks
			);
			ui = createdUI;
			return ui;
		},
		on(event, listener) {
			const set = listeners[event] as Set<typeof listener>;
			set.add(listener);
			const readyWith = readySnapshot();
			if (event === 'ready' && readyWith) {
				callListener(
					event,
					listener as (payload: ConsentSnapshot) => void,
					readyWith
				);
			}
			if (event === 'ui' && readyWith) {
				callListener(
					event,
					listener as (payload: KernelActiveUI) => void,
					ui?.getActiveUI?.() ?? kernel.getSnapshot().activeUI
				);
			}
			return function unsubscribe() {
				set.delete(listener);
			};
		},
		openDialog,
		optOut,
		options,
		get presentation(): ConsentPresentation | undefined {
			return resolvedPresentation();
		},
		processIframes() {
			runtime.processIframes();
		},
		ready() {
			const { error, snapshot } = readiness.getSnapshot().context;
			if (snapshot) {
				return Promise.resolve(snapshot);
			}
			if (error) {
				return Promise.reject(error);
			}
			readyDeferred ??= createDeferred<ConsentSnapshot>();
			return readyDeferred.promise;
		},
		rejectAll,
		runtime,
		save(consents: ConsentSaveInput) {
			if (isDisposed()) {
				return Promise.resolve({ ok: false });
			}
			const snapshot = kernel.getSnapshot();
			if (isSnapshotIAB(snapshot)) {
				emit('error', new Error('Use saveIAB() to confirm IAB preferences.'));
				return Promise.resolve({ ok: false });
			}
			const { vendors, ...rest } = consents;
			const selection: Exclude<SaveInput, string> = { ...rest };
			if (vendors) {
				selection.vendors = { ...vendors };
			}
			return saveSelection(selection);
		},
		saveIAB: () => saveIAB(),
		setLanguage(code: string) {
			if (isDisposed()) {
				return;
			}
			runtime.setLanguage(code);
		},
		setOverrides(overrides: KernelOverrides) {
			if (isDisposed()) {
				return;
			}
			runtime.setOverrides(overrides);
		},
		showBanner,
		start() {
			if (!lifecycle.matches('created') || typeof document === 'undefined') {
				return;
			}
			if (context.onStart && options.enabled !== false) {
				disposers.push(context.onStart(options));
			}
			lifecycle.send({ type: 'start' });
			try {
				runtime.start();
			} catch (error) {
				lifecycle.send({ type: 'started' });
				throw error;
			}
			lifecycle.send({ type: 'replay' });
			// The IAB report made now goes ahead of the events the start raised.
			const raised = pendingRuntimeEvents.splice(0);
			reportIABUnavailable(kernel.getSnapshot());
			pendingRuntimeEvents.push(...raised);
			try {
				for (const notify of pendingRuntimeEvents) {
					if (isDisposed()) {
						break;
					}
					notify();
				}
			} finally {
				pendingRuntimeEvents.length = 0;
				lifecycle.send({ type: 'started' });
			}
			if (isDisposed()) {
				return;
			}
			gatedScripts.scan();
			if (isDisposed()) {
				return;
			}
			const observer = new MutationObserver(() => gatedScripts.scan());
			observer.observe(document.documentElement, {
				childList: true,
				subtree: true,
			});
			disposers.push(() => observer.disconnect());
			if (options.enabled === false) {
				markReady(kernel.getSnapshot());
				if (isDisposed()) {
					return;
				}
			}
			document.addEventListener('click', onPageClick);
			detachPageActions = () => {
				document.removeEventListener('click', onPageClick);
			};
			if (
				options.ui === false ||
				(iabMountsSessionUI ? !context.mountUI : !context.loadSessionUI)
			) {
				return;
			}
			const mount = function mount(): void {
				if (!(isDisposed() || ui)) {
					ui = client.mountUI();
				}
			};
			if (document.body) {
				mount();
				return;
			}
			document.addEventListener('DOMContentLoaded', mount, { once: true });
			disposers.push(() => {
				document.removeEventListener('DOMContentLoaded', mount);
			});
		},
		/** True from `start()` until `dispose()`; `false` both before and after. */
		get started() {
			return lifecycle.matches('starting', 'replaying', 'started');
		},
		subscribe(listener) {
			return kernel.subscribe(listener);
		},
		get theme(): Theme | undefined {
			if (options.ui === false) {
				return undefined;
			}
			return applyExperimentTheme(
				options.ui?.theme,
				runtime.experiment,
				kernel.getSnapshot().experiment
			);
		},
		get ui() {
			return ui;
		},
	};

	return client;
};
