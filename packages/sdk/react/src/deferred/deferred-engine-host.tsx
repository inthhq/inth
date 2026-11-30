'use client';

/**
 * The engine side of a deferred root, loaded on demand: the real
 * `InthProvider`, which builds and starts the policies session runtime,
 * and a publisher that hands its kernel to the root's stand-in.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import type { ReactNode } from 'react';
import { useContext, useEffect, useMemo } from 'react';

import {
	KernelContext,
	ProviderServicesContext,
	StreamedPrefetchContext,
} from '../context';
import { useSessionSurface } from '../context/session-surface-context';
import { useTheme } from '../hooks/use-theme';
import { InthProvider } from '../provider';
import type {
	InthProviderOptions,
	OwnedRuntimeProviderProps,
} from '../provider';
import type { DeferredEngine } from './create-deferred-kernel';
import type { DeferredCommitted } from './deferred-committed.model';
import { loadDeferredScriptLoader } from './deferred-registry.model';
import type { DeferredModules } from './deferred-registry.model';
import { DeferredSessionContext } from './deferred-session-context';

const modules: DeferredModules = {
	loadScriptLoader: loadDeferredScriptLoader,
};

type Permissions = DeferredCommitted['permissions'];

const samePermissions = (left: Permissions, right: Permissions): boolean =>
	Object.keys({ ...left, ...right }).every(
		(category) =>
			left[category as keyof Permissions] ===
			right[category as keyof Permissions]
	);

type CommittedParts = Pick<InthProviderOptions, 'callbacks' | 'scripts'>;

const committedOptions = function committedOptions(
	options: CommittedParts,
	committed: DeferredCommitted
): CommittedParts {
	const { callbacks } = options;
	const onPermissionsChanged = callbacks?.onPermissionsChanged;
	let heard = committed.permissions;
	return {
		callbacks: onPermissionsChanged
			? {
					...callbacks,
					onPermissionsChanged: (event) => {
						const next = event.snapshot.effectivePermissions;
						if (samePermissions(next, heard)) {
							return;
						}
						const previous = heard;
						heard = next;
						onPermissionsChanged({ ...event, previous });
					},
				}
			: callbacks,
		scripts: committed.ownsScripts ? undefined : options.scripts,
	};
};

/** Attach anyway when the policy is still pending after this long. */
const PENDING_ATTACH_MS = 5000;

const Publisher = ({
	attach,
	committed,
}: {
	attach: (engine: DeferredEngine) => void;
	committed?: DeferredCommitted;
}): null => {
	const kernel = useContext(KernelContext);
	const services = useContext(ProviderServicesContext);
	const streamed = useContext(StreamedPrefetchContext);
	const deferredSession = useContext(DeferredSessionContext);
	const surface = useSessionSurface();
	const { theme: resolvedTheme } = useTheme();
	const setSurface = deferredSession?.setSurface;
	useEffect(() => {
		setSurface?.(surface, resolvedTheme);
	}, [resolvedTheme, setSurface, surface]);
	useEffect(() => {
		if (!(kernel && services)) {
			return;
		}
		const publish = () => attach({ kernel, modules, services, streamed });
		if (committed) {
			(kernel as { replaySaves?: () => void }).replaySaves?.();
		}
		const currentSnapshot = kernel.getSnapshot();
		if (!currentSnapshot.policyPending) {
			publish();
			return;
		}
		const wait = {
			done: false,
			off: (): void => undefined,
			timer: undefined as ReturnType<typeof setTimeout> | undefined,
		};
		const stop = () => {
			wait.done = true;
			wait.off();
			clearTimeout(wait.timer);
		};
		const finish = () => {
			if (!wait.done) {
				stop();
				publish();
			}
		};
		wait.off = kernel.subscribe((snapshot: ConsentSnapshot) => {
			if (!snapshot.policyPending) {
				finish();
			}
		});
		wait.timer = setTimeout(finish, PENDING_ATTACH_MS);
		return stop;
	}, [attach, committed, kernel, services, streamed]);
	return null;
};

/** @internal */
export interface DeferredEngineHostProps {
	options: InthProviderOptions;
	attach: (engine: DeferredEngine) => void;
	committed?: DeferredCommitted;
	children?: ReactNode;
}

/**
 * Builds the policies session runtime for a deferred root and attaches its kernel.
 *
 * @internal
 */
export const DeferredEngineHost = ({
	attach,
	children,
	committed,
	options,
}: DeferredEngineHostProps) => {
	const { callbacks, scripts } = options;
	const parts = useMemo(
		() =>
			committed
				? committedOptions({ callbacks, scripts }, committed)
				: undefined,
		[callbacks, committed, scripts]
	);
	const effective = parts ? { ...options, ...parts } : options;
	return (
		<InthProvider options={effective as OwnedRuntimeProviderProps['options']}>
			<Publisher
				attach={attach}
				committed={committed}
			/>
			{children}
		</InthProvider>
	);
};
