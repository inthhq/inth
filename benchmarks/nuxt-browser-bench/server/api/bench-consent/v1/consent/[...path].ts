import { sendWebResponse, toWebRequest } from 'h3';

import { handleBenchConsentRequest } from '../../fixture';

export default defineEventHandler(async (event) => {
	const request = toWebRequest(event);
	const rawPath = (event.context.params as Record<string, string> | undefined)
		?.path;
	const segments = (rawPath ?? '').split('/').filter(Boolean);
	const response = await handleBenchConsentRequest(request, [
		'v1',
		'consent',
		...segments,
	]);
	return sendWebResponse(event, response);
});
