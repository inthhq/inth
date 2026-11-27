import type {
	ConsentSnapshot,
	OptOutResult,
	OptOutState,
	SaveUISource,
} from '@inth/sdk/engine';
import { getKernelSession } from '@inth/sdk/session';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { computed, inject } from 'vue';
import type { ComputedRef } from 'vue';

import { resolveSessionOptOut } from '../session-state.model';
import { useSessionSurface } from '../session-surface';
import {
	symbolKernel,
	symbolKernelContext,
	symbolSnapshot,
} from '../utils/consent-symbols.model';

export const useConsentKernel = function useConsentKernel() {
	const kernel = inject(symbolKernel);
	if (!kernel) {
		throw new Error('[inth] Kernel not found');
	}
	return kernel;
};

export const useConsentSnapshot = function useConsentSnapshot() {
	const snapshot = inject(symbolSnapshot);
	if (!snapshot) {
		throw new Error('[inth] Kernel snapshot not found');
	}
	return snapshot;
};

export const useConsentKernelContext = function useConsentKernelContext() {
	const context = inject(symbolKernelContext);
	if (!context) {
		throw new Error('[inth] Kernel context not found');
	}
	return context;
};

const useSnapshotField = <Key extends keyof ConsentSnapshot>(key: Key) => {
	const snapshot = useConsentSnapshot();
	return computed(() => snapshot.value[key]);
};

/**
 * Read the visitor's recorded choice from the policies session, or `null`
 * until the visitor acts (defaults and browser signals such as Global Privacy
 * Control leave this `null`).
 */
export const useExplicitChoice = () => useSnapshotField('explicitChoice');
/** Read the permissions currently available to consent gates. */
export const useEffectivePermissions = () =>
	useSnapshotField('effectivePermissions');
/** Read whether the policy currently requires choice, notice or no prompt. */
export const usePromptRequirement = () => useSnapshotField('promptRequirement');
/**
 * Read the stored notice dismissal record (`dismissedAt` and notice version
 * fingerprint), or `null` until the visitor dismisses a notice.
 */
export const useNoticeDismissal = () => useSnapshotField('noticeDismissal');
/** Read detected and active user-agent privacy signals. */
export const usePrivacySignals = () => useSnapshotField('privacySignals');
/** Read the resolved policies session policy, or `null` before init completes. */
export const usePolicy = () => useSnapshotField('policy');

/**
 * Read the merged opt-out display state and receipt derived from the live
 * policies session and current snapshot.
 */
export const useOptOutState =
	function useOptOutState(): ComputedRef<OptOutState> {
		const kernel = useConsentKernel();
		const snapshot = useConsentSnapshot();
		const surface = useSessionSurface();
		return computed(() => {
			// Touch surface so live session state transitions recompute.
			void surface.value;
			return resolveSessionOptOut(getKernelSession(kernel), snapshot.value);
		});
	};

/**
 * Whether a policy is resolved for this visitor.
 */
export const useHasConsentPolicy = () => {
	const snapshot = useConsentSnapshot();
	const surface = useSessionSurface();
	return computed(
		() =>
			snapshot.value.policy !== null ||
			(surface.value?.envelope ?? null) !== null
	);
};

/**
 * Whether the resolved policy owes any Inth consent UI (a banner, settings
 * controls, rights, or an IAB TCF surface). `false` while an external CMP
 * owns consent or before a policy arrives.
 */
export const useHasConsentUi = () => {
	const snapshot = useConsentSnapshot();
	const surface = useSessionSurface();
	return computed(() => {
		if (snapshot.value.externalPermissions !== undefined) {
			return false;
		}
		const current = surface.value;
		if (current) {
			if (
				current.banner !== null ||
				current.settings !== null ||
				current.rightEntries.length > 0
			) {
				return true;
			}
		}
		return (
			snapshot.value.policy?.adapters?.some((a) => a.kind === 'iab-tcf') ===
			true
		);
	});
};

/** Whether Inth or an external CMP offers a preferences control. */
export const useHasConsentPreferences = () => {
	const snapshot = useConsentSnapshot();
	const surface = useSessionSurface();
	return computed(
		() =>
			snapshot.value.externalPermissions !== undefined ||
			Boolean(surface.value?.settings) ||
			(surface.value?.rightEntries.length ?? 0) > 0 ||
			snapshot.value.policy?.adapters?.some((a) => a.kind === 'iab-tcf') ===
				true
	);
};

/** Read the reasons that currently restrict permissions. */
export const useConsentRestrictions = () => useSnapshotField('restrictions');

/** Acknowledge the current first-layer notice through the policies session. */
export const useDismissNotice = () => useConsentKernel().commands.dismissNotice;

/**
 * Exercise available opt-out rights through the policies session, falling
 * back to opening the preference dialog under policies that do not offer an
 * opt-out right (or when an external CMP owns consent).
 */
export const useOptOut = function useOptOut(): (context?: {
	uiSource?: SaveUISource;
}) => Promise<OptOutResult> {
	const kernel = useConsentKernel();
	return (context) => {
		const snap = kernel.getSnapshot();
		const state = resolveSessionOptOut(getKernelSession(kernel), snap);
		if (!state.available || snap.externalPermissions !== undefined) {
			showConsentSurface(kernel, 'dialog');
			return Promise.resolve({ ok: false, reason: 'not-available' });
		}
		return kernel.commands.optOut(context);
	};
};
