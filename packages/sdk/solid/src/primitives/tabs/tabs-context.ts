import type { TabsOrientation } from '@inth/sdk/ui/primitives/tabs';
import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What `TabsRoot` shares with its list, triggers and panels. */
export interface TabsContextValue {
	/** Prefix of the `{baseId}-trigger-{value}` and `{baseId}-content-{value}` ids. */
	baseId: string;
	disabled: Accessor<boolean | undefined>;
	loop: Accessor<boolean>;
	noStyle: Accessor<boolean | undefined>;
	orientation: Accessor<TabsOrientation>;
	/** Selects the tab with this value. */
	select: (value: string) => void;
	value: Accessor<string>;
}

/** `null` outside a `TabsRoot`. */
export const TabsContext = createContext<TabsContextValue | null>(null);

/**
 * Reads the enclosing root's state.
 *
 * @throws {Error} When used outside `TabsRoot`.
 */
export const useTabsContext = function useTabsContext(): TabsContextValue {
	const context = useContext(TabsContext);
	if (!context) {
		throw new Error('Tabs components must be used within TabsRoot');
	}
	return context;
};

/**
 * The orientation of the nearest `TabsList`: its own, else the root's.
 * `null` outside a list.
 */
export const TabsListOrientationContext =
	createContext<Accessor<TabsOrientation> | null>(null);

/**
 * The orientation the arrow keys follow: the nearest list's, else the
 * root's. It matches the `aria-orientation` the list renders.
 */
export const useTabsOrientation = function useTabsOrientation(
	root: TabsContextValue
): Accessor<TabsOrientation> {
	return useContext(TabsListOrientationContext) ?? root.orientation;
};
