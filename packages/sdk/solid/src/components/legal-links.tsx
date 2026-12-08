import type { ConsentLegalLinkKey } from '@inth/sdk/schema/config';
import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
import { createMemo, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../component-hooks/use-translations';
import { useSlotProps } from '../hooks/use-slot-props';
import { useUIConfig } from '../use-ui-config';
import { ConsentLink } from './link';

/** Props for {@link ConsentLegalLinks}. */
export interface ConsentLegalLinksProps {
	/** The surface the links sit on, which picks their `components.link` part. */
	context: 'banner' | 'dialog' | 'manager';
	/** The links to show, in order. */
	links: readonly ConsentLegalLinkKey[];
}

/**
 * Policy links inline after a description, for a custom consent UI: a
 * space first, and a comma inside every link but the last, followed by a
 * space outside it. A link the provider's `legalLinks` gives no `href` is
 * skipped.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentLegalLinks context="banner" links={['privacyPolicy', 'cookiePolicy']} />
 * ```
 */
export const ConsentLegalLinks: Component<ConsentLegalLinksProps> = (props) => {
	const config = useUIConfig();
	const translations = useTranslations();
	const entries = createMemo(() =>
		resolveLegalLinkEntries(
			config().legalLinks,
			[...props.links],
			translations().legalLinks
		)
	);
	const root = useSlotProps(() => 'legal-links.root');

	return (
		<Show when={entries().length > 0}>
			<span
				{...root()}
				data-testid="consent-legal-links"
			>
				{' '}
				<For
					each={entries()}
					keyed={(entry) => entry.key}
				>
					{(entry) => (
						<span>
							<ConsentLink
								context={props.context}
								link={entry().key}
							>
								{entry().label}
								{entry().separated ? ',' : ''}
							</ConsentLink>
							{entry().separated ? ' ' : ''}
						</span>
					)}
				</For>
			</span>
		</Show>
	);
};
