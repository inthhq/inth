import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What `PreferenceItemRoot` shares with the item's parts. */
export interface PreferenceItemContextValue {
	contentId: string;
	disabled: Accessor<boolean | undefined>;
	noStyle: Accessor<boolean | undefined>;
	open: Accessor<boolean>;
	setOpen: (open: boolean) => void;
	triggerId: string;
}

/** `null` outside a `PreferenceItemRoot`. */
export const PreferenceItemContext =
	createContext<PreferenceItemContextValue | null>(null);

/**
 * Reads the enclosing root's state.
 *
 * @throws {Error} When used outside `PreferenceItemRoot`.
 */
export const usePreferenceItemContext =
	function usePreferenceItemContext(): PreferenceItemContextValue {
		const context = useContext(PreferenceItemContext);
		if (!context) {
			throw new Error(
				'PreferenceItem components must be used within PreferenceItemRoot'
			);
		}
		return context;
	};
