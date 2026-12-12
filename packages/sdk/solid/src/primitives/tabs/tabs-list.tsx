import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import type { TabsOrientation } from '@inth/sdk/ui/primitives/tabs';
import styles from '@inth/sdk/ui/styles/components/tabs';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { TabsListOrientationContext, useTabsContext } from './tabs-context';

/** Props for {@link TabsList}. */
export interface TabsListProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** Drop the stock class from this list. */
	noStyle?: boolean;
	/** Overrides the root's orientation for this list. */
	orientation?: TabsOrientation;
}

/** The `tablist` that holds the triggers. */
export const TabsList: Component<TabsListProps> = (props) => {
	const root = useTabsContext();
	const orientation = () => props.orientation ?? root.orientation();
	const rest = omit(props, 'class', 'noStyle', 'orientation');

	return (
		<TabsListOrientationContext value={orientation}>
			<div
				aria-orientation={orientation()}
				class={[!(root.noStyle() || props.noStyle) && styles.list, props.class]}
				data-disabled={getDataDisabled(root.disabled())}
				data-orientation={orientation()}
				data-slot="tabs-list"
				role="tablist"
				{...rest}
			/>
		</TabsListOrientationContext>
	);
};
