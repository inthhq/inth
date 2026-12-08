import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { JSX } from '@solidjs/web';

import type {
	SolidComponentSlots,
	SolidSlotProps,
} from '../types/solid-slots.model';

/**
 * A `components` part, plus the `noStyle` flag a `theme.slots` entry puts
 * on it through `applyThemeSlots`.
 */
export type SlotPropsInput = SolidSlotProps & { noStyle?: boolean };

/** Inline styles in either form Solid takes. */
export type SlotStyle = JSX.CSSProperties | string;

/** A `style` prop: {@link SlotStyle}, or a value that sets none. */
export type SlotStyleInput = SlotStyle | false | undefined;

/** A component's own class and style, merged with a `components` part. */
export interface MergeSlotPropsInput {
	/** The stock class, dropped under `noStyle`. */
	baseClass?: JSX.ClassValue;
	/** The caller's class, which always applies. */
	class?: JSX.ClassValue;
	/** Drop the stock class. The part's own `noStyle` does the same. */
	noStyle?: boolean;
	/** The caller's inline styles, which win over the part's. */
	style?: SlotStyleInput;
}

/** The attributes to spread onto the element a part styles. */
export type MergedSlotProps = Record<string, unknown> & {
	class?: JSX.ClassValue;
	style?: SlotStyle;
};

/**
 * The `components` part a slot key names, such as `banner.card`.
 *
 * @param components - The provider's `components`, from `useUIConfig`.
 * @param slotKey - `<group>.<slot>`; `undefined` names no part.
 */
export const getSlotProps = function getSlotProps(
	components: SolidComponentSlots | undefined,
	slotKey: ConsentComponentSlotKey | undefined
): SlotPropsInput | undefined {
	if (!slotKey) {
		return undefined;
	}
	const [group, slot] = slotKey.split('.') as [string, string];
	return (
		components as
			| Record<string, Record<string, SlotPropsInput | undefined> | undefined>
			| undefined
	)?.[group]?.[slot];
};

const styleText = function styleText(style: SlotStyle): string {
	return typeof style === 'string'
		? style
		: Object.entries(style)
				.filter(([, value]) => value !== undefined && value !== null)
				.map(([key, value]) => `${key}:${String(value)}`)
				.join(';');
};

/**
 * Merges two inline styles; `over` wins per property. Two objects merge
 * into one, and a string on either side makes the result a string.
 */
export const mergeSlotStyle = function mergeSlotStyle(
	under: SlotStyleInput,
	over: SlotStyleInput
): SlotStyle | undefined {
	if (!under) {
		return over || undefined;
	}
	if (!over) {
		return under;
	}
	if (typeof under === 'object' && typeof over === 'object') {
		return { ...under, ...over };
	}
	return `${styleText(under)};${styleText(over)}`;
};

const hasClass = function hasClass(value: JSX.ClassValue): boolean {
	if (Array.isArray(value)) {
		return value.some((entry) => hasClass(entry as JSX.ClassValue));
	}
	if (value !== null && typeof value === 'object') {
		return Object.values(value).some(Boolean);
	}
	return Boolean(value);
};

/**
 * Merges a `components` part with a component's own class and style, into
 * attributes to spread onto the element.
 *
 * The classes apply in the order stock, part, caller. The stock class is
 * dropped when the component's `noStyle` or the part's `noStyle` is set;
 * the part's and the caller's classes stay. The `noStyle` flag never
 * reaches the DOM.
 *
 * @example
 * ```tsx
 * const ui = useUIConfig();
 * const card = createMemo(() =>
 * 	mergeSlotProps(getSlotProps(ui().components, 'banner.card'), {
 * 		baseClass: styles.card,
 * 		class: props.class,
 * 	})
 * );
 * <div {...card()} />;
 * ```
 */
export const mergeSlotProps = function mergeSlotProps(
	slotProps: SlotPropsInput | undefined,
	own: MergeSlotPropsInput = {}
): MergedSlotProps {
	const {
		noStyle: slotNoStyle,
		class: slotClass,
		style: slotStyle,
		...attributes
	} = slotProps ?? {};
	const classes = [
		own.noStyle || slotNoStyle ? undefined : own.baseClass,
		slotClass,
		own.class,
	].filter((entry) => hasClass(entry));
	const style = mergeSlotStyle(slotStyle, own.style);
	const merged: MergedSlotProps = { ...attributes };
	if (classes.length > 0) {
		merged.class = classes.length === 1 ? classes[0] : classes;
	}
	if (style !== undefined) {
		merged.style = style;
	}
	return merged;
};
