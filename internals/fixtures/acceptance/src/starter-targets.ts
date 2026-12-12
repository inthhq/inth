/**
 * Starters in `examples/`, `internals/svelte-compat/` and
 * `internals/angular-compat/`, and how to run
 * each one in production. Starters
 * hold no test code, so everything that points them at the test backend
 * lives here.
 */
export interface StarterTarget {
	id: string;
	/** App directory relative to the repository root. */
	directory: string;
	/** Build command arguments for `bun`. Defaults to `run build`. */
	build?: string[];
	/** Start command arguments for `bun`, serving on `port`. */
	start: (port: number) => string[];
	/** Extra build and start environment for the fixture's backend URL. */
	env?: (projectUrl: string) => Record<string, string>;
	/** Routes that show the banner. The first one is polled for readiness. */
	routes: string[];
	/** The server puts the banner in the first HTML response. */
	serverRendered: boolean;
	/**
	 * The starter hardcodes `https://your-project.inth.app`, so the browser's
	 * requests to it go to the fixture instead.
	 */
	placeholderBackend?: boolean;
	/** Host in the base URL, when the app trusts only a named host. */
	host?: string;
	/** `consentManifest()` adds the inline script that sends `/init` early. */
	earlyInit?: boolean;
}

export const placeholderProjectUrl = 'https://your-project.inth.app';

/**
 * The hosted script tag the plain HTML starter loads. A real backend serves
 * it from `@inth/sdk`; the fixture does not, so the test serves it.
 */
export const hostedScriptURL = `${placeholderProjectUrl}/inth.js`;

const nextStart = (port: number) => ['run', 'start', '--port', String(port)];
const vitePreview = (port: number) => [
	'run',
	'start',
	'--port',
	String(port),
	'--strictPort',
];

export const starterTargets: StarterTarget[] = [
	{
		// The layout passes consent without awaiting it, so the banner mounts
		// after hydration. NEXT_PUBLIC_INTH_PROJECT_URL from the shared
		// environment is where both Next.js builds download the bundled
		// manifest and where the browser saves choices.
		directory: 'examples/nextjs',
		id: 'nextjs',
		routes: ['/'],
		serverRendered: false,
		start: nextStart,
	},
	{
		// A mock.shop store with Hydrogen's cart and Shopify scripts.
		directory: 'examples/shopify-nextjs',
		id: 'shopify-nextjs',
		routes: ['/'],
		serverRendered: false,
		start: nextStart,
	},
	{
		directory: 'examples/nextjs-pages-router',
		id: 'nextjs-pages-router',
		routes: ['/'],
		serverRendered: true,
		start: nextStart,
	},
	{
		// srvx reads PORT and HOST.
		directory: 'examples/tanstack-start',
		id: 'tanstack-start',
		routes: ['/'],
		serverRendered: true,
		start: () => ['run', 'start'],
	},
	{
		// NUXT_PUBLIC_INTH_PROJECT_URL from the shared environment is where
		// the build downloads the bundled manifest, and at runtime it moves
		// the browser and the module's server routes too.
		directory: 'examples/nuxt',
		id: 'nuxt',
		routes: ['/'],
		serverRendered: true,
		start: () => ['run', 'start'],
	},
	{
		directory: 'examples/nuxt-static',
		id: 'nuxt-static',
		placeholderBackend: true,
		routes: ['/'],
		serverRendered: false,
		start: vitePreview,
	},
	{
		// PUBLIC_INTH_PROJECT_URL from the shared environment is where the
		// build downloads the bundled manifest and where the browser saves.
		// The Node adapter reads PORT and HOST.
		directory: 'examples/astro',
		id: 'astro',
		routes: ['/'],
		serverRendered: true,
		start: () => ['run', 'start'],
	},
	{
		// PUBLIC_INTH_PROJECT_URL from the shared environment is where the
		// browser asks for each visitor's policy and saves.
		directory: 'examples/astro-static',
		id: 'astro-static',
		routes: ['/'],
		serverRendered: false,
		start: (port) => [
			'run',
			'start',
			'--host',
			'127.0.0.1',
			'--port',
			String(port),
		],
	},
	{
		// PUBLIC_INTH_PROJECT_URL from the shared environment is where the
		// build downloads the bundled manifest and where the browser saves.
		directory: 'examples/sveltekit',
		id: 'sveltekit',
		routes: ['/'],
		serverRendered: true,
		start: (port) => [
			'run',
			'start',
			'--host',
			'127.0.0.1',
			'--port',
			String(port),
			'--strictPort',
		],
	},
	{
		// The oldest Svelte and SvelteKit `@inth/svelte` supports, with the
		// SvelteKit starter's environment. The Node adapter reads PORT and
		// HOST.
		directory: 'internals/svelte-compat/svelte-5-20',
		id: 'svelte-5-20',
		routes: ['/'],
		serverRendered: true,
		start: () => ['run', 'start'],
	},
	...['angular-20', 'angular-21'].map((id) => ({
		// Angular 20 is the floor. Angular 21 uses Zone.js and hydrates
		// the preferences link on interaction. INTH_PROJECT_URL from
		// the shared environment is where the server's consent route reads
		// the manifest and forwards saves; the browser only talks to the
		// app. `server.ts` reads PORT and HOST.
		directory: `internals/angular-compat/${id}`,
		id,
		routes: ['/'],
		serverRendered: true,
		start: () => ['run', 'start'],
	})),
	// VITE_INTH_PROJECT_URL from the shared environment is where the
	// React, Vue, Svelte and Solid starters send `/init` and saves, and where the
	// JavaScript starter's build downloads its bundled manifest. Only
	// `@inth/react`'s `consentManifest()` adds the early `/init` script:
	// `@inth/vue/vite` dropped it when Vue moved onto the policies session,
	// and `@inth/svelte/vite` and `@inth/solid` never had it.
	...['react', 'vue', 'svelte', 'solid', 'javascript'].map((id) => ({
		directory: `examples/${id}`,
		earlyInit: id === 'react',
		id,
		routes: ['/'],
		serverRendered: false,
		start: vitePreview,
	})),
	{
		// Loads the hosted `inth.js`, which the test serves from this
		// checkout's build. `serve.ts` reads PORT.
		directory: 'examples/html',
		id: 'html',
		placeholderBackend: true,
		routes: ['/'],
		serverRendered: false,
		start: () => ['run', 'start'],
	},
];

export const selectedStarterTargets = function selectedStarterTargets(
	selection = process.env.STARTER_TARGET ?? 'all'
): StarterTarget[] {
	if (selection === 'all') {
		return starterTargets;
	}
	const names = selection.split(',');
	for (const name of names) {
		if (!starterTargets.some((target) => target.id === name)) {
			throw new Error(
				`Unknown STARTER_TARGET ${name}. Choose ${starterTargets.map((target) => target.id).join(', ')} or all.`
			);
		}
	}
	return starterTargets.filter((target) => names.includes(target.id));
};
