/**
 * Contract 2: the legal links a stock surface shows, labelled with the
 * pack's text (`link.privacy-policy`, `link.cookie-policy`), at the URLs
 * the session's `/init` gives (`legalLinks`), else the host's. A link the
 * pack has no slot for is left out, and a label set on the link in code is
 * ignored: under a session every word comes from the pack.
 */
import type { LegalLinks } from '@inth/sdk/engine';
import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import type { SurfaceText } from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';

/** The pack slot each legal link takes its text from. */
export const LEGAL_LINK_SLOTS: Partial<Record<keyof LegalLinks, SurfaceSlot>> =
	{
		cookiePolicy: 'link.cookie-policy',
		privacyPolicy: 'link.privacy-policy',
	};

/**
 * The legal links to render under a session, in `keys`' order, each with
 * the pack's label.
 *
 * @internal
 */
export const sessionLegalLinkEntries = function sessionLegalLinkEntries(
	links: LegalLinks | undefined,
	keys: readonly (keyof LegalLinks)[] | null | undefined,
	text: Pick<SurfaceText, 'ui'>,
	urls: Readonly<Record<string, string>> = {}
): LegalLinkEntry[] {
	const slotted = keys?.filter((key) => LEGAL_LINK_SLOTS[key] !== undefined);
	const bare = Object.fromEntries(
		[...new Set([...Object.keys(links ?? {}), ...Object.keys(urls)])].map(
			(key) => {
				const link = links?.[key as keyof LegalLinks];
				const href = urls[key] ?? link?.href;
				return [key, link || href ? { ...link, href, label: undefined } : link];
			}
		)
	) as LegalLinks;
	return resolveLegalLinkEntries(bare, slotted).map((entry) => ({
		...entry,
		label: text.ui(LEGAL_LINK_SLOTS[entry.key] as SurfaceSlot),
	}));
};
