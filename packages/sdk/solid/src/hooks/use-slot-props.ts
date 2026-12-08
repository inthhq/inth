import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useUIConfig } from '../use-ui-config';
import { getSlotProps, mergeSlotProps } from '../utils/merge-slot-props';
import type {
	MergedSlotProps,
	MergeSlotPropsInput,
} from '../utils/merge-slot-props';

/**
 * The attributes for the element a `components` part styles: the part the
 * slot key names, merged with the component's own class and style. Spread
 * them before the component's other props, which then win.
 *
 * @param slotKey - Returns `<group>.<slot>`, or `undefined` for no part.
 * @param own - Returns the stock class, the caller's class and style, and
 * `noStyle`.
 * @example
 * ```tsx
 * const theme = useTheme();
 * const card = useSlotProps(
 * 	() => 'banner.card',
 * 	() => ({
 * 		baseClass: styles.card,
 * 		class: props.class,
 * 		noStyle: props.noStyle ?? theme().noStyle,
 * 	})
 * );
 * <div {...card()} data-testid="consent-banner-card" />;
 * ```
 */
export const useSlotProps = function useSlotProps(
	slotKey: () => ConsentComponentSlotKey | undefined,
	own?: () => MergeSlotPropsInput
): Accessor<MergedSlotProps> {
	const config = useUIConfig();
	return createMemo(() =>
		mergeSlotProps(getSlotProps(config().components, slotKey()), own?.())
	);
};
