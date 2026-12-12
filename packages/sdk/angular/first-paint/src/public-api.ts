/**
 * `@inth/angular/first-paint`: a post-build step for client-rendered Angular
 * CLI apps.
 *
 * Node-only: run it from a build script after `ng build`, never from app
 * code. It adds the early `/v1/consent/init` script and the stock choice
 * banner to the `index.html` the build wrote, so the banner shows before
 * the app's bundle has loaded. `<inth-consent-banner>` takes over from it
 * when the app starts.
 *
 * A server-rendered app gets its first paint from `@inth/angular/ssr`
 * instead.
 *
 * @packageDocumentation
 */
export {
	addFirstPaint,
	FIRST_PAINT_PROJECT_URL_ENV,
	transformFirstPaintHtml,
} from './first-paint';
export type {
	AddFirstPaintOptions,
	FirstPaintLogger,
	FirstPaintOptions,
	FirstPaintResult,
	InitPrefetchOptions,
} from './first-paint';
