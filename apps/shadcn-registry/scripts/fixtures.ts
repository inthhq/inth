/**
 * Installs every item into fresh shadcn projects and type-checks them, one
 * project per framework and base. This is the closest check to what a user
 * gets from `shadcn add`: real templates, real aliases, the project's own
 * tsconfig.
 *
 * The registry is served from memory on a local port, so nothing needs
 * deploying first. Projects live in the system temp folder, outside the
 * monorepo, so its node_modules can't hide a missing dependency. The SDK
 * comes from the workspace: the script packs each framework's package and
 * the packages it depends on, which must be built, and the project installs the tarballs
 * the way it would install a release.
 *
 * After `shadcn add`, the script makes the changes the install notes ask
 * for, declares two marketing vendors, and renders the gate on the home
 * page.
 *
 *   bun scripts/fixtures.ts
 *   bun scripts/fixtures.ts --framework next --base aria
 *   bun scripts/fixtures.ts --inth ../../../other-checkout/packages/sdk/sdk
 *
 * Pass --browser to also build each project for production and click
 * through it in Chromium. See fixture-browser.ts. Pass --fresh to scaffold
 * the projects again instead of reusing them.
 */
import { createHash } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { Browser } from 'playwright';
import { chromium } from 'playwright';

import { startExampleFixture } from '../../../internals/fixtures/acceptance/src/fixture';
import type { RegistryOutput } from '../src/build-registry';
import { buildRegistry } from '../src/build-registry';
import type { Base, Framework } from '../src/items';
import {
	bases,
	inthEntryByFramework,
	frameworks,
	itemName,
	setupItems,
	uiItems,
} from '../src/items';
import { checkInBrowser } from './fixture-browser';
import { run } from './fixture-process';
import { declareReactVendors, edit, fixtureVendors } from './fixture-template';

const appDir = path.resolve(import.meta.dirname, '..');
const shadcn = path.join(appDir, 'node_modules/.bin/shadcn');
const fixturesDir = path.join(tmpdir(), 'inth-shadcn-fixtures');
const packsDir = path.join(fixturesDir, 'packs');

const templates: Record<Framework, string> = {
	next: 'next',
	react: 'vite',
	'tanstack-start': 'start',
};

// Type-checks the item props a user is most likely to pass. Not rendered.
const propsCheck = `import { ConsentBanner } from "@/components/inth/consent-banner"
import { ConsentDialog } from "@/components/inth/consent-dialog"
import { ConsentGate } from "@/components/inth/consent-gate"
import { ConsentSheet } from "@/components/inth/consent-sheet"
import { InthToolbar } from "@/components/inth/inth-toolbar"

export function InthProps() {
  return (
    <>
      <ConsentBanner className="[--consent-card-radius:var(--radius-lg)]" disableAnimation />
      <ConsentDialog className="sm:max-w-lg" />
      <InthToolbar
        defaultPosition="bottom-left"
        className="shadow-md"
        preferences={{ icon: "fingerprint" }}
        actions={[{ id: "help", label: "Help", icon: "settings", onSelect: () => {} }]}
      />
      <ConsentSheet side="left" />
      <ConsentGate category="marketing" className="aspect-video">
        <iframe title="Video" src="https://example.com/embed" />
      </ConsentGate>
    </>
  )
}
`;

// The home page. fixture-browser.ts looks for this copy.
const page = `import { ConsentGate } from "@/components/inth/consent-gate"

export function InthPage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-6">
      <h1 className="text-lg font-medium">Inth fixture</h1>
      <ConsentGate category="marketing" className="aspect-video">
        <p>Marketing embed</p>
      </ConsentGate>
    </main>
  )
}
`;

// TanStack Start's InthProvider takes the root loader's state. This is
// the template's root route with the changes the install notes describe.
// It has to be the real root route: Route.useLoaderData() reads its types
// from the registered route tree.
const startRootRoute = `import type { ReactNode } from "react"
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router"
import { consentLoaderOptions } from "@inth/tanstack-start/server"

import {
  InthProvider,
  getConsentState,
} from "@/components/inth/inth-provider"
import appCss from "../styles.css?url"

export const Route = createRootRoute({
  ...consentLoaderOptions,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  loader: () => ({ consent: getConsentState() }),
  component: RootComponent,
  shellComponent: RootDocument,
})

function RootComponent() {
  const { consent } = Route.useLoaderData()
  return (
    <InthProvider state={consent}>
      <Outlet />
    </InthProvider>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
`;

const startIndexRoute = `import { createFileRoute } from "@tanstack/react-router"

import { InthPage } from "@/components/inth-page"

export const Route = createFileRoute("/")({ component: InthPage })
`;

