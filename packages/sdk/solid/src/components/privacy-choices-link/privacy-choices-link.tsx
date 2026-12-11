import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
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
import { NoticeAtCollectionLink } from './notice-at-collection-link';
import {
	sessionPrivacyChoicesLink,
	sessionPrivacyChoicesRight,
} from './privacy-choices-link.model';

/**
 * How each icon sits beside the label. The legal-links sheet has the same
 * rules, but only the banner, the widget and the dialog load it: a footer
 * link on a page with none of them has no stylesheet, and its icon would
 * rest on the text's baseline, touching the label.
 */
const CHOICEMARK_STYLE: JSX.CSSProperties = {
	'margin-inline-end': '0.25em',
	'vertical-align': 'middle',
};
const OPT_OUT_ICON_STYLE: JSX.CSSProperties = {
	'margin-inline-start': '0.25em',
	'vertical-align': 'middle',
};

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
									style={theme().noStyle ? undefined : CHOICEMARK_STYLE}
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
									style={theme().noStyle ? undefined : OPT_OUT_ICON_STYLE}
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
