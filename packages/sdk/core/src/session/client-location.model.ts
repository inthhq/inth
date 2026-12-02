/**
 * Minimal location and IAB policy helpers read by first-load React hooks.
 * Kept separate from `client-state.ts` so first-load hooks do not pull in
 * `resolveSessionOptOut`, vendor resolution, or manifest territory helpers.
 */

import type { LocationResponse } from '@inth/sdk-schema/types';

import type { ConsentSnapshot } from '../consent-kernel.model';

const locationByTerritory = new Map<string, Readonly<LocationResponse>>();

/**
 * Derive a `{ countryCode, regionCode }` location from a territory code (`'US-CA'`
 * → `{ countryCode: 'US', regionCode: 'CA' }`, `'DE'` → `{ countryCode: 'DE',
 * regionCode: null }`). Wildcard territories (`*`) fall back to `fallback`.
 * Cached per territory so selectors keep reference identity across updates.
 */
export const resolveSessionLocation = function resolveSessionLocation(
	territory: string | null | undefined,
	fallback: Readonly<LocationResponse> | null = null
): Readonly<LocationResponse> | null {
	if (!territory || territory.startsWith('*')) {
		return fallback;
	}
	let cached = locationByTerritory.get(territory);
	if (!cached) {
		const dash = territory.indexOf('-');
		cached =
			dash > 0
				? Object.freeze({
						countryCode: territory.slice(0, dash),
						regionCode: territory.slice(dash + 1) || null,
					})
				: Object.freeze({
						countryCode: territory,
						regionCode: null,
					});
		locationByTerritory.set(territory, cached);
	}
	return cached;
};

/**
 * Whether a snapshot or resolved policy carries the `iab-tcf` adapter.
 */
export const isSessionIABPolicy = function isSessionIABPolicy(
	source:
		| Pick<ConsentSnapshot, 'policy'>
		| { adapters?: readonly { kind: string }[] }
		| null
		| undefined
): boolean {
	if (!source) {
		return false;
	}
	const adapters =
		('adapters' in source && Array.isArray(source.adapters)
			? source.adapters
			: undefined) ??
		('policy' in source ? source.policy?.adapters : undefined);
	return (
		adapters?.some(
			(adapter: { kind: string }) => adapter.kind === 'iab-tcf'
		) === true
	);
};