const reactApp = `import { InthPage } from "@/components/inth-page"
import { InthProvider } from "@/components/inth/inth-provider"

export function App() {
  return (
    <InthProvider>
      <InthPage />
    </InthProvider>
  )
}

export default App
`;

const nextPage = `import { InthPage } from "@/components/inth-page"

export default function Page() {
  return <InthPage />
}
`;

const pick = <Value extends string>(
	all: readonly Value[],
	chosen: string[] | undefined,
	flag: string
): Value[] => {
	if (!chosen) {
		return [...all];
	}
	const unknown = chosen.find((value) => !all.includes(value as Value));
	if (unknown) {
		throw new Error(`${flag} ${unknown} isn't one of ${all.join(', ')}.`);
	}
	return chosen as Value[];
};

// Next.js keeps components at the project root. Vite and TanStack Start
// keep them in src.
const findFile = (dir: string, relative: string): string | undefined => {
	if (existsSync(path.join(dir, relative))) {
		return path.join(dir, relative);
	}
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory() && entry.name !== 'node_modules') {
			const found = findFile(path.join(dir, entry.name), relative);
			if (found) {
				return found;
			}
		}
	}
	return undefined;
};

interface WorkspacePackage {
	dependencies: Record<string, string>;
	dir: string;
	main?: string;
}

const readWorkspace = (packagesDir: string) => {
	const packages = new Map<string, WorkspacePackage>();
	for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
		const manifest = path.join(packagesDir, entry.name, 'package.json');
		if (entry.isDirectory() && existsSync(manifest)) {
			const {
				dependencies = {},
				main,
				name,
			} = JSON.parse(readFileSync(manifest, 'utf8')) as {
				dependencies?: Record<string, string>;
				main?: string;
				name: string;
			};
			packages.set(name, {
				dependencies,
				dir: path.join(packagesDir, entry.name),
				main,
			});
		}
	}
	return packages;
};

/**
 * Packs each framework's SDK package and every workspace package they depend
 * on, directly or not.
 *
 * @returns The tarball for each package name. File names include a content hash, so Bun never installs a stale copy.
 * @throws {Error} When a package isn't built or doesn't pack.
 */
const packWorkspace = async (
	inthDir: string,
	log: string
): Promise<Map<string, string>> => {
	const workspace = readWorkspace(path.dirname(inthDir));
	const names = new Set<string>();
	const visit = (name: string) => {
		const workspacePackage = workspace.get(name);
		if (!workspacePackage || names.has(name)) {
			return;
		}
		names.add(name);
		for (const [dependency, range] of Object.entries(
			workspacePackage.dependencies
		)) {
			if (range.startsWith('workspace:')) {
				visit(dependency);
			}
		}
	};
	for (const entry of Object.values(inthEntryByFramework)) {
		visit(entry);
		if (!names.has(entry)) {
			throw new Error(`${path.dirname(inthDir)} has no ${entry} package.`);
		}
	}

	rmSync(packsDir, { force: true, recursive: true });
	mkdirSync(packsDir, { recursive: true });
	const packed = await Promise.all(
		[...names].map(async (name): Promise<[string, string]> => {
			const pkg = workspace.get(name);
			if (!pkg?.main || !existsSync(path.join(pkg.dir, pkg.main))) {
				throw new Error(
					`${name} has no built entry point. Build it first: pnpm turbo run build --filter=${name}`
				);
			}
			const { dir } = pkg;
			const slug = name.replace('@', '').replace('/', '-');
			const tarball = path.join(packsDir, `${slug}.tgz`);
			// pnpm resolves workspace: versions from its own install. Skip
			// prepack, which regenerates docs in the working tree.
			if (
				!(await run(
					'pnpm',
					['--config.ignore-scripts=true', 'pack', '--out', tarball],
					dir,
					log
				))
			) {
				throw new Error(`${name} didn't pack. Log: ${log}`);
			}
			const hash = createHash('sha256')
				.update(readFileSync(tarball))
				.digest('hex')
				.slice(0, 12);
			const hashed = path.join(packsDir, `${slug}-${hash}.tgz`);
			renameSync(tarball, hashed);
			return [name, hashed];
		})
	);
	return new Map(packed);
};

/** Points the project's SDK packages at the tarballs, before `shadcn add` installs its framework's package. */
const installFromTarballs = (
	dir: string,
	framework: Framework,
	tarballs: Map<string, string>
) => {
	const manifestFile = path.join(dir, 'package.json');
	const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Record<
		string,
		unknown
	>;
	manifest.overrides = Object.fromEntries(
		[...tarballs]
			// shadcn installs the selected framework directly. Next.js and
			// TanStack Start still need the workspace copy of React's adapter.
			.filter(([name]) => name !== inthEntryByFramework[framework])
			.map(([name, tarball]) => [name, `file:${tarball}`])
	);
	writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
	rmSync(path.join(dir, 'node_modules/@inth'), {
		force: true,
		recursive: true,
	});
};

