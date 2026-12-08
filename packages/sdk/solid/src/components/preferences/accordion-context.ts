import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What the widget's rows read from `ConsentWidget.Accordion`. */
export interface AccordionContextValue {
	/** Whether the rows drop their stock classes. */
	noStyle: Accessor<boolean | undefined>;
	/** Opens or closes one item. */
	onToggleItem: (value: string, open: boolean) => void;
	/** The open items. */
	openValues: Accessor<readonly string[]>;
}

/** `null` outside a `ConsentWidget.Accordion`. */
export const AccordionContext = createContext<AccordionContextValue | null>(
	null
);

/**
 * The accordion context of the nearest `ConsentWidget.Accordion`.
 *
 * @throws {Error} When called outside a `ConsentWidget.Accordion`.
 * @internal
 */
export const useAccordionContext =
	function useAccordionContext(): AccordionContextValue {
		const context = useContext(AccordionContext);
		if (!context) {
			throw new Error(
				'ConsentWidgetAccordion components must be used within ConsentWidgetAccordion'
			);
		}
		return context;
	};
