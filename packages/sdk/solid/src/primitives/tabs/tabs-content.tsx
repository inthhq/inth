import { getTabPanelState } from '@inth/sdk/ui/primitives/tabs';
import styles from '@inth/sdk/ui/styles/components/tabs';
import type { JSX } from '@solidjs/web';
import { omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTabsContext } from './tabs-context';

/** Props for {@link TabsContent}. */
export interface TabsContentProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** The tab this panel belongs to. */
	value: string;
	/** Keep the panel in the DOM, `hidden`, while another tab is selected. */
	forceMount?: boolean;
	/** Drop the stock class from this panel. */
	noStyle?: boolean;
}

/**
 * The `tabpanel` of one tab. It renders only while its tab is selected,
 * unless `forceMount` is set.
 */
export const TabsContent: Component<TabsContentProps> = (props) => {
	const root = useTabsContext();
	const selected = () => root.value() === props.value;
	const rest = omit(
		props,
		'children',
		'class',
		'forceMount',
		'noStyle',
		'value'
	);

	return (
		<Show when={props.forceMount || selected()}>
			<div
				aria-labelledby={`${root.baseId}-trigger-${props.value}`}
				class={[
					!(root.noStyle() || props.noStyle) && styles.content,
					props.class,
				]}
				data-slot="tabs-content"
				data-state={getTabPanelState(selected())}
				hidden={!selected()}
				id={`${root.baseId}-content-${props.value}`}
				role="tabpanel"
				tabindex={0}
				{...rest}
			>
				{props.children}
			</div>
		</Show>
	);
};