/** Makes the changes each InthProvider's install notes ask for. */
const wire = (framework: Framework, dir: string) => {
	if (framework === 'next') {
		const config = path.join(dir, 'next.config.ts');
		edit(
			config,
			'import type { NextConfig } from "next"',
			'import type { NextConfig } from "next"\nimport { withConsentManifest } from "@inth/nextjs/build"'
		);
		edit(
			config,
			'export default nextConfig',
			'export default withConsentManifest(nextConfig)'
		);
		const layout = path.join(dir, 'app/layout.tsx');
		edit(
			layout,
			'import { ThemeProvider } from "@/components/theme-provider"',
			'import { ThemeProvider } from "@/components/theme-provider"\nimport { InthProvider } from "@/components/inth/inth-provider"'
		);
		edit(
			layout,
			'<ThemeProvider>{children}</ThemeProvider>',
			'<ThemeProvider>\n          <InthProvider>{children}</InthProvider>\n        </ThemeProvider>'
		);
		writeFileSync(path.join(dir, 'app/page.tsx'), nextPage);
		return;
	}

	const config = path.join(dir, 'vite.config.ts');
	if (framework === 'react') {
		edit(
			config,
			'import { defineConfig } from "vite"',
			'import { consentManifest } from "@inth/react/build"\nimport { defineConfig } from "vite"'
		);
		edit(
			config,
			'plugins: [react(), tailwindcss()]',
			'plugins: [react(), tailwindcss(), consentManifest({ staticBanner: false })]'
		);
		writeFileSync(path.join(dir, 'src/App.tsx'), reactApp);
		return;
	}

	edit(
		config,
		'import { defineConfig } from "vite"',
		'import { defineConfig } from "vite"\nimport { consentManifest } from "@inth/tanstack-start/build"'
	);
	edit(
		config,
		'tanstackStart(), viteReact()',
		'consentManifest(), tanstackStart(), viteReact()'
	);
	writeFileSync(path.join(dir, 'src/routes/__root.tsx'), startRootRoute);
	writeFileSync(path.join(dir, 'src/routes/index.tsx'), startIndexRoute);
};

/** Declares {@link fixtureVendors} the way each framework's docs describe. */
const declareVendor = (framework: Framework, dir: string, provider: string) => {
	if (framework === 'next') {
		edit(
			path.join(dir, 'inth.config.ts'),
			'defineConsentConfig({})',
			`defineConsentConfig({\n  vendors: [\n    ${fixtureVendors},\n  ],\n})`
		);
	} else if (framework === 'react') {
		declareReactVendors(provider);
	} else {
		// The server loader and the browser must see the same vendors.
		writeFileSync(
			path.join(dir, 'inth.config.ts'),
			`import { defineConsentConfig } from "@inth/tanstack-start"

export default defineConsentConfig({
  vendors: [
    ${fixtureVendors},
  ],
})
`
		);
	}
};

interface FixtureOptions {
	browser?: { instance: Browser; projectUrl: string };
	fresh: boolean;
	registryUrl: string;
	tarballs: Map<string, string>;
}

