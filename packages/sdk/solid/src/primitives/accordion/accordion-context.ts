import type { AccordionType } from '@inth/sdk/ui/primitives/accordion';
import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What `AccordionRoot` shares with its items. */
export interface AccordionContextValue {
	noStyle: Accessor<boolean | undefined>;
	/** Opens or closes the item with this value. */
	toggle: (itemValue: string) => void;
	type: Accessor<AccordionType>;
	value: Accessor<string | string[] | undefined>;
}

/** What `AccordionItem` shares with its trigger, arrow and content. */
export interface AccordionItemContextValue {
	contentId: string;
	disabled: Accessor<boolean | undefined>;
	open: Accessor<boolean>;
	triggerId: string;
	value: Accessor<string>;
}

/** `null` outside an `AccordionRoot`. */
export const AccordionContext = createContext<AccordionContextValue | null>(
	null
);

/** `null` outside an `AccordionItem`. */
export const AccordionItemContext =
	createContext<AccordionItemContextValue | null>(null);

/**
 * Reads the enclosing root's state.
 *
 * @throws {Error} When used outside `AccordionRoot`.
 */
export const useAccordionContext =
	function useAccordionContext(): AccordionContextValue {
		const context = useContext(AccordionContext);
		if (!context) {
			throw new Error('Accordion components must be used within AccordionRoot');
		}
		return context;
	};

/**
 * Reads the enclosing item's state.
 *
 * @throws {Error} When used outside `AccordionItem`.
 */
export const useAccordionItemContext =
	function useAccordionItemContext(): AccordionItemContextValue {
		const context = useContext(AccordionItemContext);
		if (!context) {
			throw new Error('Accordion components must be used within AccordionItem');
		}
		return context;
	};
