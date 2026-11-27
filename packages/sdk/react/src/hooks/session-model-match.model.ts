import type { ConsentSnapshot, KernelModel } from '@inth/sdk/engine';

import type { SessionSource } from '~/context/session-surface-context';

/**
 * Normalize a React `uiSource` prop or tracking context value to the session
 * act's wire source (`'banner' | 'dialog' | 'widget' | 'custom-ui'`).
 */
export const toSessionSource = function toSessionSource(
	uiSource: string | undefined,
	fallback: SessionSource
): SessionSource {
	if (
		uiSource === 'banner' ||
		uiSource === 'dialog' ||
		uiSource === 'widget' ||
		uiSource === 'custom-ui'
	) {
		return uiSource;
	}
	return uiSource ? 'custom-ui' : fallback;
};

const policyRequirements = (
	snapshot: ConsentSnapshot
): { hasOptIn: boolean; hasOptOut: boolean } | null => {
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
				constraint.requirement === 'objectable'
		) || snapshot.firstLayer === 'choice';
	return { hasOptIn, hasOptOut };
};

/**
 * Whether a policies session snapshot matches a surface's `models` filter
 * (for example `['opt-in', 'opt-out']` or `['iab']`).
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
	const reqs = policyRequirements(snapshot);
	if (!reqs) {
		return (
			models.includes('opt-in') ||
			models.includes('opt-out') ||
			models.includes('policy-packs')
		);
	}
	if (reqs.hasOptOut && models.includes('opt-out')) {
		return true;
	}
	if (reqs.hasOptIn && models.includes('opt-in')) {
		return true;
	}
	return !reqs.hasOptOut && !reqs.hasOptIn && models.includes('none');
};