/** Returns why the fixture failed. Empty when it passed. */
const checkFixture = async (
	framework: Framework,
	base: Base,
	options: FixtureOptions
): Promise<string[]> => {
	const name = `${framework}-${base}`;
	const dir = path.join(fixturesDir, name);
	const log = path.join(fixturesDir, `${name}.log`);
	rmSync(log, { force: true });

	if (options.fresh || !existsSync(path.join(dir, 'components.json'))) {
		rmSync(dir, { force: true, recursive: true });
		const initArgs = [
			'init',
			...['--template', templates[framework], '--base', base],
			...['--preset', 'nova', '--name', name, '--yes', '--no-monorepo'],
		];
		if (!(await run(shadcn, initArgs, fixturesDir, log))) {
			return ['shadcn init failed'];
		}
	} else if (existsSync(path.join(dir, '.git'))) {
		// Back to the template as scaffolded, so the edits below apply.
		const reset = await run('git', ['reset', '--hard', '--quiet'], dir, log);
		if (!(reset && (await run('git', ['clean', '-fdq'], dir, log)))) {
			return ['resetting the project failed'];
		}
	}

	const { style } = JSON.parse(
		readFileSync(path.join(dir, 'components.json'), 'utf8')
	) as { style: string };
	const names = [
		...uiItems.map((item) => item.name),
		...setupItems
			.filter((item) => item.framework === framework)
			.map((item) => item.name),
	];
	const urls = names.map(
		(item) =>
			`${options.registryUrl}/${style}/${itemName(framework, item)}.json`
	);
	installFromTarballs(dir, framework, options.tarballs);
	if (
		!(await run(shadcn, ['add', ...urls, '--yes', '--overwrite'], dir, log))
	) {
		return ['shadcn add failed'];
	}

	const banner = findFile(dir, 'components/inth/consent-banner.tsx');
	if (!banner) {
		return ['components/inth/consent-banner.tsx was not installed'];
	}
	if (framework === 'next' && !existsSync(path.join(dir, 'inth.config.ts'))) {
		return ['inth.config.ts was not installed at the project root'];
	}
	const componentsDir = path.dirname(path.dirname(banner));
	writeFileSync(path.join(componentsDir, 'inth-props.tsx'), propsCheck);
	writeFileSync(path.join(componentsDir, 'inth-page.tsx'), page);
	wire(framework, dir);
	const provider = path.join(componentsDir, 'inth/inth-provider.tsx');
	declareVendor(framework, dir, provider);

	const tsc = path.join(dir, 'node_modules/.bin/tsc');
	const checkArgs = framework === 'react' ? ['-b'] : ['--noEmit'];
	if (!(await run(tsc, checkArgs, dir, log))) {
		return ['type-check failed'];
	}

	if (!options.browser) {
		return [];
	}
	return checkInBrowser(
		{
			dir,
			framework,
			log,
			projectUrl: options.browser.projectUrl,
			provider,
			screenshots: path.join(fixturesDir, name),
		},
		options.browser.instance
	);
};

const { values: args } = parseArgs({
	options: {
		base: { multiple: true, type: 'string' },
		browser: { default: false, type: 'boolean' },
		framework: { multiple: true, type: 'string' },
		fresh: { default: false, type: 'boolean' },
		inth: { type: 'string' },
	},
});

const inthDir = path.resolve(
	args.inth ?? path.join(appDir, '../../packages/sdk/sdk')
);
const fixtures = pick(frameworks, args.framework, '--framework').flatMap(
	(framework) =>
		pick(bases, args.base, '--base').map((base) => ({ base, framework }))
);

let registry: RegistryOutput = new Map();
const server = createServer((request, response) => {
	const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1');
	const file = pathname.replace(/^\/r\//u, '');
	const json = registry.get(file);
	response.writeHead(json ? 200 : 404, { 'content-type': 'application/json' });
	response.end(JSON.stringify(json ?? { error: `No ${file}` }));
});
await new Promise<void>((resolve) => {
	server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address() as AddressInfo;
const registryUrl = `http://127.0.0.1:${port}/r`;

const failures: string[] = [];
let browser: Browser | undefined;
let project: Awaited<ReturnType<typeof startExampleFixture>> | undefined;
try {
	mkdirSync(fixturesDir, { recursive: true });
	const tarballs = await packWorkspace(
		inthDir,
		path.join(fixturesDir, 'pack.log')
	);
	// The published items pin a Inth range that may not be on npm yet, so
	// the fixtures install the packed workspace copy instead.
	registry = buildRegistry({
		appDir,
		baseUrl: registryUrl,
		inthDependency: (name) => `${name}@file:${tarballs.get(name)}`,
	});
	if (args.browser) {
		browser = await chromium.launch();
		project = await startExampleFixture();
	}
	console.log(`Registry at ${registryUrl}, projects in ${fixturesDir}`);

	for (const { base, framework } of fixtures) {
		const name = `${framework}-${base}`;
		// oxlint-disable-next-line no-await-in-loop -- Parallel installs fight over Bun's cache and make the logs hard to read.
		const problems = await checkFixture(framework, base, {
			browser:
				browser && project
					? { instance: browser, projectUrl: project.projectUrl }
					: undefined,
			fresh: args.fresh,
			registryUrl,
			tarballs,
		});
		console.log(
			problems.length > 0
				? `fail  ${name}\n  ${problems.join('\n  ')}`
				: `pass  ${name}`
		);
		if (problems.length > 0) {
			const log = path.join(fixturesDir, `${name}.log`);
			failures.push(`${name}: ${problems.length} failed. Log: ${log}`);
		}
	}
} finally {
	await browser?.close();
	await project?.close();
	server.close();
}

if (failures.length > 0) {
	console.error(`\n${failures.join('\n')}`);
	process.exitCode = 1;
}
