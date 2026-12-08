/**
 * What every part bound to an envelope control shares: the control's pack
 * label, the CPPA icon and the rule that a locked control's text and
 * accessible name come from the pack.
 */
import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { createEffect, createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { refuseOverride } from '../primitives/control-locked-content';
import type { SessionSurface } from '../runtime/session-surface';

export {
	ControlLabel,
	OptOutIcon,
	refuseOverride,
} from '../primitives/control-locked-content';
export type { ControlLabelProps } from '../primitives/control-locked-content';

/** The accessible-name props a caller can pass a bound part. */
export interface NameProps {
	'aria-label'?: string | false | undefined;
	'aria-labelledby'?: string | false | undefined;
}

/** What {@link useLockedControl} returns. */
export interface LockedControl {
	/** Whether the control's label is locked to the pack's text. */
	locked: Accessor<boolean>;
	/** The caller's `aria-label`, or `undefined` while locked. */
	label: Accessor<string | false | undefined>;
	/** The caller's `aria-labelledby`, or `undefined` while locked. */
	labelledBy: Accessor<string | false | undefined>;
}

/**
 * Whether a control is locked, and the accessible name its element may
 * carry. A locked control keeps the pack's label: the caller's
 * `aria-label` and `aria-labelledby` are dropped and reported once, in
 * development. Pass the two accessors to the element after its other
 * props.
 *
 * @param surface - The session surface.
 * @param control - The envelope control the element is bound to.
 * @param props - The component's props, read for the two name attributes.
 * @param hasText - Whether the caller passed its own text, which a locked
 * control also ignores.
 */
export const useLockedControl = function useLockedControl(
	surface: Accessor<SessionSurface | null>,
	control: Accessor<SurfaceControl | undefined>,
	props: NameProps,
	hasText?: Accessor<boolean>
): LockedControl {
	const locked = createMemo(() => {
		const current = surface();
		const entry = control();
		return Boolean(current && entry && isLocked(entry, current.text));
	});
	createEffect(
		() => {
			const entry = control();
			if (!(locked() && entry)) {
				return null;
			}
			return {
				entry,
				named:
					props['aria-label'] !== undefined ||
					props['aria-labelledby'] !== undefined,
				text: hasText?.() === true,
			};
		},
		(override) => {
			if (override?.named) {
				refuseOverride(override.entry, 'accessible name');
			}
			if (override?.text) {
				refuseOverride(override.entry, 'text');
			}
		}
	);
	return {
		label: () => (locked() ? undefined : props['aria-label']),
		labelledBy: () => (locked() ? undefined : props['aria-labelledby']),
		locked,
	};
};
