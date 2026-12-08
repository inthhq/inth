import { optInConsentSurface } from '@inth/sdk/surface-actions';
import {
	resolveOptOutBlockHeading,
	resolveOptOutCopy,
} from '@inth/sdk/surface-state';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import styles from '@inth/sdk/ui/styles/components/consent-widget';
import { resolveOptOutStatusText } from '@inth/sdk/ui/utils';
import type { JSX } from '@solidjs/web';
import { createUniqueId, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../../component-hooks/use-translations';
import { useKernel } from '../../context';
import {
	toSaveUISource,
	useConsentTracking,
} from '../../context/consent-tracking-context';
import {
	useOptOut,
	useOptOutState,
	useResolvedPresentation,
} from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import {
	OptOutConfirmationDescription,
	OptOutConfirmationDetails,
} from '../opt-out-confirmation/parts';

/** Props for {@link ConsentWidgetOptOutStatus}. */
export interface ConsentWidgetOptOutStatusProps extends Omit<
	JSX.HTMLAttributes<HTMLParagraphElement>,
	'children'
> {
	/** Drop the stock class. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * The line that says an opt-out is honored, at the top of the
 * preferences: a `p` with `role="status"`. It renders nothing while no
 * opt-out is held. It takes the `components.manager.optOutStatus` part.
 *
 * It needs an `InthProvider` above it.
 */
export const ConsentWidgetOptOutStatus: Component<
	ConsentWidgetOptOutStatusProps
> = (props) => {
	const optOutState = useOptOutState();
	const translations = useTranslations();
	const theme = useTheme();
	const slot = useSlotProps(
		() => 'manager.optOutStatus',
		() => ({
			baseClass: styles.optOutStatus,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const rest = omit(props, 'class', 'noStyle', 'style');

	return (
		<Show when={optOutState().honored}>
			<p
				{...slot()}
				data-testid="consent-widget-opt-out-status"
				// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- `p[role="status"]` is the element every framework renders here.
				role="status"
				{...rest}
			>
				{resolveOptOutStatusText(
					resolveOptOutCopy(translations()),
					optOutState().via
				)}
			</p>
		</Show>
	);
};

/** Props for {@link ConsentWidgetOptOut}. */
export interface ConsentWidgetOptOutProps extends Omit<
	JSX.HTMLAttributes<HTMLElement>,
	'children'
> {
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * The sale-and-sharing opt-out block at the top of the preferences, under
 * an opt-out policy. It offers a one-step opt-out and, once one is held,
 * its status, receipt and an "Opt back in" link, unless Global Privacy
 * Control holds it.
 *
 * California rules state: "A notification or tool regarding cookies, such
 * as a cookie banner or cookie controls, is not by itself an acceptable
 * method for submitting requests to opt-out of sale/sharing ... An
 * acceptable method for submitting requests to opt-out of sale/sharing
 * must address the sale and sharing of personal information."
 * (11 CCR §7026(a)(4)).
 *
 * Under any other policy it shows only the status line of a held opt-out.
 * It takes the `components.manager.optOut` part.
 *
 * It needs an `InthProvider` above it.
 */
export const ConsentWidgetOptOut: Component<ConsentWidgetOptOutProps> = (
	props
) => {
	const optOutState = useOptOutState();
	const translations = useTranslations();
	const presentation = useResolvedPresentation();
	const optOut = useOptOut();
	const kernel = useKernel();
	const tracking = useConsentTracking();
	const theme = useTheme();
	const headingId = createUniqueId();
	const noStyle = () => Boolean(props.noStyle ?? theme().noStyle);
	const cx = (name: string | undefined) => (noStyle() ? undefined : name);
	const copy = () => resolveOptOutCopy(translations());
	const slot = useSlotProps(
		() => 'manager.optOut',
		() => ({
			baseClass: styles.optOut,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const button = useSlotProps(
		() => 'button.primary',
		() => ({ baseClass: buttonStyles.button, noStyle: noStyle() })
	);
	const rest = omit(props, 'class', 'noStyle', 'style');

	return (
		<Show
			when={optOutState().available}
			fallback={<ConsentWidgetOptOutStatus noStyle={props.noStyle} />}
		>
			<section
				{...slot()}
				data-testid="consent-widget-opt-out"
				{...rest}
				aria-labelledby={headingId}
			>
				<h3
					id={headingId}
					class={cx(styles.optOutHeading)}
					data-testid="consent-widget-opt-out-heading"
				>
					{resolveOptOutBlockHeading(
						translations(),
						optOutState(),
						presentation()?.optOutLink
					)}
				</h3>
				<Show
					when={optOutState().honored}
					fallback={
						<>
							<p
								class={cx(styles.optOutDescription)}
								data-testid="consent-widget-opt-out-description"
							>
								{copy().notOptedOut}
							</p>
							<div class={cx(styles.optOutActions)}>
								<button
									type="button"
									data-mode={noStyle() ? undefined : 'filled'}
									data-size={noStyle() ? undefined : 'small'}
									data-variant={noStyle() ? undefined : 'primary'}
									{...button()}
									data-testid="consent-widget-opt-out-button"
									onClick={() => {
										void optOut({
											uiSource: toSaveUISource(tracking.uiSource),
										});
									}}
								>
									{copy().action}
								</button>
							</div>
						</>
					}
				>
					<ConsentWidgetOptOutStatus noStyle={props.noStyle} />
					<OptOutConfirmationDescription
						id={undefined}
						data-testid="consent-widget-opt-out-description"
						noStyle={props.noStyle}
						slotKey={undefined}
					/>
					<OptOutConfirmationDetails
						data-testid="consent-widget-opt-out-receipt"
						noStyle={props.noStyle}
						recordedAtTestId="consent-widget-opt-out-recorded-at"
						referenceTestId="consent-widget-opt-out-reference"
					/>
					<Show when={optOutState().lock !== 'gpc-active'}>
						<button
							type="button"
							class={cx(styles.optInLink)}
							data-testid="consent-widget-opt-in-link"
							onClick={() => {
								optInConsentSurface(kernel, {
									uiSource: toSaveUISource(tracking.uiSource),
								});
							}}
						>
							{copy().optInLink}
						</button>
					</Show>
				</Show>
			</section>
		</Show>
	);
};
