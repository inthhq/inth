import {
	ConsentBanner,
	InthProvider,
	PrivacyChoicesLink,
} from '@inth/tanstack-start';
import {
	consentLoaderOptions,
	createConsentStateHandler,
} from '@inth/tanstack-start/server';
// oxlint-disable no-use-before-define -- TanStack Router's file-route shape: the component reads its own route's loader data.
import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
} from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { scripts } from '../scripts';
import { testBackend } from '../test-backend';

const projectUrl = 'https://your-project.inth.app';

// Declare the server function in your own module. Start's compiler splits
// the server code out of the browser bundle at this call site.
const getConsentState = createServerFn({ method: 'GET' }).handler(
	createConsentStateHandler({
		projectUrl,
		...testBackend('projectUrl'),
		// The server offers the categories of the scripts the provider loads.
		scripts,
	})
);

const RootComponent = () => {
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
};

export const Route = createRootRoute({
	...consentLoaderOptions,
	component: RootComponent,
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ content: 'width=device-width, initial-scale=1', name: 'viewport' },
		],
	}),
	// Not awaited: the page streams without waiting for consent, and
	// InthProvider accepts the pending promise.
	loader: () => ({ consent: getConsentState() }),
});
