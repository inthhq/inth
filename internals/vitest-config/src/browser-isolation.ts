/**
 * Shared real-browser test isolation for Vitest browser projects.
 *
 * Vitest reuses one Playwright `BrowserContext` across sequential test files
 * in a worker, so cookies, Web Storage, IndexedDB, `BroadcastChannel` names,
 * globals, and leftover DOM nodes from one test or file would otherwise be
 * visible to the next. This setup resets those surfaces before and after
 * every test without importing any SDK UI or runtime code (so tests that
 * inspect `performance.getEntriesByType('resource')` stay unaffected).
 */
import { afterEach, beforeEach, vi } from 'vite-plus/test';

export interface BrowserIsolationOptions {
	/** Window globals to keep intact (for example `__inth_mock_gvl` in React). */
	readonly preserveGlobals?: readonly string[];
	/** Whether to clear `document.body` between tests. Defaults to `true`. */
	readonly resetBody?: boolean;
	/** Whether to call `vi.restoreAllMocks()` after each test. Defaults to `true`. */
	readonly restoreMocks?: boolean;
}

const KNOWN_WINDOW_GLOBALS = [
	'inth',
	'__inthDebug',
	'__inthSessionUI',
	'__inthSessionSrc',
	'__inthEarlyTaps',
	'__inthExperiment',
	'__inthRender',
	'__inthEndedRenders',
	'__inthStarted',
	'__inthLoaderRan',
	'__inthInitialDataPromises',
	'__inthScriptDebugListeners',
	'__inth_mock_gvl',
	'__tcfapi',
	'__gpp',
] as const;

const KNOWN_IDB_DATABASES = ['inth-epoch', 'inth-test-epoch'] as const;

const INTH_DOM_SELECTOR = [
	'[data-inth-ui]',
	'iframe[name="__tcfapiLocator"]',
	'iframe[name="__gppLocator"]',
].join(',');

const POPUP_CLIENT_HANDLES = [
	'webView',
	'storageSync',
	'subjectConflict',
	'uiCSP',
] as const;

const openChannels = new Set<BroadcastChannel>();
const openWindows = new Set<Window>();
let installedWrappers = false;
let initialHtmlClassName: string | null = null;

const clearCookies = function clearCookies(): void {
	if (typeof document === 'undefined' || !document.cookie) {
		return;
	}
	const hasSubpath =
		typeof location !== 'undefined' &&
		location.pathname.length > 1 &&
		location.pathname.startsWith('/');
	for (const entry of document.cookie.split(';')) {
		const name = entry.split('=')[0]?.trim();
		if (!name) {
			continue;
		}
		document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/`;
		if (hasSubpath) {
			document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0`;
		}
	}
};

const clearWebStorage = function clearWebStorage(): void {
	try {
		globalThis.localStorage?.clear();
	} catch {
		// Storage may be unavailable.
	}
	try {
		globalThis.sessionStorage?.clear();
	} catch {
		// Storage may be unavailable.
	}
};

const deleteDatabase = function deleteDatabase(name: string): Promise<void> {
	return new Promise((resolve) => {
		if (typeof globalThis.indexedDB === 'undefined') {
			resolve();
			return;
		}
		try {
			const request = globalThis.indexedDB.deleteDatabase(name);
			request.onsuccess = () => resolve();
			request.onerror = () => resolve();
			request.onblocked = () => resolve();
		} catch {
			resolve();
		}
	});
};

const clearIndexedDB = async function clearIndexedDB(): Promise<void> {
	await Promise.all(KNOWN_IDB_DATABASES.map(deleteDatabase));
};

const clearKnownGlobals = function clearKnownGlobals(
	preserve: ReadonlySet<string>
): void {
	if (typeof window === 'undefined') {
		return;
	}
	for (const key of KNOWN_WINDOW_GLOBALS) {
		if (preserve.has(key)) {
			continue;
		}
		try {
			Reflect.deleteProperty(window, key);
		} catch {
			// Non-configurable property — leave it in place.
		}
	}
};

const clearDocument = function clearDocument(resetBody: boolean): void {
	if (typeof document === 'undefined') {
		return;
	}
	for (const node of document.querySelectorAll(INTH_DOM_SELECTOR)) {
		node.remove();
	}
	if (resetBody && document.body) {
		document.body.replaceChildren();
		document.body.removeAttribute('style');
		document.body.removeAttribute('inert');
	}
	if (document.documentElement) {
		document.documentElement.removeAttribute('style');
		document.documentElement.removeAttribute('dir');
		if (initialHtmlClassName !== null) {
			document.documentElement.className = initialHtmlClassName;
		}
	}
};

const disposePopupClient = function disposePopupClient(win: Window): void {
	try {
		if (win.closed) {
			return;
		}
		const record = win as unknown as Record<
			string,
			{ client?: { dispose?: () => void } } | undefined
		>;
		for (const key of POPUP_CLIENT_HANDLES) {
			record[key]?.client?.dispose?.();
		}
	} catch {
		// Cross-origin or already torn-down popup window.
	}
};

const closeTrackedResources = function closeTrackedResources(): void {
	for (const win of openWindows) {
		disposePopupClient(win);
		try {
			if (!win.closed) {
				win.close();
			}
		} catch {
			// Ignore already-closed windows.
		}
	}
	openWindows.clear();

	for (const channel of openChannels) {
		try {
			channel.close();
		} catch {
			// Ignore already-closed channels.
		}
	}
	openChannels.clear();
};

const installResourceTrackers = function installResourceTrackers(): void {
	if (installedWrappers || typeof window === 'undefined') {
		return;
	}
	installedWrappers = true;
	if (typeof document !== 'undefined' && document.documentElement) {
		initialHtmlClassName = document.documentElement.className;
	}

	const NativeBroadcastChannel = globalThis.BroadcastChannel;
	if (typeof NativeBroadcastChannel === 'function') {
		class TrackedBroadcastChannel extends NativeBroadcastChannel {
			constructor(name: string) {
				super(name);
				openChannels.add(this);
			}

			override close(): void {
				openChannels.delete(this);
				super.close();
			}
		}
		globalThis.BroadcastChannel = TrackedBroadcastChannel;
	}

	const nativeOpen = window.open.bind(window);
	window.open = ((...args: Parameters<Window['open']>) => {
		const opened = nativeOpen(...args);
		if (opened) {
			openWindows.add(opened);
		}
		return opened;
	}) as Window['open'];
};

/**
 * Installs shared browser-test isolation hooks (`beforeEach` / `afterEach`)
 * and clears leftover browser context state immediately on load so even
 * `beforeAll` hooks start clean.
 */
export const installBrowserTestIsolation =
	async function installBrowserTestIsolation(
		options: BrowserIsolationOptions = {}
	): Promise<void> {
		const preserve = new Set(options.preserveGlobals);
		const resetBody = options.resetBody ?? true;
		const restoreMocks = options.restoreMocks ?? true;

		installResourceTrackers();

		const resetState = async (): Promise<void> => {
			closeTrackedResources();
			clearCookies();
			clearWebStorage();
			await clearIndexedDB();
			clearKnownGlobals(preserve);
			clearDocument(resetBody);
		};

		await resetState();

		beforeEach(async () => {
			await resetState();
		});

		afterEach(async () => {
			vi.useRealTimers();
			if (restoreMocks) {
				vi.restoreAllMocks();
				vi.unstubAllGlobals();
			}
			await resetState();
		});
	};
