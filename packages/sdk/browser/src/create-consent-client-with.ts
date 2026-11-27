import {
	applyExperimentAssignment,
	applyExperimentTheme,
	contractTwoHas,
	IABUnavailableError,
	resolveOptOutLink,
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
	OptOutState,
	ResolvedVendor,
	SaveInput,
	SaveResult,
} from '@inth/sdk-core';
import type {
	ConsentRuntimeIABFactory,
	GPPModuleLoader,
	RuntimeContract,
	RuntimeGPPOptions,
} from '@inth/sdk-core/runtime';
import {
	createManifestTransport,
	policyPacks,
} from '@inth/sdk-core/session';
import type { FetchLike } from '@inth/sdk-core/session';
import type { Theme } from '@inth/sdk-ui/theme';

import { createGatedScriptActivator } from './activate-gated-scripts';
import type {
	ConsentClient,
	ConsentClientEventMap,
	ConsentModeName,
	ConsentSaveInput,
	ConsentUIMounter,
	ConsentUIOptions,
	ScriptTagClientOptions,
} from './consent-client.model';
import type { PublishDevToolsLauncher } from './create-browser-dev-tools';
import { createDeferred } from './create-deferred';
import { createBrowserRuntime } from './create-runtime';
import { ACTION_ATTRIBUTE, PREFERENCES_HASH } from './page-actions.model';
import {
	resolveSessionDeclaredVendors,
	resolveSessionOptOut,
	resolveSessionVendorChoice,
	sameVendorChoice,
} from './session-client-state.model';
import type { BrowserManifestMode } from './transports/manifest';
import {
	mountClientSessionUI,
	sessionOf,
} from './ui/mount-client-session-ui';
import type {
	ClientSessionUIHandle,
	SessionUILoader,
} from './ui/mount-client-session-ui';

export { ACTION_ATTRIBUTE, PREFERENCES_HASH } from './page-actions.model';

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
	/** Loads `@inth/sdk/iab/gpp`. Only the script-tag global supplies it. */
	loadGPP?: GPPModuleLoader;
	/** The `gpp` option when the page sets none. Off unless an entry sets it. */
	defaultGPP?: RuntimeGPPOptions | boolean;
	/** Mounts the prebuilt IAB UI. Absent in ordinary and headless builds. */
	mountUI?: ConsentUIMounter;
	/** Loads the session UI (`mountSessionUI`). Absent in headless builds. */
	loadSessionUI?: SessionUILoader;
	/** DevTools launcher slot published on the script-tag global. */
	publishDevToolsLauncher?: PublishDevToolsLauncher;
	/** Package name reported on `window.inth`. */
	pkg?: string;
	/** Set by the script-tag global. */
	scriptTag?: boolean;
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
	const actionElement = target.closest(`[${ACTION_ATTRIBUTE}]`);
	const action = actionElement?.getAttribute(ACTION_ATTRIBUTE);
	if (action && PAGE_ACTIONS.has(action)) {
		return action as PageAction;
	}
	const link = target.closest('a[href]');
	const href = link?.getAttribute('href') ?? '';
	return href.endsWith(PREFERENCES_HASH) ? 'customize' : null;
};

const sameOptOutState = function sameOptOutState(
	left: OptOutState,
	right: OptOutState
): boolean {
	return (
		left.at === right.at &&
		left.available === right.available &&
		left.decidingCategory === right.decidingCategory &&
		left.honored === right.honored &&
		left.lock === right.lock &&
		left.optInPromptAllowedAt === right.optInPromptAllowedAt &&
		left.optedOut === right.optedOut &&
		left.reference === right.reference &&
		left.scope === right.scope &&
		left.source === right.source &&
		left.via === right.via &&
		left.categories.length === right.categories.length &&
		left.categories.every(
			(category, index) => category === right.categories[index]
		) &&
		left.rights.length === right.rights.length &&
		left.rights.every((rightName, index) => rightName === right.rights[index])
	);
};

