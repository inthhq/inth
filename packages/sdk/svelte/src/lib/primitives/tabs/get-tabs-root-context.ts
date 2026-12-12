import type { TabsOrientation } from '@inth/sdk/ui/primitives';
import { getContext, setContext } from 'svelte';

const TABS_ROOT_CONTEXT_KEY = Symbol('inth-svelte-tabs-root');

export interface TabsRootContextValue {
	readonly baseId: string;
	readonly disabled: boolean;
	readonly loop: boolean;
	readonly orientation: TabsOrientation;
	readonly value: string | null;
	setValue: (value: string) => void;
}

export const setTabsRootContext = function setTabsRootContext(
	value: TabsRootContextValue
) {
	setContext(TABS_ROOT_CONTEXT_KEY, value);
};

export const getTabsRootContext =
	function getTabsRootContext(): TabsRootContextValue {
		const context = getContext<TabsRootContextValue | undefined>(
			TABS_ROOT_CONTEXT_KEY
		);

		if (!context) {
			throw new Error('Tabs primitives must be used within Tabs.Root');
		}

		return context;
	};

const TABS_LIST_ORIENTATION_KEY = Symbol('inth-svelte-tabs-list-orientation');

/** The orientation a `Tabs.List` renders: its own, else the root's. */
export interface TabsListOrientationContextValue {
	readonly orientation: TabsOrientation;
}

export const setTabsListOrientationContext =
	function setTabsListOrientationContext(
		value: TabsListOrientationContextValue
	) {
		setContext(TABS_LIST_ORIENTATION_KEY, value);
	};

/**
 * The orientation the arrow keys follow: the nearest list's, else the
 * root's. It matches the `aria-orientation` the list renders.
 */
export const getTabsOrientation = function getTabsOrientation(
	root: TabsRootContextValue
): { readonly orientation: TabsOrientation } {
	return (
		getContext<TabsListOrientationContextValue | undefined>(
			TABS_LIST_ORIENTATION_KEY
		) ?? root
	);
};
