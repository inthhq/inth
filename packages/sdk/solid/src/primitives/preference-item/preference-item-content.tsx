import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import {
	getPreferenceItemState,
	PREFERENCE_ITEM_INTERNAL_SLOTS,
	PREFERENCE_ITEM_SLOTS,
} from '@inth/sdk/ui/primitives/preference-item';
import styles from '@inth/sdk/ui/styles/components/preference-item';
import type { JSX } from '@solidjs/web';
import { createMemo, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { ariaBoolean } from '../dom-props';
import { usePreferenceItemContext } from './preference-item-context';

/** Props for {@link PreferenceItemContent}. */
export interface PreferenceItemContentProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/**
	 * Render the children while the item has never been opened.
	 *
	 * By default the content element is always rendered, so the trigger's
	 * `aria-controls` target exists, but its children mount the first time
	 * the item opens and then stay mounted, so the close transition and any
	 * state inside them survive. Collapsed content is `inert` and
	 * `aria-hidden` either way. Set this when collapsed children must be in
	 * the DOM, for example when custom CSS shows them.
	 *
	 * @defaultValue false
	 */
	forceMount?: boolean;
	/** A class for the innermost element, which holds the children. */
	innerClass?: JSX.ClassValue;
	/** A class for the middle element, which clips the collapsing height. */
	viewportClass?: JSX.ClassValue;
	/** Drop the stock classes from this content. Defaults to the root's `noStyle`. */
	noStyle?: boolean;
	/** The `components` part whose attributes the content takes. */
	slotKey?: ConsentComponentSlotKey;
	/** The `components` part whose attributes the clipping viewport takes. */
	viewportSlotKey?: ConsentComponentSlotKey;
	/** The `components` part whose attributes the innermost element takes. */
	innerSlotKey?: ConsentComponentSlotKey;
}

/**
 * The item's details. Three nested elements make the height collapse
 * without measuring it: the content, a clipping viewport and the inner
 * element that holds the children.
 */
export const PreferenceItemContent: Component<PreferenceItemContentProps> = (
	props
) => {
	const root = usePreferenceItemContext();
	const theme = useTheme();
	const noStyle = () => props.noStyle ?? root.noStyle() ?? theme().noStyle;
	const contentSlot = useSlotProps(
		() => props.slotKey,
		() => ({
			baseClass: styles.content,
			class: props.class,
			noStyle: noStyle(),
			style: props.style,
		})
	);
	const viewportSlot = useSlotProps(
		() => props.viewportSlotKey,
		() => ({
			baseClass: styles.contentViewport,
			class: props.viewportClass,
			noStyle: noStyle(),
		})
	);
	const innerSlot = useSlotProps(
		() => props.innerSlotKey,
		() => ({
			baseClass: styles.contentInner,
			class: props.innerClass,
			noStyle: noStyle(),
		})
	);
	// A preference list keeps most items collapsed, and a collapsed body can
	// hold a whole vendor list. Mount it on first open instead of with the
	// list, and keep it mounted afterwards.
	const hasOpened = createMemo<boolean>(
		(opened) => opened === true || root.open()
	);
	const rest = omit(
		props,
		'children',
		'class',
		'forceMount',
		'innerClass',
		'innerSlotKey',
		'noStyle',
		'slotKey',
		'style',
		'viewportClass',
		'viewportSlotKey'
	);

	return (
		<div
			{...contentSlot()}
			{...rest}
			aria-hidden={ariaBoolean(!root.open())}
			aria-labelledby={root.triggerId}
			data-slot={PREFERENCE_ITEM_SLOTS.content}
			data-state={getPreferenceItemState(root.open())}
			id={root.contentId}
			inert={!root.open()}
		>
			<div
				{...viewportSlot()}
				data-slot={PREFERENCE_ITEM_INTERNAL_SLOTS.contentViewport}
			>
				<div
					{...innerSlot()}
					data-slot={PREFERENCE_ITEM_INTERNAL_SLOTS.contentInner}
				>
					<Show when={props.forceMount || hasOpened()}>{props.children}</Show>
				</div>
			</div>
		</div>
	);
};
