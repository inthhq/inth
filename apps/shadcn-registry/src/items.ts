/**
 * Registry item definitions. The build derives each item's dependencies
 * from the imports in its files, so this list only holds what imports
 * can't say: names, copy, file targets and post-install notes.
 */

/**
 * The Inth range every item installs. Raise it when an item starts using a
 * hook or prop that older releases don't have.
 */
export const inthRange = '^1.0.6';

export const frameworks = ['next', 'react', 'tanstack-start'] as const;
export type Framework = (typeof frameworks)[number];

/**
 * The Inth entry point each framework's UI items import. The Next.js and
 * TanStack Start entries re-export the React one, so the build only
 * rewrites import paths.
 */
export const inthEntryByFramework = {
	next: '@inth/nextjs',
	react: '@inth/react',
	'tanstack-start': '@inth/tanstack-start',
} as const satisfies Record<Framework, string>;

export const bases = ['radix', 'base', 'aria'] as const;
export type Base = (typeof bases)[number];

const styleNames = [
	'nova',
	'vega',
	'maia',
	'lyra',
	'mira',
	'luma',
	'sera',
	'rhea',
] as const;

/**
 * Every value shadcn can put in `{style}`, so each one needs its own folder.
 * shadcn passes the project's `style` through, except that it reads a
 * `new-york` project on Tailwind v4, or one with no `style`, as
 * `new-york-v4`. `new-york`, `new-york-v4` and `default` are the pre-base
 * styles, which use Radix.
 */
export const styles: readonly { name: string; base: Base }[] = [
	...bases.flatMap((base) =>
		styleNames.map((style) => ({ base, name: `${base}-${style}` }))
	),
	{ base: 'radix', name: 'new-york' },
	{ base: 'radix', name: 'new-york-v4' },
	{ base: 'radix', name: 'default' },
];

export interface RegistryFile {
	/** Path under the item's source folder. */
	source: string;
	type: 'registry:component' | 'registry:file';
	/** Install target for files outside the components folder. */
	target?: string;
}

export interface UiItem {
	/** Item name without the framework prefix, such as `consent-banner`. */
	name: string;
	title: string;
	description: string;
	files: RegistryFile[];
	docs?: string;
	/** Keep existing installs working without advertising this item in search. */
	unlisted?: boolean;
}

export interface SetupItem extends UiItem {
	framework: Framework;
	envVars?: Record<string, string>;
}

const component = (source: string): RegistryFile => ({
	source,
	type: 'registry:component',
});

export const uiItems: UiItem[] = [
	{
		description:
			'Category and vendor switches for custom prompts. The Inth banner includes its own settings.',
		files: [component('consent-preferences.tsx')],
		name: 'consent-preferences',
		title: 'Consent preferences',
		unlisted: true,
	},
	{
		description:
			'The "Consent by" tag for custom settings. The Inth banner already includes it.',
		files: [component('consent-branding.tsx')],
		name: 'consent-branding',
		title: 'Consent branding',
		unlisted: true,
	},
	{
		description:
			"Cookie banner with built-in preferences that expand in place and follow the visitor's consent policy.",
		files: [component('consent-banner.tsx')],
		name: 'consent-banner',
		title: 'Consent banner',
	},
	{
		description:
			'Optional shadcn dialog for a custom prompt that does not mount the Inth banner.',
		files: [component('consent-dialog.tsx')],
		name: 'consent-dialog',
		title: 'Consent dialog',
		unlisted: true,
	},
	{
		description:
			'Draggable toolbar to reopen consent settings and add your own actions beside the privacy button.',
		files: [component('inth-toolbar.tsx')],
		name: 'inth-toolbar',
		title: 'Inth toolbar',
	},
	{
		description:
			'Draggable privacy button that reopens the Inth banner with settings expanded.',
		files: [component('consent-banner-trigger.tsx')],
		name: 'consent-banner-trigger',
		title: 'Consent banner trigger',
		unlisted: true,
	},
	{
		description:
			'Optional shadcn side sheet for a custom prompt that does not mount the Inth banner.',
		files: [component('consent-sheet.tsx')],
		name: 'consent-sheet',
		title: 'Consent sheet',
		unlisted: true,
	},
	{
		description:
			'Placeholder that holds back embeds until the visitor allows their category.',
		files: [component('consent-gate.tsx')],
		name: 'consent-gate',
		title: 'Consent gate',
	},
];

const projectUrlNote = (variable: string) =>
	`Replace the demo value of ${variable} with your Inth project URL, including any path prefix. Set it in your deployment environment too, then rebuild.`;

export const setupItems: SetupItem[] = [
	{
		description:
			'Managed cookie banner for Next.js with hosted consent records. Edit the shadcn UI and inline preferences in your app.',
		docs: [
			'Wrap next.config.ts with withConsentManifest from @inth/nextjs/build, then render <InthProvider> from @/components/inth/inth-provider around {children} in app/layout.tsx.',
			projectUrlNote('NEXT_PUBLIC_INTH_PROJECT_URL'),
			'Follow the setup and verify a choice at https://inth.com/docs/sdk/guides/shadcn',
		].join('\n'),
		envVars: {
			NEXT_PUBLIC_INTH_PROJECT_URL: 'https://example-inth.inth.app',
		},
		files: [
			{
				source: 'inth.config.ts',
				target: '~/inth.config.ts',
				type: 'registry:file',
			},
			component('inth-provider.tsx'),
		],
		framework: 'next',
		name: 'inth-provider',
		title: 'Next.js cookie consent banner with Inth',
	},
	{
		description:
			'Managed cookie banner for React with hosted consent records. Edit the shadcn UI and inline preferences in your app.',
		docs: [
			'Add consentManifest({ staticBanner: false }) from @inth/react/build to vite.config.ts, then wrap your app in <InthProvider> from @/components/inth/inth-provider.',
			projectUrlNote('VITE_INTH_PROJECT_URL'),
			'Follow the setup and verify a choice at https://inth.com/docs/sdk/guides/shadcn',
		].join('\n'),
		envVars: {
			VITE_INTH_PROJECT_URL: 'https://example-inth.inth.app',
		},
		files: [component('inth-provider.tsx')],
		framework: 'react',
		name: 'inth-provider',
		title: 'React cookie consent banner with Inth',
	},
	{
		description:
			'Managed cookie banner for TanStack Start with hosted consent records. Edit the shadcn UI and inline preferences in your app.',
		docs: [
			'Add consentManifest() from @inth/tanstack-start/build to vite.config.ts, before tanstackStart().',
			'In src/routes/__root.tsx, spread consentLoaderOptions from @inth/tanstack-start/server into createRootRoute, return { consent: getConsentState() } from the loader, and render <InthProvider state={consent}><Outlet /></InthProvider> from @/components/inth/inth-provider in the root component.',
			projectUrlNote('VITE_INTH_PROJECT_URL'),
			'Follow the setup and verify a choice at https://inth.com/docs/sdk/guides/shadcn',
		].join('\n'),
		envVars: {
			VITE_INTH_PROJECT_URL: 'https://example-inth.inth.app',
		},
		files: [component('inth-provider.tsx')],
		framework: 'tanstack-start',
		name: 'inth-provider',
		title: 'TanStack Start cookie consent banner with Inth',
	},
];

/** The published name, such as `next-consent-banner`. */
export const itemName = (framework: Framework, name: string): string =>
	`${framework}-${name}`;
