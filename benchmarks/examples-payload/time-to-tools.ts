#!/usr/bin/env node
/**
 * Time to tools: how long after navigation a browser with WebMCP gets the
 * consent tools on a deferred example, with `webMCP` on as by default. Builds the
 * example against the fixture backend, then loads it in Chromium with a
 * stand-in `document.modelContext` that notes when each tool registers.
 * `--slow-image-ms` adds an image that takes that long, as a real page's
 * images hold back the window `load` event a deferred engine waits for.
 *
 * Usage (from the repo root, packages built):
 *   pnpm --filter @inth/examples-payload exec tsx time-to-tools.ts \
 *     [--example nextjs] [--samples 5] [--slow-image-ms 3000] [--skip-build]
 *
 * The tools are on by default: the example needs no option.
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

import { backendEnv, exampleRuntimes } from './src/examples';
import { startFixtureBackend } from './src/fixture-backend';
import { median } from './src/metrics';

const flag = (name: string): string | undefined => {
	const index = process.argv.indexOf(name);
	return index === -1 ? undefined : process.argv[index + 1];
};

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), '../..');
const name = flag('--example') ?? 'nextjs';
const samples = Number(flag('--samples') ?? '5');
const slowImageMs = Number(flag('--slow-image-ms') ?? '0');
const example = exampleRuntimes.find((entry) => entry.name === name);
if (!example) {
	throw new Error(`Unknown example "${name}"`);
}

const run = (
	command: string[],
	env: NodeJS.ProcessEnv,
	detached = false
): ChildProcess =>
	spawn(command[0] as string, command.slice(1), {
		cwd: join(root, 'examples', name),
		detached,
		env,
		stdio: ['ignore', 'pipe', 'pipe'],
	});

const backend = await startFixtureBackend({ latencyMs: 0, port: 4591, root });
const env = {
	...process.env,
	...backendEnv(backend.url),
	NEXT_TELEMETRY_DISABLED: '1',
	NODE_ENV: 'production',
	...example.startEnv,
};

if (!process.argv.includes('--skip-build')) {
	const build = run(['bun', 'run', 'build'], env);
	let logs = '';
	build.stdout?.on('data', (chunk) => {
		logs += String(chunk);
	});
	build.stderr?.on('data', (chunk) => {
		logs += String(chunk);
	});
	const code = await new Promise((resolve) => {
		build.once('exit', resolve);
	});
	if (code !== 0) {
		throw new Error(`build failed:\n${logs.slice(-3000)}`);
	}
}

const server = await run(
	['bun', 'run', 'start', ...example.startArgs],
	env,
	true
);
const url = `http://127.0.0.1:${example.port}/`;
for (let attempt = 0; attempt < 120; attempt += 1) {
	try {
		// oxlint-disable-next-line no-await-in-loop -- Polls the server.
		if ((await fetch(url)).status < 500) {
			break;
		}
	} catch {
		// Not up yet.
	}
	// oxlint-disable-next-line no-await-in-loop -- Polling interval.
	await sleep(250);
}

const browser = await chromium.launch();
const results: {
	load: number;
	tools: number | null;
	firstCall: number | null;
	laterCall: number | null;
}[] = [];
for (let sample = 0; sample < samples; sample += 1) {
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	const context = await browser.newContext();
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	const page = await context.newPage();
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	await page.route(
		(target) => !['127.0.0.1', 'localhost'].includes(target.hostname),
		(route) => route.abort()
	);
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	await page.route('**/slow-image.png', async (route) => {
		await sleep(slowImageMs);
		await route.fulfill({
			body: Buffer.from(
				'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
				'base64'
			),
			contentType: 'image/png',
		});
	});
	// A string, so the page gets no helper the TypeScript build adds.
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	await page.addInitScript(`
		window.__tools = [];
		window.__byName = new Map();
		Object.defineProperty(document, 'modelContext', {
			value: {
				registerTool(tool) {
					window.__tools.push(performance.now());
					window.__byName.set(tool.name, tool);
				},
			},
		});
		if (${slowImageMs} > 0) {
			document.addEventListener('DOMContentLoaded', () => {
				const image = document.createElement('img');
				image.src = '/slow-image.png';
				document.body.append(image);
			});
		}
	`);
	if (process.argv.includes('--debug') && sample === 0) {
		page.on('console', (message) => {
			console.error('console', message.type(), message.text().slice(0, 300));
		});
		page.on('pageerror', (error) => {
			console.error('pageerror', String(error).slice(0, 300));
		});
		page.on('request', (request) => {
			if (request.resourceType() === 'script') {
				console.error('script', request.url());
			}
		});
	}
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	await page.goto(url);
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	const tools = await page
		.waitForFunction(
			() => (window as unknown as { __tools: number[] }).__tools.length >= 3,
			null,
			{ timeout: 20_000 }
		)
		.then(() =>
			page.evaluate(
				() => (window as unknown as { __tools: number[] }).__tools[2] ?? null
			)
		)
		.catch(() => null);
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	const load = await page.evaluate(() => {
		const [entry] = performance.getEntriesByType('navigation') as
			| PerformanceNavigationTiming[]
			| [];
		return entry?.loadEventStart ?? -1;
	});
	// The first call loads whatever the tools still need; a later one runs
	// on what is loaded. consent_snapshot changes nothing.
	const time = async (): Promise<number | null> => {
		try {
			return await page.evaluate(async () => {
				const tool = (
					window as unknown as {
						__byName: Map<string, { execute: (input: unknown) => unknown }>;
					}
				).__byName.get('consent_snapshot');
				if (!tool) {
					return null;
				}
				const started = performance.now();
				await tool.execute({});
				return performance.now() - started;
			});
		} catch {
			return null;
		}
	};
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	const firstCall = tools === null ? null : await time();
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	const laterCall = tools === null ? null : await time();
	results.push({ firstCall, laterCall, load, tools });
	// oxlint-disable-next-line no-await-in-loop -- One sample at a time.
	await context.close();
}
await browser.close();
try {
	process.kill(-(server.pid as number), 'SIGTERM');
} catch {
	server.kill('SIGTERM');
}
await backend.close();

const toolTimes = results
	.map((result) => result.tools)
	.filter((time): time is number => time !== null);
console.log(
	JSON.stringify(
		{
			example: name,
			firstCallMs: median(
				results
					.map((result) => result.firstCall)
					.filter((time): time is number => time !== null)
			),
			laterCallMs: median(
				results
					.map((result) => result.laterCall)
					.filter((time): time is number => time !== null)
			),
			loadMs: median(results.map((result) => result.load)),
			missing: results.length - toolTimes.length,
			samples: results.length,
			slowImageMs,
			toolsMs: median(toolTimes),
		},
		null,
		2
	)
);
