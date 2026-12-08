/**
 * Mounts the IAB UI alongside the ordinary session UI for a policies
 * session client:
 * - Where the resolved policy carries `iab-tcf` and the first layer is
 *   `choice`, the IAB UI owns the first layer and preference center.
 * - Where the policy carries no `iab-tcf` adapter (or the first layer is a
 *   notice), the ordinary session UI runs through `mountClientSessionUI`.
 */

import type { ConsentSnapshot } from '@inth/sdk-core';
import * as brandingSheet from '@inth/sdk-ui/styles/sheets/branding';
import * as tokensSheet from '@inth/sdk-ui/styles/sheets/tokens';
import {
	generateThemeCSS,
	withDefaultTokenFallbacks,
} from '@inth/sdk-ui/theme';
import { prefersReducedMotion } from '@inth/sdk-ui/utils/reduced-motion';

import type { ConsentClient, ConsentUIOptions } from '../consent-client.model';
import { stylesheet as iabStylesheet } from '../generated/iab-styles';
import { stylesheet as baseStylesheet } from '../generated/styles';
import { createSlotApplier } from '../ui/create-slot-applier';
import {
	appendStylesheetLinks,
	createStyle,
	createUIRoot,
} from '../ui/create-ui-root';
import { mountClientSessionUI } from '../ui/mount-client-session-ui';
import type {
	ClientSessionUIHandle,
	MountClientSessionUIHooks,
	SessionUILoader,
} from '../ui/mount-client-session-ui';
import type { SurfaceContext } from '../ui/surface.model';
import { createIABSurface } from './create-iab-surface';
import { adapterStyles } from './iab-adapter-styles.model';
import {
	iabOwnsFirstLayer,
	isIabActive,
	readIabState,
} from './iab-state-source';
import { loadSessionUI } from './load-session-ui';

const resolveContainer = (
	container: ConsentUIOptions['container']
): HTMLElement => {
	if (typeof container === 'string') {
		const found = document.querySelector<HTMLElement>(container);
		if (!found) {
			throw new Error(
				`@inth/sdk: UI container ${JSON.stringify(container)} not found.`
			);
		}
		return found;
	}
	return container ?? document.body;
};

type PendingAction = 'open' | 'close' | 'closeSurfaces' | 'showBanner';

const loadOrdinaryUI: SessionUILoader = async (loadOptions) => ({
	mountSessionUI: await loadSessionUI(loadOptions?.nonce),
});

