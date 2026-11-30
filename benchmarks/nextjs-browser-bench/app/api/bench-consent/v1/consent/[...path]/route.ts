import { handleBenchConsentRequest } from '../../../fixture';

interface RouteContext {
	params: Promise<{ path?: string[] }>;
}

const handle = async function handle(request: Request, context: RouteContext) {
	const { path = [] } = await context.params;
	return handleBenchConsentRequest(request, ['v1', 'consent', ...path]);
};

export const GET = handle;
export const POST = handle;
