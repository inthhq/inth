/**
 * Shared provider-owned policies session runtime wrapper used by `@inth/react`,
 * `@inth/svelte`, and `@inth/angular`.
 *
 * Manages the `main` + `permissive` runtime pair so toggling `enabled` swaps
 * cleanly to a permissive runtime without losing the visitor's session state,
 * proxies `callbacks` so live updates take effect without rebuilding the
 * runtime, and diffs `overrides`, `user`, `consentCategories`, and `enabled`
 * in `update()`.
 *
 * @packageDocumentation
 */

import type {
	ConsentKernel,
	KernelOverrides,
	KernelUser,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import type { Script } from '../modules/script-loader/script-loader.model';
import type { User } from '../options/user-options.model';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
} from '../runtime/consent-runtime.model';
import { assertRemovedOptionsAbsent } from './client-state';

/** Common option slice read by {@link createOwnedSessionRuntime}. */
export interface OwnedSessionRuntimeOptions {
	readonly callbacks?: ConsentRuntimeOptions['callbacks'];
	readonly consentCategories?: AllConsentNames[];
	readonly enabled?: boolean;
	readonly overrides?: KernelOverrides;
	readonly scripts?: Script[];
	readonly user?: User | KernelUser;
}

/** Provider-owned session runtime with live `update()` and `enabled` toggle. */
export interface OwnedSessionRuntime<
	Options extends OwnedSessionRuntimeOptions = OwnedSessionRuntimeOptions,
> extends ConsentRuntime {
	readonly enabled: boolean;
	readonly setEnabled: (enabled: boolean) => void;
	readonly update: (next: Options) => Promise<void>;
}

/** Configuration for {@link createOwnedSessionRuntime}. */
export interface CreateOwnedSessionRuntimeConfig<
	Options extends OwnedSessionRuntimeOptions,
> {
	/** Package name reported in migration errors. */
	readonly pkg: string;
	/** Build either the main (`enabled === true`) or permissive (`enabled === false`) session runtime. */
	readonly buildRuntime: (
		enabled: boolean,
		callbacks: NonNullable<ConsentRuntimeOptions['callbacks']>,
		current: Options
	) => ConsentRuntime;
	/**
	 * Whether `update()` calls `main.reinit()` after `overrides` change while
	 * started and enabled.
	 * @default true
	 */
	readonly reinitOnOverrideChange?: boolean;
	/**
	 * Whether `runtime.iab` returns `null` while `enabled` is `false`.
	 * @default false
	 */
	readonly hideIABWhenDisabled?: boolean;
	/**
	 * Whether `update()` skips calling `identify(undefined)` when both previous
	 * and next options omit `user`.
	 * @default true
	 */
	readonly skipInitialAbsentUser?: boolean;
	/**
	 * Whether `update()` merges `next` shallowly over `current` (`{ ...current, ...next }`)
	 * or replaces `current` with `next`.
	 * @default false
	 */
	readonly mergeUpdate?: boolean;
	/**
	 * Whether `main.subscribe(notify)` forwards main runtime events to provider
	 * listeners in addition to `enabled` toggles.
	 * @default true
	 */
	readonly forwardMainEvents?: boolean;
}

const overridesKey = (overrides: KernelOverrides | undefined): string =>
	JSON.stringify(Object.entries(overrides ?? {}).sort());

const userKey = (user: User | KernelUser | undefined): string => {
	if (!user) {
		return '';
	}
	if ('externalId' in user) {
		return JSON.stringify([
			user.externalId,
			user.identityToken ?? '',
			user.identityProvider ?? '',
		]);
	}
	return JSON.stringify([user.id, '', user.identityProvider ?? '']);
};

type Callbacks = NonNullable<ConsentRuntimeOptions['callbacks']>;

/**
 * Create a provider-owned policies session runtime with live option updates
 * and a non-destructive `enabled` toggle.
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle for main + permissive session runtimes.
export const createOwnedSessionRuntime = function createOwnedSessionRuntime<
	Options extends OwnedSessionRuntimeOptions,
>(
	initial: Options,
	config: CreateOwnedSessionRuntimeConfig<Options>
): OwnedSessionRuntime<Options> {
	const {
		buildRuntime,
		forwardMainEvents = true,
		hideIABWhenDisabled = false,
		mergeUpdate = false,
		pkg,
		reinitOnOverrideChange = true,
	} = config;

	assertRemovedOptionsAbsent(initial, pkg);
	let current: Options = initial;
	let enabled = initial.enabled !== false;
	let started = false;
	let disposed = false;

	const callbacks = new Proxy({} as Callbacks, {
		get: (_target, key) => current.callbacks?.[key as keyof Callbacks],
	});

	const main = buildRuntime(true, callbacks, current);
	let permissive: ConsentRuntime | null = enabled
		? null
		: buildRuntime(false, callbacks, current);
	const active = (): ConsentRuntime => permissive ?? main;

	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};
	const unsubscribeMain = forwardMainEvents
		? main.subscribe(notify)
		: undefined;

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
			permissive = buildRuntime(false, callbacks, current);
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
			unsubscribeMain?.();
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
			return hideIABWhenDisabled && !enabled ? null : main.iab;
		},
		identify(user) {
			return main.identify(user);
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
			permissive?.setOverrides(overrides);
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
		async update(next) {
			if (disposed) {
				return;
			}
			assertRemovedOptionsAbsent(next, pkg);
			const previous = current;
			current = mergeUpdate ? ({ ...current, ...next } as Options) : next;

			if (
				overridesKey(current.overrides) !== overridesKey(previous.overrides)
			) {
				main.setOverrides(current.overrides ?? {});
				permissive?.setOverrides(current.overrides ?? {});
				if (reinitOnOverrideChange && started && enabled) {
					await main.reinit();
				}
			}

			if (userKey(current.user) !== userKey(previous.user)) {
				await main.identify(current.user);
			}

			setEnabled(current.enabled !== false);

			if (
				JSON.stringify(current.consentCategories) !==
				JSON.stringify(previous.consentCategories)
			) {
				setConsentCategories(current.consentCategories);
			}
		},
	};
};
