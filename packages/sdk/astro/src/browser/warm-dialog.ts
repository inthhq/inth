import type {
	AstroConsentClient,
	ConsentDialogKind,
} from '../astro-consent-client.model';
import { isIabPolicy } from '../libs/iab-unavailable.model';
import type * as IABFoldingPanelModule from './iab-folding-panel';
import { readDeferredClientHooks } from './register-deferred-client';

type IABFoldingPanelLoader = () => Promise<typeof IABFoldingPanelModule>;

const loadDefaultIABFoldingPanel: IABFoldingPanelLoader = () =>
	import('./iab-folding-panel');

let loadIABFoldingPanelModule: IABFoldingPanelLoader =
	loadDefaultIABFoldingPanel;

/**
 * The preference surface an open would show for `client`: `'iab'` under an
 * IAB policy, else `'preferences'`.
 *
 * @internal
 */
export const warmDialogTarget = function warmDialogTarget(
	client: AstroConsentClient
): { kind: ConsentDialogKind } {
	return {
		kind: isIabPolicy(client.getConsent()) ? 'iab' : 'preferences',
	};
};

let warming: Promise<void> | null = null;

/** Forget the warm-up, so the next intent downloads again. @internal */
export const resetDialogWarming = function resetDialogWarming(): void {
	warming = null;
};

/**
 * Replaces how the lazy IAB folding panel chunk is loaded, so a test can
 * count, hold, or fail it. Call with no argument to restore the real one.
 *
 * Tests only.
 *
 * @internal
 */
export const setIABFoldingPanelLoaderForTest =
	function setIABFoldingPanelLoaderForTest(
		loader?: IABFoldingPanelLoader
	): void {
		loadIABFoldingPanelModule = loader ?? loadDefaultIABFoldingPanel;
		warming = null;
	};

/** Load the lazy native IAB folding panel chunk. @internal */
export const loadIABFoldingPanel = (): Promise<typeof IABFoldingPanelModule> =>
	loadIABFoldingPanelModule();

/**
 * Warm the deferred engine and, under an IAB policy, the lazy native IAB
 * preferences panel chunk (zero framework islands).
 *
 * @internal
 */
export const warmDialog = function warmDialog(
	client: AstroConsentClient
): Promise<void> {
	readDeferredClientHooks(client)?.warm();
	const { kind } = warmDialogTarget(client);
	if (kind !== 'iab') {
		return Promise.resolve();
	}
	if (!warming) {
		const attempt = (async () => {
			try {
				await loadIABFoldingPanelModule();
			} catch {
				warming = null;
			}
		})();
		warming = attempt;
	}
	return warming;
};
