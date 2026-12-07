'use client';

/**
 * Contract 2 takes every word a stock component shows from the policy
 * pack's wording (impl/sdk.md §5): host text props and the SDK's own copy
 * never replace it. These helpers keep that rule in one place for the stock
 * components, which also render contract 1, so they import nothing from
 * the session's renderers.
 */

import type { LegalLinks } from '@inth/sdk/engine';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import { sessionLegalLinkEntries as resolveSessionLegalLinkEntries } from '@inth/sdk/ui/utils/surface-parts';

import type { SessionSurface } from './session-surface-context';

export const sessionLegalLinkEntries = function sessionLegalLinkEntries(
	surface: SessionSurface,
	links: LegalLinks | undefined,
	keys: readonly (keyof LegalLinks)[] | null | undefined
): LegalLinkEntry[] {
	return resolveSessionLegalLinkEntries(
		links,
		keys,
		surface.text,
		surface.session.view?.legalLinks
	);
};
