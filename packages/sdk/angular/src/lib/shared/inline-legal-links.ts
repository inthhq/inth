import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
} from '@angular/core';
import type { LegalLinks } from '@inth/sdk/engine';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
// The tag sheet's class map carries `visuallyHidden` without the prompt's
// `consent-surface` map, which loads on demand.
import { classes as hiddenClasses } from '@inth/sdk/ui/styles/sheets/branding';
import {
	legalLinkNewTabCue,
	resolveLegalLinkEntries,
} from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';

import { ConsentManager } from '../core/consent-manager';
import { resolveNoStyle } from '../core/no-style-scope';

/** Which legal links a surface shows. `null` or unset shows none. */
export type LegalLinkSelection = readonly (keyof LegalLinks)[] | null;

/** Legal link labels from the policy, by link; a link without one does not show. */
export type PackLegalLabels = Partial<Record<keyof LegalLinks, string>>;

/**
 * Contract 2: the legal links' labels from the pack (`link.privacy-policy`,
 * `link.cookie-policy`). The pack has no Terms of Service label, so that
 * link does not show under a session.
 *
 * @internal
 */
export const packLegalLabels = function packLegalLabels(
	state: SurfaceState
): PackLegalLabels {
	return {
		cookiePolicy: state.slots['link.cookie-policy'],
		privacyPolicy: state.slots['link.privacy-policy'],
	};
};

/**
 * The legal links to render: the provider's links with their translations,
 * or, given the pack's labels (contract 2), only the links the pack names,
 * each with the pack's label over any other, opening the URL the session's
 * `/init` gives (`sessionUrls`), else the provider's. A link with no URL
 * does not show.
 *
 * @internal
 */
export const legalLinkEntries = function legalLinkEntries(
	links: LegalLinks | undefined,
	keys: LegalLinkSelection | undefined,
	translations: Parameters<typeof resolveLegalLinkEntries>[2],
	pack?: PackLegalLabels,
	sessionUrls?: Readonly<Record<string, string>>
): LegalLinkEntry[] {
	if (!pack) {
		return resolveLegalLinkEntries(links, keys, translations);
	}
	const shown = keys?.filter((key) => pack[key] !== undefined) ?? [];
	const urls = sessionUrls ?? {};
	const withUrls = Object.fromEntries(
		shown.map((key) => [
			key,
			{ ...links?.[key], href: urls[key] ?? links?.[key]?.href },
		])
	) as LegalLinks;
	return resolveLegalLinkEntries(withUrls, shown).map((entry) => ({
		...entry,
		label: pack[entry.key] ?? '',
	}));
};

/**
 * The legal links that follow a surface's description inline. The host is
 * the wrapping `<span>`; render it only when `resolveLegalLinkEntries`
 * returns links.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	selector: 'span[inth-inline-legal-links]',
	// A space before the links and after each comma, as in React's
	// `InlineLegalLinks`. Each link's text sits in an `ng-container`: a line
	// break beside an interpolation would render as a space inside the link.
	template: `<ng-container>{{ ' ' }}</ng-container>
		@for (link of entries(); track link.key) {
			<span
				><a
					[href]="link.href"
					[attr.target]="link.target"
					[attr.rel]="link.rel ?? null"
					[attr.class]="linkClass()"
					[attr.data-testid]="
						testIdPrefix() ? testIdPrefix() + '-' + link.key : null
					"
				>
					@if (link.opensInNewTab) {
						<ng-container>{{ link.label }}</ng-container>
						@if (link.separated) {
							<span aria-hidden="true">,</span>
						}
						<span [attr.class]="hiddenClasses.visuallyHidden">{{
							newTabCue(link, translations().common.opensInNewTab)
						}}</span>
					} @else {
						<ng-container
							>{{ link.label }}{{ link.separated ? ',' : '' }}</ng-container
						>
					}</a
				>{{ link.separated ? ' ' : '' }}</span
			>
		}`,
})
export class InlineLegalLinks {
	readonly #consent = inject(ConsentManager);

	/** Which of the provider's legal links to show. */
	readonly links = input<LegalLinkSelection | undefined>(undefined);
	/** Prefix for each link's `data-testid`, followed by `-<type>`. */
	readonly testIdPrefix = input<string | undefined>(undefined);
	/** Drop the stock classes. Defaults to the surface's `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Contract 2: the pack's labels, which replace every other. */
	readonly packLabels = input<PackLegalLabels | undefined>(undefined);
	/** Contract 2: the session's URLs (`/init`), over the provider's. */
	readonly sessionUrls = input<Readonly<Record<string, string>> | undefined>(
		undefined
	);
	readonly #noStyle = resolveNoStyle(this.noStyle);

	readonly #translations = this.#consent.copy;
	/** @internal */
	protected readonly translations = this.#translations;
	/** @internal */
	protected readonly hiddenClasses = hiddenClasses;
	/** @internal */
	protected readonly newTabCue = legalLinkNewTabCue;

	/** @internal */
	protected readonly entries = computed(() =>
		legalLinkEntries(
			this.#consent.legalLinks(),
			this.links(),
			this.#translations().legalLinks,
			this.packLabels(),
			this.sessionUrls()
		)
	);
	/** @internal */
	protected readonly linkClass = computed(() =>
		this.#noStyle() ? null : legalLinkStyles.legalLink || null
	);
}
