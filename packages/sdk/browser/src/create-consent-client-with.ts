import {
	applyExperimentAssignment,
	applyExperimentTheme,
	CONTRACT_TWO_BUILD,
	contractTwoHas,
	evaluateConsent,
	declareOwnedVendors,
	forgetOwnedVendors,
	IABUnavailableError,
	isVendorAllowed,
	resolveOptOut,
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
	SaveResult,
	SaveInput,
	ProviderTransportFactory,
	ResolvedVendor,
} from '@inth/sdk-core';
import { isIABConfigured } from '@inth/sdk-core/runtime';
import type {
	ConsentRuntimeIABFactory,
	GPPModuleLoader,
	RuntimeContract,
	RuntimeGPPOptions,
} from '@inth/sdk-core/runtime';
import {
	activateOptOutLink,
	getOptOutReceiptData,
	optOutConsentSurface,
	saveConsentSurface,
	saveConsentSurfaceWithOptInCheck,
	saveIABConsentSurface,
	showConsentSurface,
	subscribeOptOutReceiptData,
} from '@inth/sdk-core/surface-actions';
import { hosted } from '@inth/sdk-core/transports';
import type { Theme } from '@inth/sdk-ui/theme';

import { createGatedScriptActivator } from './activate-gated-scripts';
import type {
	ConsentClient,
	ConsentClientEventMap,
	ScriptTagClientOptions,
	ConsentModeName,
	ConsentSaveInput,
	ConsentUIMounter,
	ConsentUIOptions,
} from './consent-client.model';
import type { PublishDevToolsLauncher } from './create-browser-dev-tools';
import { createDeferred } from './create-deferred';
import { createBrowserRuntime } from './create-runtime';
import { hasDecided } from './has-decided';
import { ACTION_ATTRIBUTE, PREFERENCES_HASH } from './page-actions.model';
import {
	mountClientSessionUI,
	sessionOf,
} from './ui/mount-client-session-ui';
import type {
	ClientSessionUIHandle,
	SessionUILoader,
} from './ui/mount-client-session-ui';
import {
	closeOptInConfirmation,
	closeOptOutConfirmation,
} from './ui/opt-out-confirmation-state';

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
	/** Whether `inth.gpp.js` has already provided a GPP module. */
	gppProvided?: () => boolean;
	/** Called when GPP is refused on a policies session so any pre-installed stub is removed. */
	onGPPRefused?: () => void;
	/** The `gpp` option when the page sets none. Off unless an entry sets it. */
	defaultGPP?: RuntimeGPPOptions | boolean;
	/** Mounts the prebuilt UI. Absent in the headless build. */
	mountUI?: ConsentUIMounter;
	/** Loads the session UI (`mountSessionUI`). Absent in headless builds. */
	loadSessionUI?: SessionUILoader;
	/**
	 * Resolves `contract: 'policies'` into a `RuntimeContract`. Only the
	 * hosted script-tag build supplies it so ESM contract-1 entries keep
	 * the session kernel out of their graph.
	 */
	resolvePoliciesContract?: () => RuntimeContract;
	/**
	 * The launcher slot the prebuilt UI's trigger reads. Only the
	 * script-tag global uses it; see `GlobalApiBase.publishDevToolsLauncher`.
	 */
	publishDevToolsLauncher?: PublishDevToolsLauncher;
	/** Package name reported on `window.inth`. */
	pkg?: string;
	/**
	 * Set by the script-tag global. Script-tag files are always production
	 * builds, so their development diagnostics key off the page's host.
	 */
	scriptTag?: boolean;
}

/** Transport already selected by an entry point. */
export interface ResolvedMode {
	factory: ProviderTransportFactory;
	name: ConsentModeName | 'testing' | 'custom';
}

/**
 * The mode a transport factory such as `hosted()` or `manifest()` names.
 *
 * @internal
 */
export const factoryMode = function factoryMode(
	factory: ProviderTransportFactory
): ResolvedMode {
	const { kind } = factory;
	return {
		factory,
		name: kind === 'hosted' || kind === 'manifest' ? kind : 'custom',
	};
};

/**
 * The hosted backend at `projectUrl`.
 *
 * @param pkg - The entry, for the error.
 * @throws {Error} Without a `projectUrl`.
 * @internal
 */
