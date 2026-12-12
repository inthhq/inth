/**
 * Solid bindings for the DevTools launcher slot in `@inth/sdk/ui`, which
 * lets a mounted DevTools hand its launcher to the consent trigger.
 *
 * @internal
 * @packageDocumentation
 */
import {
	claimDevToolsLauncher,
	getDevToolsLauncherSnapshot,
	subscribeDevToolsLauncher,
} from '@inth/sdk/ui/utils/devtools-launcher';
import type {
	DevToolsLauncherSnapshot,
	DevToolsLauncherTarget,
} from '@inth/sdk/ui/utils/devtools-launcher';
import { createMemo, onSettled } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useKernel } from './context';
import { fromStore } from './utils/accessors';

// The publishing side: DevTools offers its launcher through the same slot
// module the trigger claims it from.
export { attachDevToolsLauncher } from '@inth/sdk/ui/utils/devtools-launcher';

const useLauncherSnapshot =
	function useLauncherSnapshot(): Accessor<DevToolsLauncherSnapshot> {
		const kernel = useKernel();
		return fromStore(
			(listener) => subscribeDevToolsLauncher(kernel, listener),
			() => getDevToolsLauncherSnapshot(kernel)
		);
	};

/**
 * Whether DevTools is mounted for the nearest provider and can hand its
 * launcher to a trigger.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useDevToolsLauncherAvailable =
	function useDevToolsLauncherAvailable(): Accessor<boolean> {
		const snapshot = useLauncherSnapshot();
		return createMemo(() => snapshot().instance !== null);
	};

/** The DevTools launcher as one trigger sees it. */
export interface DevToolsLauncherControls {
	/** The DevTools instance while this trigger owns the launcher. */
	instance: Accessor<DevToolsLauncherTarget | null>;
	/** Whether the DevTools panel is open. */
	isOpen: Accessor<boolean>;
}

/**
 * Claims the DevTools launcher for the calling trigger once it has
 * mounted. One trigger owns the launcher at a time; `instance` stays
 * `null` for the others. Disposing the caller releases the claim, and the
 * last release brings the floating launcher back.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useDevToolsLauncher =
	function useDevToolsLauncher(): DevToolsLauncherControls {
		const kernel = useKernel();
		const claim = Symbol('inth:devtools-launcher-claim');
		const snapshot = useLauncherSnapshot();
		onSettled(() => claimDevToolsLauncher(kernel, claim));
		return {
			instance: createMemo(() =>
				snapshot().owner === claim ? snapshot().instance : null
			),
			isOpen: createMemo(() => snapshot().isOpen),
		};
	};
