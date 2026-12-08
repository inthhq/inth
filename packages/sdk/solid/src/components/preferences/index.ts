/**
 * The inline preference center, `ConsentWidget`, and its parts.
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- The widget's public entry.
import type { Component } from 'solid-js';

import {
	ConsentWidgetAccordion,
	ConsentWidgetAccordionArrow,
	ConsentWidgetAccordionContent,
	ConsentWidgetAccordionItem,
	ConsentWidgetAccordionItems,
	ConsentWidgetAccordionTrigger,
	ConsentWidgetAccordionTriggerInner,
	ConsentWidgetSwitch,
	ConsentWidgetVendorList,
} from './accordion';
import {
	ConsentWidgetAcceptAllButton,
	ConsentWidgetCustomizeButton,
	ConsentWidgetRejectButton,
	ConsentWidgetSaveButton,
} from './buttons';
import { ConsentWidgetFooter, ConsentWidgetFooterSubGroup } from './footer';
import { ConsentWidgetOptOut, ConsentWidgetOptOutStatus } from './opt-out';
import { ConsentWidgetPolicyActions } from './policy-actions';
import { ConsentWidgetView } from './preferences';
import type { ConsentWidgetProps } from './preferences.model';
import { ConsentWidgetRoot } from './root';

/** `ConsentWidget` with its parts attached. */
export interface ConsentWidgetCompoundComponent extends Component<ConsentWidgetProps> {
	AccordionTrigger: typeof ConsentWidgetAccordionTrigger;
	AccordionTriggerInner: typeof ConsentWidgetAccordionTriggerInner;
	AccordionContent: typeof ConsentWidgetAccordionContent;
	AccordionArrow: typeof ConsentWidgetAccordionArrow;
	Accordion: typeof ConsentWidgetAccordion;
	Switch: typeof ConsentWidgetSwitch;
	AccordionItems: typeof ConsentWidgetAccordionItems;
	AccordionItem: typeof ConsentWidgetAccordionItem;
	/** Kept for compatibility; the rows draw a category's services. */
	VendorList: typeof ConsentWidgetVendorList;
	Root: typeof ConsentWidgetRoot;
	/** The sale-and-sharing opt-out block above the category list. */
	OptOut: typeof ConsentWidgetOptOut;
	/** The line that says an opt-out is honored. */
	OptOutStatus: typeof ConsentWidgetOptOutStatus;
	AcceptAllButton: typeof ConsentWidgetAcceptAllButton;
	CustomizeButton: typeof ConsentWidgetCustomizeButton;
	SaveButton: typeof ConsentWidgetSaveButton;
	RejectButton: typeof ConsentWidgetRejectButton;
	PolicyActions: typeof ConsentWidgetPolicyActions;
	Footer: typeof ConsentWidgetFooter;
	FooterSubGroup: typeof ConsentWidgetFooterSubGroup;
}

/**
 * The inline preference center, for a settings or privacy page: the
 * opt-out block where the policy has one, a switch per category and the
 * policy's actions. The switches stage their choice; Save records it.
 *
 * Style its parts through the provider's `components`, or compose them.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentWidget />
 * ```
 * @example
 * ```tsx
 * <ConsentWidget.Root>
 *   <ConsentWidget.Accordion>
 *     <ConsentWidget.AccordionItems />
 *   </ConsentWidget.Accordion>
 *   <ConsentWidget.PolicyActions />
 * </ConsentWidget.Root>
 * ```
 */
export const ConsentWidget: ConsentWidgetCompoundComponent = Object.assign(
	ConsentWidgetView,
	{
		AcceptAllButton: ConsentWidgetAcceptAllButton,
		Accordion: ConsentWidgetAccordion,
		AccordionArrow: ConsentWidgetAccordionArrow,
		AccordionContent: ConsentWidgetAccordionContent,
		AccordionItem: ConsentWidgetAccordionItem,
		AccordionItems: ConsentWidgetAccordionItems,
		AccordionTrigger: ConsentWidgetAccordionTrigger,
		AccordionTriggerInner: ConsentWidgetAccordionTriggerInner,
		CustomizeButton: ConsentWidgetCustomizeButton,
		Footer: ConsentWidgetFooter,
		FooterSubGroup: ConsentWidgetFooterSubGroup,
		OptOut: ConsentWidgetOptOut,
		OptOutStatus: ConsentWidgetOptOutStatus,
		PolicyActions: ConsentWidgetPolicyActions,
		RejectButton: ConsentWidgetRejectButton,
		Root: ConsentWidgetRoot,
		SaveButton: ConsentWidgetSaveButton,
		Switch: ConsentWidgetSwitch,
		VendorList: ConsentWidgetVendorList,
	}
);

export {
	ConsentWidgetAcceptAllButton,
	ConsentWidgetAccordion,
	ConsentWidgetAccordionArrow,
	ConsentWidgetAccordionContent,
	ConsentWidgetAccordionItem,
	ConsentWidgetAccordionItems,
	ConsentWidgetAccordionTrigger,
	ConsentWidgetAccordionTriggerInner,
	ConsentWidgetCustomizeButton,
	ConsentWidgetFooter,
	ConsentWidgetFooterSubGroup,
	ConsentWidgetOptOut,
	ConsentWidgetOptOutStatus,
	ConsentWidgetPolicyActions,
	ConsentWidgetRejectButton,
	ConsentWidgetRoot,
	ConsentWidgetSaveButton,
	ConsentWidgetSwitch,
	ConsentWidgetVendorList,
};
export type {
	ConsentWidgetAccordionProps,
	ConsentWidgetVendorListProps,
} from './accordion';
export type { ConsentWidgetButtonProps } from './buttons';
export type {
	ConsentWidgetOptOutProps,
	ConsentWidgetOptOutStatusProps,
} from './opt-out';
export type {
	ConsentWidgetPolicyActionRenderProps,
	ConsentWidgetPolicyActionsProps,
} from './policy-actions';
export type {
	ConsentWidgetProps,
	ConsentWidgetRootProps,
} from './preferences.model';
