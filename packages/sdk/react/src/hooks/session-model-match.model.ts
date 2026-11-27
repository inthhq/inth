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

/**
 * Whether a policies session snapshot matches a surface's `models` filter
 * (for example `['opt-in', 'opt-out']` or `['iab']`).
 */
export const matchesSessionModels = function matchesSessionModels(
	models: readonly string[] | undefined,
	snapshot: ConsentSnapshot,
	model: KernelModel | null
): boolean {
	if (!models) {
		return true;
	}
	if (model === null) {
		return true;
	}
	if (models.includes(model)) {
		return true;
	}
	if (model === 'iab') {
		return false;
	}
	const { policy } = snapshot;
	if (!policy) {
		return (
			models.includes('opt-in') ||
			models.includes('opt-out') ||
			models.includes('policy-packs')
		);
	}
	const hasOptOut =
		(policy.rights?.length ?? 0) > 0 ||
		(policy.constraints ?? []).some(
			(constraint) =>
				constraint.requirement === 'opt-out' ||
				constraint.requirement === 'notice'
		) ||
		snapshot.firstLayer === 'notice';
	const hasOptIn =
		(policy.constraints ?? []).some(
			(constraint) =>
				constraint.requirement === 'consent' ||
				constraint.requirement === 'objectable'
		) || snapshot.firstLayer === 'choice';
	if (hasOptOut && models.includes('opt-out')) {
		return true;
	}
	if (hasOptIn && models.includes('opt-in')) {
		return true;
	}
	if (!hasOptOut && !hasOptIn && models.includes('none')) {
		return true;
	}
	return false;
};
