import { createRouter, Link } from '@tanstack/react-router';

import { routeTree } from './routeTree.gen';

const NotFoundPage = () => (
	<div className="text-text-sub-600 grid min-h-dvh place-content-center gap-3 p-6 text-center text-sm">
		<p className="text-text-strong-950 font-medium">Page not found</p>
		<Link
			className="text-primary underline-offset-4 hover:underline"
			to="/"
		>
			Back to Live preview
		</Link>
	</div>
);

export const getRouter = () =>
	createRouter({
		defaultNotFoundComponent: NotFoundPage,
		defaultPreload: 'intent',
		routeTree,
		scrollRestoration: true,
	});

declare module '@tanstack/react-router' {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
