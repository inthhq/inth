/**
 * Core consent selector and action hooks kept separate from IAB/location/policy
 * hooks so client SPAs that only read consent state or save choices do not pull
 * unrelated hooks into their first-load chunk.
 *
 * @packageDocumentation
 */

import type {
	AllConsentNames,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	KernelActiveUI,
} from '@inth/sdk/engine';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { useCallback, useSyncExternalStore } from 'react';

import { useKernel } from '../use-kernel';
import { useKernelSelector } from '../use-kernel-selector';
import { useServerSnapshot } from '../use-server-snapshot';

/**
 * Full snapshot accessor. Escape hatch for consumers that genuinely need
 * multiple slices. Prefer narrow hooks for re-render isolation.
 */
export const useSnapshot = function useSnapshot(): ConsentSnapshot {
	const kernel = useKernel();
	const serverSnapshot = useServerSnapshot(kernel);
	return useSyncExternalStore(
		(listener) => kernel.subscribe(listener),
		() => kernel.getSnapshot(),
		serverSnapshot as () => ConsentSnapshot
	);
};

/**
 * Effective permission for one category/purpose from the session's gates.
 * Re-renders only when that permission changes.
 */
export const useConsent = function useConsent(
	category: AllConsentNames
): boolean {
	return useKernelSelector((snap) => snap.effectivePermissions[category]);
};

/**
 * Effective permissions for all categories/purposes from the session's gates.
 * Use `useExplicitChoice` for recorded choices. Re-renders when permissions
 * change.
 */
export const useConsents = function useConsents(): Readonly<ConsentState> {
	return useKernelSelector((snap) => snap.effectivePermissions);
};

/** Which UI surface to render (`'none'` / `'banner'` / `'dialog'`). */
export const useActiveUI = function useActiveUI(): KernelActiveUI {
	return useKernelSelector((snap) => snap.activeUI);
};

/**
 * Sync mutation: set the active UI surface (banner/dialog/none).
 */
export const useSetActiveUI = function useSetActiveUI(): (
	ui: KernelActiveUI
) => void {
	const kernel = useKernel();
	return useCallback(
		(ui: KernelActiveUI) => showConsentSurface(kernel, ui),
		[kernel]
	);
};

/**
 * Async command: persist current or given consents through the policies session.
 */
export const useSaveConsents =
	function useSaveConsents(): ConsentKernel['commands']['save'] {
		const kernel = useKernel();
		return kernel.commands.save;
	};

/**
 * Subscribe to consent changes. The callback receives the effective permissions
 * whenever gates change.
 */
export const useSubscribeToConsentChanges =
	function useSubscribeToConsentChanges(): (
		listener: (state: ConsentState) => void
	) => () => void {
		const kernel = useKernel();
		return useCallback(
			(listener: (state: ConsentState) => void) =>
				kernel.events.on('permissions:changed', ({ snapshot }) =>
					listener(snapshot.effectivePermissions)
				),
			[kernel]
		);
	};

/**
 * The visitor's recorded choice from the policies session, or `null` until
 * the visitor acts (defaults and browser signals such as Global Privacy
 * Control leave this `null`).
 */
export const useExplicitChoice =
	function useExplicitChoice(): ConsentSnapshot['explicitChoice'] {
		return useKernelSelector((snapshot) => snapshot.explicitChoice);
	};

/** Read effectivePermissions from the session kernel. */
export const useEffectivePermissions =
	function useEffectivePermissions(): ConsentSnapshot['effectivePermissions'] {
		return useKernelSelector((snapshot) => snapshot.effectivePermissions);
	};
