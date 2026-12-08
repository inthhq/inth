/**
 * The widget's category list: the accordion, its rows and the parts a
 * custom list composes.
 */
import type { AllConsentNames, ConsentType } from '@inth/sdk/engine';
import {
	consentTypes,
	resolveCategoryOptOutLock,
	resolveCategoryTitle,
	resolveOptOutCopy,
} from '@inth/sdk/surface-state';
import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
import type { JSX } from '@solidjs/web';
import { createMemo, For, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../../component-hooks/use-translations';
import { useConsentDraft } from '../../draft';
import { useSessionSurface, useSnapshot } from '../../hooks';
import { useTheme } from '../../hooks/use-theme';
import { PreferenceItemContent } from '../../primitives/preference-item/preference-item-content';
import { PreferenceItemControl } from '../../primitives/preference-item/preference-item-control';
import { PreferenceItemHeader } from '../../primitives/preference-item/preference-item-header';
import { PreferenceItemLeading } from '../../primitives/preference-item/preference-item-leading';
import { PreferenceItemRoot } from '../../primitives/preference-item/preference-item-root';
import type { PreferenceItemRootProps } from '../../primitives/preference-item/preference-item-root';
import { PreferenceItemTitle } from '../../primitives/preference-item/preference-item-title';
import { PreferenceItemTrigger } from '../../primitives/preference-item/preference-item-trigger';
import { SwitchRoot } from '../../primitives/switch/switch-root';
import { SessionRow } from '../../session/session-row';
import { Box } from '../box';
import type { BoxProps } from '../box';
import { AccordionContext, useAccordionContext } from './accordion-context';
import type { AccordionContextValue } from './accordion-context';

/** The row that holds an item's trigger and its switch. */
export const ConsentWidgetAccordionTrigger: Component<BoxProps> = (props) => (
	<Box
		baseClass={accordionStyles.triggerRow}
		{...props}
	/>
);

/** The button that shows and hides an item's description. */
export const ConsentWidgetAccordionTriggerInner = PreferenceItemTrigger;
/** An item's description, shown while the item is open. */
export const ConsentWidgetAccordionContent = PreferenceItemContent;
/** The slot for an item's open and close icon. */
export const ConsentWidgetAccordionArrow = PreferenceItemLeading;
/** A category's on/off switch. */
export const ConsentWidgetSwitch = SwitchRoot;

/** Props for {@link ConsentWidgetAccordion}. */
export interface ConsentWidgetAccordionProps extends Omit<BoxProps, 'slotKey'> {
	/** Called with the open item, or the open items of a `multiple` list. */
	onValueChange?: (value: string | string[]) => void;
	/**
	 * Whether one item or several can be open.
	 *
	 * @defaultValue 'multiple'
	 */
	type?: 'multiple' | 'single';
	/** The open item, or the open items. */
	value?: string | string[];
}

const normalizeValue = function normalizeValue(
	value: string | string[] | undefined
): readonly string[] {
	if (Array.isArray(value)) {
		return value;
	}
	return value ? [value] : [];
};

/**
 * The widget's category list. The caller holds which items are open:
 * `value` and `onValueChange`. It takes the `components.accordion.root`
 * part.
 *
 * @example
 * ```tsx
 * <ConsentWidget.Accordion type="single" value={open()} onValueChange={setOpen}>
 *   <ConsentWidget.AccordionItems />
 * </ConsentWidget.Accordion>
 * ```
 */
export const ConsentWidgetAccordion: Component<ConsentWidgetAccordionProps> = (
	props
) => {
	const theme = useTheme();
	const openValues = createMemo(() => normalizeValue(props.value));
	const context: AccordionContextValue = {
		noStyle: () => props.noStyle ?? theme().noStyle,
		onToggleItem: (item, open) => {
			if (props.type === 'single') {
				props.onValueChange?.(open ? item : '');
				return;
			}
			props.onValueChange?.(
				open
					? [...new Set([...openValues(), item])]
					: openValues().filter((value) => value !== item)
			);
		},
		openValues,
	};
	const rest = omit(props, 'children', 'onValueChange', 'type', 'value');

	return (
		<AccordionContext value={context}>
			<Box
				data-testid="consent-widget-accordion"
				slotKey="accordion.root"
				baseClass={accordionStyles.list}
				{...rest}
			>
				{props.children}
			</Box>
		</AccordionContext>
	);
};

// No title: the icon is decorative, and a title would join the trigger's
// text content in tooling that reads it.
const ToggleIcon: Component<{ path: string }> = (props) => (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-linecap="round"
		stroke-linejoin="round"
		stroke-width="2"
		aria-hidden="true"
	>
		<path d={props.path} />
	</svg>
);

interface AccordionRowProps {
	consent: ConsentType;
	title: string;
	description: string;
	gpcLocked: boolean;
	restrictionReason: string | null;
}

/** One category row of a page without a session. */
const AccordionRow: Component<AccordionRowProps> = (props) => {
	const draft = useConsentDraft();
	const accordion = useAccordionContext();
	const cx = (name: string | undefined) =>
		accordion.noStyle() ? undefined : name;
	const name = () => props.consent.name;
	const open = () => accordion.openValues().includes(name());

	return (
		<PreferenceItemRoot
			class={cx(accordionStyles.item)}
			data-testid={`consent-widget-accordion-item-${name()}`}
			noStyle
			onOpenChange={(next) => accordion.onToggleItem(name(), next)}
			open={open()}
			slotKey="accordion-item.root"
		>
			<ConsentWidgetAccordionTrigger slotKey="accordion.triggerRow">
				{/* The test id names the button, not the row that holds it, so
				    it means the same element in every framework. */}
				<ConsentWidgetAccordionTriggerInner
					class={cx(accordionStyles.trigger)}
					data-testid={`consent-widget-accordion-trigger-${name()}`}
					noStyle
					slotKey="accordion-item.trigger"
				>
					<ConsentWidgetAccordionArrow
						class={cx(accordionStyles.arrow)}
						data-testid={`consent-widget-accordion-arrow-${name()}`}
						noStyle
						slotKey="accordion.arrow"
					>
						{/* Decorative: the trigger's name is the category title and
						    `aria-expanded` carries the state. */}
						<Show
							when={open()}
							fallback={<ToggleIcon path="M5 12h14M12 5v14" />}
						>
							<ToggleIcon path="M5 12h14" />
						</Show>
					</ConsentWidgetAccordionArrow>
					<PreferenceItemHeader
						noStyle
						slotKey="accordion.header"
					>
						<PreferenceItemTitle
							class={cx(accordionStyles.title)}
							noStyle
							slotKey="accordion.title"
						>
							{props.title}
						</PreferenceItemTitle>
					</PreferenceItemHeader>
				</ConsentWidgetAccordionTriggerInner>
				<PreferenceItemControl
					class={cx(accordionStyles.control)}
					noStyle
					slotKey="accordion.control"
				>
					<ConsentWidgetSwitch
						aria-label={props.title}
						checked={draft().values[name()]}
						aria-describedby={
							props.restrictionReason ? `inth-restriction-${name()}` : undefined
						}
						onCheckedChange={(value) => draft().set(name(), value)}
						disabled={Boolean(props.consent.disabled) || props.gpcLocked}
						size="small"
						data-testid={`consent-widget-switch-${name()}`}
					/>
				</PreferenceItemControl>
			</ConsentWidgetAccordionTrigger>
			<Show when={props.restrictionReason}>
				<output
					class={cx(accordionStyles.restriction)}
					data-testid={`consent-widget-restriction-${name()}`}
					id={`inth-restriction-${name()}`}
				>
					{props.restrictionReason}
				</output>
			</Show>
			<ConsentWidgetAccordionContent
				class={cx(accordionStyles.content)}
				data-testid={`consent-widget-accordion-content-${name()}`}
				innerClass={cx(accordionStyles.contentInner)}
				innerSlotKey="accordion.contentInner"
				slotKey="accordion-item.content"
				viewportClass={cx(accordionStyles.contentViewport)}
				viewportSlotKey="accordion.contentViewport"
			>
				{props.description}
			</ConsentWidgetAccordionContent>
		</PreferenceItemRoot>
	);
};

/**
 * The rows of the category list. Under a session, one row per envelope
 * switch, with its note and nested switches; a press stages the switch in
 * the draft that Save commits. Without one, one row per category the
 * draft displays.
 *
 * It needs a `ConsentWidget.Accordion` and an `InthProvider` above it.
 */
export const ConsentWidgetAccordionItems: Component = () => {
	const surface = useSessionSurface();
	const accordion = useAccordionContext();
	const draft = useConsentDraft();
	const snapshot = useSnapshot();
	const translations = useTranslations();
	// The draft's list, in its order, so every framework lists the same rows
	// in the same order.
	const consents = createMemo(() =>
		draft().displayedCategories.flatMap((name) =>
			consentTypes.filter((type) => type.name === name)
		)
	);
	const lockOf = (name: AllConsentNames) =>
		resolveCategoryOptOutLock(snapshot(), name);
	const restrictionReasonFor = (name: AllConsentNames): string | null => {
		if (name === 'necessary') {
			return null;
		}
		const lock = lockOf(name);
		const copy = resolveOptOutCopy(translations());
		if (lock === 'gpc-active') {
			return copy.lockedByGpc;
		}
		if (lock === 'held-by-account') {
			return copy.lockedByAccount;
		}
		const decision = snapshot().explicitChoice?.categories[name];
		const reasons = snapshot().restrictions[name];
		return decision?.value === true &&
			reasons?.some((reason) => reason !== 'opt-out')
			? 'Your saved choice is restricted by the current privacy settings.'
			: null;
	};

	return (
		<Show
			when={surface()}
			fallback={
				<For each={consents()}>
					{(consent) => (
						<AccordionRow
							consent={consent}
							description={
								translations().consentTypes[consent.name]?.description ??
								consent.description
							}
							gpcLocked={lockOf(consent.name) === 'gpc-active'}
							restrictionReason={restrictionReasonFor(consent.name)}
							title={resolveCategoryTitle(translations(), consent.name)}
						/>
					)}
				</For>
			}
		>
			{(current) => (
				<For
					each={current().rowViews}
					keyed={(row) => row.id}
				>
					{(row) => (
						<SessionRow
							row={row()}
							noStyle={accordion.noStyle()}
							Trigger={ConsentWidgetAccordionTrigger}
							Switch={ConsentWidgetSwitch}
						/>
					)}
				</For>
			)}
		</Show>
	);
};

/** One item of a custom category list, with the stock item class. */
export const ConsentWidgetAccordionItem: Component<PreferenceItemRootProps> = (
	props
) => {
	const rest = omit(props, 'class');

	return (
		<PreferenceItemRoot
			class={[accordionStyles.item, props.class]}
			noStyle
			{...rest}
		/>
	);
};

/** Props for {@link ConsentWidgetVendorList}. */
export interface ConsentWidgetVendorListProps {
	category: AllConsentNames;
	hideHint?: boolean;
	noStyle?: boolean;
}

/**
 * Kept so `ConsentWidget.VendorList` resolves. Under a session the rows
 * draw a category's services themselves, from the envelope, so it renders
 * nothing.
 */
export const ConsentWidgetVendorList = (
	_props: ConsentWidgetVendorListProps
): JSX.Element => null;
