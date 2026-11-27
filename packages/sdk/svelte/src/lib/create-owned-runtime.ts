/**
 * The policies session runtime a Svelte provider creates for itself.
 *
 * Built directly on `createSessionRuntimeWith` from `@inth/sdk/runtime/session`,
 * so it never pulls in the contract-1 kernel, page-side rule evaluator, v1
 * transports, or contract-1 persistence writer.
 *
 * Adds reactive `update()` and the `enabled` toggle (swapping to a permissive
 * session runtime while `enabled` is `false`, keeping the visitor's session
 * intact when re-enabled).
 *
 * @packageDocumentation
 * @internal
 */

import { watchRevocationReload } from '@inth/sdk/engine';
import type { AllConsentNames, KernelUser } from '@inth/sdk/engine';
import { createIframeBlocker } from '@inth/sdk/modules/iframe-blocker';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import type {
	ConsentProviderRuntime,
	ConsentRuntime,
	ConsentRuntimeOptions,
	ConsentRuntimeUpdate,
} from '@inth/sdk/runtime';
import {
	mountRuntimeIAB,
	onDemandRuntimeModules,
} from '@inth/sdk/runtime/on-demand';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';

import type { SerializedFirstPaint } from './first-paint.model';
import type { ConsentManagerOptions } from './manager-options.model';
import {
	assertRemovedOptionsAbsent,
	resolveSessionMode,
} from './selected-mode';
import type { ResolveSessionModeInput } from './selected-mode';
import { firstPaintWordingTranslations } from './session-opt-out.model';

const SESSION_MODULES: SessionRuntimeModules = {
	...onDemandRuntimeModules,
	createIframeBlocker,
	createWindowDebug,
	mountIAB: mountRuntimeIAB,
	watchRevocationReload,
};

/** Options accepted by {@link createOwnedRuntime}. @internal */
export type OwnedRuntimeOptions = Omit<
	ConsentRuntimeOptions,
	'firstPaint' | 'mode' | 'prefetch' | 'userConsent'
> &
	ResolveSessionModeInput & {
		/** The server-resolved first paint; its compact payload seeds the kernel. */
		firstPaint?: SerializedFirstPaint;
	};

const overridesKey = (overrides: ConsentRuntimeUpdate['overrides']): string =>
	JSON.stringify(Object.entries(overrides ?? {}).sort());

const normalizeUser = (
	user: ConsentRuntimeOptions['user']
): KernelUser | undefined => {
	if (!user) {
		return undefined;
	}
	if ('externalId' in user) {
		return user;
	}
	return {
		externalId: user.id,
		identityProvider: user.identityProvider,
	};
};

/**
 * Creates a configure-once policies session runtime for apps using
 * `createConsentRuntime()` from `@inth/svelte`.
 */
export const createSessionConsentRuntime = function createSessionConsentRuntime(
	options: Omit<ConsentManagerOptions, 'firstPaint'> &
		Partial<Pick<ConsentRuntimeOptions, 'createIAB' | 'loadGPP' | 'pkg'>>
): ConsentRuntime {
	const resolved = resolveSessionMode(options);
	const runtimeOptions: ConsentRuntimeOptions = {
		...(options as unknown as ConsentRuntimeOptions),
		contract: resolved.contract,
		mode: undefined,
		pkg: options.pkg ?? '@inth/svelte',
		projectUrl: resolved.projectUrl,
	};
	return createSessionRuntimeWith(runtimeOptions, SESSION_MODULES);
};

/**
 * Creates the policies session provider runtime that `<InthProvider>` owns.
 *
 * @internal
 */
export const createOwnedRuntime = function createOwnedRuntime(
	options: OwnedRuntimeOptions
): ConsentProviderRuntime {
	const pkg = options.pkg ?? '@inth/svelte';
	const resolved = resolveSessionMode({ ...options, pkg });

	let current: OwnedRuntimeOptions = options;
	let enabled = options.enabled ?? true;
	let started = false;
	let disposed = false;

	const callbacks = new Proxy(
		{} as NonNullable<ConsentRuntimeOptions['callbacks']>,
		{
			get: (_target, name) =>
				current.callbacks?.[
					name as keyof NonNullable<ConsentRuntimeOptions['callbacks']>
				],
		}
	);

	const initialTranslations = firstPaintWordingTranslations(
		(options as { firstPaint?: { init?: { wording?: Parameters<typeof firstPaintWordingTranslations>[0] } } })
			.firstPaint?.init?.wording
	);
	const buildRuntime = (isEnabled: boolean): ConsentRuntime =>
		createSessionRuntimeWith(
			{
				...(options as unknown as ConsentRuntimeOptions),
				callbacks,
				contract: resolved.contract,
				enabled: isEnabled,
				// The core runtime takes the compact payload, not the SvelteKit wrapper
				firstPaint: options.firstPaint?.payload,
				mode: undefined,
				pkg,
				prefetch: initialTranslations ? { initialTranslations } : undefined,
				projectUrl: resolved.projectUrl,
			},
			SESSION_MODULES
		);

	const main = buildRuntime(true);
	let permissive: ConsentRuntime | null = enabled ? null : buildRuntime(false);

	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};
	main.subscribe(notify);

	const active = (): ConsentRuntime => permissive ?? main;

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
			permissive = buildRuntime(false);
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

	const syncUser = (
		previous: OwnedRuntimeOptions,
		next: OwnedRuntimeOptions
	): void => {
		const prevUser = normalizeUser(previous.user);
		const nextUser = normalizeUser(next.user);
		const bothOmitted = prevUser === undefined && nextUser === undefined;
		if (bothOmitted) {
			return;
		}
		if (
			prevUser?.externalId !== nextUser?.externalId ||
			prevUser?.identityToken !== nextUser?.identityToken ||
			prevUser?.identityProvider !== nextUser?.identityProvider
		) {
			void main.identify(nextUser);
		}
	};

	const provider: ConsentProviderRuntime = {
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
			return main.iab;
		},
		identify(user) {
			return main.identify(user);
		},
		get kernel() {
			return active().kernel;
		},
		processIframes() {
			active().processIframes();
		},
		reconcileStorage: () => false,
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
		setLanguage(language) {
			if (enabled) {
				main.setLanguage(language);
				return;
			}
			main.kernel.set.language(language);
			active().kernel.set.language(language);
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
			return main.syncUserConsent(undefined);
		},
		update(next) {
			if (disposed) {
				return Promise.resolve();
			}
			assertRemovedOptionsAbsent(next as Record<string, unknown>, pkg);
			const previous = current;
			current = { ...current, ...(next as OwnedRuntimeOptions) };

			if (
				overridesKey(current.overrides) !== overridesKey(previous.overrides)
			) {
				main.setOverrides(current.overrides ?? {});
				if (started && enabled) {
					void main.reinit();
				}
			}

			syncUser(previous, current);
			setEnabled(current.enabled ?? true);

			if (
				JSON.stringify(current.consentCategories) !==
				JSON.stringify(previous.consentCategories)
			) {
				setConsentCategories(current.consentCategories);
			}

			return Promise.resolve();
		},
	};

	return provider;
};
