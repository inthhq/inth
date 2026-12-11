import type { LegalLinks } from '@inth/sdk/engine';
import styles from '@inth/sdk/ui/styles/components/legal-links';
import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import { sessionLegalLinkEntries } from '@inth/sdk/ui/utils/surface-parts';
import { createMemo, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../../component-hooks/use-translations';
import { useSessionSurface } from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useUIConfig } from '../../use-ui-config';
import { LegalLinkTail } from '../link';

/** Props for {@link InlineLegalLinks}. */
export interface InlineLegalLinksProps {
	/**
	 * Which legal links to show. Left out, or `null`, shows none; a list
	 * shows the links it names.
	 */
	links?: readonly (keyof LegalLinks)[] | null;
	/** The surface the links sit on, which picks their `components.link` part. */
	context: 'banner' | 'dialog' | 'manager';
	/** Each link's test id is `${testIdPrefix}-${key}`. */
	testIdPrefix?: string;
}

/**
 * The policy links after a surface's description, inline: a space first,
 * and a comma inside every link but the last, followed by a space outside
 * it. A link the config gives no `href` is skipped. Under a session the
 * labels are the pack's.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <InlineLegalLinks
 *   links={['privacyPolicy', 'cookiePolicy']}
 *   context="banner"
 *   testIdPrefix="consent-banner-legal-link"
 * />
 * ```
 */
export const InlineLegalLinks: Component<InlineLegalLinksProps> = (props) => {
	const config = useUIConfig();
	const translations = useTranslations();
	const surface = useSessionSurface();
	const entries = createMemo<LegalLinkEntry[]>(() => {
		const current = surface();
		const keys = props.links ? [...props.links] : props.links;
		return current
			? sessionLegalLinkEntries(
					config().legalLinks,
					keys,
					current.text,
					(
						current.session.view as
							| { legalLinks?: Parameters<typeof sessionLegalLinkEntries>[3] }
							| null
							| undefined
					)?.legalLinks
				)
			: resolveLegalLinkEntries(
					config().legalLinks,
					keys,
					translations().legalLinks
				);
	});
	const root = useSlotProps(() => 'legal-links.root');
	const link = useSlotProps(
		() => `link.${props.context}` as const,
		() => ({ baseClass: styles.legalLink })
	);

	return (
		<Show when={entries().length > 0}>
			<span {...root()}>
				{' '}
				<For
					each={entries()}
					keyed={(entry) => entry.key}
				>
					{(entry) => (
						<span>
							<a
								href={entry().href}
								target={entry().target}
								rel={entry().rel}
								{...link()}
								data-testid={
									props.testIdPrefix
										? `${props.testIdPrefix}-${entry().key}`
										: undefined
								}
							>
								{entry().label}
								<LegalLinkTail
									entry={entry()}
									separated={entry().separated}
									opensInNewTab={translations().common.opensInNewTab}
								/>
							</a>
							{entry().separated ? ' ' : ''}
						</span>
					)}
				</For>
			</span>
		</Show>
	);
};
