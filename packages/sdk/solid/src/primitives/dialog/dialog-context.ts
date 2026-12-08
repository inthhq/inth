import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What `DialogRoot` shares with the dialog's parts. */
export interface DialogContextValue {
	contentId: string;
	descriptionId: string;
	open: Accessor<boolean>;
	setOpen: (open: boolean) => void;
	titleId: string;
}

/** `null` outside a `DialogRoot`. */
export const DialogContext = createContext<DialogContextValue | null>(null);

/**
 * Reads the enclosing root's state.
 *
 * @throws {Error} When used outside `DialogRoot`.
 */
export const useDialogContext =
	function useDialogContext(): DialogContextValue {
		const context = useContext(DialogContext);
		if (!context) {
			throw new Error('Dialog components must be used within DialogRoot');
		}
		return context;
	};
