import type { LegalLinks as LegalLinksType } from '@inth/sdk/engine';
import type { LegalLinksTranslations } from '@inth/sdk/translations';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import styles from '@inth/sdk/ui/styles/components/legal-links';
import {
	legalLinkNewTabCue,
	OPENS_IN_NEW_TAB,
	resolveLegalLinkEntries,
} from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import { useContext, useSyncExternalStore } from 'react';

import { KernelContext } from '~/context';
import { useSessionSurface } from '~/context/session-surface-context';
import { sessionLegalLinkEntries } from '~/context/session-text';
import { useServerSnapshot } from '~/use-server-snapshot';
import { useUIConfig, V3UIConfigContext } from '~/use-ui-config';
import { mergeSlotProps } from '~/utils/merge-slot-props';

const noopSubscribe = () => () => undefined;

export const useLegalLinksConfig = function useLegalLinksConfig():
	| LegalLinksType
	| undefined {
	const v3Config = useContext(V3UIConfigContext);
	return v3Config.legalLinks;
};

const useKernelTranslations = function useKernelTranslations() {
	const kernel = useContext(KernelContext);
	const serverSnapshot = useServerSnapshot(kernel);
	return useSyncExternalStore(
		kernel ? (listener) => kernel.subscribe(listener) : noopSubscribe,
		() => kernel?.getSnapshot().translations ?? null,
		() => serverSnapshot()?.translations ?? null
	);
};

export const useLegalLinkTranslations = function useLegalLinkTranslations():
	| Partial<LegalLinksTranslations>
	| undefined {
	return useKernelTranslations()?.translations?.legalLinks;
};

/**
 * `common.opensInNewTab` in the active language, which a legal link that
 * opens in a new tab reads to screen readers after its label.
 */
export const useOpensInNewTab = function useOpensInNewTab(): string {
	const common = (
		useKernelTranslations()?.translations as
			| { common?: { opensInNewTab?: string } }
			| undefined
	)?.common;
	return common?.opensInNewTab ?? OPENS_IN_NEW_TAB;
};

/**
 * The visually hidden " (opens in a new tab)" after a legal link's label,
 * or nothing for a link that opens in the same tab.
 */
export const LegalLinkNewTabCue = ({
	link,
	opensInNewTab,
	className = surfaceStyles.visuallyHidden,
}: {
	link: LegalLinkEntry;
	opensInNewTab: string;
	className?: string;
}) =>
	link.opensInNewTab ? (
		<span className={className}>{legalLinkNewTabCue(link, opensInNewTab)}</span>
	) : null;

export interface InlineLegalLinksProps {
	/**
	 * Controls which legal links to display.
	 *
	 * - `undefined` (default): Shows no legal links
	 * - `null`: Shows no legal links
	 * - Array of keys: Shows only the specified legal links
	 */
	links?: (keyof LegalLinksType)[] | null;

	context: LegalLinksContext;

	/**
	 * Optional test ID prefix for the links.
	 * Links will have test IDs like `${testIdPrefix}-${type}`
	 */
	testIdPrefix?: string;
}

/**
 * Renders legal links inline with commas and spaces.
 * The comma is part of the link (styled), but the space after is not.
 *
 * @example
 * ```tsx
 * <InlineLegalLinks
 *   links={['privacyPolicy', 'cookiePolicy']}
 *   context="dialog"
 *   testIdPrefix="consent-manager-dialog-legal-link"
 * />
 * ```
 */
export const InlineLegalLinks = ({
	links,
	context,
	testIdPrefix,
}: InlineLegalLinksProps) => {
	const config = useLegalLinksConfig();
	const translations = useLegalLinkTranslations();
	const opensInNewTab = useOpensInNewTab();
	// Contract 2: the labels are the pack's (`link.*`).
	const session = useSessionSurface();
	const entries = session
		? sessionLegalLinkEntries(session, config, links)
		: resolveLegalLinkEntries(config, links, translations);
	const { components } = useUIConfig();
	const rootStyles = mergeSlotProps(components?.['legal-links']?.root, {});
	const linkStyles = mergeSlotProps(components?.link?.[context], {
		baseClassName: styles.legalLink,
	});

	if (entries.length === 0) {
		return null;
	}

	return (
		<span {...rootStyles}>
			{' '}
			{entries.map((link) => (
				<span key={link.key}>
					<a
						href={link.href}
						target={link.target}
						rel={link.rel}
						{...linkStyles}
						data-testid={
							testIdPrefix ? `${testIdPrefix}-${link.key}` : undefined
						}
					>
						{link.label}
						{link.separated &&
							(link.opensInNewTab ? <span aria-hidden="true">,</span> : ',')}
						<LegalLinkNewTabCue
							link={link}
							opensInNewTab={opensInNewTab}
						/>
					</a>
					{link.separated && ' '}
				</span>
			))}
		</span>
	);
};

type LegalLinksContext = 'banner' | 'dialog' | 'manager';
