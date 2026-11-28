// Promise chains, not async functions: keep this adapter minimal and tree-shakeable.
/* oxlint-disable promise/prefer-await-to-then, promise/prefer-await-to-callbacks, promise/prefer-catch */
/**
 * Adapts `mountSessionUI` (from `./session-ui` in ESM, or `inth.session.js`
 * on a script tag) to {@link ConsentUIHandle} lazily so the UI chunk only
 * downloads when a consent surface needs to render.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel } from '@inth/sdk-core';
import type { ConsentSession } from '@inth/sdk-core/session';

import type {
	ConsentClient,
	ConsentDialogOptions,
	ConsentUIHandle,
	ConsentUIOptions,
} from '../consent-client.model';
import type {
	mountSessionUI,
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from './session-ui';

/** Loads the module that exports `mountSessionUI`. @internal */
export type SessionUILoader = (options?: { nonce?: string }) => Promise<{
	mountSessionUI: typeof mountSessionUI;
}>;

/** Internal handle with surface navigation hooks for the browser client. @internal */
export interface ClientSessionUIHandle extends ConsentUIHandle {
	openSettings?: () => void;
	closeSettings?: () => void;
	closeSurfaces?: () => void;
	showBanner?: () => boolean;
	getActiveUI?: () => 'none' | 'banner' | 'dialog' | null;
}

interface SessionKernelLike {
	getSession?: () => ConsentSession | null;
}

/** Reads the `ConsentSession` from a contract-2 kernel, or `null`. @internal */
export const sessionOf = (kernel: ConsentKernel): ConsentSession | null =>
	(kernel as unknown as SessionKernelLike).getSession?.() ?? null;

const ignoredBannerLayoutOf = (
	client: ConsentClient,
	banner: ConsentUIOptions['banner']
) => {
	const own = typeof banner === 'object' ? banner : undefined;
	const prompt = client.options.presentation?.prompt;
	return {
		blockUntilChoice: own?.blockUntilChoice ?? prompt?.blockUntilChoice,
		container: own?.container ?? prompt?.container,
		edgeStyle: own?.edgeStyle ?? prompt?.edgeStyle,
	};
};

const BANNER_TEXT_OVERRIDES = [
	'title',
	'description',
	'acceptButtonText',
	'rejectButtonText',
	'customizeButtonText',
] as const;

const warnedClientOptions = new WeakMap<ConsentClient, Set<string>>();

const SCRIPT_DIALOG_LEGAL_LINKS = Symbol.for(
	'@inth/sdk/script-tag-dialog-legal-links'
);
const SCRIPT_DIALOG_HIDE_BRANDING = Symbol.for(
	'@inth/sdk/script-tag-dialog-hide-branding'
);
const hasDialogMarker = (
	dialog: ConsentDialogOptions,
	marker: symbol
): boolean => (dialog as Record<symbol, unknown>)[marker] === true;

/**
 * Log one warning per UI option the session UI ignores, once per client.
 * `scrollLock` and `trapFocus` stay silent (they were IAB-only under contract 1).
 */
const warnIgnoredUIOptions = function warnIgnoredUIOptions(
	client: ConsentClient,
	options: ConsentUIOptions | undefined
): void {
	if (!options) {
		return;
	}
	let warned = warnedClientOptions.get(client);
	if (!warned) {
		warned = new Set();
		warnedClientOptions.set(client, warned);
	}
	const warn = (name: string): void => {
		if (warned.has(name)) {
			return;
		}
		warned.add(name);
		// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
		console.warn(
			`@inth/sdk: UI option \`${name}\` is ignored with the policies contract.`
		);
	};
	if (options.trigger !== undefined && options.trigger !== false) {
		warn('trigger');
	}
	if (options.disableAnimation !== undefined) {
		warn('disableAnimation');
	}
	if (typeof options.banner === 'object') {
		if (options.banner.disableAnimation !== undefined) {
			warn('banner.disableAnimation');
		}
		if (options.banner.hideBranding !== undefined) {
			warn('banner.hideBranding');
		}
		for (const key of BANNER_TEXT_OVERRIDES) {
			if (options.banner[key] !== undefined) {
				warn(`banner.${key}`);
			}
		}
	}
	if (typeof options.dialog === 'object') {
		if (options.dialog.disableAnimation !== undefined) {
			warn('dialog.disableAnimation');
		}
		if (
			options.dialog.hideBranding !== undefined &&
			!hasDialogMarker(options.dialog, SCRIPT_DIALOG_HIDE_BRANDING)
		) {
			warn('dialog.hideBranding');
		}
		if (
			options.dialog.legalLinks !== undefined &&
			!hasDialogMarker(options.dialog, SCRIPT_DIALOG_LEGAL_LINKS)
		) {
			warn('dialog.legalLinks');
		}
	}
};

