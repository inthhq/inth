/**
 * Session-only consent runtimes for `@inth/angular`.
 *
 * Built directly on `createSessionRuntimeWith` and `createOwnedSessionRuntime`.
 *
 * @packageDocumentation
 */

import { createIframeBlocker } from '@inth/sdk/modules/iframe-blocker';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	mountRuntimeIAB,
	onDemandRuntimeModules,
} from '@inth/sdk/runtime/on-demand';
import { watchRevocationReload } from '@inth/sdk/runtime/provider';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';
import {
	acceptedSessionExperiment,
	createOwnedSessionRuntime,
} from '@inth/sdk/session';
import type { OwnedSessionRuntime as BaseOwnedSessionRuntime } from '@inth/sdk/session';

import { runtimeOptionsFor } from './inth-options';
import type { InthOptions, InthResolvedOptions } from './inth-options';
import { assertRemovedOptionsAbsent } from './session-contract';
import type { ServerHandoff } from './session-first-paint';

const SESSION_MODULES: SessionRuntimeModules = {
	...onDemandRuntimeModules,
	createIframeBlocker,
	createWindowDebug,
	mountIAB: mountRuntimeIAB,
	watchRevocationReload,
};

/** Provider-managed session runtime with live `update()` and `enabled` toggle. @internal */
export type OwnedSessionRuntime = BaseOwnedSessionRuntime<InthResolvedOptions>;

/**
 * Creates the session runtime `provideInth()` owns.
 *
 * Construction is SSR-safe: it touches no storage and no DOM. Supports
 * live option updates (`enabled`, `overrides`, `consentCategories`, `user`,
 * `callbacks`) without recreating the underlying session runtime.
 *
 * @internal
 */
export const createOwnedRuntime = function createOwnedRuntime(
	initial: InthResolvedOptions,
	handoff?: ServerHandoff
): OwnedSessionRuntime {
	// A definition the session refuses would throw while the app boots.
	const experiment = acceptedSessionExperiment(
		initial.experiment,
		'@inth/angular'
	);
	return createOwnedSessionRuntime(initial, {
		buildRuntime: (on, callbacks, current) =>
			createSessionRuntimeWith(
				{
					...runtimeOptionsFor({ ...current, enabled: on }, handoff),
					callbacks,
					enabled: on,
					experiment,
				},
				SESSION_MODULES
			),
		hideIABWhenDisabled: true,
		pkg: '@inth/angular',
	});
};

/**
 * Create a standalone policies session runtime, for sharing one consent
 * runtime across multiple Angular applications on the same page.
 *
 * Construction is SSR-safe. Call `runtime.start()` in the browser and
 * `runtime.dispose()` on teardown.
 */
export const createConsentRuntime = function createConsentRuntime(
	options: InthOptions
): ConsentRuntime {
	assertRemovedOptionsAbsent(options);
	return createSessionRuntimeWith(runtimeOptionsFor(options), SESSION_MODULES);
};
