import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import {
	computed,
	getCurrentInstance,
	h,
	onBeforeUnmount,
	onMounted,
	provide,
	render,
	shallowRef,
	toRef,
	toValue,
	watch,
} from 'vue';
import type { ComputedRef, MaybeRefOrGetter, Ref } from 'vue';

import type { RuntimeConsentConfig } from '../kernel';
import { createVueSurfaceAdapter, useSessionRefs } from '../session-adapter';
import { SessionRequiredLinks, sessionParts } from '../session-parts';
import { useSessionSurface } from '../session-surface';
import type {
	SessionRef,
	SessionSource,
	SessionSurface,
	VueConsentSession,
} from '../session-surface';
import { symbolSessionSurface } from '../utils/symbols';
import { useConsentActiveUI } from './activeUI';
import { useConsentConfig } from './config';

const NO_HOST: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => undefined,
};

/**
 * Renders the stock components below it from a contract-2 session's
 * envelope (impl/sdk.md §4.2), and mounts the links the envelope requires
 * on every page whatever else the page renders. The behaviour is the
 * shared `createSurfaceController`; this exposes its state to Vue with
 * actions bound to the view each state rendered. The first paint uses the
 * controller's fixed width on server and client; the viewport applies once
 * mounted. Call it in a component inside the app that installed the
 * `inth` plugin.
 *
 * @param source - A started session from `createConsentSession({ contract: 2, … })`,
 * or a ref to one that may still be `null`.
 * @example
 * ```ts
 * const session = shallowRef(null);
 * provideConsentSession(session);
 * onMounted(async () => {
 *   const created = createConsentSession({ contract: 2, backendURL });
 *   await created.start();
 *   session.value = created;
 * });
 * ```
 */
export const provideConsentSession = function provideConsentSession(
	source: MaybeRefOrGetter<VueConsentSession | null | undefined>
): Readonly<Ref<SessionSurface | null>> {
	const activeUI = useConsentActiveUI();
	const config = useConsentConfig();
	const instance = getCurrentInstance();
	const host: SurfaceHost = {
		closeSettings: () => {
			activeUI.value = null;
		},
		openSettings: () => {
			activeUI.value = 'manager';
		},
	};
	const current = shallowRef<{
		controller: SurfaceController;
		session: VueConsentSession;
	} | null>(null);
	const state = shallowRef<SurfaceState | null>(null);
	let isMounted = false;
	let unsubscribe: (() => void) | undefined;

	// Subscribing reads the viewport, so it waits for the first paint.
	const subscribe = function subscribe(): void {
		const active = current.value;
		if (!(isMounted && active) || unsubscribe) {
			return;
		}
		const { controller } = active;
		unsubscribe = controller.subscribe(() => {
			state.value = controller.getState();
		});
		state.value = controller.getState();
	};

	watch(
		() => toValue(source),
		(session, _previous, onCleanup) => {
			if (!session) {
				current.value = null;
				state.value = null;
				return;
			}
			const controller = createSurfaceController(session, {
				adapter: createVueSurfaceAdapter(),
			});
			current.value = { controller, session };
			state.value = controller.getState();
			subscribe();
			onCleanup(() => {
				unsubscribe?.();
				unsubscribe = undefined;
				controller.dispose();
			});
		},
		{ immediate: true }
	);

	// Opening settings loads the wording formatter (§2.5); leaving them by
	// any way but Save drops the draft (§3.4: nothing is recorded).
	watch(
		[activeUI, () => current.value?.controller],
		([next, controller], [previous]) => {
			if (next === 'manager') {
				controller?.settingsOpened();
			} else if (previous === 'manager') {
				controller?.closeSettings(NO_HOST);
			}
		}
	);

	const surface = computed<SessionSurface | null>(() => {
		const active = current.value;
		const snapshot = state.value;
		if (!(active && snapshot)) {
			return null;
		}
		return {
			...snapshot,
			controller: active.controller,
			host,
			openSettings: host.openSettings,
			parts: sessionParts,
			session: active.session,
		};
	});

	provide(symbolSessionSurface, surface);

	let region: HTMLElement | undefined;
	onMounted(() => {
		isMounted = true;
		subscribe();
		region = document.createElement('div');
		document.body.append(region);
		const links = h(SessionRequiredLinks, {
			nonce: (config.value as RuntimeConsentConfig).nonce,
			surface,
		});
		links.appContext = instance?.appContext ?? null;
		render(links, region);
	});
	onBeforeUnmount(() => {
		if (region) {
			render(null, region);
			region.remove();
		}
	});
	return surface;
};