/**
 * Map `ConsentUIOptions` and client options onto the equivalent
 * `SessionUIOptions` supported by `mountSessionUI`.
 *
 * @internal
 */
// oxlint-disable-next-line complexity -- Straightforward field-by-field mapping.
export const toSessionUIOptions = function toSessionUIOptions(
	client: ConsentClient,
	options: ConsentUIOptions = {}
): SessionUIOptions {
	const base: Omit<SessionUIOptions, 'dialog' | 'onOpenSettings'> = {};
	if (options.container !== undefined) {
		base.container = options.container;
	}
	if (options.shadow !== undefined) {
		base.shadow = options.shadow;
	}
	if (options.colorScheme !== undefined) {
		base.colorScheme = options.colorScheme;
	}
	if (options.theme !== undefined) {
		base.theme = options.theme;
	}
	if (options.css !== undefined) {
		base.css = options.css;
	}
	if (options.stylesheetUrls !== undefined) {
		base.stylesheetUrls = options.stylesheetUrls;
	}
	if (options.styles !== undefined) {
		base.styles = options.styles;
	}
	if (options.noStyle !== undefined) {
		base.noStyle = options.noStyle;
	}
	if (client.options.nonce !== undefined) {
		base.nonce = client.options.nonce;
	}
	if (client.options.legalLinks !== undefined) {
		base.legalLinks = client.options.legalLinks;
	}
	if (options.banner === false) {
		base.banner = false;
	} else {
		const ignoredLayout = ignoredBannerLayoutOf(client, options.banner);
		const hasIgnoredLayout =
			ignoredLayout.blockUntilChoice !== undefined ||
			ignoredLayout.container !== undefined ||
			ignoredLayout.edgeStyle !== undefined;
		if (typeof options.banner === 'object') {
			base.banner = {
				...ignoredLayout,
				legalLinks: options.banner.legalLinks,
			};
		} else if (hasIgnoredLayout) {
			base.banner = ignoredLayout;
		} else if (options.banner === true) {
			base.banner = true;
		}
	}
	if (options.dialog === false) {
		const noDialog: SessionUIOptions = {
			...base,
			dialog: false,
		};
		if (options.onOpenSettings !== undefined) {
			noDialog.onOpenSettings = options.onOpenSettings;
		}
		return noDialog;
	}
	return {
		...base,
		dialog: true,
	};
};

/** Wait before each retry when loading the session UI file fails, matching `inth.hosted.js`. */
const UI_LOAD_RETRY_MS = [1000, 2000];

/** Hooks for {@link mountClientSessionUI}. @internal */
export interface MountClientSessionUIHooks {
	onActiveUIChange?: (ui: 'none' | 'banner' | 'dialog') => void;
	onDestroy?: () => void;
	onError?: (error: unknown) => void;
	onSettingsOpen?: () => void;
	suppressBanner?: () => boolean;
}

/**
 * Mount the contract-2 session UI for `client`, loading its implementation
 * through `loadSessionUI` once the session exists.
 *
 * @internal
 */
