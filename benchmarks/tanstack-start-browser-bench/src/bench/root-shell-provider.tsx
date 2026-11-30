import { consentLoaderOptions } from '@inth/tanstack-start/server';
import type { ConsentState } from '@inth/tanstack-start/server';
import { getRouteApi, Outlet } from '@tanstack/react-router';

import { BenchDocument } from './document';
import { getManifestConsentState } from './loaders';
import { TanstackManifestBenchmarkProvider } from './provider';

const rootRoute = getRouteApi('__root__');

/**
 * Root-mounted variant (`INTH_BENCH_ROOT_PROVIDER=1`): the root route runs
 * the manifest prefetch loader and wraps the outlet in `InthProvider`,
 * which is the pattern the adapter docs recommend. Start does not
 * code-split the root route, so the consent chunks join the entry graph
 * instead of hanging off the `/manifest-ssr` component chunk. Only that
 * route is measured in this mode; the other scenario routes still mount
 * their own provider and are not meaningful under it.
 */
export const rootConsentRouteOptions = {
	...consentLoaderOptions,
	loader: () => getManifestConsentState(),
};

export const RootComponent = () => {
	const state = rootRoute.useLoaderData() as ConsentState;

	return (
		<BenchDocument>
			<TanstackManifestBenchmarkProvider
				state={state}
				scenario="manifest-ssr-root"
			>
				<Outlet />
			</TanstackManifestBenchmarkProvider>
		</BenchDocument>
	);
};
