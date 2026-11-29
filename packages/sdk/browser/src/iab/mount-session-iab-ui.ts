/**
 * Mounts the IAB UI alongside the ordinary session UI for a policies
 * session client:
 * - Where the resolved policy carries `iab-tcf` and the first layer is
 *   `choice`, the IAB UI owns the first layer and preference center.
 * - Where the policy carries no `iab-tcf` adapter (or the first layer is a
 *   notice), the ordinary session UI runs through `mountClientSessionUI`.
 */

import type { ConsentSnapshot } from '@inth/sdk-core';
import { generateThemeCSS } from '@inth/sdk-ui/theme';
import { prefersReducedMotion } from '@inth/sdk-ui/utils/reduced-motion';

import type { ConsentClient, ConsentUIOptions } from '../consent-client.model';
import { stylesheet as iabStylesheet } from '../generated/iab-styles';
import { stylesheet as baseStylesheet } from '../generated/styles';
import { createSlotApplier } from '../ui/create-slot-applier';
import { appendStylesheetLinks, createUIRoot } from '../ui/create-ui-root';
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
	const styleText = [
		options.styles !== false && !options.noStyle
			? `${baseStylesheet}\n${iabStylesheet}\n${adapterStyles}`
			: '',
		options.theme ? generateThemeCSS(options.theme) : '',
		options.css ?? '',
	]
		.filter(Boolean)
		.join('\n');

	const ui = createUIRoot(
		resolveContainer(options.container),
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

	const ctx: SurfaceContext = {
		acceptFromBanner: () => client.acceptAll(),
		addSheets: () => undefined,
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
	let pendingAction: PendingAction | null = null;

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

	const flushPending = (snapshot: ConsentSnapshot): void => {
		if (pendingAction === null || snapshot.policyPending) {
			return;
		}
		const action = pendingAction;
		pendingAction = null;
		if (action === 'open') {
			runOpenSettings(snapshot);
		} else if (action === 'close') {
			runCloseSettings(snapshot);
		} else if (action === 'closeSurfaces') {
			runCloseSurfaces(snapshot);
		} else {
			runShowBanner(snapshot);
		}
	};

	/**
	 * The banner was opened for the IAB module's current "ask again". A
	 * visitor who closes it is not asked on every update; they are asked on
	 * the next page load.
	 */
	let openedToAskAgain = false;
	/**
	 * Opens the IAB banner when the IAB module has to ask the visitor again.
	 * The session owes no first layer then, so nothing else would.
	 */
	const openWhenAskedAgain = (snapshot: ConsentSnapshot): void => {
		if (readIabState(client, snapshot)?.askAgain !== true) {
			openedToAskAgain = false;
			return;
		}
		if (
			openedToAskAgain ||
			options.banner === false ||
			snapshot.policyPending ||
			snapshot.activeUI !== 'none' ||
			!isIabActive(snapshot)
		) {
			return;
		}
		openedToAskAgain = true;
		client.kernel.set.activeUI('banner');
	};

	const update = (): void => {
		if (destroyed) {
			return;
		}
		const snapshot = client.getSnapshot();
		flushPending(snapshot);
		openWhenAskedAgain(client.getSnapshot());
		iabSurface.sync(client.getSnapshot());
		ordinaryUI.update();
	};
	const unsubClient = client.subscribe(update);

	// The IAB module publishes "ask again" on its own store, which the
	// client's snapshot does not carry.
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
			if (destroyed) {
				return;
			}
			const snapshot = client.getSnapshot();
			if (snapshot.policyPending) {
				pendingAction = 'close';
				return;
			}
			runCloseSettings(snapshot);
		},
		closeSurfaces() {
			if (destroyed) {
				return;
			}
			const snapshot = client.getSnapshot();
			if (snapshot.policyPending) {
				pendingAction = 'closeSurfaces';
				return;
			}
			runCloseSurfaces(snapshot);
		},
		destroy() {
			if (destroyed) {
				return;
			}
			destroyed = true;
			pendingAction = null;
			unsubClient();
			unsubRuntime();
			unsubIabStore?.();
			iabSurface.destroy();
			ordinaryUI.destroy();
			ui.releaseScheme();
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
			if (destroyed) {
				return;
			}
			const snapshot = client.getSnapshot();
			if (snapshot.policyPending) {
				pendingAction = 'open';
				return;
			}
			runOpenSettings(snapshot);
		},
		get root() {
			return isIabActive(client.getSnapshot()) ? ui.root : ordinaryUI.root;
		},
		showBanner() {
			if (destroyed) {
				return false;
			}
			const snapshot = client.getSnapshot();
			if (snapshot.policyPending) {
				pendingAction = 'showBanner';
				return false;
			}
			return runShowBanner(snapshot);
		},
		update,
	};
};
