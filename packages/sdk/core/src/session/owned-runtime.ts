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
import type { ConsentExperiment } from '../libs/experiment';
import { runFSM } from '../libs/run-fsm';
import type { Script } from '../modules/script-loader/script-loader.model';
import type { User } from '../options/user-options.model';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
} from '../runtime/consent-runtime.model';
import { createFSM } from '../vendor/xstate-fsm';
import { acceptedSessionExperiment } from './accepted-experiment';
import { assertRemovedOptionsAbsent } from './client-state';

/** Common option slice read by {@link createOwnedSessionRuntime}. */
export interface OwnedSessionRuntimeOptions {
	readonly callbacks?: ConsentRuntimeOptions['callbacks'];
	readonly consentCategories?: AllConsentNames[];
	readonly enabled?: boolean;
	readonly experiment?: ConsentExperiment;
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
	 * started: at once while enabled, else once enabled again.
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
	/**
	 * Called when `update()` sees a streamed `experiment` on `next` but declines
	 * to rebuild `main` (e.g. a returning visitor already has a choice, a prior
	 * `experiment` was already present, or the streamed experiment is refused).
	 */
	readonly onExperimentAdoptionDeclined?: () => void;
}

const overridesKey = (overrides: KernelOverrides | undefined): string =>
	JSON.stringify(
		Object.entries(overrides ?? {})
			.filter(([, value]) => value !== undefined)
			.sort()
	);

const diffOverrides = (
	previous: KernelOverrides | undefined,
	next: KernelOverrides | undefined
): KernelOverrides => {
	const patch: Record<string, unknown> = {};
	if (previous) {
		for (const key of Object.keys(previous)) {
			if (next?.[key as keyof KernelOverrides] === undefined) {
				patch[key] = undefined;
			}
		}
	}
	if (next) {
		for (const [key, value] of Object.entries(next)) {
			patch[key] = value;
		}
	}
	return patch as KernelOverrides;
};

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
 * The phase of one runtime pair.
 *
 * - `idle`, `idleOff`: built, not started. `Off`: `enabled` is false and the
 *   permissive runtime stands in for `main`.
 * - `live`, `liveOff`: started.
 * - `disposed`: neither runtime is called again.
 *
 * `stale` is set when `overrides` change while `main` is started but not
 * live: it resolves its policy again once enabled. `off` keeps what
 * `enabled` read when the pair was disposed.
 */
const pairMachine = createFSM<
	{ off: boolean; stale: boolean },
	| { type: 'start' }
	| { type: 'enable' }
	| { type: 'disable' }
	| { type: 'overrides' }
	| { type: 'dispose' },
	Record<'disposed' | 'idle' | 'idleOff' | 'live' | 'liveOff', unknown>
