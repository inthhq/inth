import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import { getNextTabValue, getTabState } from '@inth/sdk/ui/primitives/tabs';
import styles from '@inth/sdk/ui/styles/components/tabs';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean, callHandler } from '../dom-props';
import { useTabsContext, useTabsOrientation } from './tabs-context';

/** Props for {@link TabsTrigger}. */
export interface TabsTriggerProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'type' | 'value'
> {
	/** The tab this trigger selects. Pairs it with the panel of the same value. */
	value: string;
	/** Drop the stock class from this trigger. */
	noStyle?: boolean;
}

/**
 * A `tab` button. A click selects its tab. Arrow keys along its list's
 * orientation, Home and End move focus and selection to another trigger of
 * the same root; only the selected trigger is in the Tab order.
 */
export const TabsTrigger: Component<TabsTriggerProps> = (props) => {
	const root = useTabsContext();
	const orientation = useTabsOrientation(root);
	const selected = () => root.value() === props.value;
	const triggerPrefix = `${root.baseId}-trigger-`;
	const rest = omit(
		props,
		'children',
		'class',
		'noStyle',
		'onClick',
		'onKeyDown',
		'value'
	);

	const onKeyDown: JSX.EventHandler<HTMLButtonElement, KeyboardEvent> = (
		event
	) => {
		const triggers = document.querySelectorAll<HTMLButtonElement>(
			`[data-slot="tabs-trigger"][id^="${triggerPrefix}"]`
		);
		const next = getNextTabValue({
			currentValue: props.value,
			key: event.key,
			loop: root.loop(),
			orientation: orientation(),
			triggerValues: [...triggers].map((button) =>
				button.id.replace(triggerPrefix, '')
			),
		});
		if (next !== props.value || event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			root.select(next);
			document.getElementById(`${triggerPrefix}${next}`)?.focus();
		}
		callHandler(props.onKeyDown, event);
	};

	return (
		<button
			aria-controls={`${root.baseId}-content-${props.value}`}
			aria-selected={ariaBoolean(selected())}
			class={[
				!(root.noStyle() || props.noStyle) && styles.trigger,
				props.class,
			]}
			data-disabled={getDataDisabled(root.disabled())}
			data-slot="tabs-trigger"
			data-state={getTabState(selected())}
			disabled={root.disabled()}
			id={`${triggerPrefix}${props.value}`}
			onClick={(event) => {
				root.select(props.value);
				callHandler(props.onClick, event);
			}}
			onKeyDown={onKeyDown}
			role="tab"
			tabindex={selected() ? 0 : -1}
			type="button"
			{...rest}
		>
			{props.children}
		</button>
	);
};
