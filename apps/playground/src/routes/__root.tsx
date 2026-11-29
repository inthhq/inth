import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { PlaygroundStateProvider } from '../playground/state';

import appCss from '../styles.css?url';

const RootApp = () => (
	<PlaygroundStateProvider>
		<Outlet />
	</PlaygroundStateProvider>
);

const RootDocument = ({ children }: { children: ReactNode }) => (
	<html lang="en">
		<head>
			<HeadContent />
		</head>
		<body className="font-sans antialiased">
			{children}
			<Scripts />
		</body>
	</html>
);

export const Route = createRootRoute({
	component: RootApp,
	head: () => ({
		links: [{ href: appCss, rel: 'stylesheet' }],
		meta: [
			{ charSet: 'utf-8' },
			{
				content: 'width=device-width, initial-scale=1, viewport-fit=cover',
				name: 'viewport',
			},
			{ title: 'Inth SDK Playground' },
		],
	}),
	shellComponent: RootDocument,
});
