/**
 * The `/v1` route paths of an Inth backend. Code on first load (the init
 * script, the prefetch, the manifest URL) reads only these, so they are a
 * module of their own: the request helpers in `v1-request.api.ts` stay out of
 * first load.
 *
 * @internal
 */

/** Route paths below the project URL. */
export const V1_ROUTES = {
	acceptances: '/v1/documents/acceptances',
	/** Contract 2: every act, batched. */
	commands: '/v1/consent/commands',
	currentDocument: '/v1/documents/:type/current',
	init: '/v1/consent/init',
	manifest: '/v1/consent/manifest',
	optOutLift: '/v1/consent/opt-outs/lift',
	optOuts: '/v1/consent/opt-outs',
	records: '/v1/consent/records',
	sessions: '/v1/consent/sessions',
	/** Contract 2: subject state for a known subject or `identify()`. */
	state: '/v1/consent/state',
	subjectLink: '/v1/subjects/:id/link',
	/** Contract 2, manifest mode: wording slots by template set and language. */
	wording: '/v1/consent/wording',
} as const;

export const trimTrailingSlash = function trimTrailingSlash(
	url: string
): string {
	return url.replace(/\/+$/u, '');
};
