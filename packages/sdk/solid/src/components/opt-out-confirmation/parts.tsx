/**
 * The parts of the opt-out confirmation that only show text or lay out
 * other parts: card, header, title, status, description, receipt details
 * and footer.
 */
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import {
	resolveOptOutCopy,
	resolveOptOutLink,
	resolveOptOutReceiptSentence,
} from '@inth/sdk/surface-state';
import styles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
import {
	formatOptOutRecordedAt,
	resolveOptOutStatusText,
} from '@inth/sdk/ui/utils';
import type { JSX } from '@solidjs/web';
import { children, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../../component-hooks/use-translations';
import { useOptOutState, useResolvedPresentation } from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { useTranslationLanguage } from '../../hooks/use-translation-language';
import { Box } from '../box';
import type { BoxProps } from '../box';

/** Props for a layout part of the opt-out confirmation. */
export type OptOutConfirmationBoxProps = Omit<BoxProps, 'slotKey'>;

/** The confirmation's card. It takes the `opt-out-confirmation.card` part. */
export const OptOutConfirmationCard: Component<OptOutConfirmationBoxProps> = (
	props
) => (
	<Box
		baseClass={styles.card}
		data-testid="opt-out-confirmation-card"
		slotKey="opt-out-confirmation.card"
		tabindex={-1}
		{...props}
	/>
);

/** The card's header. It takes the `opt-out-confirmation.header` part. */
export const OptOutConfirmationHeader: Component<OptOutConfirmationBoxProps> = (
	props
) => (
	<Box
		baseClass={styles.header}
		data-testid="opt-out-confirmation-header"
		slotKey="opt-out-confirmation.header"
		{...props}
	/>
);

/** The card's footer. It takes the `opt-out-confirmation.footer` part. */
export const OptOutConfirmationFooter: Component<OptOutConfirmationBoxProps> = (
	props
) => (
	<Box
		baseClass={styles.footer}
		data-testid="opt-out-confirmation-footer"
		slotKey="opt-out-confirmation.footer"
		{...props}
	/>
);

/** Props for a text part of the opt-out confirmation. */
export interface OptOutConfirmationTextProps<
	Target extends HTMLElement,
> extends JSX.HTMLAttributes<Target> {
	/** Drop the stock class. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * The confirmation's title, an `h2`: its children, or the opt-out link's
 * label. It takes the `opt-out-confirmation.title` part.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationTitle: Component<
	OptOutConfirmationTextProps<HTMLHeadingElement>
> = (props) => {
	const theme = useTheme();
	const translations = useTranslations();
	const presentation = useResolvedPresentation();
	const slot = useSlotProps(
		() => 'opt-out-confirmation.title',
		() => ({
			baseClass: styles.title,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const own = children(() => props.children);
	const rest = omit(props, 'children', 'class', 'noStyle', 'style');

	return (
		<h2
			{...slot()}
			data-testid="opt-out-confirmation-title"
			id="opt-out-confirmation-title"
			{...rest}
		>
			{own() ??
				resolveOptOutLink(translations(), presentation()?.optOutLink).label}
		</h2>
	);
};

/**
 * The line that says the opt-out is honored, a `p` with `role="status"`:
 * its children, or the wording for a request or a browser signal. It takes
 * the `opt-out-confirmation.status` part.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationStatus: Component<
	OptOutConfirmationTextProps<HTMLParagraphElement>
> = (props) => {
	const theme = useTheme();
	const translations = useTranslations();
	const optOutState = useOptOutState();
	const slot = useSlotProps(
		() => 'opt-out-confirmation.status',
		() => ({
			baseClass: styles.status,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const own = children(() => props.children);
	const rest = omit(props, 'children', 'class', 'noStyle', 'style');

	return (
		<p
			{...slot()}
			data-testid="opt-out-confirmation-status"
			// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- `p[role="status"]` is the element every framework renders here.
			role="status"
			{...rest}
		>
			{own() ??
				resolveOptOutStatusText(
					resolveOptOutCopy(translations()),
					optOutState().via
				)}
		</p>
	);
};

/** Props for {@link OptOutConfirmationDescription}. */
export interface OptOutConfirmationDescriptionProps extends OptOutConfirmationTextProps<HTMLParagraphElement> {
	/**
	 * The `components` part the paragraph takes. Defaults to
	 * `opt-out-confirmation.description`; pass `undefined` for none.
	 */
	slotKey?: ConsentComponentSlotKey | undefined;
}

/**
 * The sentence that says what the opt-out covers, a `p`: its children, or
 * the receipt sentence. Passing `id` or `slotKey` as `undefined` leaves
 * that default out, as the widget's opt-out block does.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationDescription: Component<
	OptOutConfirmationDescriptionProps
> = (props) => {
	const theme = useTheme();
	const translations = useTranslations();
	const receipt = useOptOutState();
	const slot = useSlotProps(
		() =>
			'slotKey' in props ? props.slotKey : 'opt-out-confirmation.description',
		() => ({
			baseClass: styles.description,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const own = children(() => props.children);
	const rest = omit(props, 'children', 'class', 'noStyle', 'slotKey', 'style');

	return (
		<p
			{...slot()}
			data-testid="opt-out-confirmation-description"
			id="opt-out-confirmation-description"
			{...rest}
		>
			{own() ?? resolveOptOutReceiptSentence(translations(), receipt())}
		</p>
	);
};

/** Props for {@link OptOutConfirmationDetails}. */
export interface OptOutConfirmationDetailsProps extends JSX.HTMLAttributes<HTMLDListElement> {
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
	/** Test id of the recorded time. */
	recordedAtTestId?: string;
	/** Test id of the receipt reference. */
	referenceTestId?: string;
}

/**
 * The opt-out receipt: when it was recorded and its local reference. It
 * renders nothing while the receipt has neither.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationDetails: Component<
	OptOutConfirmationDetailsProps
> = (props) => {
	const receipt = useOptOutState();
	const translations = useTranslations();
	const language = useTranslationLanguage();
	const theme = useTheme();
	const copy = () => resolveOptOutCopy(translations());
	const noStyle = () => Boolean(props.noStyle ?? theme().noStyle);
	const cx = (name: string | undefined) => (noStyle() ? undefined : name);
	const rest = omit(
		props,
		'class',
		'noStyle',
		'recordedAtTestId',
		'referenceTestId'
	);

	return (
		<Show when={receipt().at !== null || receipt().reference !== null}>
			<dl
				class={[cx(styles.receipt), props.class]}
				data-testid="opt-out-confirmation-receipt"
				{...rest}
			>
				<Show when={receipt().at}>
					{(at) => (
						<div class={cx(styles.receiptRow)}>
							<dt class={cx(styles.receiptLabel)}>{copy().recordedLabel}</dt>
							<dd class={cx(styles.receiptValue)}>
								<time
									datetime={new Date(at()).toISOString()}
									data-testid={
										props.recordedAtTestId ?? 'opt-out-confirmation-recorded-at'
									}
								>
									{formatOptOutRecordedAt(at(), language())}
								</time>
							</dd>
						</div>
					)}
				</Show>
				<Show when={receipt().reference}>
					{(reference) => (
						<div class={cx(styles.receiptRow)}>
							<dt class={cx(styles.receiptLabel)}>{copy().referenceLabel}</dt>
							<dd class={cx(styles.receiptValue)}>
								<code
									class={cx(styles.reference)}
									data-testid={
										props.referenceTestId ?? 'opt-out-confirmation-reference'
									}
								>
									{reference()}
								</code>
							</dd>
						</div>
					)}
				</Show>
			</dl>
		</Show>
	);
};