/**
 * Level 0 (impl/sdk.md §4.4): the live contract-2 session, or `null`
 * without one. Reading `.value` tracks every session change, so a
 * template that reads the session re-renders with it.
 */
export const useConsentSession = (): Readonly<
	Ref<VueConsentSession | null>
> => {
	const surface = useSessionSurface();
	return toRef(() => surface.value?.session ?? null);
};

/** The current envelope, or `null` before the policy arrives. */
export const useEnvelope = (): ComputedRef<SurfaceEnvelope | null> => {
	const surface = useSessionSurface();
	return computed(() => surface.value?.envelope ?? null);
};

/** `none`, `notice` or `choice`; `none` without a session. */
export const useFirstLayer = (): ComputedRef<SurfaceEnvelope['firstLayer']> => {
	const surface = useSessionSurface();
	return computed(() => surface.value?.envelope?.firstLayer ?? 'none');
};

/** One envelope control with its text and the actions a custom part needs. */
export interface SessionControl {
	readonly control: SurfaceControl;
	/** The pack's text; `null` for a locked control the pack sent none for. */
	readonly label: SurfaceLabel | null;
	/** For a switch: on, counting an edit staged in settings. */
	readonly checked: boolean | undefined;
	/**
	 * Presses the control with the view this state showed. A settings
	 * switch stages in the stock draft that Save commits; objection and
	 * step switches, links and buttons act at once.
	 */
	readonly press: (options?: {
		value?: boolean;
		source?: SessionSource;
	}) => void;
	/** A template ref that binds the element for the render check. */
	readonly ref: SessionRef | undefined;
}

const DRAFT_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

const findRow = function findRow(
	rows: SurfaceState['rowViews'],
	id: string
): boolean | undefined {
	for (const row of rows) {
		if (row.id === id) {
			return row.checked;
		}
		const nested = findRow(row.children, id);
		if (nested !== undefined) {
			return nested;
		}
	}
	return undefined;
};

/**
 * Level 1: one envelope control by id with view-bound actions on the same
 * draft the stock settings use, or `undefined` when the envelope does not
 * offer it. Call it in a component's `setup`.
 */
export const useControl = (
	id: MaybeRefOrGetter<string>
): ComputedRef<SessionControl | undefined> => {
	const surface = useSessionSurface();
	const refs = useSessionRefs();
	return computed(() => {
		const current = surface.value;
		const key = toValue(id);
		const control = current?.envelope?.controls.find((c) => c.id === key);
		if (!(current && control)) {
			return undefined;
		}
		const checked =
			control.value === undefined
				? undefined
				: (findRow(current.rowViews, key) ?? control.value === true);
		return {
			checked,
			control,
			label: current.text.labelOf(control),
			press(options = {}) {
				// The banner's set while the banner shows this control, else settings'.
				const bound =
					control.layer === 'first' && current.banner
						? current.banner.actions
						: current.actions;
				const actions = bound.as(options.source ?? 'custom-ui');
				if (control.value !== undefined) {
					const value = options.value ?? !checked;
					if (DRAFT_KINDS.has(control.kind)) {
						actions.toggle(key, value);
					} else {
						void actions.press(key, { value });
					}
				} else if (control.kind === 'right-link') {
					actions.pressRight(key, current.host);
				} else if (control.kind === 'close') {
					actions.close();
				} else if (control.kind === 'acknowledge') {
					actions.act('dismiss', current.host);
				} else if (control.kind === 'settings-link') {
					current.openSettings();
				} else {
					void actions.press(key);
				}
			},
			ref: refs.bind(key),
		};
	});
};

/** A wording slot, formatted, or `null`. */
export const useText = (
	slot: MaybeRefOrGetter<string>
): ComputedRef<SurfaceLabel | null> => {
	const surface = useSessionSurface();
	return computed(() => surface.value?.text.slot(toValue(slot)) ?? null);
};

/**
 * The session's one `has()` (impl/sdk.md §3.5): a purpose, `{ service }` or
 * `{ service, operation }`. `false` without a session.
 */
export const useHas = (
	target: MaybeRefOrGetter<unknown>
): ComputedRef<boolean> => {
	const surface = useSessionSurface();
	return computed(() => surface.value?.session.has(toValue(target)) ?? false);
};
