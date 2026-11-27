import type { ConsentKernel, ConsentState } from '@inth/sdk/engine';

const OPTIONAL_PURPOSES: readonly (keyof ConsentState)[] = [
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

/**
 * Categories DevTools shows: `necessary`, then the purposes present in the
 * resolved policies session narrowed to the configured categories when any
 * are configured.
 */
export const readDisplayedCategories = (
	kernel: ConsentKernel,
	configured: readonly (keyof ConsentState)[] | undefined
): (keyof ConsentState)[] => {
	const snapshot = kernel.getSnapshot();
	const optionalSet = new Set<string>(OPTIONAL_PURPOSES);
	const policyPurposes = new Set<keyof ConsentState>();
	for (const op of snapshot.policy?.operations ?? []) {
		for (const purpose of op.purposes) {
			if (optionalSet.has(purpose)) {
				policyPurposes.add(purpose as keyof ConsentState);
			}
		}
	}
	const available =
		policyPurposes.size > 0
			? OPTIONAL_PURPOSES.filter((name) => policyPurposes.has(name))
			: OPTIONAL_PURPOSES;
	return [
		'necessary',
		...available.filter(
			(name) => !configured?.length || configured.includes(name)
		),
	];
};
