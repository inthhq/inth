import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import type { TabsOrientation } from '@inth/sdk/ui/primitives/tabs';
import styles from '@inth/sdk/ui/styles/components/tabs';
import type { JSX } from '@solidjs/web';
import { createUniqueId, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useTheme } from '../../hooks/use-theme';
import { createControllable } from '../controllable';
import { TabsContext } from './tabs-context';
import type { TabsContextValue } from './tabs-context';

/** Props for {@link TabsRoot}. */
export interface TabsRootProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** The selected tab, when the caller holds the state. */
	value?: string;
	/** The tab selected at first. Defaults to none. */
	defaultValue?: string;
	/** Called with the tab a click or an arrow key selects. */
	onValueChange?: (value: string) => void;
	/** Disables every trigger. */
	disabled?: boolean;
	/** Whether arrow keys wrap from the last tab to the first. Defaults to `true`. */
	loop?: boolean;
	/**
	 * Drop the stock classes from the root and every part inside it. The
	 * provider's `noStyle` does the same.
	 */
	noStyle?: boolean;
	/** Which arrow keys move between tabs. Defaults to `horizontal`. */
	orientation?: TabsOrientation;
}

/**
 * The tabs' container. It holds the selected tab and shares it with the
 * triggers and panels inside it.
 *
 * @example
 * ```tsx
 * <Tabs.Root defaultValue="purposes">
 *   <Tabs.List>
 *     <Tabs.Trigger value="purposes">Purposes</Tabs.Trigger>
 *     <Tabs.Trigger value="vendors">Vendors</Tabs.Trigger>
 *   </Tabs.List>
 *   <Tabs.Content value="purposes">…</Tabs.Content>
 *   <Tabs.Content value="vendors">…</Tabs.Content>
 * </Tabs.Root>
 * ```
 */
export const TabsRoot: Component<TabsRootProps> = (props) => {
	const id = createUniqueId();
	const theme = useTheme();
	const noStyle = () => theme().noStyle || props.noStyle;
	const [value, select] = createControllable({
		defaultValue: () => props.defaultValue ?? '',
		onChange: (next) => props.onValueChange?.(next),
		value: () => props.value,
	});
	const orientation = () => props.orientation ?? 'horizontal';
	const context: TabsContextValue = {
		baseId: `inth-tabs-${id}`,
		disabled: () => props.disabled,
		loop: () => props.loop ?? true,
		noStyle,
		orientation,
		select,
		value,
	};
	const rest = omit(
		props,
		'children',
		'class',
		'defaultValue',
		'disabled',
		'loop',
		'noStyle',
		'onValueChange',
		'orientation',
		'value'
	);

	return (
		<TabsContext value={context}>
			<div
				class={[!noStyle() && styles.root, props.class]}
				data-disabled={getDataDisabled(props.disabled)}
				data-orientation={orientation()}
				data-slot="tabs-root"
				{...rest}
			>
				{props.children}
			</div>
		</TabsContext>
	);
};
