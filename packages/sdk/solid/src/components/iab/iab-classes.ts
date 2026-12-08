import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

import { useUIConfig } from '../../use-ui-config';
import { getSlotProps, mergeSlotProps } from '../../utils/merge-slot-props';
import type { MergedSlotProps } from '../../utils/merge-slot-props';

/** The class helpers of one IAB surface, bound to its `noStyle`. */
export interface IABClasses {
	/** Stock classes for an element no `components` part styles. */
	cls: (...names: (string | undefined)[]) => JSX.ClassValue | undefined;
	/**
	 * The attributes to spread onto the element a `components` part
	 * styles: the part's own, with the stock classes under its class.
	 */
	slot: (
		key: ConsentComponentSlotKey,
		...names: (string | undefined)[]
	) => MergedSlotProps;
}

/**
 * Class helpers that drop the stock classes under `noStyle`. Call both
 * inside JSX, so the element follows `noStyle` and the provider's
 * `components`.
 *
 * @param noStyle - Whether the surface renders unstyled.
 * @internal
 */
export const useIABClasses = function useIABClasses(
	noStyle: Accessor<boolean>
): IABClasses {
	const ui = useUIConfig();
	const stock = (names: (string | undefined)[]): string[] =>
		names.filter((name): name is string => Boolean(name));
	return {
		cls: (...names) => {
			const classes = stock(names);
			return noStyle() || classes.length === 0 ? undefined : classes;
		},
		slot: (key, ...names) =>
			mergeSlotProps(getSlotProps(ui().components, key), {
				baseClass: stock(names),
				noStyle: noStyle(),
			}),
	};
};
