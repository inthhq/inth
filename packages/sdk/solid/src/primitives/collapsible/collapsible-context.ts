import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What `CollapsibleRoot` shares with its trigger and content. */
export interface CollapsibleContextValue {
	contentId: string;
	disabled: Accessor<boolean | undefined>;
	noStyle: Accessor<boolean | undefined>;
	open: Accessor<boolean>;
	setOpen: (open: boolean) => void;
	triggerId: string;
}

/** `null` outside a `CollapsibleRoot`. */
export const CollapsibleContext = createContext<CollapsibleContextValue | null>(
	null
);

/**
 * Reads the enclosing root's state.
 *
 * @throws {Error} When used outside `CollapsibleRoot`.
 */
export const useCollapsibleContext =
	function useCollapsibleContext(): CollapsibleContextValue {
		const context = useContext(CollapsibleContext);
		if (!context) {
			throw new Error(
				'Collapsible components must be used within CollapsibleRoot'
			);
		}
		return context;
	};
