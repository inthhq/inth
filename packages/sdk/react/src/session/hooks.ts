'use client';

import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { useMemo } from 'react';

import { useSessionSurface } from '~/context/session-surface-context';
import type {
	ElementRef,
	ReactConsentSession,
	SessionSource,
} from '~/context/session-surface-context';

/**
 * Level 0 (impl/sdk.md §4.4): the live contract-2 session from
 * `ConsentSessionProvider`, or `null` outside it. Components using it
 * re-render on every session change.
 */
export const useConsentSession = (): ReactConsentSession | null =>
	useSessionSurface()?.session ?? null;

/** The current consent view, or `null` before the policy arrives. */
export const useConsentView = (): SurfaceEnvelope | null =>
	useSessionSurface()?.envelope ?? null;

/** @deprecated Use {@link useConsentView}. */
export const useEnvelope = useConsentView;

/** `none`, `notice` or `choice`; `none` outside a session. */
export const usePromptKind = (): SurfaceEnvelope['firstLayer'] =>
	useSessionSurface()?.envelope?.firstLayer ?? 'none';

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
	 * Presses the control with the view this render showed. A settings
	 * switch stages in the stock draft that Save commits; objection and
	 * step switches, links and buttons act at once.
	 */
	readonly press: (options?: {
		value?: boolean;
		source?: SessionSource;
	}) => void;
	/** A ref callback that binds the element for the render check. */
	readonly ref: ElementRef;
}

const DRAFT_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

const findRow = function findRow(
	rows: readonly {
		id: string;
		checked: boolean;
		children: readonly unknown[];
	}[],
	id: string
): boolean | undefined {
	for (const row of rows) {
		if (row.id === id) {
			return row.checked;
		}
		const nested = findRow(row.children as typeof rows, id);
		if (nested !== undefined) {
			return nested;
		}
	}
	return undefined;
};

/**
 * Level 1: one envelope control by id with view-bound actions on the same
 * draft the stock settings use, or `undefined` when the envelope does not
 * offer it.
 */
export const useControl = (id: string): SessionControl | undefined => {
	const surface = useSessionSurface();
	const bindRef = surface?.bindRef;
	const ref = useMemo(() => bindRef?.(id) ?? (() => undefined), [bindRef, id]);
	const control = surface?.envelope?.controls.find((c) => c.id === id);
	if (!(surface && control)) {
		return undefined;
	}
	const checked =
		control.value === undefined
			? undefined
			: (findRow(surface.rowViews, id) ?? control.value === true);
	return {
		checked,
		control,
		label: surface.text.labelOf(control),
		press(options = {}) {
			// The banner's set while the banner shows this control, else settings'.
			const bound =
				control.layer === 'first' && surface.banner
					? surface.banner.actions
					: surface.actions;
			const actions = bound.as(options.source ?? 'custom-ui');
			if (control.value !== undefined) {
				const value = options.value ?? !checked;
				if (DRAFT_KINDS.has(control.kind)) {
					actions.toggle(id, value);
				} else {
					void actions.press(id, { value });
				}
			} else if (control.kind === 'right-link') {
				actions.pressRight(id, surface.host);
			} else if (control.kind === 'close') {
				actions.close();
			} else if (control.kind === 'acknowledge') {
				actions.act('dismiss', surface.host);
			} else if (control.kind === 'settings-link') {
				surface.openSettings();
			} else {
				void actions.press(id);
			}
		},
		ref,
	};
};

/** A wording slot, formatted, or `null`. */
export const useText = (slot: string): SurfaceLabel | null =>
	useSessionSurface()?.text.slot(slot) ?? null;

/**
 * The session's one `has()` (impl/sdk.md §3.5): a purpose, `{ service }` or
 * `{ service, operation }`. `false` outside a session.
 */
export const useHas = (target: unknown): boolean =>
	useSessionSurface()?.session.has(target) ?? false;
