import type { ConsentComponentSlots } from '@inth/sdk/schema/config';
import type { JSX } from '@solidjs/web';

/**
 * The attributes a `components` part binds onto its element: any HTML
 * attribute, with `class` in any form Solid takes, and `data-*`.
 */
export type SolidSlotProps = JSX.HTMLAttributes<HTMLElement> &
	Record<`data-${string}`, string | number | boolean | undefined>;

/** The `components` option: one attribute bag per part of each component. */
export type SolidComponentSlots = ConsentComponentSlots<SolidSlotProps>;
