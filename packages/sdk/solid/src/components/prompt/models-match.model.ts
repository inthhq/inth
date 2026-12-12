import type { ConsentSnapshot, KernelModel } from '@inth/sdk/engine';

/** The models the stock banner answers when its `models` prop is not set. */
export const DEFAULT_BANNER_MODELS: readonly string[] = ['opt-in', 'opt-out'];

const policyRequirements = function policyRequirements(
	snapshot: ConsentSnapshot
): { hasOptIn: boolean; hasOptOut: boolean } | null {
	const policy = snapshot.policy as
		| {
				constraints?: readonly { requirement?: string }[];
				rights?: readonly unknown[];
		  }
		| null
		| undefined;
	if (!policy) {
		return null;
	}
	const constraints = policy.constraints ?? [];
	const hasOptOut =
		(policy.rights?.length ?? 0) > 0 ||
		constraints.some(
			(constraint) =>
				constraint.requirement === 'opt-out' ||
				constraint.requirement === 'notice'
		) ||
		snapshot.firstLayer === 'notice';
	const hasOptIn =
		constraints.some(
			(constraint) =>
				constraint.requirement === 'consent' ||
				constraint.requirement === 'can-object'
		) || snapshot.firstLayer === 'choice';
	return { hasOptIn, hasOptOut };
};

/**
 * Whether a policies session snapshot matches a surface's `models` filter
 * (for example `['opt-in', 'opt-out']` or `['iab']`). The same rule as
 * `matchesSessionModels` in `@inth/react`.
 *
 * @param models - The surface's `models`; `undefined` matches every model.
 * @param snapshot - The kernel snapshot.
 * @param model - The active model, from `useModel`.
 */
export const matchesSessionModels = function matchesSessionModels(
	models: readonly string[] | undefined,
	snapshot: ConsentSnapshot,
	model: KernelModel | null
): boolean {
	if (!models || model === null || models.includes(model)) {
		return true;
	}
	if (model === 'iab') {
		return false;
	}
	const requirements = policyRequirements(snapshot);
	if (!requirements) {
		return (
			models.includes('opt-in') ||
			models.includes('opt-out') ||
			models.includes('policies')
		);
	}
	if (requirements.hasOptOut && models.includes('opt-out')) {
		return true;
	}
	if (requirements.hasOptIn && models.includes('opt-in')) {
		return true;
	}
	return (
		!requirements.hasOptOut && !requirements.hasOptIn && models.includes('none')
	);
};
