import { policyDefault } from '@inth/sdk-core';
import type { ConsentSnapshot, ConsentState } from '@inth/sdk-core';

/** Read a displayed selection without copying masked effective permissions. */
export const readSelection = (
	snapshot: ConsentSnapshot,
	draft: Partial<ConsentState>,
	category: keyof ConsentState,
	defaults?: Partial<ConsentState>
): boolean => {
	if (category === 'necessary') {
		return true;
	}
	if (snapshot.contract === 2) {
		return draft[category] ?? snapshot.effectivePermissions[category];
	}
	return (
		draft[category] ??
		snapshot.explicitChoice?.categories[category]?.value ??
		defaults?.[category] ??
		policyDefault(snapshot.policyRule, category)
	);
};

/** Stable fingerprint identifying the active policy across both session and legacy snapshots. */
export const policyFingerprintOf = (snapshot: ConsentSnapshot): string | null =>
	snapshot.contract === 2
		? (snapshot.session?.policy ?? null)
		: snapshot.evaluationPolicy.choice.fingerprint;
