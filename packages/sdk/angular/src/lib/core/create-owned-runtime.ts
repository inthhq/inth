/**
 * Session-only consent runtimes for `@inth/angular`.
 *
 * Built directly on `createSessionRuntimeWith` from `@inth/sdk/runtime/session`
 * with zero contract-1 kernel or persistence writer code.
 *
 * @packageDocumentation
 */

import type { AllConsentNames, ConsentKernel } from '@inth/sdk/engine';
import { createIframeBlocker } from '@inth/sdk/modules/iframe-blocker';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
} from '@inth/sdk/runtime';
import {
	mountRuntimeIAB,
	onDemandRuntimeModules,
} from '@inth/sdk/runtime/on-demand';
import { watchRevocationReload } from '@inth/sdk/runtime/provider';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';

import { runtimeOptionsFor } from './inth-options';
import type { InthOptions, InthResolvedOptions } from './inth-options';
import { assertRemovedOptionsAbsent } from './session-contract';

const SESSION_MODULES: SessionRuntimeModules = {
	...onDemandRuntimeModules,
	createIframeBlocker,
	createWindowDebug,
	mountIAB: mountRuntimeIAB,
	watchRevocationReload,
};

/** Provider-managed session runtime with live `update()` and `enabled` toggle. @internal */
export interface OwnedSessionRuntime extends ConsentRuntime {
	readonly enabled: boolean;
	setEnabled: (enabled: boolean) => void;
	update: (next: InthResolvedOptions) => Promise<void>;
}

const overridesKey = (overrides: ConsentRuntimeOptions['overrides']): string =>
	JSON.stringify(Object.entries(overrides ?? {}).sort());

const userKey = (user: ConsentRuntimeOptions['user']): string => {
	if (!user) {
		return '';
	}
	const externalId = 'externalId' in user ? user.externalId : user.id;
	const identityToken =
		'identityToken' in user ? (user.identityToken ?? '') : '';
	const identityProvider = user.identityProvider ?? '';
	return `${externalId}|${identityToken}|${identityProvider}`;
};

type Callbacks = NonNullable<ConsentRuntimeOptions['callbacks']>;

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
	initial: InthResolvedOptions
): OwnedSessionRuntime {
	assertRemovedOptionsAbsent(initial);
	let current: InthResolvedOptions = initial;
	let enabled = initial.enabled !== false;
	let started = false;
	let disposed = false;

	const callbacks = new Proxy({} as Callbacks, {
		get: (_target, key) => current.callbacks?.[key as keyof Callbacks],
	});

	const build = (on: boolean): ConsentRuntime =>
		createSessionRuntimeWith(
			{
				...runtimeOptionsFor({ ...current, enabled: on }),
				callbacks,
				enabled: on,
			},
			SESSION_MODULES
		);

	const main = build(true);
	let permissive: ConsentRuntime | null = enabled ? null : build(false);
	const active = (): ConsentRuntime => permissive ?? main;

	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};
	const unsubscribeMain = main.subscribe(notify);

	const setEnabled = (next: boolean): void => {
		if (disposed || next === enabled) {
			return;
		}
		enabled = next;
		if (next) {
			permissive?.dispose();
			permissive = null;
			if (started) {
				main.start();
			}
		} else {
			main.kernel.set.activeUI('none');
			permissive = build(false);
			if (started) {
				permissive.start();
			}
		}
		notify();
	};

	const setConsentCategories = (
		categories: AllConsentNames[] | undefined
	): void => {
		main.setConsentCategories(categories);
		permissive?.setConsentCategories(categories);
	};

	return {
		clearRecords() {
			main.clearRecords();
		},
		get consentCategories() {
			return active().consentCategories;
		},
		dispose() {
			if (disposed) {
				return;
			}
			disposed = true;
			started = false;
			unsubscribeMain();
			permissive?.dispose();
			permissive = null;
			main.dispose();
			listeners.clear();
		},
		get enabled() {
			return enabled;
		},
		get experiment() {
			return main.experiment;
		},
		get iab() {
			return enabled ? main.iab : null;
		},
		async identify(user) {
			await main.identify(user);
		},
		get kernel(): ConsentKernel {
			return active().kernel;
		},
		processIframes() {
			active().processIframes();
		},
		reconcileStorage() {
			return main.reconcileStorage();
		},
		async reinit() {
			if (enabled) {
				await main.reinit();
			}
		},
		get scripts() {
			return current.scripts ?? [];
		},
		setConsentCategories,
		setEnabled,
		setLanguage(code) {
			if (enabled) {
				main.setLanguage(code);
				return;
			}
			main.kernel.set.language(code);
			active().kernel.set.language(code);
		},
		setOverrides(overrides) {
			main.setOverrides(overrides);
		},
		start() {
			if (started || disposed || typeof document === 'undefined') {
				return;
			}
			started = true;
			active().start();
		},
		get started() {
			return started;
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		syncUserConsent() {
			main.syncUserConsent(undefined);
		},
		async update(next) {
			if (disposed) {
				return;
			}
			assertRemovedOptionsAbsent(next);
			const previous = current;
			current = next;
			if (overridesKey(next.overrides) !== overridesKey(previous.overrides)) {
				main.setOverrides(next.overrides ?? {});
				if (started && enabled) {
					await main.reinit();
				}
			}
			if (userKey(next.user) !== userKey(previous.user)) {
				await main.identify(next.user);
			}
			setEnabled(next.enabled !== false);
			if (
				JSON.stringify(next.consentCategories) !==
				JSON.stringify(previous.consentCategories)
			) {
				setConsentCategories(next.consentCategories);
			}
		},
	};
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
