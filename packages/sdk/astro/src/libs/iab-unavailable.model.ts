/**
 * The error an Astro site throws for an IAB TCF policy without `iab`
 * configured.
 *
 * IAB is opt-in. When a visitor's resolved policy carries the `iab-tcf`
 * adapter, only a CMP can show the IAB banner, and the site mounts one only
 * when the integration sets `iab`. The server render throws this, and so does
 * the browser when it resolves the policy itself.
 *
 * @internal
 */
import { IABUnavailableError } from '@inth/sdk/engine';
import type { ConsentSnapshot } from '@inth/sdk/engine';
import { isIABConfigured } from '@inth/sdk/runtime';

import type { InthAstroOptions } from '../inth-options.model';

/** Whether a snapshot or resolved policy carries the `iab-tcf` adapter. */
export const isIabPolicy = function isIabPolicy(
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
		'policy' in source
			? source.policy?.adapters
			: (source as { adapters?: readonly { kind: string }[] }).adapters;
	return (
		adapters?.some(
			(adapter: { kind: string }) => adapter.kind === 'iab-tcf'
		) === true
	);
};

/**
 * Whether the site cannot answer for a resolved IAB policy.
 *
 * @param source - A snapshot, resolved policy, or boolean indicating `iab-tcf`.
 * @param iab - The site's `iab` option.
 */
export const isIABUnavailable = function isIABUnavailable(
	source:
		| boolean
		| Pick<ConsentSnapshot, 'policy'>
		| { adapters?: readonly { kind: string }[] }
		| null
		| undefined,
	iab: InthAstroOptions['iab']
): boolean {
	const needsIab = typeof source === 'boolean' ? source : isIabPolicy(source);
	return !isIABConfigured(iab) && needsIab;
};

/**
 * Throw when the site cannot answer for a resolved IAB policy.
 *
 * @param source - A snapshot, resolved policy, or boolean indicating `iab-tcf`.
 * @param iab - The site's `iab` option.
 * @throws {IABUnavailableError} When {@link isIABUnavailable} holds.
 */
export const assertIABAvailable = function assertIABAvailable(
	source:
		| boolean
		| Pick<ConsentSnapshot, 'policy'>
		| { adapters?: readonly { kind: string }[] }
		| null
		| undefined,
	iab: InthAstroOptions['iab']
): void {
	if (isIABUnavailable(source, iab)) {
		throw new IABUnavailableError(
			'`iab` is not set',
			'Set `iab` in the inth() integration options in astro.config'
		);
	}
};