export const mountClientSessionUI = function mountClientSessionUI(
	client: ConsentClient,
	uiOptions: ConsentUIOptions | undefined,
	loadSessionUI: SessionUILoader,
	hooks: MountClientSessionUIHooks = {}
): ClientSessionUIHandle {
	let mounted: SessionUIHandle | null = null;
	let loading = false;
	let destroyed = false;
	let failedMount = false;
	let loadFailures = 0;
	let retryTimer: ReturnType<typeof setTimeout> | null = null;
	let pendingAction: 'open' | 'close' | 'closeSurfaces' | 'showBanner' | null =
		null;
	let fallbackHost: HTMLElement | null = null;

	const getFallbackHost = (): HTMLElement => {
		fallbackHost ??= document.createElement('div');
		return fallbackHost;
	};

	const clearRetryTimer = (): void => {
		if (retryTimer !== null) {
			clearTimeout(retryTimer);
			retryTimer = null;
		}
	};

	const mountLoaded = function mountLoaded(
		session: ConsentSession,
		mod: { mountSessionUI: typeof mountSessionUI }
	): void {
		loadFailures = 0;
		let buffering = true;
		let bufferedUI: 'none' | 'banner' | 'dialog' | null = null;
		const forwardActiveUI = (next: 'none' | 'banner' | 'dialog'): void => {
			if (destroyed) {
				return;
			}
			if (buffering) {
				bufferedUI = next;
				return;
			}
			hooks.onActiveUIChange?.(next);
		};
		let handle: SessionUIHandle;
		try {
			handle = mod.mountSessionUI(session as unknown as SurfaceSession, {
				...toSessionUIOptions(client, uiOptions),
				onActiveUIChange: forwardActiveUI,
				onSettingsOpen: hooks.onSettingsOpen,
				suppressBanner: hooks.suppressBanner,
			});
		} catch (error) {
			buffering = false;
			failedMount = true;
			hooks.onError?.(error);
			return;
		}
		if (destroyed) {
			handle.destroy();
			return;
		}
		mounted = handle;
		const queued = pendingAction;
		pendingAction = null;
		if (queued === 'open') {
			handle.openSettings();
		} else if (queued === 'close') {
			handle.closeSettings();
		} else if (queued === 'closeSurfaces') {
			handle.closeSurfaces();
		} else if (queued === 'showBanner') {
			handle.showBanner();
		}
		buffering = false;
		if (destroyed) {
			handle.destroy();
			mounted = null;
			return;
		}
		if (bufferedUI !== null) {
			hooks.onActiveUIChange?.(bufferedUI);
			if (destroyed) {
				handle.destroy();
				mounted = null;
			}
		}
	};

	const ensureMounted = function ensureMounted(): void {
		if (destroyed || mounted || loading || failedMount) {
			return;
		}
		const session = sessionOf(client.kernel);
		if (!session) {
			return;
		}
		clearRetryTimer();
		loading = true;
		loadSessionUI({ nonce: client.options.nonce }).then(
			(mod) => {
				loading = false;
				if (destroyed) {
					return;
				}
				mountLoaded(session, mod);
			},
			(error: unknown) => {
				loading = false;
				if (destroyed) {
					return;
				}
				// oxlint-disable-next-line no-console -- Surface load failure so retries can follow.
				console.error('@inth/sdk: failed to load the consent UI.', error);
				hooks.onError?.(error);
				if (destroyed) {
					return;
				}
				const wait = UI_LOAD_RETRY_MS[loadFailures];
				loadFailures += 1;
				if (wait !== undefined) {
					retryTimer = setTimeout(() => {
						retryTimer = null;
						ensureMounted();
					}, wait);
				}
			}
		);
	};

	warnIgnoredUIOptions(client, uiOptions);

	const unsubscribe = client.subscribe(() => {
		if (!destroyed && !mounted && !failedMount && retryTimer === null) {
			ensureMounted();
		}
	});
	ensureMounted();

	return {
		closeSettings() {
			if (destroyed) {
				return;
			}
			if (mounted) {
				mounted.closeSettings();
			} else {
				pendingAction = 'close';
			}
		},
		closeSurfaces() {
			if (destroyed) {
				return;
			}
			if (mounted) {
				mounted.closeSurfaces();
			} else {
				pendingAction = 'closeSurfaces';
			}
		},
		destroy() {
			if (destroyed) {
				return;
			}
			destroyed = true;
			clearRetryTimer();
			unsubscribe();
			const current = mounted;
			mounted = null;
			current?.destroy();
			hooks.onDestroy?.();
		},
		getActiveUI() {
			if (destroyed) {
				return null;
			}
			return mounted ? mounted.getActiveUI() : 'none';
		},
		get host() {
			return mounted?.host ?? getFallbackHost();
		},
		openSettings() {
			if (destroyed) {
				return;
			}
			if (mounted) {
				mounted.openSettings();
			} else {
				pendingAction = 'open';
				ensureMounted();
			}
		},
		get root() {
			return mounted
				? (mounted.host.shadowRoot ?? mounted.host)
				: getFallbackHost();
		},
		showBanner() {
			if (destroyed) {
				return false;
			}
			if (mounted) {
				return mounted.showBanner();
			}
			pendingAction = 'showBanner';
			ensureMounted();
			return false;
		},
		update() {
			if (!destroyed && !mounted) {
				ensureMounted();
			}
		},
	};
};
