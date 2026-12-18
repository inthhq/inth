/**
 * Adapts `mountSessionUI` (from `./session-ui` in ESM, or `inth.session.js`
 * on a script tag) to {@link ConsentUIHandle} lazily so the UI chunk only
 * downloads when a consent surface needs to render.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel } from '@inth/sdk-core';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { ConsentSession } from '@inth/sdk-core/session';

import type {
	ConsentClient,
	ConsentDialogOptions,
	ConsentUIHandle,
	ConsentUIOptions,
} from '../consent-client.model';
import { PRIVACY_CHOICES_ATTRIBUTE } from '../page-actions.model';
import type {
	attachPrivacyChoicesLinks,
	mountSessionUI,
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from './session-ui';

/** Loads the module that exports `mountSessionUI`. @internal */
export type SessionUILoader = (options?: { nonce?: string }) => Promise<{
	attachPrivacyChoicesLinks?: typeof attachPrivacyChoicesLinks;
	mountSessionUI: typeof mountSessionUI;
}>;

/** Internal handle with surface navigation hooks for the browser client. @internal */
export interface ClientSessionUIHandle extends ConsentUIHandle {
	openSettings?: () => void;
	closeSettings?: () => void;
	closeSurfaces?: () => void;
	showBanner?: () => boolean;
	getActiveUI?: () => 'none' | 'banner' | 'dialog' | null;
	/**
	 * Presses a right link as the required links press it. Before the UI
	 * mounts, the press waits for it, like `openSettings`. `false` only once
	 * the UI is destroyed, so nothing was or will be pressed.
	 */
	pressPersistentRight?: (control: string) => boolean;
}

interface SessionKernelLike {
	getSession?: () => ConsentSession | null;
}

