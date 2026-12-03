/**
 * The page's consent engine: the policies session runtime behind
 * `@inth/astro/client`.
 *
 * Astro is an MPA and islands do not share a component tree, so the
 * integration injects a page script that starts one client per page; islands,
 * plain `<script>` tags and any framework on the page all read that one
 * object.
 *
 * The engine builds a policies session runtime via `createSessionRuntimeWith`
 * (no contract-1 kernel or persistence writer), automatically attaches the
 * session surfaces (`./browser/session-surfaces`) to the live `ConsentSession`,
 * and survives ClientRouter navigation across `astro:before-swap`,
 * `astro:after-swap`, and `astro:page-load`.
 *
 * @internal
 */

import { applyExperimentTheme, contractTwoHas } from '@inth/sdk/engine';
import type {
	ConsentSnapshot,
	KernelIABState,
	KernelUser,
	ResolvedVendor,
} from '@inth/sdk/engine';
import { getEventDispatcher as getRuntimeEventDispatcher } from '@inth/sdk/events';
import type { RuntimeEventDispatcherOptions } from '@inth/sdk/events';
import { isIABConfigured } from '@inth/sdk/runtime';
import type { RuntimeContract, RuntimeIABOptions } from '@inth/sdk/runtime';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { EARLY_TAP_ROOT, earlyTapQueue } from '@inth/sdk/runtime/page-globals';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import {
	acceptedSessionExperiment,
	assertRemovedOptionsAbsent,
	getKernelSession,
	isRuntimeContract,
	onKernelSession,
	resolveSessionDeclaredVendors,
	resolveSessionVendorChoice,
} from '@inth/sdk/session';
import type { ConsentSession } from '@inth/sdk/session';
import {
	isOptOutConfirmationOpen,
	optOutConsentSurface,
	readFocusedElement,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import { SCRIPT_TAG_GATE_ATTRIBUTES } from '@inth/sdk/surface-actions/plain-scripts';
import {
	POLICY_APPEARANCE_STYLE_ID,
	THEME_STYLE_ELEMENT_ID,
} from '@inth/sdk/ui/theme';
import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
import { setupFocusTrap, setupScrollLock } from '@inth/sdk/ui/utils/dom';
import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';

import type {
	AstroConsentClient,
	AstroConsentSaveInput,
	AstroEngineClient,
} from './astro-consent-client.model';
import { IAB_PROMPT_SLOT_ATTRIBUTE } from './banner/prompt-slot.model';
import { activateGatedScripts } from './browser/activate-gated-scripts';
import { attachBannerActions } from './browser/attach-banner-actions';
import type { OptOutConfirmationSurface } from './browser/confirmation-surface';
import {
	ensureDialogHost,
	readDialogDisableAnimation,
	readDialogLegalLinks,
} from './browser/ensure-dialog-host';
import { getWindow } from './browser/get-window';
import { loadDialog } from './browser/load-dialog';
import { keepDialogStylesOnSwap } from './browser/load-dialog-styles';
import {
	COLOR_SCHEME_KEY,
	CONFIG_KEY,
	GLOBAL_KEY,
} from './browser/page-state.model';
import {
	configScripts,
	nonceOf,
	readPageNonce,
} from './browser/read-page-nonce';
import type * as IABPromptRenderer from './browser/render-iab-prompt-into-slot';
import { reportUnhashedScripts } from './browser/report-unhashed-scripts';
import { unhideEarlyTap } from './browser/schedule-deferred-engine';
import type * as SessionSurfacesModule from './browser/session-surfaces';
import type { SessionSurfaces } from './browser/session-surfaces';
import { resetDialogWarming } from './browser/warm-dialog';
import type {
	AstroConsentSession,
	AstroServerConfig,
	InthClientOptionsExtension,
	InthResolvedOptions,
} from './inth-options.model';
import {
	assertIABAvailable,
	isIabPolicy,
	isIABUnavailable,
} from './libs/iab-unavailable.model';
import { registeredIAB } from './register-iab';
import {
	notRegistered,
	registeredRuntimeModules,
} from './register-runtime-modules';
import { registeredTransport } from './register-transport';
import type {
	ConsentDialogHandle,
	ConsentDialogKind,
} from './ui/register-dialog-adapter';

/**
 * Property of the engine's client that makes an event dispatcher for its
 * runtime. `getEventDispatcher()` in `./client` reads it, so the first-load
 * chunk does not import the dispatcher.
 *
 * @internal
 */
export const EVENTS_KEY = Symbol.for('inth.astro.events');

const NO_PAGE_SWAP_LISTENERS = (): void => {
	// Nothing booted, so nothing to remove.
};

let detachPageSwapListeners: () => void = NO_PAGE_SWAP_LISTENERS;

const readInlinedConfig = function readInlinedConfig(): AstroServerConfig {
	const assigned = getWindow()?.[CONFIG_KEY];
	if (assigned) {
		return assigned;
	}
	const block = document.querySelector(
		'script[type="application/json"][data-inth-config]'
	);
	if (!block?.textContent) {
		return {};
	}
	try {
		return JSON.parse(block.textContent) as AstroServerConfig;
	} catch {
		return {};
	}
};

let pageNonce: string | undefined;

const NONCE_BEARING_SELECTOR = [
	'script[data-inth-config]',
	'script[data-inth-boot]',
	'script[data-inth-inline]',
	`style#${POLICY_APPEARANCE_STYLE_ID}`,
	`style#${THEME_STYLE_ELEMENT_ID}`,
	'style[data-inth-styles]',
	'style[data-inth-session-css]',
	...SCRIPT_TAG_GATE_ATTRIBUTES.map((name) => `script[${name}]`),
].join(', ');

const adoptPageNonce = function adoptPageNonce(incoming: Document): void {
	if (!pageNonce) {
		return;
	}
	const nonces = new Set(configScripts(incoming).map(nonceOf));
	if (nonces.size > 1) {
		console.warn(
			'@inth/astro: the next page has config scripts with different CSP nonces, so Inth did not move it onto the live nonce. Look for markup injected into that page.'
		);
		return;
	}
	const [incomingNonce] = nonces;
	if (!incomingNonce || incomingNonce === pageNonce) {
		return;
	}
	const elements = [
		...incoming.querySelectorAll<HTMLElement>(NONCE_BEARING_SELECTOR),
		...configScripts(incoming),
	];
	for (const element of new Set(elements)) {
		if (nonceOf(element) === incomingNonce) {
			element.setAttribute('nonce', pageNonce);
			element.nonce = pageNonce;
		}
	}
};

const applyColorScheme = function applyColorScheme(
	colorScheme: InthResolvedOptions['colorScheme']
): void {
	const browserWindow = getWindow();
	if (!browserWindow) {
		return;
	}
	browserWindow[COLOR_SCHEME_KEY]?.();
	browserWindow[COLOR_SCHEME_KEY] = undefined;
	if (colorScheme === 'none') {
		return;
	}
	browserWindow[COLOR_SCHEME_KEY] = setupColorScheme(colorScheme);
};

let releaseBlocking: (() => void) | null = null;

const dialogRecovery = new WeakMap<AstroConsentClient, () => Promise<void>>();

const sessionSurfaces = new WeakMap<
	AstroConsentClient,
	() => Promise<SessionSurfaces | null>
>();

const IAB_BANNER_ROOT_SELECTOR = '[data-testid="iab-consent-banner-root"]';
const IAB_BANNER_OVERLAY_SELECTOR =
	'[data-testid="iab-consent-banner-overlay"]';

const iabBannerRoot = (): HTMLElement | null =>
	document.querySelector<HTMLElement>(IAB_BANNER_ROOT_SELECTOR);

/**
 * Whether the IAB banner owns the first layer: under an IAB policy, when the
 * session owes a first-layer choice, or when the IAB module has to ask the
 * visitor again (`askAgain`), though the session owes none.
 */
const iabOwnsFirstLayer = (
	snapshot: ConsentSnapshot,
	iabState: Readonly<KernelIABState> | null
): boolean =>
	isIabPolicy(snapshot) &&
	(snapshot.firstLayer === 'choice' || iabState?.askAgain === true);

let brandingSyncToken = 0;

/**
 * Show or hide the IAB banner to match the session snapshot.
 */
export const syncBannerVisibility = function syncBannerVisibility(
	snapshot: ConsentSnapshot
): void {
	const banner = iabBannerRoot();
	if (!banner) {
		releaseBlocking?.();
		return;
	}
	if (!snapshot.policyPending && snapshot.branding !== undefined) {
		brandingSyncToken += 1;
		const token = brandingSyncToken;
		void (async () => {
			const { syncIABBannerBranding } =
				await import('./browser/render-branding-tag');
			if (token === brandingSyncToken && banner.isConnected) {
				syncIABBannerBranding(banner, snapshot);
			}
		})();
	}
	const shouldShow = isIabPolicy(snapshot) && snapshot.activeUI === 'banner';
	const entry = shouldShow && banner.hidden && isLateEntry() ? 'late' : null;
	const reveal = function reveal(element: HTMLElement): void {
		if (!element.hidden) {
			return;
		}
		if (entry) {
			element.setAttribute('data-entry', entry);
		} else {
			element.removeAttribute('data-entry');
		}
	};
	if (shouldShow) {
		reveal(banner);
	}
	banner.hidden = !shouldShow;
	banner.setAttribute('data-inth-visible', shouldShow ? 'true' : 'false');

	const blocking = shouldShow && banner.dataset.blocking === 'true';
	for (const overlay of document.querySelectorAll<HTMLElement>(
		IAB_BANNER_OVERLAY_SELECTOR
	)) {
		if (blocking) {
			reveal(overlay);
		}
		overlay.hidden = !blocking;
	}
	if (!blocking) {
		releaseBlocking?.();
		return;
	}
	if (releaseBlocking) {
		return;
	}
	const card =
		banner.querySelector<HTMLElement>(
			'[data-testid="iab-consent-banner-card"]'
		) ?? banner;
	const unlockScroll = setupScrollLock();
	const releaseFocus = setupFocusTrap(card);
	releaseBlocking = () => {
		releaseFocus();
		unlockScroll();
		releaseBlocking = null;
	};
};

const NO_VENDORS: readonly ResolvedVendor[] = [];

const resolveProjectUrl = function resolveProjectUrl(
	options: InthResolvedOptions
): string | undefined {
	if (options.mode.type === 'manifest') {
		return options.mode.projectUrl ?? options.projectUrl;
	}
	return options.projectUrl;
};

const resolveClientContract = function resolveClientContract(
	options: InthResolvedOptions,
	extension: InthClientOptionsExtension,
	serverConfig: AstroServerConfig
): RuntimeContract {
	if (extension.contract !== undefined) {
		if (!isRuntimeContract(extension.contract)) {
			throw new Error(
				`@inth/astro: invalid \`contract\` option ${JSON.stringify(extension.contract)}. Pass policyPacks(...) from "@inth/astro".`
			);
		}
		return extension.contract;
	}
	return (registeredTransport() ?? notRegistered('mode'))(
		options,
		serverConfig
	);
};

const buildRuntimeOverrides = function buildRuntimeOverrides(
	serverConfig: AstroServerConfig,
	options: InthResolvedOptions
): AstroServerConfig['initialOverrides'] {
	const overrides = { ...serverConfig.initialOverrides };
	if (options.i18n?.locale) {
		overrides.language = options.i18n.locale;
	}
	return Object.keys(overrides).length > 0 ? overrides : undefined;
};

const loadDefaultSessionSurfaces = (): Promise<typeof SessionSurfacesModule> =>
	import('./browser/session-surfaces');

let loadSessionSurfaces = loadDefaultSessionSurfaces;

/**
 * Replaces how the session-surfaces chunk is loaded, so a test can hold or
 * fail it. Call with no argument to restore the real one.
 *
 * Tests only.
 *
 * @internal
 */
export const setSessionSurfacesLoaderForTest =
	function setSessionSurfacesLoaderForTest(
		loader?: () => Promise<typeof SessionSurfacesModule>
	): void {
		loadSessionSurfaces = loader ?? loadDefaultSessionSurfaces;
	};

// oxlint-disable-next-line max-lines-per-function, complexity -- One cohesive lifecycle for the page client.
const createClient = function createClient(
	options: InthResolvedOptions,
	extension: InthClientOptionsExtension = {}
): AstroEngineClient {
	assertRemovedOptionsAbsent(extension, '@inth/astro');
	pageNonce = readPageNonce();
	const serverConfig = readInlinedConfig();
	const scripts = [...(options.scripts ?? []), ...(extension.scripts ?? [])];
	if (options.csp && !pageNonce && extension.scripts?.length) {
		void reportUnhashedScripts(extension.scripts, options.csp);
	}

	const iab = isIABConfigured(options.iab)
		? (registeredIAB() ?? notRegistered('iab'))
		: null;

	const contract = resolveClientContract(options, extension, serverConfig);
	// A definition the session refuses would throw here and leave the page
	// without its consent engine.
	const experiment = acceptedSessionExperiment(
		options.experiment,
		'@inth/astro'
	);
	const resolvedExperiment =
		serverConfig.initialExperiment && experiment
			? { ...experiment, arm: serverConfig.initialExperiment.arm }
			: experiment;

	const runtime = createSessionRuntimeWith(
		{
			callbacks: extension.callbacks,
			clearOnRevocation:
				extension.clearOnRevocation ?? options.clearOnRevocation,
			consentCategories: options.consentCategories,
			consentSource: extension.consentSource,
			contract,
			createIAB: iab?.create,
			experiment: serverConfig.initialExperiment
				? resolvedExperiment
				: undefined,
			experimentalScriptRegistry: options.experimentalScriptRegistry,
			gpp: options.gpp,
			iab:
				options.iab === false
					? false
					: (options.iab as RuntimeIABOptions | undefined),
			loadGPP: async () => ({
				createGPP: (await import('@inth/sdk/iab/gpp')).createSessionGPP,
			}),
			networkBlocker: extension.networkBlocker ?? options.networkBlocker,
			nonce: pageNonce,
			overrides: buildRuntimeOverrides(serverConfig, options),
			pkg: '@inth/astro',
			presentation: options.presentation,
			projectUrl: resolveProjectUrl(options),
			reloadOnConsentRevoked: options.reloadOnConsentRevoked,
			scripts,
			storageConfig: options.storageConfig,
			theme: options.theme,
			user: extension.user,
			vendors: options.vendors,
		},
		iab
			? { ...registeredRuntimeModules(), mountIAB: iab.mount }
			: registeredRuntimeModules()
	);

	let dialog: ConsentDialogHandle | null = null;
	let dialogKind: ConsentDialogKind | null = null;
	let dialogTab: 'purposes' | 'vendors' | undefined;
	let dialogTarget: HTMLElement | null = null;
	let opening: Promise<void> | null = null;
	let optOutConfirmation: OptOutConfirmationSurface | null = null;
	let optOutConfirmationLoading: Promise<void> | null = null;
	let disposed = false;

	const releaseDetachedDialog = function releaseDetachedDialog(): boolean {
		if (!dialog || dialogTarget?.isConnected) {
			return false;
		}
		void dialog.destroy();
		dialog = null;
		dialogKind = null;
		dialogTarget = null;
		return true;
	};

	const settledWaiters = new Set<() => void>();
	const waitForPolicy = (): Promise<void> => {
		if (disposed || !runtime.kernel.getSnapshot().policyPending) {
			return Promise.resolve();
		}
		// oxlint-disable-next-line promise/avoid-new -- Bridges kernel settlement and disposal into one awaitable.
		return new Promise<void>((resolve) => {
			let done = false;
			const finish = (): void => {
				if (done) {
					return;
				}
				done = true;
				settledWaiters.delete(finish);
				// oxlint-disable-next-line no-use-before-define -- `unsubscribe` is assigned synchronously before any notification.
				unsubscribe();
				resolve();
			};
			const unsubscribe = runtime.kernel.subscribe((snapshot) => {
				if (!snapshot.policyPending) {
					finish();
				}
			});
			settledWaiters.add(finish);
		});
	};

	const externalSession = extension.session ?? null;
	let activeSession: AstroConsentSession | null = externalSession;
	let pendingSurfaces: Promise<SessionSurfaces | null> | null = null;
	let disarmSurfaceTapRetry: (() => void) | null = null;
	const pendingSurfaceActions: string[] = [];

	const importSessionSurfaces = (): Promise<typeof SessionSurfacesModule> =>
		importChunk(loadSessionSurfaces, (module) =>
			typeof module.attachSessionSurfaces === 'function' ? module : undefined
		);

	const armSurfaceTapRetry = (retry: () => void): void => {
		if (disarmSurfaceTapRetry || disposed) {
			return;
		}
		const onClick = (event: Event): void => {
			const button = (event.target as Element | null)?.closest?.(
				`${EARLY_TAP_ROOT} [data-action]`
			);
			if (!button || disposed) {
				return;
			}
			disarmSurfaceTapRetry?.();
			if (!earlyTapQueue()?.taps) {
				const action = button.getAttribute('data-action');
				if (action) {
					pendingSurfaceActions.push(action);
				}
			}
			retry();
		};
		document.addEventListener('click', onClick, true);
		disarmSurfaceTapRetry = (): void => {
			document.removeEventListener('click', onClick, true);
			disarmSurfaceTapRetry = null;
		};
	};

	const startSurfaces = (session: AstroConsentSession): void => {
		activeSession = session;
		if (disposed || pendingSurfaces) {
			return;
		}
		disarmSurfaceTapRetry?.();
		let attempt: Promise<SessionSurfaces | null> | null = null;
		attempt = (async (): Promise<SessionSurfaces | null> => {
			try {
				const { attachSessionSurfaces } = await importSessionSurfaces();
				if (disposed) {
					return null;
				}
				const attached = attachSessionSurfaces(session, {
					branding: () => {
						const snap = runtime.kernel.getSnapshot();
						return snap.policyPending ? undefined : snap.branding;
					},
					dialogOpen: () =>
						isIabPolicy(runtime.kernel.getSnapshot()) &&
						runtime.kernel.getSnapshot().activeUI === 'dialog',
					host: {
						closeSettings: () => {
							// oxlint-disable-next-line no-use-before-define -- `client` is initialized before any user click.
							client.closeDialog();
						},
						openSettings: () => {
							// oxlint-disable-next-line no-use-before-define -- `client` is initialized before any user click.
							void client.openDialog('preferences');
						},
					},
					kernel: runtime.kernel,
					nonce: pageNonce ?? readPageNonce(),
					options,
					reopened: () =>
						!isIabPolicy(runtime.kernel.getSnapshot()) &&
						runtime.kernel.getSnapshot().activeUI === 'dialog',
					suppressBanner: () => {
						const sessionView = session as unknown as {
							policy?: { adapters?: readonly { kind: string }[] } | null;
							firstLayer?: string;
						};
						return (
							iabOwnsFirstLayer(
								runtime.kernel.getSnapshot(),
								runtime.iab?.getState?.() ?? null
							) ||
							(isIabPolicy(sessionView.policy) &&
								sessionView.firstLayer === 'choice')
						);
					},
					theme: () =>
						applyExperimentTheme(
							options.theme,
							options.experiment,
							runtime.kernel.getSnapshot().experiment
						),
				});
				for (const action of pendingSurfaceActions.splice(0)) {
					if (action === 'accept') {
						void attached.legacy.press('accept-all');
					} else if (action === 'reject') {
						void attached.legacy.press('reject-all');
					} else if (action === 'customize') {
						document
							.querySelector<HTMLElement>(
								'[data-testid="consent-banner-customize-button"]'
							)
							?.click();
					} else if (action === 'dismiss') {
						document
							.querySelector<HTMLElement>(
								'[data-testid="consent-banner-dismiss-button"]'
							)
							?.click();
					}
				}
				return attached;
			} catch (error) {
				if (pendingSurfaces === attempt) {
					pendingSurfaces = null;
				}
				if (!disposed) {
					unhideEarlyTap();
					armSurfaceTapRetry(() => startSurfaces(session));
					console.warn(
						'@inth/astro: the consent banner failed to load.',
						error
					);
				}
				return null;
			}
		})();
		pendingSurfaces = attempt;
	};

	let stopKernelSession: (() => void) | null = null;
	let stopSessionLoadError: (() => void) | null = null;
	if (externalSession) {
		startSurfaces(externalSession);
	} else {
		stopKernelSession = onKernelSession(runtime.kernel, (created) => {
			startSurfaces(created as unknown as AstroConsentSession);
		});
		stopSessionLoadError = runtime.kernel.events.on(
			'command:error',
			({ command, error }) => {
				if (
					disposed ||
					command !== 'init' ||
					activeSession !== null ||
					getKernelSession(runtime.kernel) !== null
				) {
					return;
				}
				unhideEarlyTap();
				armSurfaceTapRetry(() => {
					void runtime.kernel.commands.init();
				});
				console.warn('@inth/astro: the consent engine failed to load.', error);
			}
		);
	}

	const getSurfaces = async (): Promise<SessionSurfaces | null> => {
		if (!pendingSurfaces && !disposed) {
			const existing =
				activeSession ??
				(getKernelSession(runtime.kernel) as AstroConsentSession | null);
			if (existing) {
				startSurfaces(existing);
			}
		}
		return pendingSurfaces ? await pendingSurfaces : null;
	};

	const ensureDialogMounted = async (
		kind: ConsentDialogKind,
		tab?: 'purposes' | 'vendors'
	): Promise<boolean> => {
		if (opening) {
			await opening;
		}
		if (disposed) {
			return false;
		}
		releaseDetachedDialog();
		if (
			dialog &&
			(dialogKind !== kind || (tab !== undefined && tab !== dialogTab))
		) {
			await dialog.destroy();
			dialog = null;
		}
		if (!dialog) {
			opening = (async () => {
				const surfaces = await getSurfaces();
				const adapter = await loadDialog(options.ui, kind, pageNonce);
				if (disposed) {
					return;
				}
				if (kind === 'iab') {
					await iab?.whenReady();
					if (disposed) {
						return;
					}
				}
				const target = ensureDialogHost();
				const handle = await adapter.mount({
					kind,
					legalLinks:
						kind === 'preferences' ? readDialogLegalLinks() : undefined,
					options: {
						...options,
						disableAnimation:
							readDialogDisableAnimation(kind) ?? options.disableAnimation,
					},
					runtime,
					session:
						activeSession && surfaces
							? { controller: surfaces.controller, session: activeSession }
							: undefined,
					tab,
					target,
				});
				if (disposed) {
					await handle.destroy();
					return;
				}
				dialog = handle;
				dialogKind = kind;
				dialogTab = tab;
				dialogTarget = target;
			})();
			try {
				await opening;
			} finally {
				opening = null;
			}
		}
		return !disposed;
	};

	const saveIAB = async (blanket: 'acceptAll' | 'rejectAll'): Promise<void> => {
		const handle = runtime.iab;
		if (!handle) {
			return;
		}
		await iab?.whenReady();
		await handle.whenReady?.();
		if (disposed) {
			return;
		}
		handle[blanket]();
		await handle.save();
		if (!disposed) {
			runtime.kernel.set.activeUI('none');
		}
	};

	const closeOptimistically = (): ConsentSnapshot['activeUI'] => {
		const snap = runtime.kernel.getSnapshot();
		const prior = snap.activeUI;
		if (
			!disposed &&
			!snap.policyPending &&
			!isIabPolicy(snap) &&
			prior !== 'none'
		) {
			runtime.kernel.set.activeUI('none');
			return prior;
		}
		return 'none';
	};

	const restoreIfClosed = (prior: ConsentSnapshot['activeUI']): void => {
		if (
			!disposed &&
			prior !== 'none' &&
			runtime.kernel.getSnapshot().activeUI === 'none'
		) {
			runtime.kernel.set.activeUI(prior);
		}
	};

	const ensureOptOutConfirmationMounted = async (): Promise<void> => {
		if (disposed) {
			return;
		}
		if (optOutConfirmation) {
			optOutConfirmation.sync();
			return;
		}
		optOutConfirmationLoading ??= (async () => {
			try {
				const { attachOptOutConfirmationSurface } =
					await import('./browser/confirmation-surface');
				if (disposed) {
					return;
				}
				optOutConfirmation = attachOptOutConfirmationSurface({
					kernel: runtime.kernel,
					nonce: pageNonce ?? readPageNonce(),
					options,
					theme: () =>
						applyExperimentTheme(
							options.theme,
							options.experiment,
							runtime.kernel.getSnapshot().experiment
						),
				});
			} finally {
				optOutConfirmationLoading = null;
			}
		})();
		await optOutConfirmationLoading;
	};

	const stopOptOutConfirmation = subscribeOptOutConfirmation(
		runtime.kernel,
		() => {
			if (
				!disposed &&
				isOptOutConfirmationOpen(runtime.kernel) &&
				typeof document !== 'undefined' &&
				document.querySelector('[data-inth-opt-out-confirmation-host]') !== null
			) {
				void ensureOptOutConfirmationMounted();
			}
		}
	);

	const client: AstroEngineClient = {
		async acceptAll() {
			const prior = closeOptimistically();
			if (!externalSession) {
				await waitForPolicy();
			}
			if (isIabPolicy(runtime.kernel.getSnapshot())) {
				await saveIAB('acceptAll');
				return;
			}
			const surfaces = await getSurfaces();
			if (
				surfaces &&
				surfaces.controller
					.getState()
					.envelope?.controls.some((c) => c.kind === 'accept-all')
			) {
				const ok = await surfaces.legacy.press('accept-all');
				if (!disposed) {
					if (ok) {
						runtime.kernel.set.activeUI('none');
					} else {
						restoreIfClosed(prior);
					}
				}
				return;
			}
			const result = await runtime.kernel.commands.save('all');
			if (!disposed) {
				if (result.ok) {
					runtime.kernel.set.activeUI('none');
				} else {
					restoreIfClosed(prior);
				}
			}
		},
		closeDialog() {
			const snap = runtime.kernel.getSnapshot();
			runtime.kernel.set.activeUI(
				snap.activeUI === 'dialog' && snap.firstLayer !== 'none'
					? 'banner'
					: 'none'
			);
			dialog?.close();
		},
		dispose() {
			if (disposed) {
				return;
			}
			disposed = true;
			stopOptOutConfirmation();
			for (const finish of [...settledWaiters]) {
				finish();
			}
			resetDialogWarming();
			detachPageSwapListeners();
			stopKernelSession?.();
			stopKernelSession = null;
			stopSessionLoadError?.();
			stopSessionLoadError = null;
			disarmSurfaceTapRetry?.();
			pendingSurfaceActions.length = 0;
			const inflightSurfaces = pendingSurfaces;
			pendingSurfaces = null;
			if (inflightSurfaces) {
				void (async () => {
					try {
						(await inflightSurfaces)?.dispose();
					} catch {
						// Load failure already reported by startSurfaces.
					}
				})();
			}
			releaseBlocking?.();
			optOutConfirmation?.dispose();
			optOutConfirmation = null;
			void dialog?.destroy();
			dialog = null;
			dialogKind = null;
			runtime.dispose();
			const browserWindow = getWindow();
			if (browserWindow) {
				browserWindow[COLOR_SCHEME_KEY]?.();
				browserWindow[COLOR_SCHEME_KEY] = undefined;
				browserWindow[GLOBAL_KEY] = undefined;
			}
		},
		getConsent() {
			return runtime.kernel.getSnapshot();
		},
		getDeclaredVendors() {
			const snapshot = runtime.kernel.getSnapshot();
			if (isIabPolicy(snapshot)) {
				return NO_VENDORS;
			}
			const session = (getKernelSession(runtime.kernel) ??
				activeSession) as ConsentSession | null;
			return resolveSessionDeclaredVendors(session, snapshot);
		},
		getVendorChoice() {
			const snapshot = runtime.kernel.getSnapshot();
			if (isIabPolicy(snapshot)) {
				return null;
			}
			const session = (getKernelSession(runtime.kernel) ??
				activeSession) as ConsentSession | null;
			return resolveSessionVendorChoice(session, snapshot);
		},
		has(target) {
			return contractTwoHas(runtime.kernel.getSnapshot(), target);
		},
		async identify(user?: KernelUser | null) {
			await runtime.identify(user ?? undefined);
		},
		isVendorAllowed(vendorId: string) {
			return contractTwoHas(runtime.kernel.getSnapshot(), {
				service: vendorId,
			});
		},
		async openDialog(
			kind: ConsentDialogKind = 'preferences',
			tab?: 'purposes' | 'vendors'
		) {
			if (disposed) {
				return;
			}
			if (extension.consentSource) {
				runtime.kernel.set.activeUI('dialog');
				return;
			}
			if (!externalSession) {
				await waitForPolicy();
			}
			if (disposed) {
				return;
			}
			const isIab = isIabPolicy(runtime.kernel.getSnapshot());
			if (kind === 'iab' || isIab) {
				if (!isIab || !(await ensureDialogMounted('iab', tab))) {
					return;
				}
				runtime.kernel.set.activeUI('dialog');
				return;
			}
			if (!externalSession && runtime.kernel.getSnapshot().policy === null) {
				return;
			}
			const surfaces = await getSurfaces();
			const envelope = surfaces?.controller.getState().envelope ?? null;
			const hasConsentUi =
				envelope !== null &&
				(envelope.firstLayer !== 'none' || envelope.controls.length > 0);
			if (disposed || (surfaces !== null && !hasConsentUi)) {
				return;
			}
			// Standard preferences reopen natively inside the Astro `<ConsentBanner />`
			// with zero framework island download.
			runtime.kernel.set.activeUI('dialog');
			surfaces?.sync();
		},
		async optOut(opener?: HTMLElement | null) {
			const resolvedOpener = opener ?? readFocusedElement();
			if (disposed) {
				return;
			}
			if (extension.consentSource) {
				runtime.kernel.set.activeUI('dialog');
				return;
			}
			await waitForPolicy();
			if (disposed) {
				return;
			}
			const result = await optOutConsentSurface(runtime.kernel, {
				opener: resolvedOpener,
				uiSource: runtime.kernel.getSnapshot().activeUI,
			});
			if (!result.ok && result.reason === 'not-available') {
				await client.openDialog('preferences');
				return;
			}
			if (
				!disposed &&
				isOptOutConfirmationOpen(runtime.kernel) &&
				typeof document !== 'undefined' &&
				document.querySelector('[data-inth-opt-out-confirmation-host]') !== null
			) {
				await ensureOptOutConfirmationMounted();
			}
		},
		options,
		ready: Promise.resolve(),
		async rejectAll() {
			const prior = closeOptimistically();
			if (!externalSession) {
				await waitForPolicy();
			}
			if (isIabPolicy(runtime.kernel.getSnapshot())) {
				await saveIAB('rejectAll');
				return;
			}
			const surfaces = await getSurfaces();
			if (
				surfaces &&
				surfaces.controller
					.getState()
					.envelope?.controls.some((c) => c.kind === 'reject-all')
			) {
				const ok = await surfaces.legacy.press('reject-all');
				if (!disposed) {
					if (ok) {
						runtime.kernel.set.activeUI('none');
					} else {
						restoreIfClosed(prior);
					}
				}
				return;
			}
			const result = await runtime.kernel.commands.save('none');
			if (!disposed) {
				if (result.ok) {
					runtime.kernel.set.activeUI('none');
				} else {
					restoreIfClosed(prior);
				}
			}
		},
		runtime,
		async save(consents: AstroConsentSaveInput) {
			const prior = closeOptimistically();
			if (externalSession) {
				const surfaces = await getSurfaces();
				if (surfaces) {
					surfaces.legacy.save(consents);
					return;
				}
			}
			await waitForPolicy();
			const result = await runtime.kernel.commands.save(consents);
			if (!disposed) {
				if (result.ok) {
					runtime.kernel.set.activeUI('none');
				} else {
					restoreIfClosed(prior);
				}
			}
		},
		get session() {
			return (
				activeSession ??
				(getKernelSession(runtime.kernel) as AstroConsentSession | null)
			);
		},
		subscribe(listener) {
			return runtime.kernel.subscribe(listener);
		},
	};

	sessionSurfaces.set(client, getSurfaces);

	Object.defineProperty(client, EVENTS_KEY, {
		configurable: true,
		value: (dispatcherOptions: RuntimeEventDispatcherOptions) =>
			getRuntimeEventDispatcher(runtime, dispatcherOptions),
	});

	dialogRecovery.set(client, async () => {
		if (disposed) {
			return;
		}
		optOutConfirmation?.sync();
		await opening?.catch(() => undefined);
		const kind = dialogKind;
		const tab = dialogTab;
		const dialogOpen = runtime.kernel.getSnapshot().activeUI === 'dialog';
		if (disposed || kind !== 'iab' || !releaseDetachedDialog() || !dialogOpen) {
			return;
		}
		await client.openDialog('iab', tab);
	});

	return client;
};

const currentClient = function currentClient(): AstroConsentClient | null {
	return getWindow()?.[GLOBAL_KEY] ?? null;
};

interface PendingPromptRender {
	client: AstroEngineClient;
	body: HTMLElement;
}

let promptRender: PendingPromptRender | null = null;

type PromptRendererModule = typeof IABPromptRenderer;

const loadDefaultPromptRenderer = (): Promise<PromptRendererModule> =>
	import('./browser/render-iab-prompt-into-slot');

let loadPromptRenderer = loadDefaultPromptRenderer;

/**
 * Replaces how the IAB banner renderer chunk is loaded, so a test can make
 * it fail. Call with no argument to restore the real one.
 *
 * Tests only.
 *
 * @internal
 */
export const setIABPromptRendererLoaderForTest =
	function setIABPromptRendererLoaderForTest(
		loader?: () => Promise<PromptRendererModule>
	): void {
		loadPromptRenderer = loader ?? loadDefaultPromptRenderer;
	};

const MAX_PROMPT_LOAD_ATTEMPTS = 3;
const promptLoadFailures = new WeakMap<AstroConsentClient, number>();

const readClientIabState = (
	client: AstroEngineClient
): Readonly<KernelIABState> | null => client.runtime.iab?.getState?.() ?? null;

const iabSpotAnswers = function iabSpotAnswers(
	snapshot: ConsentSnapshot,
	iabState: Readonly<KernelIABState> | null
): boolean {
	const iabSpot = document.querySelector(`[${IAB_PROMPT_SLOT_ATTRIBUTE}]`);
	return (
		iabSpot !== null && iabState?.enabled !== false && isIabPolicy(snapshot)
	);
};

const owesIABBanner = function owesIABBanner(
	client: AstroEngineClient
): boolean {
	const snapshot = client.getConsent();
	return (
		currentClient() === client &&
		iabOwnsFirstLayer(snapshot, readClientIabState(client)) &&
		snapshot.activeUI === 'banner' &&
		iabBannerRoot() === null
	);
};

const renderIntoIABSpot = async function renderIntoIABSpot(
	client: AstroEngineClient
): Promise<boolean> {
	if (!iabSpotAnswers(client.getConsent(), readClientIabState(client))) {
		return true;
	}
	const { renderIABPromptIntoSlot } = await loadPromptRenderer();
	if (!iabSpotAnswers(client.getConsent(), readClientIabState(client))) {
		return false;
	}
	if (owesIABBanner(client)) {
		renderIABPromptIntoSlot(
			client.getConsent(),
			readClientIabState(client),
			client.options
		);
	}
	return true;
};

const renderPrompt = async function renderPrompt(
	client: AstroEngineClient
): Promise<boolean> {
	try {
		if (!(await renderIntoIABSpot(client))) {
			await renderIntoIABSpot(client);
		}
		if (currentClient() === client) {
			syncBannerVisibility(client.getConsent());
		}
		return true;
	} catch (error) {
		console.warn('@inth/astro: the consent banner failed to load.', error);
		return false;
	}
};

const runPromptRender = async function runPromptRender(
	pending: PendingPromptRender
): Promise<'again' | 'later' | 'done'> {
	const loaded = await renderPrompt(pending.client);
	if (promptRender !== pending) {
		return 'done';
	}
	promptRender = null;
	if (!loaded) {
		return 'later';
	}
	return document.body !== pending.body && currentClient() === pending.client
		? 'again'
		: 'done';
};

const ensureIABPromptRendered = function ensureIABPromptRendered(
	client: AstroEngineClient,
	snapshot: ConsentSnapshot
): void {
	const iabState = readClientIabState(client);
	if (
		promptRender?.client === client ||
		snapshot.activeUI !== 'banner' ||
		!iabSpotAnswers(snapshot, iabState) ||
		!iabState?.gvl ||
		iabBannerRoot()
	) {
		return;
	}
	const pending = { body: document.body, client };
	promptRender = pending;
	void (async () => {
		const next = await runPromptRender(pending);
		if (next === 'again') {
			ensureIABPromptRendered(client, client.getConsent());
			return;
		}
		if (next !== 'later') {
			return;
		}
		const failures = (promptLoadFailures.get(client) ?? 0) + 1;
		promptLoadFailures.set(client, failures);
		if (failures < MAX_PROMPT_LOAD_ATTEMPTS) {
			setTimeout(
				() => {
					if (currentClient() === client) {
						ensureIABPromptRendered(client, client.getConsent());
					}
				},
				1000 * 2 ** (failures - 1)
			);
		}
	})();
};

const attach = function attach(client: AstroEngineClient): void {
	const snapshot = client.getConsent();
	ensureIABPromptRendered(client, snapshot);
	syncBannerVisibility(snapshot);
	const getSurfaces = sessionSurfaces.get(client);
	if (getSurfaces) {
		void (async () => (await getSurfaces())?.refresh())();
	}
	activateGatedScripts(snapshot, document, pageNonce);
};

/**
 * Create the page's policies session runtime, or return the existing one.
 *
 * @throws {Error} Outside the browser.
 */
export const boot = function boot(
	options: InthResolvedOptions,
	extension: InthClientOptionsExtension = {},
	handoff?: Record<string, unknown>
): AstroEngineClient {
	const browserWindow = getWindow();
	if (!browserWindow) {
		throw new Error('@inth/astro: boot() requires a browser environment.');
	}
	const existing = browserWindow[GLOBAL_KEY];
	if (existing && !handoff) {
		return existing as AstroEngineClient;
	}

	const client = createClient(options, extension);
	assertIABAvailable(client.getConsent(), options.iab);
	browserWindow[GLOBAL_KEY] = client;
	client.runtime.start();
	applyColorScheme(options.colorScheme);
	attachBannerActions();

	let iabReported = false;
	// The IAB module reports "ask again" on its own store. The runtime opens
	// the active UI for it; this redraws the banner when that state changes.
	let unsubscribeIabState: (() => void) | undefined;
	const bindIabHandle = (): void => {
		unsubscribeIabState?.();
		unsubscribeIabState = client.runtime.iab?.subscribe?.(() => {
			const snap = client.getConsent();
			ensureIABPromptRendered(client, snap);
			syncBannerVisibility(snap);
		});
	};
	bindIabHandle();
	const unsubscribeRuntimeIab = client.runtime.subscribe(() => {
		bindIabHandle();
		const snap = client.getConsent();
		ensureIABPromptRendered(client, snap);
		syncBannerVisibility(snap);
	});

	client.subscribe((snapshot) => {
		if (isIABUnavailable(snapshot, options.iab)) {
			if (!iabReported) {
				iabReported = true;
				queueMicrotask(() => assertIABAvailable(snapshot, options.iab));
			}
			return;
		}
		ensureIABPromptRendered(client, snapshot);
		syncBannerVisibility(snapshot);
		const getSurfaces = sessionSurfaces.get(client);
		if (getSurfaces) {
			void (async () => (await getSurfaces())?.sync())();
		}
		activateGatedScripts(snapshot, document, pageNonce);
	});

	const onAfterSwap = function onAfterSwap(): void {
		applyColorScheme(options.colorScheme);
		attach(client);
		void dialogRecovery.get(client)?.();
	};
	const onPageLoad = function onPageLoad(): void {
		attach(client);
	};
	const onBeforeSwap = function onBeforeSwap(event: Event): void {
		const incoming = (event as Event & { newDocument?: Document }).newDocument;
		if (incoming) {
			adoptPageNonce(incoming);
			keepDialogStylesOnSwap(incoming);
		}
	};
	document.addEventListener('astro:before-swap', onBeforeSwap);
	document.addEventListener('astro:after-swap', onAfterSwap);
	document.addEventListener('astro:page-load', onPageLoad);
	detachPageSwapListeners = (): void => {
		unsubscribeIabState?.();
		unsubscribeRuntimeIab();
		document.removeEventListener('astro:before-swap', onBeforeSwap);
		document.removeEventListener('astro:after-swap', onAfterSwap);
		document.removeEventListener('astro:page-load', onPageLoad);
		detachPageSwapListeners = NO_PAGE_SWAP_LISTENERS;
	};

	attach(client);
	if (browserWindow.location?.hash === '#inth-preferences') {
		void client.openDialog('preferences');
	}
	return client;
};

export { activateGatedScripts } from './browser/activate-gated-scripts';
