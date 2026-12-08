/**
 * `@inth/react/static-banner`: the stock banner as HTML, for a build that
 * puts a policies session first-paint banner in a page's HTML.
 *
 * @packageDocumentation
 * @internal
 */

import { firstPaintPayload } from '@inth/sdk/session';
import type { FirstPaint, FirstPaintPayload } from '@inth/sdk/session';
import { renderToStaticMarkup } from 'react-dom/server';

import { CARD_SHEETS, CardSurface } from './components/prompt/card-surface';
import {
	DRAWER_SHEETS,
	DrawerSurface,
} from './components/prompt/drawer-surface';
import { ConsentBanner } from './components/prompt/index';
import { PILL_SHEETS, PillSurface } from './components/prompt/pill-surface';
import { PromptContainersContext } from './components/prompt/prompt';
import type { PromptContainers } from './components/prompt/prompt';
import { BANNER_SHEETS, BannerSurface } from './components/prompt/strip';
import { InthProvider } from './provider';
import { testing } from './testing';

interface StaticSheet {
	id: string;
	css: string;
}

const unique = function unique(
	sheets: readonly StaticSheet[]
): readonly StaticSheet[] {
	return [
		...new Map(
			sheets.map((sheet) => [sheet.id, { css: sheet.css, id: sheet.id }])
		).values(),
	];
};

/**
 * The banner's stylesheets, in cascade order.
 *
 * @internal
 */
export const STATIC_BANNER_SHEETS: readonly StaticSheet[] = unique([
	...CARD_SHEETS,
	...BANNER_SHEETS,
	...PILL_SHEETS,
	...DRAWER_SHEETS,
]);

const CONTAINER_SHEETS: Record<string, readonly StaticSheet[]> = {
	banner: unique(BANNER_SHEETS),
	card: unique(CARD_SHEETS),
	drawer: unique(DRAWER_SHEETS),
	pill: unique(PILL_SHEETS),
};

/**
 * The sheets a page with `markup` needs, in cascade order.
 *
 * @internal
 */
export const staticBannerSheets = function staticBannerSheets(
	markup: string | undefined
): readonly StaticSheet[] {
	const placement = markup?.split('data-placement="')[1] ?? '';
	const type = placement.slice(0, placement.search(/[-"]/u));
	return (type && CONTAINER_SHEETS[type]) || STATIC_BANNER_SHEETS;
};

const EAGER_CONTAINERS: PromptContainers = {
	banner: BannerSurface,
	card: CardSurface,
	drawer: DrawerSurface,
	pill: PillSurface,
};

/**
 * The stock banner's HTML for a visitor with a resolved policies first paint.
 *
 * @internal
 */
export const renderStaticBanner = function renderStaticBanner(
	paint: FirstPaint | FirstPaintPayload | undefined
): string | undefined {
	if (!paint) {
		return undefined;
	}
	const fp: FirstPaintPayload =
		'gates' in paint && 'init' in paint ? firstPaintPayload(paint) : paint;
	if (fp.firstLayer !== 'choice' || !fp.surface) {
		return undefined;
	}
	const html = renderToStaticMarkup(
		<InthProvider
			options={{
				firstPaint: fp,
				mode: testing(),
				styles: false,
			}}
		>
			<PromptContainersContext.Provider value={EAGER_CONTAINERS}>
				<ConsentBanner />
			</PromptContainersContext.Provider>
		</InthProvider>
	);
	if (
		!html.includes('data-testid="consent-banner-root"') ||
		html.includes('data-flow="all-in-one"')
	) {
		return undefined;
	}
	// `ConsentSessionProvider` emits `SESSION_CSS` (persistent links, opt-out
	// icon, equal-weight grid). Static banners never render persistent links,
	// so strip the inline `<style>` unless the banner actually uses
	// `inth-equal-weight`.
	if (!html.startsWith('<style>')) {
		return html;
	}
	const end = html.indexOf('</style>');
	if (end === -1) {
		return html;
	}
	const body = html.slice(end + 8);
	return body.includes('inth-equal-weight') ? html : body;
};
