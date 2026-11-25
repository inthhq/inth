/**
 * The page's consent engine: the runtime behind `@inth/astro/client`.
 *
 * Astro is an MPA and islands do not share a component tree, so there is
 * nothing for a provider to hang off. Instead the integration injects a
 * page script that starts one client per page; islands, plain `<script>`
 * tags and any framework on the page all read that one object.
 *
 * The page script starts the first-load shell (`./browser/start-deferred-client`), which
 * loads this module with `import()`, after the page for a visitor the
 * banner asks to choose and at once for everyone else. `boot()` then
 * builds the runtime and takes over from the shell.
 *
 * The runtime survives ClientRouter navigation: the module is evaluated
 * once and re-attaches to the swapped DOM on `astro:page-load` and
 * `astro:after-swap`, so consent state does not reset when a visitor moves
 * between pages.
 *
 * @internal
 */

import {
	applyExperimentAssignment,
	contractTwoHas,
	evaluateConsent,
	isVendorAllowed,
	resolveOptOutLink,
} from '@inth/sdk/engine';
import type {
	ConsentKernel,
	ConsentSnapshot,
	KernelConfig,
	KernelUser,
	ResolvedVendor,
} from '@inth/sdk/engine';
import { getEventDispatcher as getRuntimeEventDispatcher } from '@inth/sdk/events';
import type { RuntimeEventDispatcherOptions } from '@inth/sdk/events';
import { isIABConfigured } from '@inth/sdk/runtime';
import type {
	ConsentRuntimeOptions,
	RuntimeIABOptions,
} from '@inth/sdk/runtime';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { createConsentRuntimeWith } from '@inth/sdk/runtime/on-demand';
import {
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import {
	activateOptOutLink,
	closeOptInConfirmation,
	closeOptOutConfirmation,
	hasConsentPreferences,
	hasConsentUI,
	isOptInConfirmationOpen,
	isOptOutConfirmationOpen,
	optOutConsentSurface,
	readFocusedElement,
	saveConsentBlanket,
	saveConsentSurface,
	showConsentSurface,
	subscribeOptInConfirmation,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import { SCRIPT_TAG_GATE_ATTRIBUTES } from '@inth/sdk/surface-actions/plain-scripts';
import { THEME_STYLE_ELEMENT_ID } from '@inth/sdk/ui/theme';
import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
import { setupFocusTrap, setupScrollLock } from '@inth/sdk/ui/utils/dom';
import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';

import type {
	AstroConsentClient,
	AstroConsentSaveInput,
	AstroEngineClient,
} from './astro-consent-client.model';
import {
	IAB_PROMPT_SLOT_ATTRIBUTE,
	PROMPT_SLOT_ATTRIBUTE,
	readIABSpotModels,
} from './banner/prompt-slot.model';
import { activateGatedScripts } from './browser/activate-gated-scripts';
import {
	attachBannerActions,
	registerOptOutLinkHandler,
} from './browser/attach-banner-actions';
import type { DeferredCommitted } from './browser/complete-commit';
import {
	ensureDialogHost,
	readDialogDisableAnimation,
	readDialogLegalLinks,
} from './browser/ensure-dialog-host';
import { getWindow } from './browser/get-window';
import { loadDialog } from './browser/load-dialog';
import { keepDialogStylesOnSwap } from './browser/load-dialog-styles';
import type * as PromptModule from './browser/mount-prompt';
import type { PromptController } from './browser/mount-prompt';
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
import { applyRecoveredChoice } from './browser/recover-chunk-load';
import type { RecoveredChoice } from './browser/recover-chunk-load';
import type * as IABPromptRenderer from './browser/render-iab-prompt-into-slot';
import { reportUnhashedScripts } from './browser/report-unhashed-scripts';
import {
	takeEarlyTaps,
	unhideEarlyTap,
} from './browser/schedule-deferred-engine';
import type { SessionSurfaces } from './browser/session-surfaces';
import type {
	EarlyDialog,
	EngineHandoff,
} from './browser/start-deferred-client';
import { syncPrivacyChoicesLinks } from './browser/sync-privacy-choices-links';
import { resetDialogWarming, warmDialog } from './browser/warm-dialog';
import type {
	AstroConsentSession,
	InthClientOptionsExtension,
	InthResolvedOptions,
} from './inth-options.model';
import {
	assertIABAvailable,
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

/**
 * Removes the page-swap listeners `boot()` installed, if any.
 *
 * A module-level slot rather than client state: there is one client per page
 * (`GLOBAL_KEY`), and `dispose()` is defined before `boot()` registers them.
 */
const NO_PAGE_SWAP_LISTENERS = (): void => {
	// Nothing booted, so nothing to remove.
};

let detachPageSwapListeners: () => void = NO_PAGE_SWAP_LISTENERS;

/**
 * The boot payload the server rendered.
 *
 * The components write it as a JSON data block. A page that sets
 * `window.__inthAstroConfig` itself, with `buildConfigScript()`, still
 * wins, as before the data block existed.
 *
 * @returns The payload, or an empty config when the page has none.
 */
const readInlinedConfig = function readInlinedConfig(): KernelConfig {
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
		return JSON.parse(block.textContent) as KernelConfig;
	} catch {
		return {};
	}
};

/**
 * The page's Content Security Policy nonce, read once at boot.
 *
 * Module state because the gated-script and stylesheet passes run from
 * document listeners that only see the client. A ClientRouter swap keeps
 * the first document's policy, so the first page's nonce stays the right
 * one for the rest of the visit; {@link adoptPageNonce} moves each incoming
 * page onto it.
 */
let pageNonce: string | undefined;

/**
 * The elements Inth renders with the page's nonce, and the gated tags it
 * activates with it. Nothing else on an incoming page is Inth's to change.
 */
const NONCE_BEARING_SELECTOR = [
	'script[data-inth-config]',
	'script[data-inth-boot]',
	'script[data-inth-inline]',
	`style#${THEME_STYLE_ELEMENT_ID}`,
	// Every Inth sheet the server inlines: `first-paint`, or the tokens,
	// shell and container the prompt renders with.
	'style[data-inth-styles]',
	'style[data-inth-session-css]',
	...SCRIPT_TAG_GATE_ATTRIBUTES.map((name) => `script[${name}]`),
].join(', ');

/**
 * Move a page the ClientRouter is about to swap in onto the live nonce.
 *
 * With a nonce generated per request, the next page arrives with a new
 * nonce while the browser keeps enforcing the first response's policy.
 * Its Inth styles and scripts would be blocked, and its gated tags would
 * fail the nonce check in {@link activateGatedScripts}. The server issued
 * both nonces, so Inth's own elements and the gated tags carrying the
 * incoming one are given the live one.
 *
 * The incoming nonce is read from the page's config scripts, which an
 * HTML-injection hole on that page could also write. A planted config
 * script ahead of Inth's would otherwise name the attacker's nonce, and
 * the attacker's own elements would be handed the live one. So every config
 * script on the page has to agree, and only Inth's elements and gated tags
 * are rewritten: an arbitrary `<script nonce>` never is. A page whose only
 * config script is planted, because Inth rendered none, is not covered.
 *
 * @param incoming - The parsed next page from `astro:before-swap`.
 */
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

/**
 * Apply the configured colour scheme, replacing any previous application.
 *
 * `setupColorScheme` is what toggles `inth-dark` on `<html>` — the
 * stylesheet has no `prefers-color-scheme` block, so nothing is dark until
 * something sets that class. The inline `<head>` script gets the first
 * paint right; this keeps it right afterwards, following the system
 * setting as the visitor changes it.
 *
 * The disposer lives on `window` rather than in a module variable because
 * ClientRouter re-runs `boot()` against a document whose `<html>` class
 * list the swap may have replaced: re-applying needs to drop the previous
 * listener first, or every navigation leaks one.
 *
 * `'none'` drops any previous listener and stops there: the site owns the
 * class, so whatever it has put on `<html>` stays.
 */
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

/**
 * Undo the scroll lock and focus trap of a blocking banner, if one is
 * active. Module-level because the banner element can be replaced by a
 * ClientRouter swap while the lock is still held.
 */
let releaseBlocking: (() => void) | null = null;

/**
 * Remounts a dialog that a ClientRouter navigation took off the page.
 * Keyed by client so it stays off the public {@link AstroConsentClient}.
 */
const dialogRecovery = new WeakMap<AstroConsentClient, () => Promise<void>>();

/**
 * The contract-2 surfaces of a client whose `clientEntrypoint` passed a
 * session. Keyed by client so they stay off the public {@link AstroConsentClient}.
 */
const sessionSurfaces = new WeakMap<
	AstroConsentClient,
	Promise<SessionSurfaces | null>
>();

declare const process: { env: { NODE_ENV?: string } };

const deprecationsWarned = new Set<string>();

/** One development warning per legacy wrapper, naming its replacement (§4.5). */
const warnDeprecated = function warnDeprecated(
	name: string,
	replacement: string
): void {
	try {
		if (process.env.NODE_ENV === 'production') {
			return;
		}
	} catch {
		// No bundler-defined environment: development.
	}
	if (!deprecationsWarned.has(name)) {
		deprecationsWarned.add(name);
		console.warn(
			`@inth/astro: ${name}() is deprecated on contract 2; use getConsentClient().session.${replacement}.`
		);
	}
};

/**
 * Takes over a dialog the first-load shell mounted before the engine.
 * Keyed by client so it stays off the public {@link AstroConsentClient}.
 */
const dialogAdoption = new WeakMap<
	AstroConsentClient,
	(handed: EarlyDialog) => void
>();

/**
 * Resolve once the initial policy resolution has settled.
 *
 * A page whose server did not inline a resolution boots with the init still
 * in flight, so a synchronous read of the snapshot would report "no policy"
 * for a policy that arrives a moment later. Waiting here lets `openDialog()`
 * calls made on page load (a `#inth-preferences` link, a storybook, a host
 * script) decide against the settled answer instead of the pending one.
 */
const whenPolicySettled = function whenPolicySettled(
	kernel: ConsentKernel
): Promise<void> {
	if (!kernel.getSnapshot().policyPending) {
		return Promise.resolve();
	}
	// oxlint-disable-next-line promise/avoid-new -- Bridges the kernel's subscription into one awaitable.
	return new Promise<void>((resolve) => {
		const unsubscribe = kernel.subscribe((snapshot) => {
			if (!snapshot.policyPending) {
				unsubscribe();
				resolve();
			}
		});
	});
};

/**
 * Show or hide the persistent consent controls the page rendered on the
 * server (`<ConsentDialogLink />`) as the policy resolution changes.
 *
 * With nothing to manage the controls stay hidden: before a rule resolves,
 * and under a `none` rule that owes no rights. They appear on their own once
 * a later init supplies a rule that does.
 */
export const syncSurfaceVisibility = function syncSurfaceVisibility(
	snapshot: ConsentSnapshot
): void {
	const owesUi = hasConsentPreferences(snapshot);
	for (const control of document.querySelectorAll<HTMLElement>(
		'[data-inth-surface="trigger"]'
	)) {
		control.hidden = !owesUi;
	}
};

/** The IAB banner's root. The consent prompt's controller owns its own. */
const IAB_BANNER_ROOT_SELECTOR = '[data-testid="iab-consent-banner-root"]';

/** The overlay a blocking IAB banner renders. */
const IAB_BANNER_OVERLAY_SELECTOR =
	'[data-testid="iab-consent-banner-overlay"]';

/** The server- or browser-rendered IAB banner, if the page has one. */
const iabBannerRoot = (): HTMLElement | null =>
	document.querySelector<HTMLElement>(IAB_BANNER_ROOT_SELECTOR);

/**
 * Show or hide the IAB banner to match the kernel.
 *
 * The server already decided the initial state, so this only has to keep
 * the DOM honest afterwards — after a save, or after a ClientRouter
 * navigation replaced the markup. A banner revealed after the page has
 * painted is marked `data-entry="late"`, which the stylesheet fades in when
 * the entering class is present, so `disableAnimation` still turns it off.
 * A banner the server resolved as blocking (`data-blocking="true"`) also
 * locks scroll and traps focus in its card while it is shown.
 */
export const syncBannerVisibility = function syncBannerVisibility(
	snapshot: ConsentSnapshot
): void {
	const banner = iabBannerRoot();
	if (!banner) {
		releaseBlocking?.();
		return;
	}
	const shouldShow = snapshot.activeUI === 'banner';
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

type Permissions = DeferredCommitted['permissions'];

const samePermissions = (left: Permissions, right: Permissions): boolean =>
	Object.keys({ ...left, ...right }).every(
		(category) =>
			left[category as keyof Permissions] ===
			right[category as keyof Permissions]
	);

/**
 * The callbacks after a shell commit. The site heard the commit's
 * `onPermissionsChanged`; a change reaches it again only when it differs
 * from what it last heard, with that as its `previous`.
 */
const committedCallbacks = function committedCallbacks(
	callbacks: InthClientOptionsExtension['callbacks'],
	committed: DeferredCommitted
): InthClientOptionsExtension['callbacks'] {
	const onPermissionsChanged = callbacks?.onPermissionsChanged;
	if (!onPermissionsChanged) {
		return callbacks;
	}
	let heard = committed.permissions;
	return {
		...callbacks,
		onPermissionsChanged: (event) => {
			const next = event.snapshot.effectivePermissions;
			if (samePermissions(next, heard)) {
				return;
			}
			const previous = heard;
			heard = next;
			onPermissionsChanged({ ...event, previous });
		},
	};
};

/**
 * The boot payload, with a choice the shell recorded before the engine
 * loaded. The server read the visitor's records before the choice, so the
 * committed ones replace them, and the clock moves to now: the kernel takes
 * a record newer than its clock for an invalid one.
 */
const engineConfig = function engineConfig(
	committed: DeferredCommitted | undefined
): KernelConfig {
	const inlined = readInlinedConfig();
	if (committed) {
		return {
			...inlined,
			initialRecords: { ...inlined.initialRecords, ...committed.records },
			now: Date.now(),
		};
	}
	// A prerendered page inlines no clock: the build's would age every
	// stored record against the day the site was built.
	return inlined.now === undefined ? { ...inlined, now: Date.now() } : inlined;
};

/**
 * Put in the opt-in confirmation's sheets, from their own chunk. The
 * dialog hosts the confirmation, which renders with the widget's rules,
 * and the page carries none of them.
 */
const loadWidgetSheets = async function loadWidgetSheets(
	nonce: string | undefined
): Promise<void> {
	try {
		const { insertWidgetSheets } = await import('./parts/widget-sheets');
		insertWidgetSheets(nonce);
	} catch {
		// An unstyled confirmation beats a pending opt-in that never shows.
	}
};

/** The page's consent prompt, once its chunk has mounted it. */
let prompt: PromptController | null = null;
/** The prompt chunk's download in flight, and the client it is for. */
let promptLoading: { client: AstroConsentClient } | null = null;

/** Remove the consent prompt with the client that mounted it. */
const disposePrompt = function disposePrompt(): void {
	prompt?.dispose();
	prompt = null;
	// A download still in flight mounts nothing now.
	promptLoading = null;
};

/**
 * The session a page reads as `client.session`: the page's own, with
 * `dismiss` going through the open banner's surfaces
 * (`SessionSurfaces.dismiss`), so a host's own Close ends the prompt as
 * its × does.
 */
const hostSession = function hostSession(
	session: AstroConsentSession | null,
	surfaces: () => Promise<SessionSurfaces | null> | null
): AstroConsentSession | null {
	if (!session) {
		return null;
	}
	const dismiss: AstroConsentSession['dismiss'] = async (how, options) => {
		const shown = await surfaces();
		return shown ? shown.dismiss(how, options) : session.dismiss(how, options);
	};
	return Object.create(session, {
		dismiss: { value: dismiss },
	}) as AstroConsentSession;
};

const createClient = function createClient(
	options: InthResolvedOptions,
	extension: InthClientOptionsExtension = {},
	committed?: DeferredCommitted
): AstroEngineClient {
	pageNonce = readPageNonce();
	const config = engineConfig(committed);
	const callbacks = committed
		? committedCallbacks(extension.callbacks, committed)
		: extension.callbacks;
	const scripts = [...(options.scripts ?? []), ...(extension.scripts ?? [])];
	// Under Astro's CSP the config could not hash these, so say which ones
	// the policy will block. A page with a nonce runs under the site's own
	// policy, which the loader's nonce satisfies.
	if (options.csp && !pageNonce && extension.scripts?.length) {
		void reportUnhashedScripts(extension.scripts, options.csp);
	}

	// Only a site that sets `iab` gets the IAB wiring from its engine module.
	const iab = isIABConfigured(options.iab)
		? (registeredIAB() ?? notRegistered('iab'))
		: null;

	// The server already resolved translations into `prefetch`, which the
	// runtime prefers over anything it would derive from `i18n`.
	const runtime = createConsentRuntimeWith(
		{
			callbacks,
			clearOnRevocation:
				extension.clearOnRevocation ?? options.clearOnRevocation,
			consentCategories: options.consentCategories,
			consentSource: extension.consentSource,
			contract: extension.contract,
			createIAB: iab?.create,
			// The server resolved this request's arm into the prefetch. Without
			// one, no experiment runs: browser assignment would hold a banner
			// the server already rendered.
			experiment: config.initialExperiment ? options.experiment : undefined,
			experimentalScriptRegistry: options.experimentalScriptRegistry,
			gpp: options.gpp,
			i18n: options.i18n as ConsentRuntimeOptions['i18n'],
			// `RuntimeIABOptions` is the runtime's open-ended shape; the
			// integration option is the closed, documented subset of it.
			iab:
				options.iab === false
					? false
					: (options.iab as RuntimeIABOptions | undefined),
			// Called only when `gpp` is set, so other sites never fetch the chunk.
			loadGPP: () => import('@inth/sdk/iab/gpp'),
			mode: (registeredTransport() ?? notRegistered('mode'))(options),
			networkBlocker: extension.networkBlocker ?? options.networkBlocker,
			nonce: pageNonce,
			pkg: '@inth/astro',
			prefetch: config,
			presentation: options.presentation,
			reloadOnConsentRevoked: options.reloadOnConsentRevoked,
			scripts,
			storageConfig: options.storageConfig,
			theme: options.theme,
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
	// `openDialog()` awaits an adapter import, IAB readiness and the mount
	// itself. `dispose()` can land in any of those gaps, and only destroys
	// the handle it can already see — so the open path checks this after
	// every await and cleans up anything it mounted too late.
	let disposed = false;

	// The ClientRouter replaces `<body>`, and the dialog host with it. A
	// surface mounted into the old one is off the page, so reusing its
	// handle would open a dialog nobody can see.
	const releaseDetachedDialog = function releaseDetachedDialog(): boolean {
		if (!dialog || dialogTarget?.isConnected) {
			return false;
		}
		// Not awaited: an outro running on a detached node may never end.
		void dialog.destroy();
		dialog = null;
		dialogKind = null;
		dialogTarget = null;
		return true;
	};

	const session = extension.session ?? null;
	let pendingSurfaces: Promise<SessionSurfaces | null> | null = null;

	// The dialog hosts the opt-in confirmation, which renders with the
	// widget's sheets.
	const confirmationSheets = (): Promise<void> | undefined =>
		isOptInConfirmationOpen(runtime.kernel)
			? loadWidgetSheets(pageNonce)
			: undefined;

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
		// The tab lives in the island's own component state, so asking
		// for a different one on an already-mounted surface means
		// remounting it. Checked after any pending mount has settled, so
		// a "N partners" click that lands while "Customize" is still
		// loading the island is honoured rather than dropped.
		if (
			dialog &&
			(dialogKind !== kind || (tab !== undefined && tab !== dialogTab))
		) {
			await dialog.destroy();
			dialog = null;
		}
		if (!dialog) {
			const surfaces = pendingSurfaces && (await pendingSurfaces);
			opening = (async () => {
				// The island and the stylesheets load beside the adapter, and
				// the mount waits for them so the dialog never paints without
				// its rules. The dialog brings its own sheets, tokens and
				// buttons included.
				const [adapter] = await Promise.all([
					loadDialog(options.ui, kind, pageNonce),
					kind === 'preferences' ? confirmationSheets() : undefined,
				]);
				if (disposed) {
					return;
				}
				if (kind === 'iab') {
					// The IAB surface renders against `runtime.iab`, which is
					// a lazy proxy until `@inth/sdk/iab` lands.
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
					// Contract 2: the dialog island renders from the page's
					// session through the controller the banner uses.
					session:
						session && surfaces
							? { controller: surfaces.controller, session }
							: undefined,
					tab,
					target,
				});
				if (disposed) {
					// Disposal happened during the mount, so nothing will
					// ever ask for this handle again — tear it down here.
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

	const unsubscribeOptOutConfirmation = subscribeOptOutConfirmation(
		runtime.kernel,
		() => {
			if (!disposed && isOptOutConfirmationOpen(runtime.kernel)) {
				void ensureDialogMounted('preferences');
			}
		}
	);

	const unsubscribeOptInConfirmation = subscribeOptInConfirmation(
		runtime.kernel,
		() => {
			if (
				!disposed &&
				!extension.consentSource &&
				isOptInConfirmationOpen(runtime.kernel)
			) {
				// A dialog already mounted renders the confirmation at once.
				void confirmationSheets();
				void ensureDialogMounted('preferences');
			}
		}
	);

	const client: AstroEngineClient = {
		// Under an IAB policy the blanket goes through the CMP handle, so the
		// TC string records it. Under an opt-out policy while opted out,
		// accepting opens the two-step opt-in confirmation dialog.
		async acceptAll() {
			// Contract 1 records in this task, so the open surface closes at once.
			const surfaces = pendingSurfaces && (await pendingSurfaces);
			if (surfaces) {
				warnDeprecated('acceptAll', "press('accept-all')");
				await surfaces.legacy.press('accept-all');
				return;
			}
			const task = saveConsentBlanket(runtime.kernel, 'all', runtime.iab);
			if (!extension.consentSource && isOptInConfirmationOpen(runtime.kernel)) {
				await Promise.all([task, ensureDialogMounted('preferences')]);
				return;
			}
			await task;
		},
		closeDialog() {
			closeOptOutConfirmation(runtime.kernel);
			closeOptInConfirmation(runtime.kernel);
			showConsentSurface(runtime.kernel, 'none');
			dialog?.close();
		},
		dispose() {
			if (disposed) {
				// A retained reference to a disposed client must not tear down
				// the replacement that booted after it: the colour-scheme
				// disposer and the page-swap listeners are window-owned, and
				// the second call would be running the new client's.
				return;
			}
			disposed = true;
			resetDialogWarming();
			detachPageSwapListeners();
			void (async () => (await pendingSurfaces)?.dispose())();
			disposePrompt();
			releaseBlocking?.();
			unsubscribeOptOutConfirmation();
			unsubscribeOptInConfirmation();
			closeOptOutConfirmation(runtime.kernel);
			closeOptInConfirmation(runtime.kernel);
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
			return snapshot.model === 'iab'
				? NO_VENDORS
				: (snapshot.vendors?.declared ?? NO_VENDORS);
		},
		getVendorChoice() {
			return runtime.kernel.getSnapshot().vendorChoice;
		},
		has(target) {
			const snapshot = runtime.kernel.getSnapshot();
			if (snapshot.contract === 2) {
				return contractTwoHas(snapshot, target);
			}
			return typeof target === 'object' && 'service' in target
				? !('operation' in target) && isVendorAllowed(snapshot, target.service)
				: evaluateConsent({ category: target }, snapshot);
		},
		async identify(user: KernelUser) {
			await runtime.identify(user);
		},
		isVendorAllowed(vendorId: string) {
			const snapshot = runtime.kernel.getSnapshot();
			return snapshot.contract === 2
				? contractTwoHas(snapshot, { service: vendorId })
				: isVendorAllowed(snapshot, vendorId);
		},
		async openDialog(
			kind: ConsentDialogKind = 'preferences',
			tab?: 'purposes' | 'vendors'
		) {
			if (disposed) {
				return;
			}
			if (extension.consentSource) {
				showConsentSurface(runtime.kernel, 'dialog');
				return;
			}
			const surfaces = pendingSurfaces && (await pendingSurfaces);
			if (surfaces) {
				// On contract 2 the envelope, not the contract-1 rule, says
				// whether there is anything to show.
				if (disposed || surfaces.controller.getState().envelope === null) {
					return;
				}
				if (options.ui !== 'react') {
					console.error(
						`@inth/astro: the contract-2 preference dialog renders with ui: 'react'; the ${options.ui} dialog does not read a session yet.`
					);
					return;
				}
			} else {
				// Decide against the settled resolution: an init still in flight
				// is not "no policy". Nothing to open without a rule that owes UI,
				// which excludes a `none` rule with no rights.
				await whenPolicySettled(runtime.kernel);
				if (disposed || !hasConsentUI(runtime.kernel.getSnapshot())) {
					return;
				}
			}
			if (!(await ensureDialogMounted(kind, tab))) {
				return;
			}
			showConsentSurface(runtime.kernel, 'dialog');
		},
		async optOut(opener?: HTMLElement | null) {
			const resolvedOpener = opener ?? readFocusedElement();
			if (disposed) {
				return;
			}
			if (extension.consentSource) {
				await optOutConsentSurface(runtime.kernel, { opener: resolvedOpener });
				return;
			}
			// Contract 2: the session's restrictions are the record. Exercise
			// every right the envelope's right links still offer.
			if (pendingSurfaces && (await pendingSurfaces)) {
				await runtime.kernel.commands.optOut();
				return;
			}
			await whenPolicySettled(runtime.kernel);
			if (disposed || !hasConsentUI(runtime.kernel.getSnapshot())) {
				return;
			}
			if (runtime.kernel.getSnapshot().policyRule.model !== 'opt-out') {
				await client.openDialog('preferences');
				return;
			}
			const optOutTask = optOutConsentSurface(runtime.kernel, {
				opener: resolvedOpener,
			});
			if (isOptOutConfirmationOpen(runtime.kernel)) {
				await Promise.all([optOutTask, ensureDialogMounted('preferences')]);
			} else {
				await optOutTask;
				if (!disposed && isOptOutConfirmationOpen(runtime.kernel)) {
					await ensureDialogMounted('preferences');
				}
			}
		},
		options,
		ready: Promise.resolve(),
		async rejectAll() {
			const surfaces = pendingSurfaces && (await pendingSurfaces);
			if (surfaces) {
				warnDeprecated('rejectAll', "press('reject-all')");
				await surfaces.legacy.press('reject-all');
				return;
			}
			await saveConsentBlanket(runtime.kernel, 'none', runtime.iab);
		},
		runtime,
		async save(consents: AstroConsentSaveInput) {
			const surfaces = pendingSurfaces && (await pendingSurfaces);
			if (surfaces) {
				warnDeprecated('save', 'set() and save()');
				surfaces.legacy.save(consents);
				return;
			}
			await saveConsentSurface(runtime.kernel, () =>
				runtime.kernel.commands.save(consents)
			);
		},
		// A host's own Close or Continue ends the banner the surfaces show,
		// as their own × does.
		session: hostSession(session, () => pendingSurfaces),
		subscribe(listener) {
			return runtime.kernel.subscribe(listener);
		},
	};

	if (session) {
		pendingSurfaces = (async () => {
			const { attachSessionSurfaces } =
				await import('./browser/session-surfaces');
			if (disposed) {
				return null;
			}
			return attachSessionSurfaces(session, {
				branding: () => runtime.kernel.getSnapshot().branding,
				dialogOpen: () => runtime.kernel.getSnapshot().activeUI === 'dialog',
				host: {
					closeSettings: () => client.closeDialog(),
					openSettings: () => {
						void client.openDialog('preferences');
					},
				},
				kernel: runtime.kernel,
				nonce: pageNonce ?? readPageNonce(),
				options,
			});
		})();
		sessionSurfaces.set(client, pendingSurfaces);
	}

	Object.defineProperty(client, EVENTS_KEY, {
		configurable: true,
		value: (dispatcherOptions: RuntimeEventDispatcherOptions) =>
			getRuntimeEventDispatcher(runtime, dispatcherOptions),
	});

	registerOptOutLinkHandler(client, async (opener) => {
		const resolvedOpener = opener ?? readFocusedElement();
		if (disposed) {
			return;
		}
		const resolveVariant = () => {
			const presentation = applyExperimentAssignment(
				options.presentation,
				options.experiment,
				runtime.kernel.getSnapshot().experiment
			);
			return resolveOptOutLink(undefined, presentation?.optOutLink).variant;
		};
		if (extension.consentSource) {
			await activateOptOutLink(runtime.kernel, resolveVariant(), {
				opener: resolvedOpener,
			});
			return;
		}
		await whenPolicySettled(runtime.kernel);
		if (disposed || !hasConsentUI(runtime.kernel.getSnapshot())) {
			return;
		}
		const task = activateOptOutLink(runtime.kernel, resolveVariant(), {
			opener: resolvedOpener,
		});
		if (!task) {
			await ensureDialogMounted('preferences');
			return;
		}
		if (
			runtime.kernel.getSnapshot().policyRule.model !== 'opt-out' ||
			isOptOutConfirmationOpen(runtime.kernel)
		) {
			await Promise.all([task, ensureDialogMounted('preferences')]);
			return;
		}
		await task;
		if (
			!disposed &&
			(isOptOutConfirmationOpen(runtime.kernel) ||
				runtime.kernel.getSnapshot().activeUI === 'dialog')
		) {
			await ensureDialogMounted('preferences');
		}
	});

	// A preference dialog the shell opened before the engine loaded is this
	// client's from here: its island renders against this runtime's kernel
	// through the shell's stand-in.
	dialogAdoption.set(client, (handed) => {
		dialog = handed.handle;
		dialogKind = 'preferences';
		dialogTarget = handed.target;
	});

	// A dialog that was open when the page swapped stays open on the new
	// page, as it does under the React, Svelte and Vue providers.
	dialogRecovery.set(client, async () => {
		await opening?.catch(() => undefined);
		const kind = dialogKind ?? 'preferences';
		const tab = dialogTab;
		const dialogOpen = runtime.kernel.getSnapshot().activeUI === 'dialog';
		const confirmationOpen =
			isOptOutConfirmationOpen(runtime.kernel) ||
			isOptInConfirmationOpen(runtime.kernel);
		if (
			disposed ||
			!releaseDetachedDialog() ||
			!(dialogOpen || confirmationOpen)
		) {
			return;
		}
		if (dialogOpen) {
			await client.openDialog(kind, tab);
		} else {
			await ensureDialogMounted('preferences');
		}
	});

	return client;
};

/** The page's client: the engine's once it booted. */
const currentClient = function currentClient(): AstroConsentClient | null {
	return getWindow()?.[GLOBAL_KEY] ?? null;
};

/** An IAB banner render in flight, and the client and page it started for. */
interface PendingPromptRender {
	client: AstroConsentClient;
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

/** How often a client tries to load the IAB banner renderer before giving up. */
const MAX_PROMPT_LOAD_ATTEMPTS = 3;

/** Failed renderer loads per client, for the retry back-off. */
const promptLoadFailures = new WeakMap<AstroConsentClient, number>();

/**
 * Whether the IAB banner's spot answers the snapshot.
 *
 * An IAB policy goes to the IAB spot while its IAB state loads. Once that
 * state is definitively disabled (no usable vendor list) the policy runs as
 * opt-in, and the standard banner answers it instead.
 */
const iabSpotAnswers = function iabSpotAnswers(
	snapshot: ConsentSnapshot
): boolean {
	const iabSpot = document.querySelector(`[${IAB_PROMPT_SLOT_ATTRIBUTE}]`);
	return (
		iabSpot !== null &&
		snapshot.iab?.enabled !== false &&
		readIABSpotModels(iabSpot).includes(snapshot.policyRule.model)
	);
};

/**
 * Whether the consent prompt answers the snapshot. A site can serve the
 * IAB banner in one region and the consent prompt in another, and the
 * prompt resolves for every policy, so an answering IAB spot comes first.
 */
const promptAnswers = (snapshot: ConsentSnapshot): boolean =>
	!iabSpotAnswers(snapshot);

/** Whether the IAB banner is still owed and nothing has rendered one yet. */
const owesIABBanner = function owesIABBanner(
	client: AstroConsentClient
): boolean {
	return (
		currentClient() === client &&
		client.getConsent().activeUI === 'banner' &&
		iabBannerRoot() === null
	);
};

/**
 * Load the IAB renderer and render into the IAB banner's spot.
 *
 * @returns `false` when the answer changed while the renderer loaded, so
 * the caller should choose again.
 */
const renderIntoIABSpot = async function renderIntoIABSpot(
	client: AstroConsentClient
): Promise<boolean> {
	if (!iabSpotAnswers(client.getConsent())) {
		return true;
	}
	const { renderIABPromptIntoSlot } = await loadPromptRenderer();
	if (!iabSpotAnswers(client.getConsent())) {
		return false;
	}
	if (owesIABBanner(client)) {
		renderIABPromptIntoSlot(client.getConsent(), client.options);
	}
	return true;
};

/**
 * Fill the IAB banner's spot when it answers the current policy. An IAB
 * policy waits there until the vendor list arrives rather than falling
 * back to the consent prompt; the next snapshot retries.
 *
 * @returns `false` when a renderer chunk failed to load.
 */
const renderPrompt = async function renderPrompt(
	client: AstroConsentClient
): Promise<boolean> {
	try {
		// A policy refresh during the import can change the answer; choose once
		// more. A second change in one render is left to the next snapshot.
		if (!(await renderIntoIABSpot(client))) {
			await renderIntoIABSpot(client);
		}
		if (currentClient() === client) {
			syncBannerVisibility(client.getConsent());
		}
		return true;
	} catch (error) {
		// Usually a network failure. The caller retries with a back-off.
		console.warn('@inth/astro: the consent banner failed to load.', error);
		return false;
	}
};

/**
 * Run one render and release the in-flight marker it owns.
 *
 * @returns What to do next: `'again'` when a `ClientRouter` swap replaced
 * the page during the chunk import (the swap's own `attach()` found this
 * render in flight and stood down, so the new page still needs a look),
 * `'later'` when the renderer failed to load, and `'done'` otherwise.
 */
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

/**
 * Render the IAB banner in the browser when the page owes one it does not
 * have.
 *
 * `<IABConsentBanner />` leaves a marked spot wherever the server could not
 * know the policy — a prerendered page in hosted or manifest mode, or a
 * server render whose init failed — and also when there was no vendor list
 * yet. The renderer is its own chunk, so a page that never needs it never
 * downloads it. The consent prompt renders into its own spot (see
 * {@link ensurePrompt}).
 */
const ensureIABPromptRendered = function ensureIABPromptRendered(
	client: AstroConsentClient,
	snapshot: ConsentSnapshot
): void {
	// A render for this client is already under way. One left over from a
	// disposed client does not count: its result is discarded.
	if (
		promptRender?.client === client ||
		snapshot.activeUI !== 'banner' ||
		!iabSpotAnswers(snapshot) ||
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
		// Without the renderer the visitor has no way to choose, so try again
		// after 1 s and 2 s before giving up.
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

type PromptChunk = typeof PromptModule;

const loadDefaultPrompt = (): Promise<PromptChunk> =>
	importChunk(
		() => import('./browser/mount-prompt'),
		(module) => (typeof module.mountPrompt === 'function' ? module : undefined)
	);

let loadPrompt = loadDefaultPrompt;

/**
 * Replaces how the consent prompt's chunk is loaded, so a test can hold it
 * or make it fail. Call with no argument to restore the real one.
 *
 * Tests only.
 *
 * @internal
 */
export const setPromptLoaderForTest = function setPromptLoaderForTest(
	loader?: () => Promise<PromptChunk>
): void {
	loadPrompt = loader ?? loadDefaultPrompt;
};

/** The models the stock consent prompt answers. */
const PROMPT_MODELS: readonly string[] = ['opt-in', 'opt-out'];

/**
 * Whether the consent prompt shows for this snapshot. A visitor who is not
 * shown it, such as one with a stored choice, never downloads it.
 */
const promptShows = function promptShows(snapshot: ConsentSnapshot): boolean {
	return (
		snapshot.activeUI === 'banner' &&
		hasConsentUI(snapshot) &&
		PROMPT_MODELS.includes(snapshot.model ?? 'opt-in') &&
		promptAnswers(snapshot)
	);
};

let disarmPromptRetry: (() => void) | null = null;

/**
 * After the prompt failed to load on a page without the early-tap script
 * (a prerendered page), a tap on one of the banner's buttons retries it.
 * Nothing else answers that tap: the prompt that would has not mounted.
 * An accept or reject applies once the prompt mounts. A retry that
 * fails again shows the banner again and records nothing.
 */
const armPromptRetry = function armPromptRetry(
	client: AstroConsentClient,
	retry: (choice: RecoveredChoice | null) => void
): void {
	disarmPromptRetry?.();
	const onClick = (event: Event): void => {
		const button = (event.target as Element | null)?.closest?.(
			`${EARLY_TAP_ROOT} [data-action]`
		);
		if (!button) {
			return;
		}
		disarmPromptRetry?.();
		if (prompt || currentClient() !== client) {
			return;
		}
		const action = button.getAttribute('data-action');
		let choice: RecoveredChoice | null = null;
		if (action === 'accept') {
			choice = 'all';
		} else if (action === 'reject') {
			choice = 'none';
		}
		retry(choice);
	};
	document.addEventListener('click', onClick, true);
	disarmPromptRetry = (): void => {
		document.removeEventListener('click', onClick, true);
		disarmPromptRetry = null;
	};
};

/**
 * Mount the consent prompt when the page has `<ConsentBanner />`'s spot
 * and the snapshot shows the prompt. The prompt is a chunk of its own, so
 * a visitor it is not shown to never downloads it, and it subscribes to
 * the kernel from then on. A `ClientRouter` swap replaces the spot, and the
 * prompt moves to the new one.
 *
 * Without the prompt the visitor has no way to choose, so a failed
 * download is forgotten and the next snapshot tries again. A load a newer
 * one replaced, for a client that was disposed, is ignored. Each try
 * imports the chunk again (`importChunk`), past a failure older Chromium
 * and Firefox keep for the life of the page. A retry that still fails
 * shows the banner again, and the choice waits for the next page load
 * (see `recover-chunk-load.ts`).
 *
 * @param tapChoice - The choice that tap asked for, when no early-tap
 * script holds it for the prompt to replay.
 */
const ensurePrompt = function ensurePrompt(
	client: AstroConsentClient,
	snapshot: ConsentSnapshot,
	tapChoice: RecoveredChoice | null = null
): void {
	if (prompt && !prompt.spot.isConnected) {
		prompt.dispose();
		prompt = null;
	}
	const { runtime } = client;
	if (prompt || promptLoading?.client === client || !runtime) {
		return;
	}
	const spot = document.querySelector<HTMLElement>(
		`[${PROMPT_SLOT_ATTRIBUTE}]`
	);
	if (!spot || !promptShows(snapshot)) {
		return;
	}
	const load = { client };
	promptLoading = load;
	void (async () => {
		let mounted = false;
		try {
			const { mountPrompt } = await loadPrompt();
			if (promptLoading !== load) {
				return;
			}
			promptLoading = null;
			mounted = true;
			if (currentClient() !== client) {
				return;
			}
			if (spot.isConnected) {
				prompt = mountPrompt(spot, {
					kernel: runtime.kernel,
					nonce: pageNonce,
					options: client.options,
					warmDialog: () => {
						void warmDialog(client);
					},
				});
				if (tapChoice) {
					await applyRecoveredChoice(client, tapChoice);
				}
				return;
			}
			// A ClientRouter swap replaced the spot while the chunk loaded,
			// and the new page's own attach found this load in flight and
			// stood down. Mount on the page as it is now.
			ensurePrompt(client, client.getConsent());
		} catch (error) {
			const taps = earlyTapQueue()?.taps;
			// A tap the early-tap script held hid the prompt; show it again
			// while the next snapshot retries the download.
			unhideEarlyTap();
			if (!taps && currentClient() === client) {
				armPromptRetry(client, (choice) => {
					ensurePrompt(client, client.getConsent(), choice);
				});
			}
			console.warn('@inth/astro: the consent banner failed to load.', error);
		} finally {
			if (!mounted && promptLoading === load) {
				promptLoading = null;
			}
		}
	})();
};

/**
 * Let go of the taps the prompt's early-tap script holds when no prompt
 * will replay them: the policy resolved, and the consent prompt does not
 * show for it (another model, a stored choice, IAB) or the page has no
 * spot for it. The script stops, and
 * a prompt it hid shows again. A prompt that mounted claimed the taps
 * first, and this does nothing.
 */
const releaseEarlyTaps = function releaseEarlyTaps(
	snapshot: ConsentSnapshot
): void {
	if (
		!earlyTapQueue()?.stop ||
		prompt ||
		promptLoading ||
		snapshot.policyPending ||
		(promptShows(snapshot) &&
			document.querySelector(`[${PROMPT_SLOT_ATTRIBUTE}]`) !== null)
	) {
		return;
	}
	takeEarlyTaps();
	unhideEarlyTap();
};

/**
 * From the handoff on, a tap the early-tap script holds needs the prompt,
 * not the engine: the shell's notify only loads the engine, which has
 * loaded. A prompt chunk that failed showed the banner again, and the
 * visitor's next tap on it is the retry. The tap stays queued, and the
 * prompt that mounts replays it. A mounted prompt claimed the queue, and
 * the script no longer calls this.
 */
const routeEarlyTapsToPrompt = function routeEarlyTapsToPrompt(
	client: AstroConsentClient
): void {
	const queue = earlyTapQueue();
	if (!queue?.taps) {
		return;
	}
	queue[EARLY_TAP_NOTIFY_KEY] = (): void => {
		if (currentClient() === client) {
			ensurePrompt(client, client.getConsent());
		}
	};
};

const attach = function attach(client: AstroConsentClient): void {
	const snapshot = client.getConsent();
	ensurePrompt(client, snapshot);
	releaseEarlyTaps(snapshot);
	ensureIABPromptRendered(client, snapshot);
	syncBannerVisibility(snapshot);
	const surfaces = sessionSurfaces.get(client);
	if (surfaces) {
		void (async () => (await surfaces)?.refresh())();
	} else {
		syncSurfaceVisibility(snapshot);
		syncPrivacyChoicesLinks(snapshot, client.options);
	}
	activateGatedScripts(snapshot, document, pageNonce);
};

/**
 * Create the page's consent runtime, or return the existing one.
 *
 * The first-load shell calls this once it has loaded the engine;
 * application code uses `getConsentClient()` instead.
 *
 * @param options - The serialized integration options.
 * @param extension - Non-serializable additions from `clientEntrypoint`.
 * @param handoff - From the shell: takes over its place on `window`, with
 * any choice it recorded.
 * @throws {Error} Outside the browser.
 */
export const boot = function boot(
	options: InthResolvedOptions,
	extension: InthClientOptionsExtension = {},
	handoff?: EngineHandoff
): AstroEngineClient {
	const browserWindow = getWindow();
	if (!browserWindow) {
		throw new Error('@inth/astro: boot() requires a browser environment.');
	}
	const existing = browserWindow[GLOBAL_KEY];
	if (existing && !handoff) {
		// A second `boot()` returns the page's client. The shell always
		// hands off, so without a handoff this is the engine's own.
		return existing as AstroEngineClient;
	}

	const client = createClient(options, extension, handoff?.committed);
	if (handoff?.dialog) {
		dialogAdoption.get(client)?.(handoff.dialog);
	}
	// A server config for an `iab` policy on a site without `iab` fails the
	// server render first; this covers a page the browser resolves itself.
	assertIABAvailable(client.getConsent(), options.iab);
	browserWindow[GLOBAL_KEY] = client;
	client.runtime.start();
	if (handoff?.committed) {
		// The shell's commit queued its save; send it from the started
		// runtime. A server-resolved page starts without an init, which is
		// what would otherwise replay it.
		(client.runtime.kernel as { replaySaves?: () => void }).replaySaves?.();
	}
	applyColorScheme(options.colorScheme);
	attachBannerActions();
	routeEarlyTapsToPrompt(client);

	let iabReported = false;
	client.subscribe((snapshot) => {
		if (isIABUnavailable(snapshot, options.iab)) {
			// Thrown outside the kernel's listener loop, so it reaches the
			// console and the dev overlay as an uncaught error.
			if (!iabReported) {
				iabReported = true;
				queueMicrotask(() => assertIABAvailable(snapshot, options.iab));
			}
			return;
		}
		ensurePrompt(client, snapshot);
		releaseEarlyTaps(snapshot);
		ensureIABPromptRendered(client, snapshot);
		syncBannerVisibility(snapshot);
		const surfaces = sessionSurfaces.get(client);
		if (surfaces) {
			void (async () => (await surfaces)?.sync())();
		} else {
			syncSurfaceVisibility(snapshot);
			syncPrivacyChoicesLinks(snapshot, options);
		}
		activateGatedScripts(snapshot, document, pageNonce);
	});

	// The ClientRouter replaces the document without re-evaluating modules,
	// so the runtime survives but its DOM does not. Re-attach to the new
	// markup instead of rebuilding consent state. The swap also replaces the
	// `<html>` attributes, taking `inth-dark` with them, so the colour
	// scheme is applied again against the new document.
	const onAfterSwap = function onAfterSwap(): void {
		applyColorScheme(options.colorScheme);
		attach(client);
		void dialogRecovery.get(client)?.();
	};
	const onPageLoad = function onPageLoad(): void {
		attach(client);
	};
	// The swap also drops every `<head>` element the next page lacks,
	// including the dialog stylesheets the client linked.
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
	// Without this, a dispose-then-boot leaves the old handlers on the
	// document, and the next swap reattaches a client that is already gone.
	detachPageSwapListeners = (): void => {
		document.removeEventListener('astro:before-swap', onBeforeSwap);
		document.removeEventListener('astro:after-swap', onAfterSwap);
		document.removeEventListener('astro:page-load', onPageLoad);
		detachPageSwapListeners = NO_PAGE_SWAP_LISTENERS;
	};

	attach(client);
	return client;
};

export { activateGatedScripts } from './browser/activate-gated-scripts';
