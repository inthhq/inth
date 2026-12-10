/**
 * `@inth/react/server` — server-side first-paint helpers for the policies
 * consent session.
 *
 * Resolve first paint on the server with `resolveFirstPaint()` or
 * `firstPaintForRequest()` and pass the payload to `<InthProvider
 * options={{ firstPaint }} />` so SSR and first client render agree with
 * no banner flash and no hydration mismatch.
 *
 * @packageDocumentation
 */

export {
	declaredConsentCategories,
	firstPaintForRequest,
	firstPaintHas,
	firstPaintPayload,
	readCookie,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
export type {
	FirstPaint,
	FirstPaintOptions,
	FirstPaintPayload,
	FirstPaintResult,
	FirstPaintSurfaceData,
	HasTarget,
	InstantOutcomes,
	ReadVerifiedStateOptions,
	VerifiedState,
} from '@inth/sdk/session';
