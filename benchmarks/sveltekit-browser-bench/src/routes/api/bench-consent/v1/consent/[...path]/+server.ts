import { handleBenchConsentRequest } from '$lib/server/fixture';

import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ params, request }) => {
	const segments = (params.path ?? '').split('/').filter(Boolean);
	return handleBenchConsentRequest(request, ['v1', 'consent', ...segments]);
};

export const GET = handle;
export const POST = handle;
