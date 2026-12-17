import { defineEventHandler } from 'nuxt/server';

import { DEVTOOLS_ICON_ROUTE } from '../devtools/constants';
import {
	DEVTOOLS_ICON_SVG,
	renderDevToolsPage,
} from '../devtools/render-devtools-page';

/**
 * Serves the Inth Nuxt DevTools tab page and its icon. Development only.
 * Nitro v2 (Nuxt 3 and 4) runs `./devtools.legacy.get` instead.
 */
export default defineEventHandler((event) => {
	const isIcon = new URL(event.req.url).pathname.endsWith(DEVTOOLS_ICON_ROUTE);
	return new Response(isIcon ? DEVTOOLS_ICON_SVG : renderDevToolsPage(), {
		headers: {
			'cache-control': 'no-store',
			'content-type': isIcon ? 'image/svg+xml' : 'text/html; charset=utf-8',
		},
	});
});
