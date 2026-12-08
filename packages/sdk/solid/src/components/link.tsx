import type { ConsentLegalLinkKey } from '@inth/sdk/schema/config';
import styles from '@inth/sdk/ui/styles/components/legal-links';
import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
import type { JSX } from '@solidjs/web';
import { children, createMemo, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../component-hooks/use-translations';
import { useSlotProps } from '../hooks/use-slot-props';
import { useUIConfig } from '../use-ui-config';

/** Props for {@link ConsentLink}. */
export interface ConsentLinkProps {
	/** The surface the link sits on, which picks its `components.link` part. */
	context: 'banner' | 'dialog' | 'manager';
	/** Overrides the provider's `legalLinks` URL for this link. */
	href?: string;
	/** Which policy the link opens. */
	link: ConsentLegalLinkKey;
	/** The link's text. Defaults to the translated label. */
	children?: JSX.Element;
}

/**
 * One policy link, for a custom consent UI: its URL from the provider's
 * `legalLinks` and its label from the active translations. A link with no
 * `href`, passed or in the config, renders nothing.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentLink context="banner" link="privacyPolicy" />
 * ```
 */
export const ConsentLink: Component<ConsentLinkProps> = (props) => {
	const config = useUIConfig();
	const translations = useTranslations();
	const entry = createMemo(() => {
		const configured = config().legalLinks?.[props.link];
		const href = props.href ?? configured?.href;
		return href
			? resolveLegalLinkEntries(
					{ [props.link]: { ...configured, href } },
					[props.link],
					translations().legalLinks
				)[0]
			: undefined;
	});
	const slot = useSlotProps(
		() => `link.${props.context}` as const,
		() => ({ baseClass: styles.legalLink })
	);
	const own = children(() => props.children);

	return (
		<Show when={entry()}>
			{(resolved) => (
				<a
					{...slot()}
					href={resolved().href}
					target={resolved().target}
					rel={resolved().rel}
					data-testid={
						props.context === 'banner'
							? `consent-banner-legal-link-${props.link}`
							: `consent-dialog-legal-link-${props.link}`
					}
				>
					{own() ?? resolved().label}
				</a>
			)}
		</Show>
	);
};
