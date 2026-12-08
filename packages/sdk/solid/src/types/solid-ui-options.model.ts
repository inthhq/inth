import type { UIOptions } from '@inth/sdk/ui/theme';

import type { SolidComponentSlots } from './solid-slots.model';

/**
 * The UI options `InthProvider` takes: the shared {@link UIOptions}
 * (`theme`, `noStyle`, `disableAnimation`, `scrollLock`, `trapFocus`,
 * `colorScheme`) and the per-part `components` attributes.
 */
export interface SolidUIOptions extends UIOptions {
	/** Attributes for each part of each component, such as `banner.card`. */
	components?: SolidComponentSlots;
}
