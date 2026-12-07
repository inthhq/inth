import { COUNTRY_HEADERS, REGION_HEADERS } from '@inth/sdk/schema/geo';

const firstHeader = (
	headers: Headers,
	names: readonly string[]
): string | null =>
	names.map((name) => headers.get(name)?.trim()).find(Boolean) ?? null;

export const GET = (request: Request): Response =>
	Response.json(
		{
			country: firstHeader(request.headers, COUNTRY_HEADERS),
			region: firstHeader(request.headers, REGION_HEADERS),
		},
		{ headers: { 'cache-control': 'private, no-store' } }
	);
