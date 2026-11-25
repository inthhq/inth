import type {
	ConsentSnapshot,
	LegalLinks,
	PresentationAction,
	PromptPosition,
	PromptVariant,
} from '@inth/sdk-core';
import type { LegalLinksTranslations } from '@inth/sdk-translations';
import type { SurfaceRowView } from '@inth/sdk-ui/utils/envelope-controller';
import { resolveLegalLinkEntries } from '@inth/sdk-ui/utils/legal-links';

import { classes } from '../generated/styles';
import type { ConsentClient } from '../types';
import { h } from './dom';
import type { SlotApplier } from './slots';

/** What every surface renders against. */
export interface SurfaceContext {
	/** The client whose kernel drives the surface. */
	client: ConsentClient;
	/** The `.inth-theme-root` element surfaces append to. */
	root: HTMLElement;
	/** Ship the DOM without class names. */
	noStyle: boolean;
	/** Skip enter and exit transitions. */
	disableAnimation: boolean;
	/** The site's legal links, if configured. */
	legalLinks: LegalLinks | undefined;
	/** Marks an element as a `theme.slots` part and applies its overrides. */
	slot: SlotApplier;
	/** Contract 2: the surfaces render from the session's envelope. */
	session?: SessionSurfaces;
}

/** Footer actions and labels one envelope layer renders with. */
export interface SessionFooter {
	actionGroups: PresentationAction[][];
	orderedActions: PresentationAction[];
	primaryActions: PresentationAction[];
	/** The text for an action's control, when the server sent one. */
	label: (action: PresentationAction) => string | undefined;
	onAction: (action: PresentationAction, ctx: SurfaceContext) => void;
	/** Links, status lines and panels rendered after the footer. */
	extras: (ctx: SurfaceContext) => HTMLElement[];
	/** Binds the rendered controls and observes delivery; returns a cleanup. */
	attach: (root: HTMLElement) => () => void;
}

export interface SessionBanner extends SessionFooter {
	/** Only the persistent links: the first layer was answered (§4.2). */
	linksOnly: boolean;
	title: string | undefined;
	description: string | undefined;
	variant: PromptVariant;
	position: PromptPosition;
}

/** A preference row: a switch, with nested rows under it. */
export type SessionRow = SurfaceRowView;

export interface SessionPreferences extends SessionFooter {
	rows: readonly SessionRow[];
	toggle: (id: string, value: boolean) => void;
}

/** What `createSessionSurfaces` gives the stock surfaces. */
export interface SessionSurfaces {
	subscribe: (listener: () => void) => () => void;
	/** Changes whenever what a surface shows changes. */
	key: () => string;
	/** `null` while no first layer is due. */
	banner: () => SessionBanner | null;
	preferences: () => SessionPreferences | null;
	/** The persistent settings trigger, present when the envelope offers it. */
	trigger: () => { attach: (element: HTMLElement) => () => void } | null;
}

/** A mounted surface. */
export interface Surface {
	/** Reconcile the DOM with a snapshot. */
	sync: (snapshot: ConsentSnapshot) => void;
	/** Remove the surface and release listeners. */
	destroy: () => void;
}

/** What {@link renderLegalLinks} needs. */
export interface LegalLinksParams {
	/** Which links to render; `null` or empty renders none. */
	keys: (keyof LegalLinks)[] | null | undefined;
	/** The configured links. */
	legalLinks: LegalLinks | undefined;
	/** Translated labels, used when a link carries none of its own. */
	labels: Partial<LegalLinksTranslations>;
	/** Prefix for each link's test id. */
	testIdPrefix: string;
	/** Ship the DOM without class names. */
	noStyle: boolean;
}

/**
 * Render the inline legal links a surface shows after its description.
 *
 * Matches the React banner's `InlineLegalLinks`: a space first, then each
 * link, with a comma inside every link but the last and a space after it.
 *
 * @returns A wrapper holding the links, or nothing when there are none.
 */
export const renderLegalLinks = function renderLegalLinks(
	params: LegalLinksParams
): HTMLElement[] {
	const entries = resolveLegalLinkEntries(
		params.legalLinks,
		params.keys,
		params.labels
	);
	if (entries.length === 0) {
		return [];
	}
	return [
		h(
			'span',
			{},
			' ',
			...entries.map((link) =>
				h(
					'span',
					{},
					h(
						'a',
						{
							class: params.noStyle ? '' : classes.legalLinks.legalLink,
							'data-testid': `${params.testIdPrefix}-${link.key}`,
							href: link.href,
							rel: link.rel,
							target: link.target,
						},
						link.separated ? `${link.label},` : link.label
					),
					link.separated ? ' ' : null
				)
			)
		),
	];
};
