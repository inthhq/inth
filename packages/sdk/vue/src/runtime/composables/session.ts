import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { computed, toRef, toValue } from 'vue';
import type { ComputedRef, MaybeRefOrGetter, Ref } from 'vue';

import { useSessionRefs } from '../session-adapter';
import { useSessionSurface } from '../session-surface';
import type {
	SessionRef,
	SessionSource,
	VueConsentSession,
} from '../session-surface';

// `provideConsentSession` lives in `./provide-consent-session`: it alone
// reaches the session parts, so the components that read these composables
// (and a contract-1 page) never load them.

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

/** The current consent view, or `null` before the policy arrives. */
export const useConsentView = (): ComputedRef<SurfaceEnvelope | null> => {
	const surface = useSessionSurface();
	return computed(() => surface.value?.envelope ?? null);
};

/** @deprecated Use {@link useConsentView}. */
export const useEnvelope = useConsentView;

/** `none`, `notice` or `choice`; `none` without a session. */
export const usePromptKind = (): ComputedRef<SurfaceEnvelope['firstLayer']> => {
	const surface = useSessionSurface();
	return computed(() => surface.value?.envelope?.firstLayer ?? 'none');
};

/** @deprecated Use {@link usePromptKind}. */
export const useFirstLayer = usePromptKind;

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

// `useHas` lives in `./consent`: one composable reads the session when one is
// provided and the kernel otherwise.
