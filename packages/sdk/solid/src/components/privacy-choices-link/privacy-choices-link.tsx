import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { createMemo, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSessionSurface } from '../../hooks';
import { useTheme } from '../../hooks/use-theme';
import { ConsentOptOutIcon } from '../opt-out-icon';
import { ChoiceButton } from '../parts/choice-button';
import type { ChoiceButtonProps } from '../parts/choice-button';
import { sessionPrivacyChoicesLink } from './privacy-choices-link.model';

/** Props for {@link PrivacyChoicesLink}. */
export type PrivacyChoicesLinkProps = Omit<
	ChoiceButtonProps,
	'action' | 'children' | 'variant'
>;

/**
 * The footer link that opens the preference center, for privacy choices
 * and US state opt-out regions. The active policy supplies its text and,
 * where a right asks for it, the California opt-out icon. A press opens
 * the preferences and records nothing by itself. It renders nothing where
 * the policy offers no choice.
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
	const link = createMemo(() => {
		const current = surface();
		return current ? sessionPrivacyChoicesLink(current) : null;
	});
	const rest = omit(props, 'noStyle');

	return (
		<Show when={link()}>
			{(shown) => (
				<ChoiceButton
					action="open-consent-dialog"
					noStyle={props.noStyle ?? true}
					data-testid="privacy-choices-link"
					{...rest}
				>
					{shown().label}
					<Show when={shown().icon}>
						<ConsentOptOutIcon
							class={theme().noStyle ? undefined : legalLinkStyles.optOutIcon}
							sized={!theme().noStyle}
						/>
					</Show>
				</ChoiceButton>
			)}
		</Show>
	);
};
