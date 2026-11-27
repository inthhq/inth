/**
 * `@inth/react/static-banner`: the stock banner as HTML, for a build that
 * puts a policies session first-paint banner in a page's HTML.
 *
 * @packageDocumentation
 * @internal
 */

import { pendingBootSnapshot } from '@inth/sdk/runtime/deferred-boot';
import { firstPaintPayload } from '@inth/sdk/session';
import type { FirstPaint, FirstPaintPayload } from '@inth/sdk/session';
import { renderToStaticMarkup } from 'react-dom/server';

import { CARD_SHEETS, CardSurface } from './components/prompt/card-surface';
import {
	DRAWER_SHEETS,
	DrawerSurface,
} from './components/prompt/drawer-surface';
import { ConsentBanner } from './components/prompt/index';
import { PromptContainersContext } from './components/prompt/prompt';
import type { PromptContainers } from './components/prompt/prompt';
import { BANNER_SHEETS, BannerSurface } from './components/prompt/strip';
import { DeferredConsentShell } from './deferred/deferred-consent-shell';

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
	...DRAWER_SHEETS,
]);

const CONTAINER_SHEETS: Record<string, readonly StaticSheet[]> = {
	banner: unique(BANNER_SHEETS),
	card: unique(CARD_SHEETS),
	drawer: unique(DRAWER_SHEETS),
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
};

const never = (): Promise<never> =>
	new Promise(() => {
		// The engine never loads at build time.
	});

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
	const snapshot = pendingBootSnapshot({ gpc: fp.gpc });
	const html = renderToStaticMarkup(
		<DeferredConsentShell<never>
			boot={{ s: snapshot }}
			defer
			loadEngine={never}
			options={{ firstPaint: fp, styles: false }}
			prefetch={undefined}
			renderEngine={() => null}
			slotAfterMount
		>
			<PromptContainersContext.Provider value={EAGER_CONTAINERS}>
				<ConsentBanner />
			</PromptContainersContext.Provider>
		</DeferredConsentShell>
	);
	return html.includes('data-testid="consent-banner-root"') &&
		!html.includes('data-flow="all-in-one"')
		? html
		: undefined;
};
