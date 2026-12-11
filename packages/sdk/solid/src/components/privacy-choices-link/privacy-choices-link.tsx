import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import * as partsSheet from '@inth/sdk/ui/styles/sheets/parts';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { rightExercised } from '@inth/sdk/ui/utils/envelope-surface';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import type { JSX } from '@solidjs/web';
import { createMemo, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSessionSurface } from '../../hooks';
import { useTheme } from '../../hooks/use-theme';
import { callHandler } from '../../primitives/dom-props';
import { useSessionRefs } from '../../session/element-refs';
import { ConsentOptOutIcon } from '../opt-out-icon';
import { ChoiceButton } from '../parts/choice-button';
import type { ChoiceButtonProps } from '../parts/choice-button';
import { ConsentPrivacyChoicesIcon } from '../privacy-choices-icon';
import { SurfaceStyles } from '../prompt/surface-styles';
import type { SurfaceStyleSheet } from '../prompt/surface-styles';
import { NoticeAtCollectionLink } from './notice-at-collection-link';
import {
	sessionPrivacyChoicesLink,
	sessionPrivacyChoicesRight,
} from './privacy-choices-link.model';

/**
 * The theme tokens and the legal-link rules that size each icon, centre it
 * on the label and space it from the label. Only the widget, the
 * confirmations and the IAB banner render them, so a footer link on a page
 * with none of those renders them itself.
 */
const LINK_SHEETS: readonly SurfaceStyleSheet[] = [tokensSheet, partsSheet];

/** Props for {@link PrivacyChoicesLink}. */
export type PrivacyChoicesLinkProps = Omit<
	ChoiceButtonProps,
	'action' | 'children' | 'variant'
>;

/**
 * The footer link for privacy choices and US state opt-out regions. The
 * active policy supplies its text. Where a right asks for it the link
 * carries California's opt-out icon, and the choicemark everywhere else.
 * When it shows a right's title, such as California's "Do Not Sell or
 * Share My Personal Information", a press exercises that right as the persistent link does and shows its status.
 * Otherwise a press opens the preferences. It renders nothing where the
 * policy offers no choice.
 *
 * It is unstyled by default, so it takes the footer's own link style;
 * `noStyle={false}` gives it the stock button look.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <footer>
 *   <PrivacyChoicesLink class="footer-link" />
 * </footer>
 * ```
 */
export const PrivacyChoicesLink: Component<PrivacyChoicesLinkProps> = (
	props
) => {
	const theme = useTheme();
	const surface = useSessionSurface();
	const refs = useSessionRefs();
	const link = createMemo(() => {
		const current = surface();
		return current ? sessionPrivacyChoicesLink(current) : null;
	});
	// The right the label names: the link exercises it, as the persistent
	// link with the same title does, instead of opening the preferences.
	const right = createMemo(() => {
		const current = surface();
		return current ? sessionPrivacyChoicesRight(current) : null;
	});
	const signal = createMemo(() => surface()?.persistent.signalStatus ?? null);
	const signalLabel = createMemo(() => {
		const current = surface();
		const control = signal();
		return current && control ? current.text.labelOf(control) : null;
	});
	const signalRef = refs.bind(() => signal()?.id);
	const rest = omit(props, 'noStyle', 'onClick');
	const exercised = () => {
		const pressed = right();
		return pressed !== null && rightExercised(pressed);
	};
	const onClick: JSX.EventHandler<HTMLButtonElement, MouseEvent> = (event) => {
		callHandler(props.onClick, event);
		const current = surface();
		const pressed = right();
		if (event.defaultPrevented || !(current && pressed)) {
			return;
		}
		event.preventDefault();
		current.persistent.actions.pressRight(pressed.id, current.host);
	};

	return (
		<>
			<Show when={link()}>
				{(shown) => (
					<>
						<SurfaceStyles
							noStyle={theme().noStyle}
							sheets={LINK_SHEETS}
						/>
						<ChoiceButton
							action="open-consent-dialog"
							noStyle={props.noStyle ?? true}
							data-testid="privacy-choices-link"
							{...rest}
							onClick={onClick}
						>
							{/* The choicemark leads the label outside California;
							California's opt-out icon follows it where a right asks for it. */}
							<Show when={!shown().icon}>
								<ConsentPrivacyChoicesIcon
									class={
										theme().noStyle
											? undefined
											: legalLinkStyles.privacyChoicesIcon
									}
									data-testid="privacy-choices-icon"
									height={theme().noStyle ? undefined : 18}
									width={theme().noStyle ? undefined : 18}
								/>
							</Show>
							{shown().label}
							<Show when={shown().icon}>
								<ConsentOptOutIcon
									class={
										theme().noStyle ? undefined : legalLinkStyles.optOutIcon
									}
									sized={!theme().noStyle}
								/>
							</Show>
						</ChoiceButton>
						<Show when={exercised()}>
							<output data-testid="privacy-choices-link-status">
								{' '}
								{surface()?.exercisedText}
							</output>
						</Show>
					</>
				)}
			</Show>
			<NoticeAtCollectionLink class={props.class} />
			<Show when={signal()}>
				{(control) => (
					<output
						ref={signalRef}
						data-inth-control={control().id}
						data-testid="consent-control-signal-status"
					>
						<Show
							when={
								signalLabel() &&
								surface() &&
								signalLabel()?.lang !== surface()?.text.language
							}
							fallback={signalLabel()?.text ?? ''}
						>
							<span
								lang={signalLabel()?.lang}
								dir={getTextDirection(signalLabel()?.lang ?? 'en')}
							>
								{signalLabel()?.text ?? ''}
							</span>
						</Show>
					</output>
				)}
			</Show>
		</>
	);
};
