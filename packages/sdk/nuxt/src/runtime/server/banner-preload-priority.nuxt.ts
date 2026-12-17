/**
 * Nitro v3 plugin: preloads the stock banner's own chunks at low priority on
 * a page that renders no banner. Nitro v2 (Nuxt 3 and 4) runs
 * `./banner-preload-priority.legacy.nuxt` instead. See
 * `./banner-preload-priority.model`.
 */
import { useServerHooks } from 'nuxt/server';

import bannerFiles from '#inth/banner-preload-files';

import { quietBannerHead } from './banner-preload-priority.model';

const lowerBannerPreloadPriority = function lowerBannerPreloadPriority(): void {
	if (bannerFiles.length === 0) {
		return;
	}
	useServerHooks().hook('render:html', (html, { event }) => {
		html.head = quietBannerHead(html.head, bannerFiles, event.context);
	});
};

export default lowerBannerPreloadPriority;