/** Mount IAB + ordinary session UI for a contract-2 policies client. */
export const mountSessionIABUI = function mountSessionIABUI(
	client: ConsentClient,
	options: ConsentUIOptions = {},
	hooks: MountClientSessionUIHooks = {}
): ClientSessionUIHandle {
	let baseCss = '';
	if (options.styles !== false) {
		baseCss = options.noStyle
			? `${tokensSheet.css}\n${brandingSheet.css}`
			: `${baseStylesheet}\n${iabStylesheet}\n${withDefaultTokenFallbacks(adapterStyles)}`;
	}
	const styleText = [
		baseCss,
		options.theme ? generateThemeCSS(options.theme) : '',
		options.css ?? '',
	]
		.filter(Boolean)
		.join('\n');

	const ui = createUIRoot(
		resolveContainer(options.mountTarget ?? options.container),
		options,
		styleText,
		client.options.nonce,
		(created) => {
			appendStylesheetLinks(
				created,
				options.stylesheetUrls,
				client.options.nonce
			);
		}
	);
	const slotApplier = createSlotApplier(options.theme?.slots);
	const stylesOn = !(options.noStyle ?? false) && options.styles !== false;
	const addedSheets = new Set<string>();
	const addSheets = (sheets: readonly { id: string; css: string }[]): void => {
		if (!stylesOn) {
			return;
		}
		for (const sheet of sheets) {
			if (addedSheets.has(sheet.id)) {
				continue;
			}
			addedSheets.add(sheet.id);
			const style = createStyle(
				withDefaultTokenFallbacks(sheet.css),
				client.options.nonce
			);
			style.setAttribute('data-inth-styles', sheet.id);
			ui.root.insertBefore(
				style,
				ui.style?.parentNode === ui.root ? ui.style : ui.wrapper
			);
		}
	};

	const ctx: SurfaceContext = {
		acceptFromBanner: () => client.acceptAll(),
		addSheets,
		client,
		disableAnimation: options.disableAnimation ?? prefersReducedMotion(),
		legalLinks: client.options.legalLinks,
		noStyle: options.noStyle ?? false,
		onOptOutLink: () => undefined,
		root: ui.themeRoot,
		slot: (element, key) => slotApplier(element, key),
	};

	const ownsFirstLayer = (snapshot: ConsentSnapshot): boolean =>
		iabOwnsFirstLayer(snapshot, readIabState(client, snapshot));
	const iabOwnsActiveSurface = (snapshot: ConsentSnapshot): boolean =>
		isIabActive(snapshot) &&
		(snapshot.activeUI === 'dialog' || ownsFirstLayer(snapshot));

	const iabSurface = createIABSurface(ctx, options);
	const ordinaryUI = mountClientSessionUI(client, options, loadOrdinaryUI, {
		onActiveUIChange: (next) => {
			if (!iabOwnsActiveSurface(client.getSnapshot())) {
				hooks.onActiveUIChange?.(next);
			}
		},
		onError: hooks.onError,
		onSettingsOpen: hooks.onSettingsOpen,
		suppressBanner: () => ownsFirstLayer(client.getSnapshot()),
	});

	let destroyed = false;
	/** Actions made while the policy was pending, replayed in order once it resolves. */
	const pendingActions: PendingAction[] = [];

	const runOpenSettings = (snapshot: ConsentSnapshot): void => {
		if (isIabActive(snapshot)) {
			if (ordinaryUI.getActiveUI?.() !== 'none') {
				ordinaryUI.closeSurfaces?.();
			}
			hooks.onSettingsOpen?.();
			client.kernel.set.activeUI('dialog');
			return;
		}
		ordinaryUI.openSettings?.();
	};

	const runCloseSettings = (snapshot: ConsentSnapshot): void => {
		if (isIabActive(snapshot)) {
			ordinaryUI.closeSettings?.();
			if (snapshot.activeUI === 'dialog') {
				client.kernel.set.activeUI('none');
			}
			return;
		}
		ordinaryUI.closeSettings?.();
	};

	const runCloseSurfaces = (snapshot: ConsentSnapshot): void => {
		ordinaryUI.closeSurfaces?.();
		if (isIabActive(snapshot)) {
			client.kernel.set.activeUI('none');
		}
	};

	const runShowBanner = (snapshot: ConsentSnapshot): boolean => {
		if (isIabActive(snapshot)) {
			if (ownsFirstLayer(snapshot)) {
				if (options.banner === false) {
					return false;
				}
				client.kernel.set.activeUI('banner');
				return true;
			}
			if (snapshot.firstLayer === 'none') {
				hooks.onSettingsOpen?.();
				client.kernel.set.activeUI('dialog');
				return true;
			}
		}
		return ordinaryUI.showBanner?.() ?? false;
	};

	/** Runs `action`; returns whether a banner or dialog opened for `showBanner`. */
	const runAction = (
		action: PendingAction,
		snapshot: ConsentSnapshot
	): boolean => {
		if (action === 'showBanner') {
			return runShowBanner(snapshot);
		}
		if (action === 'open') {
			runOpenSettings(snapshot);
		} else if (action === 'close') {
			runCloseSettings(snapshot);
		} else {
			runCloseSurfaces(snapshot);
		}
		return false;
	};

	const flushPending = (snapshot: ConsentSnapshot): void => {
		if (snapshot.policyPending) {
			return;
		}
		for (const action of pendingActions.splice(0)) {
			if (destroyed) {
				return;
			}
			// Each action sees the snapshot the one before it left.
			runAction(action, client.getSnapshot());
		}
	};

	/** Queue `action` while the policy is pending; otherwise run it. */
	const act = (action: PendingAction): boolean => {
		if (destroyed) {
			return false;
		}
		const snapshot = client.getSnapshot();
		if (snapshot.policyPending) {
			if (pendingActions.at(-1) !== action) {
				pendingActions.push(action);
			}
			return false;
		}
		return runAction(action, snapshot);
	};

	const update = (): void => {
		if (destroyed) {
			return;
		}
		const snapshot = client.getSnapshot();
		flushPending(snapshot);
		iabSurface.sync(client.getSnapshot());
		ordinaryUI.update();
	};
	const unsubClient = client.subscribe(update);

	// The IAB module publishes "ask again" on its own store, which the
	// client's snapshot does not carry. The runtime opens the banner for it;
	// this redraws when it changes.
	let watchedIab: ConsentClient['runtime']['iab'] = null;
	let unsubIabStore: (() => void) | null = null;
	const watchIab = (): void => {
		const handle = client.runtime.iab;
		if (handle === watchedIab) {
			return;
		}
		unsubIabStore?.();
		watchedIab = handle;
		unsubIabStore = handle?.subscribe?.(update) ?? null;
	};
	const unsubRuntime = client.runtime.subscribe(watchIab);
	watchIab();
	update();

	return {
		closeSettings() {
			act('close');
		},
		closeSurfaces() {
			act('closeSurfaces');
		},
		destroy() {
			if (destroyed) {
				return;
			}
			destroyed = true;
			pendingActions.length = 0;
			unsubClient();
			unsubRuntime();
			unsubIabStore?.();
			iabSurface.destroy();
			ordinaryUI.destroy();
			ui.release();
			ui.host.remove();
			hooks.onDestroy?.();
		},
		getActiveUI() {
			if (destroyed) {
				return null;
			}
			const snapshot = client.getSnapshot();
			if (iabOwnsActiveSurface(snapshot)) {
				return null;
			}
			return ordinaryUI.getActiveUI?.() ?? null;
		},
		get host() {
			return isIabActive(client.getSnapshot()) ? ui.host : ordinaryUI.host;
		},
		openSettings() {
			act('open');
		},
		// Rights belong to the ordinary session UI, which waits for its mount.
		pressPersistentRight(control) {
			return (
				!destroyed && (ordinaryUI.pressPersistentRight?.(control) ?? false)
			);
		},
		get root() {
			return isIabActive(client.getSnapshot()) ? ui.root : ordinaryUI.root;
		},
		showBanner() {
			return act('showBanner');
		},
		update,
	};
};