const sameGates = function sameGates(
	left: ConsentSnapshot['gates'],
	right: ConsentSnapshot['gates']
): boolean {
	if (left === right) {
		return true;
	}
	if (!(left && right) || left.size !== right.size) {
		return false;
	}
	for (const [key, gate] of left) {
		if (right.get(key)?.open !== gate.open) {
			return false;
		}
	}
	return true;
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

const isRuntimeContract = (value: unknown): value is RuntimeContract =>
	typeof value === 'object' &&
	value !== null &&
	(value as { contract?: unknown }).contract === 2 &&
	typeof (value as { createKernel?: unknown }).createKernel === 'function';

const territoryFrom = (
	manifestOptions: BrowserManifestMode,
	overrides: KernelOverrides | undefined
): string | null | undefined => {
	if (manifestOptions.territory !== undefined) {
		return manifestOptions.territory;
	}
	const country = overrides?.country ?? manifestOptions.inputs?.country;
	const region = overrides?.region ?? manifestOptions.inputs?.region;
	if (!country) {
		return undefined;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

const resolveClientContract = function resolveClientContract(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	mode: ResolvedMode,
	pkg: string,
	resolvedProjectUrl: string | undefined
): RuntimeContract {
	const { contract, onIdentityTokenExpired } = options;
	if (contract !== undefined && contract !== 'policies') {
		if (isRuntimeContract(contract)) {
			return contract;
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass 'policies' on a script tag or policyPacks() in ES modules.`
		);
	}
	if (mode.contract) {
		return mode.contract;
	}
	if (mode.manifest && resolvedProjectUrl) {
		const territory = territoryFrom(mode.manifest, options.overrides);
		const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL: resolvedProjectUrl,
			fetch: mode.manifest.fetch as FetchLike | undefined,
			headers: mode.manifest.headers,
		};
		if (territory !== undefined) {
			manifestOptions.territory = territory;
		}
		const transport = createManifestTransport(manifestOptions);
		const sessionOptions: Parameters<typeof policyPacks>[0] = { transport };
		if (onIdentityTokenExpired) {
			sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
		}
		return policyPacks(sessionOptions);
	}
	return policyPacks(
		onIdentityTokenExpired ? { onIdentityTokenExpired } : undefined
	);
};

const assertRemovedOptionsAbsent = function assertRemovedOptionsAbsent(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	pkg: string
): void {
	const raw = options as Record<string, unknown>;
	if (raw.userConsent !== undefined) {
		throw new Error(
			`${pkg}: \`userConsent\` has been removed. Use \`readVerifiedState()\` + \`resolveFirstPaint()\` (\`firstPaintInput.state\`) from "@inth/sdk/session" on the server, and \`user: { externalId, identityToken }\` on the client.`
		);
	}
	if (raw.prefetch !== undefined) {
		throw new Error(
			`${pkg}: \`prefetch\` has been removed. The policies session reads \`/v1/consent/init\` directly, or use \`resolveFirstPaint()\` / \`firstPaintForRequest()\` from "@inth/sdk/session" for server first paint.`
		);
	}
};

/**
 * Create the page's policies consent client without starting it.
 *
 * Construction has no DOM or storage effects. Call {@link ConsentClient.start}
 * to hydrate legacy stored records, resolve the policy and mount the UI.
 */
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
		resolvedProjectUrl
	);
	if (
		options.enabled !== false &&
		!resolvedProjectUrl &&
		!resolvedContract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL (data-project-url on a script tag), or use policyPacks({ transport | policy | backendURL }) or testing() in tests.`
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
			consentCategories: options.consentCategories,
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
			scriptLoader: options.scriptLoader,
			scripts: options.scripts,
			storageConfig: options.storageConfig,
			theme: options.ui === false ? undefined : options.ui?.theme,
			user: options.user,
			vendors: options.vendors,
		},
		{ contract: resolvedContract, projectUrl: resolvedProjectUrl }
	);
	const { kernel } = runtime;
	const gatedScripts = createGatedScriptActivator(() => kernel.getSnapshot(), {
		nonce: options.nonce,
		registerCategories: kernel.set.registerConsentCategories,
	});
	let startingRuntime = false;
	let drainingRuntimeEvents = false;
	const pendingRuntimeEvents: (() => void)[] = [];

	const listeners: {
		[EventName in keyof ConsentClientEventMap]: Set<
			(payload: ConsentClientEventMap[EventName]) => void
		>;
	} = {
		consent: new Set(),
		error: new Set(),
		ready: new Set(),
		surfaceShown: new Set(),
		ui: new Set(),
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
		if (startingRuntime || drainingRuntimeEvents) {
			pendingRuntimeEvents.push(() => dispatch(event, payload));
			return;
		}
		dispatch(event, payload);
	};

	let ui: ClientSessionUIHandle | null = null;
	let started = false;
	let disposed = false;
	let detachPageActions: (() => void) | null = null;

	let readyDeferred: ReturnType<typeof createDeferred<ConsentSnapshot>> | null =
		null;
	let readySnapshot: ConsentSnapshot | null = null;
	let readyError: Error | null = null;
	const completeReady = function completeReady(
		snapshot: ConsentSnapshot
	): void {
		if (readySnapshot || disposed) {
			return;
		}
		readyError = null;
		readySnapshot = snapshot;
		const pending = readyDeferred;
		readyDeferred = null;
		pending?.resolve(snapshot);
		dispatch('ready', snapshot);
	};
	const failReady = function failReady(error: Error): void {
		if (readySnapshot) {
			return;
		}
		readyError = error;
		const pending = readyDeferred;
		readyDeferred = null;
		pending?.reject(error);
	};
	const markReady = function markReady(snapshot: ConsentSnapshot): void {
		if (startingRuntime || drainingRuntimeEvents) {
			pendingRuntimeEvents.push(() => completeReady(snapshot));
			return;
		}
		completeReady(snapshot);
	};

	const isSnapshotIAB = (snapshot: ConsentSnapshot): boolean =>
		snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true;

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
			sameVendorChoice(vendorChoice, lastVendorChoice) &&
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
		if (started && !startingRuntime) {
			gatedScripts.scan();
		}
		emit('consent', snapshot);
	};

	const disposers: (() => void)[] = [
		gatedScripts.dispose,
		kernel.events.on('init:applied', ({ snapshot }) => {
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
				emit('ui', nextUI);
			}
		}),
	];

	const categories = (): AllConsentNames[] => runtime.consentCategories;
	let surfaceActionToken = 0;

	const syncSessionActiveUI = (next: KernelActiveUI): void => {
		if (disposed) {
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
			emit('ui', next);
		}
	};

	const closeSurfaces = (): void => {
		if (disposed) {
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
		if (disposed) {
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
		if (disposed) {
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
		if (disposed) {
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
		if (disposed) {
			return Promise.resolve({ ok: false });
		}
		const token = surfaceActionToken;
		return kernel.commands
			.save(input, { categories: categories() })
			.then((result) => {
				if (result.ok && !disposed && surfaceActionToken === token) {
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

	const iabSaveRecorded = (
		afterState:
			| { readonly authority?: unknown; readonly tcString?: string | null }
			| null
			| undefined,
		beforeAuthority: unknown
	): boolean =>
		afterState?.authority !== beforeAuthority ||
		(typeof afterState?.tcString === 'string' && afterState.tcString.length > 0);

	const saveIAB = async (blanket?: 'acceptAll' | 'rejectAll') => {
		const handle = runtime.iab;
		const snapshot = kernel.getSnapshot();
		const beforeState = handle?.getState?.();
		if (!(handle && beforeState?.gvl && isSnapshotIAB(snapshot))) {
			emitError(new Error('IAB privacy settings are not ready.'));
			return { ok: false };
		}
		const surface = snapshot.activeUI;
		const wasOpen = surface === 'banner' || surface === 'dialog';
		if (wasOpen) {
			closeSurfaces();
		}
		const closeToken = surfaceActionToken;
		let failed = false;
		try {
			if (blanket) {
				handle[blanket]();
			}
			await handle.save();
		} catch (error) {
			failed = true;
			emitError(error);
		}
		const recorded =
			!failed && iabSaveRecorded(handle.getState?.(), beforeState.authority);
		if (
			wasOpen &&
			!recorded &&
			!disposed &&
			surfaceActionToken === closeToken &&
			kernel.getSnapshot().activeUI === 'none'
		) {
			restoreIABSurface(surface);
		}
		return { ok: recorded };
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
		if (disposed) {
			return { ok: false as const, reason: 'not-required' as const };
		}
		const token = surfaceActionToken;
		const result = await kernel.commands.dismissNotice();
		if (result.ok && !disposed && surfaceActionToken === token) {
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
				const { variant } = resolveOptOutLink(
					undefined,
					resolvedPresentation()?.optOutLink
				);
				if (variant === 'privacy-choices') {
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
		closeDialog: closeSurfaces,
		get consentCategories() {
			return categories();
		},
		dismissNotice,
		dispose() {
			if (disposed) {
				return;
			}
			disposed = true;
			started = false;
			if (!readySnapshot && !readyError) {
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
			return resolveSessionVendorChoice(sessionOf(kernel), kernel.getSnapshot());
		},
		has(target: HasTarget | HasCondition<AllConsentNames>) {
			return contractTwoHas(kernel.getSnapshot(), target);
		},
		hasConsented() {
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
			if (disposed) {
				throw new Error(
					`${pkg}: cannot mount UI after the client has been disposed.`
				);
			}
			const resolvedUIOptions =
				uiOptions ?? (options.ui === false ? undefined : options.ui);
			if (iabMountsSessionUI && context.mountUI) {
				ui?.destroy();
				ui = context.mountUI(client, resolvedUIOptions);
				return ui;
			}
			if (!context.loadSessionUI) {
				throw new Error(
					'@inth/sdk: this build is headless. Load inth.js, or import `mountSessionUI` from "@inth/sdk".'
				);
			}
			ui?.destroy();
			const createdUI = mountClientSessionUI(
				client,
				resolvedUIOptions,
				context.loadSessionUI,
				{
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
				}
			);
			ui = createdUI;
			return ui;
		},
		on(event, listener) {
			const set = listeners[event] as Set<typeof listener>;
			set.add(listener);
			if (event === 'ready' && readySnapshot) {
				callListener(
					event,
					listener as (payload: ConsentSnapshot) => void,
					readySnapshot
				);
			}
			if (event === 'ui' && readySnapshot) {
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
			if (readySnapshot) {
				return Promise.resolve(readySnapshot);
			}
			if (readyError) {
				return Promise.reject(readyError);
			}
			readyDeferred ??= createDeferred<ConsentSnapshot>();
			return readyDeferred.promise;
		},
		rejectAll,
		runtime,
		save(consents: ConsentSaveInput) {
			if (disposed) {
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
			if (disposed) {
				return;
			}
			runtime.setLanguage(code);
		},
		setOverrides(overrides: KernelOverrides) {
			if (disposed) {
				return;
			}
			runtime.setOverrides(overrides);
		},
		showBanner,
		start() {
			if (started || disposed || typeof document === 'undefined') {
				return;
			}
			started = true;
			if (context.onStart && options.enabled !== false) {
				disposers.push(context.onStart(options));
			}
			startingRuntime = true;
			try {
				runtime.start();
			} finally {
				startingRuntime = false;
			}
			reportIABUnavailable(kernel.getSnapshot());
			drainingRuntimeEvents = true;
			try {
				for (const notify of pendingRuntimeEvents) {
					if (disposed) {
						break;
					}
					notify();
				}
			} finally {
				drainingRuntimeEvents = false;
				pendingRuntimeEvents.length = 0;
			}
			if (disposed) {
				return;
			}
			gatedScripts.scan();
			if (disposed) {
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
				if (disposed) {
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
				if (!(disposed || ui)) {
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
		get started() {
			return started;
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
