import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { startProcess, stopProcess } from '../browser-process.ts';
import type { Journey } from './report.ts';

export const environment = function environment(home: string) {
	return {
		ASTRO_TELEMETRY_DISABLED: '1',
		CI: '1',
		HOME: home,
		INTH_ON_BUILD_ERROR: 'fail',
		INTH_TELEMETRY_DISABLED: '1',
		NEXT_TELEMETRY_DISABLED: '1',
		PATH: process.env.PATH,
		npm_config_audit: 'false',
		npm_config_cache: join(homedir(), '.npm'),
		npm_config_fund: 'false',
		npm_config_ignore_scripts: 'true',
		npm_config_registry: 'https://registry.npmjs.org/',
	};
};

export const command = async function command(
	cwd: string,
	env: NodeJS.ProcessEnv,
	...args: string[]
) {
	const running = startProcess(args, { cwd, env });
	let stdout = '';
	running.child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
		stdout += chunk;
	});
	try {
		const signal = AbortSignal.timeout(360_000);
		const [code] = await once(running.child, 'close', { signal }).catch(
			(cause: Error) => {
				const reason = signal.aborted ? 'timed out after 360s' : cause.message;
				throw new Error(
					`${args[0]} ${reason}: ${running.logs().slice(-1800)}`,
					{ cause }
				);
			}
		);
		if (code !== 0) {
			throw new Error(
				`${args[0]} exited ${code}: ${running.logs().slice(-1800)}`
			);
		}
		return stdout;
	} finally {
		await stopProcess(running.child);
	}
};

const installedVersion = async function installedVersion(
	app: string,
	name: string
): Promise<string> {
	return JSON.parse(
		await readFile(join(app, 'node_modules', name, 'package.json'), 'utf8')
	).version;
};

export const prepare = async function prepare(root: string, journey: Journey) {
	const { framework, version, path, step, versions } = journey;
	const next = framework === 'nextjs';
	const app = join(root, 'site');
	const home = join(root, 'home');
	const env = environment(home);
	await step('scaffold', async () => {
		await mkdir(home);
		const args = next
			? [
					'create-next-app@latest',
					'site',
					'--yes',
					'--app',
					'--ts',
					'--empty',
					'--no-tailwind',
					'--no-eslint',
					'--disable-git',
					'--skip-install',
					'--use-npm',
					'--no-agent-feedback',
				]
			: [
					'create-astro@latest',
					'site',
					'--template',
					'minimal',
					'--no-install',
					'--no-git',
					'--no-ai',
					'--yes',
					'--skip-houston',
				];
		await command(root, env, 'npx', '--yes', ...args);
	});
	const guide = next ? 'next' : 'astro';
	if (path === 'cli') {
		await step('cli-preview', async () => {
			const cli = join(root, 'cli');
			await mkdir(cli);
			await command(cli, env, 'npm', 'install', '@inth/cli@latest');
			versions.cli = await installedVersion(cli, '@inth/cli');
			const output = await command(
				app,
				{
					...env,
					INTH_DEV_API_ORIGIN: 'https://127.0.0.1:1',
					INTH_DEV_DASHBOARD_ORIGIN: 'https://127.0.0.1:1',
				},
				join(cli, 'node_modules/.bin/inth'),
				'--auth',
				'agent',
				'init',
				'--organization',
				'local-fixture',
				'--dry-run',
				'--json'
			);
			const { data } = JSON.parse(output);
			if (!data?.dryRun) {
				throw new Error('Expected a CLI setup preview');
			}
			const inputs = JSON.parse(
				data.prompt.split('Public setup inputs:').at(-1)
			);
			if (
				inputs.framework !== (next ? 'next-app' : 'astro-static') ||
				inputs.quickstart !== `https://inth.com/docs/sdk/${guide}/quickstart.md`
			) {
				throw new Error('CLI did not select the expected framework quickstart');
			}
		});
	}
	await step('install', async () => {
		const adapter = `@inth/${framework}`;
		const release =
			version === 'latest'
				? (
						await command(
							app,
							env,
							'npm',
							'view',
							`${adapter}@latest`,
							'version'
						)
					).trim()
				: version;
		await command(
			app,
			env,
			'npm',
			'install',
			'--save-exact',
			`${adapter}@${release}`,
			`@inth/integrations@${release}`,
			...(next ? [] : ['@astrojs/svelte', 'svelte'])
		);
		versions.framework = await installedVersion(app, next ? 'next' : 'astro');
		versions.adapter = await installedVersion(app, adapter);
		versions.sdk = await installedVersion(app, '@inth/sdk');
		versions.integrations = await installedVersion(app, '@inth/integrations');
		if (
			[versions.adapter, versions.sdk, versions.integrations].some(
				(v) => v !== release
			)
		) {
			throw new Error('Installed SDK versions disagree');
		}
	});
	return { app, env };
};

export const applyGuide = async function applyGuide(
	app: string,
	journey: Journey,
	projectUrl: string
) {
	const next = journey.framework === 'nextjs';
	const folder = join(app, 'node_modules/@inth', journey.framework);
	const guide = join(
		'docs/frameworks',
		next ? 'next' : 'astro',
		'quickstart.md'
	);
	if (!(await readFile(join(folder, 'AGENTS.md'), 'utf8')).includes(guide)) {
		throw new Error('No bundled quickstart link');
	}
	const markdown = await readFile(join(folder, guide), 'utf8');
	const files = next
		? ['.env.local', 'next.config.ts', 'inth.config.ts', 'app/layout.tsx']
		: [
				'.env',
				'astro.config.mjs',
				'src/inth.client.ts',
				'src/layouts/base.astro',
			];
	// Only write known destinations. A fresh Astro app uses static output.
	const source = next
		? markdown
		: markdown.replace(/### Server output[\s\S]*?### Static output/u, '');
	const blocks = Array.from(
		source.matchAll(/^```\w+ title="(?<file>[^"]+)"\n(?<code>[\s\S]*?)^```$/gmu)
	);
	await Promise.all(
		files.map(async (file) => {
			let code = blocks.find((block) => block.groups?.file === file)?.groups
				?.code;
			if (!code) {
				throw new Error(`Quickstart is missing ${file}`);
			}
			if (file.startsWith('.env')) {
				if (
					code.trim() !==
					`${next ? 'NEXT_' : ''}PUBLIC_INTH_PROJECT_URL=https://your-project.inth.app`
				) {
					throw new Error('Unexpected project URL example');
				}
				code = code.replace('https://your-project.inth.app', projectUrl);
			}
			if (journey.broken && file === files.at(-1)) {
				const withoutBanner = code.replace(/<ConsentBanner\s*\/>/u, '');
				if (withoutBanner === code) {
					throw new Error(
						`Could not remove ConsentBanner from ${file} for --broken-doc`
					);
				}
				code = withoutBanner;
			}
			const target = join(app, file);
			await mkdir(dirname(target), { recursive: true });
			await writeFile(target, code);
		})
	);
	if (next) {
		await writeFile(join(app, 'app/globals.css'), '');
	} else {
		await writeFile(
			join(app, 'src/pages/index.astro'),
			`---
import Base from '../layouts/base.astro';
---
<Base title="Journey"><main>Consent example</main></Base>
`
		);
	}
};