/** Reads the `ConsentSession` from a contract-2 kernel, or `null`. @internal */
export const sessionOf = (kernel: ConsentKernel): ConsentSession | null =>
	(kernel as unknown as SessionKernelLike).getSession?.() ?? null;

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
	if (options.disableAnimation !== undefined) {
		warn('disableAnimation');
	}
	if (typeof options.banner === 'object') {
		if (options.banner.disableAnimation !== undefined) {
			warn('banner.disableAnimation');
		}
		for (const key of BANNER_TEXT_OVERRIDES) {
			if (options.banner[key] !== undefined) {
				warn(`banner.${key}`);
			}
		}
	}
	if (typeof options.dialog === 'object') {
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
	const mountTarget = options.mountTarget ?? options.container;
	if (mountTarget !== undefined) {
		base.container = mountTarget;
	}
	const useShadowDom = options.useShadowDom ?? options.shadow;
	if (useShadowDom !== undefined) {
		base.shadow = useShadowDom;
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
	} else if (typeof options.banner === 'object') {
		base.banner = { legalLinks: options.banner.legalLinks };
	} else if (options.banner === true) {
		base.banner = true;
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

/**
 * A load of the session UI that has neither resolved nor failed after this
 * long counts as failed, so a hung request still reaches its retries. The
 * same limit the script tag gives `inth.session.js` (`PART_LOAD_TIMEOUT_MS`).
 */
const UI_LOAD_TIMEOUT_MS = 10_000;

/** A page action that waits for the UI to mount. */
type PendingAction =
	| 'open'
	| 'close'
	| 'closeSurfaces'
	| 'showBanner'
	| { readonly pressRight: string };

/** Whether two queued actions do the same: a right press compares by right. */
const samePendingAction = (
	last: PendingAction | undefined,
	action: PendingAction
): boolean =>
	typeof last === 'object' && typeof action === 'object'
		? last.pressRight === action.pressRight
		: last === action;

/**
 * The lazy mount of one session UI.
 *
 * - `waitingForSession`: the kernel has no session yet; each snapshot looks
 *   again.
 * - `loading`: the UI module loads, then mounts. It owns the load timeout.
 * - `retryWait`: a load failed; the backoff timer leads back to `loading`.
 * - `mounted`: `handle` is the live UI.
 * - `failed`: the load failed after its retries, or mounting threw. Only an
 *   explicit `openSettings()`, `showBanner()` or right press tries once
 *   more; snapshots never do. A queued right press waits for that mount.
 * - `destroyed`: nothing runs.
 *
 * `failures` counts failed loads since the last mount.
 */
const mountMachine = createFSM<
	{
		failures: number;
		handle: SessionUIHandle | null;
		session: ConsentSession | null;
	},
	| { type: 'session'; session: ConsentSession }
	| { type: 'loaded'; handle: SessionUIHandle }
	| { type: 'loadFailed' }
	| { type: 'mountFailed' }
	| { type: 'retry' }
	| { type: 'destroy' },
	Record<
		| 'destroyed'
		| 'failed'
		| 'loading'
		| 'mounted'
		| 'retryWait'
		| 'waitingForSession',
		unknown
	>
>({
	context: { failures: 0, handle: null, session: null },
	initial: 'waitingForSession',
	states: {
		destroyed: {},
		failed: {
			on: { destroy: { target: 'destroyed' }, retry: { target: 'loading' } },
		},
		loading: {
			on: {
				destroy: { target: 'destroyed' },
				loadFailed: ({ context }) => ({
					context: { failures: context.failures + 1 },
					target:
						context.failures < UI_LOAD_RETRY_MS.length ? 'retryWait' : 'failed',
				}),
				loaded: ({ event }) => ({
					context: { failures: 0, handle: event.handle },
					target: 'mounted',
				}),
				mountFailed: { target: 'failed' },
			},
		},
		mounted: {
			on: { destroy: { context: { handle: null }, target: 'destroyed' } },
		},
		retryWait: {
			on: { destroy: { target: 'destroyed' }, retry: { target: 'loading' } },
		},
		waitingForSession: {
			on: {
				destroy: { target: 'destroyed' },
				session: ({ event }) => ({
					context: { session: event.session },
					target: 'loading',
				}),
			},
		},
	},
});

/** Hooks for {@link mountClientSessionUI}. @internal */
export interface MountClientSessionUIHooks {
	deferMount?: () => boolean;
	onActiveUIChange?: (ui: 'none' | 'banner' | 'dialog') => void;
	onDestroy?: () => void;
	onError?: (error: unknown) => void;
	onSettingsOpen?: () => void;
	suppressBanner?: () => boolean;
}

const runAction = function runAction(
	handle: SessionUIHandle,
	action: PendingAction
): void {
	if (typeof action === 'object') {
		handle.pressPersistentRight(action.pressRight);
	} else if (action === 'open') {
		handle.openSettings();
	} else if (action === 'close') {
		handle.closeSettings();
	} else if (action === 'closeSurfaces') {
		handle.closeSurfaces();
	} else {
		handle.showBanner();
	}
};

/**
 * Mount the contract-2 session UI for `client`, loading its implementation
 * through `loadSessionUI` once the session exists.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function -- One lazy mount: its machine's effects and the handle.
export const mountClientSessionUI = function mountClientSessionUI(
	client: ConsentClient,
	uiOptions: ConsentUIOptions | undefined,
	loadSessionUI: SessionUILoader,
	hooks: MountClientSessionUIHooks = {}
): ClientSessionUIHandle {
	/** Page actions made before the UI mounted, replayed in order once it does. */
	const pendingActions: PendingAction[] = [];
	let fallbackHost: HTMLElement | null = null;
	let detachPrivacyLinks: (() => void) | null = null;
	let privacyLinkWatcher: MutationObserver | null = null;

	const stopPrivacyLinkWatcher = (): void => {
		privacyLinkWatcher?.disconnect();
		privacyLinkWatcher = null;
	};

	const hasDeclarativePrivacyLink = (): boolean =>
		typeof document !== 'undefined' &&
		document.querySelector(`[${PRIVACY_CHOICES_ATTRIBUTE}]`) !== null;

	const getFallbackHost = (): HTMLElement => {
		fallbackHost ??= document.createElement('div');
		return fallbackHost;
	};

	const isDestroyed = (): boolean =>
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		runner.matches('destroyed');

	const mountLoaded = function mountLoaded(
		session: ConsentSession,
		mod: {
			attachPrivacyChoicesLinks?: typeof attachPrivacyChoicesLinks;
			mountSessionUI: typeof mountSessionUI;
		}
	): void {
		let buffering = true;
		let bufferedUI: 'none' | 'banner' | 'dialog' | null = null;
		const forwardActiveUI = (next: 'none' | 'banner' | 'dialog'): void => {
			if (isDestroyed()) {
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
			hooks.onError?.(error);
			// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
			runner.send({ type: 'mountFailed' });
			return;
		}
		if (isDestroyed()) {
			handle.destroy();
			return;
		}
		stopPrivacyLinkWatcher();
		detachPrivacyLinks?.();
		detachPrivacyLinks = mod.attachPrivacyChoicesLinks?.(client) ?? null;
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		runner.send({ handle, type: 'loaded' });
		for (const action of pendingActions.splice(0)) {
			runAction(handle, action);
			if (isDestroyed()) {
				return;
			}
		}
		buffering = false;
		if (bufferedUI !== null) {
			hooks.onActiveUIChange?.(bufferedUI);
		}
	};

	const failLoad = function failLoad(error: unknown): void {
		// oxlint-disable-next-line no-console -- Surface load failure so retries can follow.
		console.error('@inth/sdk: failed to load the consent UI.', error);
		hooks.onError?.(error);
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		runner.send({ type: 'loadFailed' });
	};

	const runner = runFSM(mountMachine, {
		failed: () => {
			// Nothing will flush them; a later explicit action queues its own.
			// A right the visitor pressed stays: the next mount presses it.
			const rights = pendingActions.filter(
				(action) => typeof action === 'object'
			);
			pendingActions.length = 0;
			pendingActions.push(...rights);
		},
		loading: ({ context: { session } }, scope) => {
			if (!session) {
				return;
			}
			scope.setTimeout(() => {
				failLoad(
					new Error(
						`@inth/sdk: the consent UI did not load within ${UI_LOAD_TIMEOUT_MS} ms.`
					)
				);
			}, UI_LOAD_TIMEOUT_MS);
			const load = async (): Promise<void> => {
				let mod: {
					attachPrivacyChoicesLinks?: typeof attachPrivacyChoicesLinks;
					mountSessionUI: typeof mountSessionUI;
				};
				try {
					mod = await loadSessionUI({ nonce: client.options.nonce });
				} catch (error) {
					if (scope.active) {
						failLoad(error);
					}
					return;
				}
				if (scope.active) {
					mountLoaded(session, mod);
				}
			};
			void load();
		},
		retryWait: ({ context }, scope) => {
			scope.setTimeout(
				() => runner.send({ type: 'retry' }),
				UI_LOAD_RETRY_MS[context.failures - 1] ?? 0
			);
		},
	});

	const sessionNeedsUI = function sessionNeedsUI(
		session: ConsentSession
	): boolean {
		if (pendingActions.length > 0) {
			return true;
		}
		const snapshot = client.kernel.getSnapshot();
		if (snapshot.activeUI !== 'none') {
			return true;
		}
		return (
			snapshot.externalPermissions === undefined &&
			session.envelope !== null &&
			((session.envelope.firstLayer !== null &&
				session.envelope.firstLayer !== 'none') ||
				hasDeclarativePrivacyLink())
		);
	};

	/** Load the UI bundle once a session exists and a surface is owed or requested. */
	const findSession = function findSession(): void {
		if (!runner.matches('waitingForSession') || hooks.deferMount?.()) {
			return;
		}
		const session = sessionOf(client.kernel);
		if (session && sessionNeedsUI(session)) {
			stopPrivacyLinkWatcher();
			runner.send({ session, type: 'session' });
		}
	};

	/** Queue `action` for the mount; an explicit one retries a failed mount. */
	const queue = function queue(action: PendingAction, retry: boolean): void {
		if (runner.matches('failed') && !retry) {
			return;
		}
		// A right is pressed once, however often it was clicked.
		const queued =
			typeof action === 'object'
				? pendingActions.some((pending) => samePendingAction(pending, action))
				: samePendingAction(pendingActions.at(-1), action);
		if (!queued) {
			pendingActions.push(action);
		}
		if (retry) {
			runner.send({ type: 'retry' });
			findSession();
		}
	};

	const mounted = (): SessionUIHandle | null =>
		runner.matches('mounted') ? runner.getSnapshot().context.handle : null;

	warnIgnoredUIOptions(client, uiOptions);

	const unsubscribe = client.subscribe(findSession);
	if (
		typeof MutationObserver !== 'undefined' &&
		typeof document !== 'undefined' &&
		document.documentElement
	) {
		privacyLinkWatcher = new MutationObserver(() => {
			if (hasDeclarativePrivacyLink()) {
				findSession();
			}
		});
		privacyLinkWatcher.observe(document.documentElement, {
			attributeFilter: [PRIVACY_CHOICES_ATTRIBUTE],
			attributes: true,
			childList: true,
			subtree: true,
		});
	}
	findSession();

	return {
		closeSettings() {
			const handle = mounted();
			if (handle) {
				handle.closeSettings();
			} else if (!isDestroyed()) {
				queue('close', false);
			}
		},
		closeSurfaces() {
			const handle = mounted();
			if (handle) {
				handle.closeSurfaces();
			} else if (!isDestroyed()) {
				queue('closeSurfaces', false);
			}
		},
		destroy() {
			if (isDestroyed()) {
				return;
			}
			const current = mounted();
			runner.send({ type: 'destroy' });
			pendingActions.length = 0;
			stopPrivacyLinkWatcher();
			detachPrivacyLinks?.();
			detachPrivacyLinks = null;
			unsubscribe();
			current?.destroy();
			hooks.onDestroy?.();
		},
		getActiveUI() {
			if (isDestroyed()) {
				return null;
			}
			return mounted()?.getActiveUI() ?? 'none';
		},
		get host() {
			return mounted()?.host ?? getFallbackHost();
		},
		openSettings() {
			const handle = mounted();
			if (handle) {
				handle.openSettings();
			} else if (!isDestroyed()) {
				queue('open', true);
			}
		},
		pressPersistentRight(control) {
			const handle = mounted();
			if (handle) {
				handle.pressPersistentRight(control);
				return true;
			}
			if (isDestroyed()) {
				return false;
			}
			// The link shows the right's title already: a click before the UI
			// mounts presses it then, rather than opening settings instead.
			queue({ pressRight: control }, true);
			return true;
		},
		get root() {
			const handle = mounted();
			return handle
				? (handle.host.shadowRoot ?? handle.host)
				: getFallbackHost();
		},
		showBanner() {
			const handle = mounted();
			if (handle) {
				return handle.showBanner();
			}
			if (!isDestroyed()) {
				queue('showBanner', true);
			}
			return false;
		},
		update() {
			findSession();
		},
	};
};
