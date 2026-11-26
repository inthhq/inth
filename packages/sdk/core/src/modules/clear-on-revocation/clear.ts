/**
 * Data clearing, written against {@link ClearOnRevocationTools} so it
 * imports nothing the first-load graph has and can load on demand as one
 * chunk. `index.ts` is the public entry.
 */
import type { OptionalConsentCategory } from '../../consent-record/types';
import type {
	ClearOnRevocationHandle,
	ClearOnRevocationOptions,
	ClearOnRevocationTools,
} from './clear-on-revocation.model';
import { clearTargets } from './clear-targets';
import { CONTRACT_TWO_BUILD } from './contract-two-build';

/**
 * Remove configured browser data for denied optional consent categories.
 * Waits for policy resolution, then clears once on attachment and whenever
 * a granted category becomes denied, and whenever an operation's gate in
 * `config.operations` closes. Draft edits do not trigger cleanup.
 * Browser storage failures are ignored so consent changes can still complete.
 *
 * @param tools - Consent evaluation and Inth's storage keys.
 * @returns A subscription handle. Disposing does not clear data.
 * @internal
 */
export const createClearOnRevocationWith = (
	options: ClearOnRevocationOptions,
	tools: ClearOnRevocationTools
): ClearOnRevocationHandle => {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return {
			dispose() {
				// No browser subscription was installed.
			},
		};
	}
	const { kernel, config, storageConfig } = options;
	const { gateState } = tools;
	const protectedKeys = new Set([
		...tools.ownedStorageKeys(),
		...tools.ownedStorageKeys(storageConfig),
	]);
	const protectedSessionKeys = new Set(tools.ownedSessionStorageKeys);
	const previous = new Map<OptionalConsentCategory, boolean>();
	const previousOperations = new Map<string, boolean>();
	const reconcile = (): void => {
		const snapshot = kernel.getSnapshot();
		// Provisional opt-in fallback or a pending userConsent Promise can deny
		// a valid choice while consent is still settling, and an age hold
		// closes every gate until the view for the new age arrives. Deletion
		// cannot be undone, so none counts as a revocation, nor moves what the
		// next snapshot is compared with.
		if (
			snapshot.policyPending ||
			snapshot.userConsentPending === true ||
			(CONTRACT_TWO_BUILD && snapshot.session?.held === true)
		) {
			return;
		}
		if (CONTRACT_TWO_BUILD) {
			for (const [key, targets] of Object.entries(config.operations ?? {})) {
				const open = snapshot.gates?.get(key)?.open === true;
				const wasOpen = previousOperations.get(key) === true;
				previousOperations.set(key, open);
				if (wasOpen && !open) {
					clearTargets(
						targets,
						protectedKeys,
						protectedSessionKeys,
						tools.cookieDomainsOf
					);
				}
			}
		}
		const { effectivePermissions } = gateState(snapshot);
		for (const category of tools.optionalConsentCategories) {
			const targets = config[category];
			if (!targets) {
				continue;
			}
			const granted = effectivePermissions[category] === true;
			const wasGranted = previous.get(category);
			previous.set(category, granted);
			if (!granted && wasGranted !== false) {
				clearTargets(
					targets,
					protectedKeys,
					protectedSessionKeys,
					tools.cookieDomainsOf
				);
			}
		}
	};
	const unsubscribe = kernel.subscribe(reconcile);
	reconcile();
	return { dispose: unsubscribe };
};