export const hostedMode = function hostedMode(
	projectUrl: string | undefined,
	pkg: string
): ResolvedMode {
	if (!projectUrl) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL (data-project-url on a script tag), or use testing() from @inth/sdk/testing in tests.`
		);
	}
	return { factory: hosted({ projectUrl }), name: 'hosted' };
};

const dispatchDocumentEvent = function dispatchDocumentEvent(
	name: keyof ConsentClientEventMap,
	detail: unknown
): void {
	if (typeof document === 'undefined') {
		return;
	}
	document.dispatchEvent(new CustomEvent(`inth:${name}`, { detail }));
};

/**
 * Run one `on()` listener so a throw is reported instead of stopping the
 * listeners after it and the matching `inth:*` document event.
 */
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

const resolveClientContract = function resolveClientContract(
	contract: ScriptTagClientOptions['contract'],
	context: CreateConsentClientContext,
	pkg: string
): RuntimeContract | undefined {
	if (contract === undefined) {
		return undefined;
	}
	if (contract === 'policies') {
		if (!context.resolvePoliciesContract) {
			throw new Error(
				`${pkg}: \`contract: 'policies'\` is only supported in the hosted script-tag build (inth.js / inth.hosted.js). Pass \`policyPacks()\` in ES modules.`
			);
		}
		return context.resolvePoliciesContract();
	}
	if (isRuntimeContract(contract)) {
		return contract;
	}
	throw new Error(
		`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass 'policies' on a script tag or policyPacks() in ES modules.`
	);
};

/**
 * Refuse options that do not run on the policies session yet so an opted-in
 * page fails plainly at `init` instead of running half of a feature.
 */
