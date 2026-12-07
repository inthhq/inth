import { IABUnavailableError } from '@inth/sdk/engine';
import { useContext } from 'react';

import { IABContext } from '~/context/iab-context';
import { useKernelSelector } from '~/use-kernel-selector';

/**
 * Marks that `@inth/react/iab` has loaded. A registry symbol, so a copy of
 * this module in another chunk reads the same mark.
 */
const IAB_PROVIDER_LOADED = Symbol.for('inth.react.iab-provider');

/**
 * Callbacks waiting for `IABProvider` to load (`whenIABProviderLoads` in
 * `../deferred/boot`), under a registry symbol for the same reason.
 */
const IAB_PROVIDER_WAITERS = Symbol.for('inth.react.iab-provider-waiters');

/**
 * Record that `IABProvider` is part of the app, and run what waited for
 * it. `@inth/react/iab` calls this when it loads.
 *
 * @internal
 */
export const markIABProviderLoaded = function markIABProviderLoaded(): void {
	const host = globalThis as Record<symbol, unknown>;
	host[IAB_PROVIDER_LOADED] = true;
	const waiters = host[IAB_PROVIDER_WAITERS] as (() => void)[] | undefined;
	Reflect.deleteProperty(host, IAB_PROVIDER_WAITERS);
	for (const waiter of waiters ?? []) {
		waiter();
	}
};

/**
 * The error the standard surfaces throw for an IAB policy without
 * `<IABProvider>`.
 * @internal
 */
export const missingIABProviderError =
	function missingIABProviderError(): IABUnavailableError {
		return new IABUnavailableError(
			'no <IABProvider> is mounted',
			"Wrap your IAB consent UI in <IABProvider> from '@inth/react/iab'"
		);
	};

/**
 * Throw while rendering when the visitor's resolved policy uses the `iab-tcf`
 * adapter and the app has neither `<IABProvider>` nor `@inth/react/iab`.
 *
 * @throws {IABUnavailableError} When the policy needs IAB and no IAB provider is present.
 * @public
 */
export const useIABPolicyGuard = function useIABPolicyGuard(): void {
	const iab = useContext(IABContext);
	const needsIAB = useKernelSelector(
		(snap) =>
			snap.externalPermissions === undefined &&
			snap.policy?.adapters?.some((adapter) => adapter.kind === 'iab-tcf') ===
				true
	);
	if (
		needsIAB &&
		iab === null &&
		(globalThis as Record<symbol, unknown>)[IAB_PROVIDER_LOADED] !== true
	) {
		throw missingIABProviderError();
	}
};