>({
	context: { off: false, stale: false },
	initial: 'idle',
	states: {
		disposed: {},
		idle: {
			on: {
				disable: { target: 'idleOff' },
				dispose: { target: 'disposed' },
				start: { target: 'live' },
			},
		},
		idleOff: {
			on: {
				dispose: { context: { off: true }, target: 'disposed' },
				enable: { target: 'idle' },
				start: { target: 'liveOff' },
			},
		},
		live: {
			on: {
				disable: { target: 'liveOff' },
				dispose: { target: 'disposed' },
			},
		},
		liveOff: {
			on: {
				dispose: { context: { off: true }, target: 'disposed' },
				enable: { context: { stale: false }, target: 'live' },
				overrides: { context: { stale: true } },
			},
		},
	},
});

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
		onExperimentAdoptionDeclined,
		pkg,
		reinitOnOverrideChange = true,
	} = config;

	assertRemovedOptionsAbsent(initial, pkg);
	let current: Options = initial;
	const phase = runFSM(pairMachine);
	if (initial.enabled === false) {
		phase.send({ type: 'disable' });
	}
	const isEnabled = (): boolean =>
		phase.matches('disposed')
			? !phase.getSnapshot().context.off
			: phase.matches('idle', 'live');
	const disposed = (): boolean => phase.matches('disposed');

	const callbacks = new Proxy({} as Callbacks, {
		get: (_target, key) => current.callbacks?.[key as keyof Callbacks],
	});

	let main = buildRuntime(true, callbacks, current);
	let permissive: ConsentRuntime | null = isEnabled()
		? null
		: buildRuntime(false, callbacks, current);
	const active = (): ConsentRuntime => permissive ?? main;

	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};
	let unsubscribeMain = forwardMainEvents ? main.subscribe(notify) : undefined;

	/** Swaps the runtimes. Resolves once `main`, enabled again, resolved the overrides that changed meanwhile. */
	const toggle = async function toggle(next: boolean): Promise<void> {
		if (disposed() || next === isEnabled()) {
			return;
		}
		const { stale } = phase.getSnapshot().context;
		phase.send({ type: next ? 'enable' : 'disable' });
		let reinit = false;
		if (next) {
			permissive?.dispose();
			permissive = null;
			if (phase.matches('live')) {
				// A first start resolves the current overrides; a started main resolves them again.
				reinit = main.started && stale;
				main.start();
			}
		} else {
			main.kernel.set.activeUI('none');
			permissive = buildRuntime(false, callbacks, current);
			if (phase.matches('liveOff')) {
				permissive.start();
			}
		}
		notify();
		if (reinit) {
			await main.reinit();
		}
	};

	const setEnabled = (next: boolean): void => {
		void toggle(next);
	};

	const adoptStreamedExperiment = async function adoptStreamedExperiment(
		previous: Options
	): Promise<boolean> {
		if (current.experiment === undefined) {
			return false;
		}
		if (previous.experiment !== undefined) {
			onExperimentAdoptionDeclined?.();
			return false;
		}
		if (acceptedSessionExperiment(current.experiment, pkg) === undefined) {
			onExperimentAdoptionDeclined?.();
			return false;
		}
		const snapshot = main.kernel.getSnapshot();
		if (snapshot.explicitChoice !== null || snapshot.noticeDismissal !== null) {
			onExperimentAdoptionDeclined?.();
			return false;
		}
		unsubscribeMain?.();
		main.dispose();
		main = buildRuntime(true, callbacks, current);
		unsubscribeMain = forwardMainEvents ? main.subscribe(notify) : undefined;
		if (phase.matches('live')) {
			main.start();
		}
		if (
			permissive &&
			overridesKey(current.overrides) !== overridesKey(previous.overrides)
		) {
			permissive.setOverrides(current.overrides ?? {});
		}
		if (
			permissive &&
			JSON.stringify(current.consentCategories) !==
				JSON.stringify(previous.consentCategories)
		) {
			permissive.setConsentCategories(current.consentCategories);
		}
		await toggle(current.enabled !== false);
		notify();
		return true;
	};

	const setConsentCategories = (
		categories: AllConsentNames[] | undefined
	): void => {
		if (disposed()) {
			return;
		}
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
			if (disposed()) {
				return;
			}
			phase.send({ type: 'dispose' });
			unsubscribeMain?.();
			permissive?.dispose();
			permissive = null;
			main.dispose();
			listeners.clear();
		},
		get enabled() {
			return isEnabled();
		},
		get experiment() {
			return main.experiment;
		},
		get iab() {
			return hideIABWhenDisabled && !isEnabled() ? null : main.iab;
		},
		identify(user) {
			return disposed() ? Promise.resolve() : main.identify(user);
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
			if (phase.matches('idle', 'live')) {
				await main.reinit();
			}
		},
		get scripts() {
			return current.scripts ?? [];
		},
		setConsentCategories,
		setEnabled,
		setLanguage(code) {
			if (disposed()) {
				return;
			}
			if (isEnabled()) {
				main.setLanguage(code);
				return;
			}
			main.kernel.set.language(code);
			active().kernel.set.language(code);
		},
		setOverrides(overrides) {
			if (disposed()) {
				return;
			}
			main.setOverrides(overrides);
			permissive?.setOverrides(overrides);
		},
		start() {
			if (
				!phase.matches('idle', 'idleOff') ||
				typeof document === 'undefined'
			) {
				return;
			}
			phase.send({ type: 'start' });
			active().start();
		},
		get started() {
			return phase.matches('live', 'liveOff');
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
			if (disposed()) {
				return;
			}
			assertRemovedOptionsAbsent(next, pkg);
			const previous = current;
			current = mergeUpdate ? ({ ...current, ...next } as Options) : next;

			if (await adoptStreamedExperiment(previous)) {
				return;
			}

			if (
				overridesKey(current.overrides) !== overridesKey(previous.overrides)
			) {
				const overridePatch = diffOverrides(
					previous.overrides,
					current.overrides
				);
				main.setOverrides(overridePatch);
				permissive?.setOverrides(overridePatch);
				if (reinitOnOverrideChange && phase.matches('live')) {
					await main.reinit();
				} else if (reinitOnOverrideChange) {
					phase.send({ type: 'overrides' });
				}
			}

			if (userKey(current.user) !== userKey(previous.user)) {
				await main.identify(current.user);
			}

			await toggle(current.enabled !== false);

			if (
				JSON.stringify(current.consentCategories) !==
				JSON.stringify(previous.consentCategories)
			) {
				setConsentCategories(current.consentCategories);
			}
		},
	};
};
