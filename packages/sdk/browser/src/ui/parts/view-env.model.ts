/**
 * What the presentational Privacy Choices parts (the category group, the
 * rights row, the stock button) render against: whether the mount is
 * unstyled, the slot applier and the theme. Contract 1 passes its
 * `PartEnv`; the contract-2 session UI passes its own, so both draw the
 * same DOM.
 *
 * @packageDocumentation
 * @internal
 */

import type { Theme } from '@inth/sdk-ui/theme';

import type { SlotApplier } from '../create-slot-applier';

/** The render environment of a presentational part. */
export interface ViewEnv {
	noStyle: boolean;
	ctx: {
		/** Marks an element as a `theme.slots` part and applies its overrides. */
		slot: SlotApplier;
		client: { theme?: Theme };
	};
}
