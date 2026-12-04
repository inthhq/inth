// oxlint-disable no-use-before-define -- TanStack Router's file-route shape: the component reads its own route's loader data.
// #region docs:root
import { posthog } from '@inth/integrations/posthog';
import {
	ConsentBanner,
	InthProvider,
	PrivacyChoicesLink,
} from '@inth/tanstack-start';
import {
	consentLoaderOptions,
	createConsentStateHandler,
} from '@inth/tanstack-start/server';
import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
} from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

// #region docs:scripts
const scripts = [
	posthog({
		id: 'phc_your_project_key',
		initOptions: { cookieless_mode: 'never' },
		loadMode: 'after-consent',
	}),
];
// #endregion docs:scripts

// Start's compiler keeps the handler and the bundled policy on the server.
// It reads the scripts' categories, so the server's banner offers the same
// choices as the browser's.
const getConsentState = createServerFn({ method: 'GET' }).handler(
	createConsentStateHandler({ scripts })
);

function RootComponent() {
	const { consent } = Route.useLoaderData();
	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			<body>
				<InthProvider
					state={consent}
					scripts={scripts}
				>
					<Outlet />
					<ConsentBanner />
					<footer>
						<PrivacyChoicesLink />
					</footer>
				</InthProvider>
				<Scripts />
			</body>
		</html>
	);
}

export const Route = createRootRoute({
	...consentLoaderOptions,
	component: RootComponent,
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ content: 'width=device-width, initial-scale=1', name: 'viewport' },
		],
	}),
	loader: async () => ({ consent: await getConsentState() }),
});
// #endregion docs:root