// oxlint-disable-next-line complexity -- One explicit check per unsupported option.
const assertSessionOptionsSupported = function assertSessionOptionsSupported(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	context: CreateConsentClientContext,
	pkg: string,
	resolvedContract: RuntimeContract,
	resolvedProjectUrl: string | undefined
): void {
	const unsupported = (option: string): never => {
		throw new Error(
			`${pkg}: \`${option}\` is not supported with the policies contract yet.`
		);
	};
	if (options.experiment !== undefined) {
		unsupported('experiment');
	}
	if (options.consentSource !== undefined) {
		unsupported('consentSource');
	}
	if (
		(options.iab && options.iab.enabled !== false) ||
		(context.createIAB !== undefined &&
			options.iab !== false &&
			options.iab?.enabled !== false)
	) {
		unsupported('iab');
	}
	if (
		(options.gpp !== undefined && options.gpp !== false) ||
		(context.gppProvided?.() === true && options.gpp !== false)
	) {
		context.onGPPRefused?.();
		unsupported('gpp');
	}
	if (options.user !== undefined) {
		unsupported('user');
	}
	if (options.userConsent !== undefined) {
		unsupported('userConsent');
	}
	if (options.prefetch !== undefined) {
		unsupported('prefetch');
	}
	if (
		options.enabled !== false &&
		!resolvedProjectUrl &&
		!resolvedContract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required for the policies contract.`
		);
	}
};

const resolveSessionProjectUrl = function resolveSessionProjectUrl(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	mode: ResolvedMode
): string | undefined {
	if (options.projectUrl) {
		return options.projectUrl;
	}
	const fromFactory = (mode.factory as { projectUrl?: unknown }).projectUrl;
	return typeof fromFactory === 'string' && fromFactory
		? fromFactory
		: undefined;
};

/**
 * Create the page's consent client without starting it.
 *
 * Construction has no DOM or storage effects. Call {@link ConsentClient.start}
 * to hydrate stored records, resolve the policy and mount the UI.
 *
 * @throws {Error} When `options.iab` is on in an entry without IAB, or when
 * an option unsupported by the policies contract is configured.
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle: construct, start, dispose.
export const createConsentClientWith = function createConsentClientWith(
	options: Omit<ScriptTagClientOptions, 'mode'>,
	mode: ResolvedMode,
	context: CreateConsentClientContext = {}
): ConsentClient {
	const pkg = options.pkg ?? context.pkg ?? '@inth/sdk';
	const resolvedContract = resolveClientContract(options.contract, context, pkg);
	const resolvedProjectUrl = resolveSessionProjectUrl(options, mode);
	if (resolvedContract) {
		assertSessionOptionsSupported(
			options,
			context,
			pkg,
			resolvedContract,
			resolvedProjectUrl
		);
	}
	if (options.iab && options.iab.enabled !== false && !context.createIAB) {
		throw new Error('@inth/sdk: IAB requires the @inth/sdk/iab-client entry.');
	}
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
			gpp: resolvedContract ? undefined : (options.gpp ?? context.defaultGPP),
			i18n: options.i18n,
			iab: context.createIAB ? (options.iab ?? { enabled: true }) : undefined,
			iframeBlocker: options.iframeBlocker,
			loadGPP: resolvedContract ? undefined : context.loadGPP,
			mode: mode.factory,
			networkBlocker: options.networkBlocker,
			nonce: options.nonce,
			overrides: options.overrides,
			persistence: options.persistence,
			pkg,
			prefetch: options.prefetch,
			presentation: options.presentation,
			reloadOnConsentRevoked: options.reloadOnConsentRevoked,
			scriptLoader: options.scriptLoader,
			scripts: options.scripts,
			storageConfig: options.storageConfig,
			theme: options.ui === false ? undefined : options.ui?.theme,
			user: options.user,
			userConsent: options.userConsent,
			vendors: options.vendors,
		},
		{ contract: resolvedContract, projectUrl: resolvedProjectUrl }
	);
	const { kernel } = runtime;
	// Inert tags own the vendor slugs they name, the way scripts, rules and
	// iframes do, so a stored denial holds before a backend declares them.
	const gatedVendorSource = Symbol('gated-scripts');
	const gatedScripts = createGatedScriptActivator(() => kernel.getSnapshot(), {
		declareVendors: (owners) =>
			declareOwnedVendors(kernel, owners, gatedVendorSource),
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
			// A ready listener may dispose the client. Let the runtime finish
			// registering its own resources before notifying browser listeners.
			pendingRuntimeEvents.push(() => completeReady(snapshot));
			return;
		}
		completeReady(snapshot);
	};

	// IAB is opt-in. The stock banner and dialog stand aside for an `iab`
	// policy, so a page without the IAB UI would leave the visitor with no
	// banner at all, whatever vendor data the backend sent. Report it as an
	// `error` event and throw it outside the kernel's listener loop, so it
	// reaches the console as an uncaught error. Once per client.
	const iabOn =
		context.createIAB !== undefined &&
		isIABConfigured(options.iab ?? { enabled: true });
	let iabReported = false;
	const reportIABUnavailable = function reportIABUnavailable(
		snapshot: ConsentSnapshot
	): void {
		if (
			iabOn ||
			iabReported ||
			snapshot.resolution.status !== 'matched' ||
			snapshot.policyRule.model !== 'iab' ||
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
	let lastHasConsented = initial.explicitChoice;
	let lastSessionDecided =
		CONTRACT_TWO_BUILD && initial.contract === 2
			? hasSessionChoice(kernel)
			: false;
	let lastOptOutState = resolveOptOut(initial, getOptOutReceiptData(kernel));
	let lastVendorChoice = initial.vendorChoice;
	let lastVendors = initial.vendors;
	const notifyConsentIfChanged = function notifyConsentIfChanged(
		snapshot: ConsentSnapshot
	): void {
		const optOutState = resolveOptOut(snapshot, getOptOutReceiptData(kernel));
		const sessionDecided =
			CONTRACT_TWO_BUILD && snapshot.contract === 2
				? hasSessionChoice(kernel)
				: false;
		if (
			snapshot.effectivePermissions === lastConsents &&
			sameGates(snapshot.gates, lastGates) &&
			snapshot.explicitChoice === lastHasConsented &&
			sessionDecided === lastSessionDecided &&
			sameOptOutState(optOutState, lastOptOutState) &&
			snapshot.vendorChoice === lastVendorChoice &&
			snapshot.vendors === lastVendors
		) {
			return;
		}
		lastConsents = snapshot.effectivePermissions;
		lastGates = snapshot.gates;
		lastHasConsented = snapshot.explicitChoice;
		lastSessionDecided = sessionDecided;
		lastOptOutState = optOutState;
		lastVendorChoice = snapshot.vendorChoice;
		lastVendors = snapshot.vendors;
		if (started && !startingRuntime) {
			gatedScripts.scan();
		}
		emit('consent', snapshot);
	};
	const disposers: (() => void)[] = [
		gatedScripts.dispose,
		() => forgetOwnedVendors(kernel, gatedVendorSource),
		kernel.events.on('init:applied', ({ snapshot }) => {
			markReady(snapshot);
		}),
		kernel.events.on('command:error', ({ command, error }) => {
			emit('error', error);
			if (command === 'init' && resolvedContract) {
				failReady(error instanceof Error ? error : new Error(String(error)));
			}
		}),
		kernel.events.on('surface:shown', ({ type: _type, ...impression }) => {
			emit('surfaceShown', impression);
		}),
		subscribeOptOutReceiptData(kernel, () => {
			notifyConsentIfChanged(kernel.getSnapshot());
		}),
		// Saves and hydration can change permissions, opt-out state or receipts;
		// one subscription observes every path.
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

	// The categories the dialog offers: `necessary` plus the choice scope,
	// in core's fixed display order, as in the preference draft and every
	// framework.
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

	// Surfaces close and follow through core's surface actions: a save
	// closes on the local record, explicit navigation supersedes it.
	// On a policies session with a mounted stock UI, the session UI controller
	// owns what is on screen and drives `activeUI` and the `ui` event.
	const closeSurfaces = (): void => {
		if (disposed) {
			return;
		}
		surfaceActionToken += 1;
		closeOptInConfirmation(kernel);
		closeOptOutConfirmation(kernel);
		if (resolvedContract && ui?.closeSurfaces) {
			ui.closeSurfaces();
			return;
		}
		showConsentSurface(kernel, 'none');
	};
	const openDialog = (): void => {
		if (disposed) {
			return;
		}
		surfaceActionToken += 1;
		closeOptInConfirmation(kernel);
		closeOptOutConfirmation(kernel);
		if (resolvedContract && ui?.openSettings) {
			ui.openSettings();
			return;
		}
		showConsentSurface(kernel, 'dialog');
	};
	const showBanner = (): void => {
		if (disposed) {
			return;
		}
		surfaceActionToken += 1;
		closeOptInConfirmation(kernel);
		closeOptOutConfirmation(kernel);
		if (resolvedContract && ui?.showBanner) {
			ui.showBanner();
			return;
		}
		if (resolvedContract && kernel.getSnapshot().firstLayer === 'none') {
			showConsentSurface(kernel, 'dialog');
			return;
		}
		showConsentSurface(kernel, 'banner');
	};
	const optOut = async (): Promise<OptOutResult> => {
		if (disposed) {
			return { ok: false, reason: 'not-available' };
		}
		const snapshot = kernel.getSnapshot();
		if (CONTRACT_TWO_BUILD && snapshot.contract === 2) {
			const result = await kernel.commands.optOut({
				uiSource: snapshot.activeUI,
			});
			if (!result.ok && result.reason === 'not-available') {
				openDialog();
			}
			return result;
		}
		return optOutConsentSurface(kernel);
	};
	const saveSelection = (input: SaveInput): Promise<SaveResult> => {
		if (disposed) {
			return Promise.resolve({ ok: false });
		}
		closeOptOutConfirmation(kernel);
		if (CONTRACT_TWO_BUILD && kernel.getSnapshot().contract === 2) {
			const token = surfaceActionToken;
			return kernel.commands
				.save(input, { categories: categories() })
				.then((result) => {
					if (result.ok && !disposed && surfaceActionToken === token) {
						closeSurfaces();
					}
					return result;
				});
		}
		return saveConsentSurface(kernel, () =>
			kernel.commands.save(input, { categories: categories() })
		);
	};
	/**
	 * Save an IAB choice through the CMP, applying a blanket first. The IAB
	 * UI has no opt-in fallback: without the CMP and its vendor list it shows
	 * the error, so this reports one and confirms nothing.
	 */
	const emitError = (error: unknown): void => {
		emit('error', error instanceof Error ? error : new Error(String(error)));
	};
	const saveIAB = async (blanket?: 'acceptAll' | 'rejectAll') => {
		const handle = runtime.iab;
		const snapshot = kernel.getSnapshot();
		try {
			if (
				!(handle && snapshot.iab?.gvl && snapshot.policyRule.model === 'iab')
			) {
				throw new Error('IAB privacy settings are not ready.');
			}
			return await saveIABConsentSurface(
				kernel,
				() => {
					if (blanket) {
						handle[blanket]();
					}
					return handle.save();
				},
				emitError
			);
		} catch (error) {
			emitError(error);
			return { ok: false };
		}
	};
	const acceptAll = (): Promise<SaveResult> =>
		kernel.getSnapshot().policyRule.model === 'iab'
			? saveIAB('acceptAll')
			: saveSelection('all');
	const rejectAll = (): Promise<SaveResult> =>
		kernel.getSnapshot().policyRule.model === 'iab'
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
		if (
			result.ok &&
			!disposed &&
			surfaceActionToken === token &&
			CONTRACT_TWO_BUILD &&
			kernel.getSnapshot().contract === 2
		) {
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
				const snapshot = kernel.getSnapshot();
				if (CONTRACT_TWO_BUILD && snapshot.contract === 2) {
					void acceptAll();
				} else if (snapshot.policyRule.model === 'iab') {
					void saveIAB('acceptAll');
				} else {
					void saveConsentSurfaceWithOptInCheck(
						kernel,
						'all',
						() => kernel.commands.save('all', { categories: categories() }),
						{ categories: categories() }
					);
				}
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
				if (CONTRACT_TWO_BUILD && kernel.getSnapshot().contract === 2) {
					if (variant === 'privacy-choices') {
						openDialog();
					} else {
						void optOut();
					}
				} else {
					void activateOptOutLink(kernel, variant);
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
			closeOptInConfirmation(kernel);
			closeOptOutConfirmation(kernel);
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
			return snapshot.model === 'iab'
				? NO_VENDORS
				: (snapshot.vendors?.declared ?? NO_VENDORS);
		},
		getOptOutState() {
			return resolveOptOut(kernel.getSnapshot(), getOptOutReceiptData(kernel));
		},
		getSnapshot() {
			return kernel.getSnapshot();
		},
		getVendorChoice() {
			return kernel.getSnapshot().vendorChoice;
		},
		has(target: HasTarget | HasCondition<AllConsentNames>) {
			const snapshot = kernel.getSnapshot();
			if (CONTRACT_TWO_BUILD && snapshot.contract === 2) {
				return contractTwoHas(snapshot, target);
			}
			// On contract-1 pages, both ESM and script-tag builds answer `{ service }`
			// from the vendor rule (`isVendorAllowed`).
			if (
				CONTRACT_TWO_BUILD &&
				typeof target === 'object' &&
				'service' in target
			) {
				return (
					!('operation' in target) && isVendorAllowed(snapshot, target.service)
				);
			}
			return evaluateConsent(
				{ category: target as HasCondition<AllConsentNames> },
				snapshot
			);
		},
		hasConsented() {
			const snapshot = kernel.getSnapshot();
			return CONTRACT_TWO_BUILD && snapshot.contract === 2
				? hasSessionConsented(kernel)
				: hasDecided(snapshot);
		},
		async identify(user: KernelUser) {
			if (resolvedContract) {
				throw new Error(
					`${pkg}: \`identify\` is not supported with the policies contract yet.`
				);
			}
			await runtime.identify(user);
		},
		isVendorAllowed(vendorId: string) {
			const snapshot = kernel.getSnapshot();
			return CONTRACT_TWO_BUILD && snapshot.contract === 2
				? contractTwoHas(snapshot, { service: vendorId })
				: isVendorAllowed(snapshot, vendorId);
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
			if (resolvedContract) {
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
			}
			if (!context.mountUI) {
				throw new Error(
					'@inth/sdk: this build is headless. Load inth.js, or import `mountConsentUI` from "@inth/sdk".'
				);
			}
			ui?.destroy();
			ui = context.mountUI(client, resolvedUIOptions);
			return ui;
		},
		on(event, listener) {
			const set = listeners[event] as Set<typeof listener>;
			set.add(listener);
			// A listener attached after the fact still learns the runtime is
			// ready, the way a resolved promise would tell it; a `ui` listener
			// learns which surface is already up, so a custom banner wired
			// after a fast offline init does not miss its cue.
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
			if (snapshot.policyRule.model === 'iab') {
				emit('error', new Error('Use saveIAB() to confirm IAB preferences.'));
				return Promise.resolve({ ok: false });
			}
			const { vendors, ...rest } = consents;
			const selection: Exclude<SaveInput, string> =
				CONTRACT_TWO_BUILD && snapshot.contract === 2
					? { ...rest }
					: (() => {
							const allowed = new Set<string>(categories());
							return Object.fromEntries(
								Object.entries(rest).filter(([name]) => allowed.has(name))
							);
						})();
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
			// A prefetch can carry the policy before any snapshot changes.
			reportIABUnavailable(kernel.getSnapshot());
			drainingRuntimeEvents = true;
			try {
				// Listener-triggered events follow notifications already queued.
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
			// Inert `<script type="text/plain" data-inth-category>` tags a
			// returning visitor already consented to run straight away.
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
				// Nothing will ever resolve a policy; do not leave `ready()`
				// hanging for callers that gate analytics on it.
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
				(resolvedContract ? !context.loadSessionUI : !context.mountUI)
			) {
				return;
			}
			// A script in `<head>` runs before `<body>` exists; the runtime can
			// start now, the UI has to wait for somewhere to mount.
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
		async syncUserConsent(value) {
			if (resolvedContract) {
				throw new Error(
					`${pkg}: \`userConsent\` is not supported with the policies contract yet.`
				);
			}
			runtime.syncUserConsent(value);
			if (
				value !== null &&
				value !== undefined &&
				typeof (value as PromiseLike<unknown>).then === 'function'
			) {
				try {
					await value;
				} catch {
					// Rejection already releases the pending hold.
				}
			}
		},
		get theme(): Theme | undefined {
			// A headless client renders nothing, so an arm's theme has nothing
			// to override; the getter stays `undefined` whatever is assigned.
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
