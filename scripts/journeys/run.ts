import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { build } from 'esbuild';

import {
	startProcess,
	stopProcess,
	waitForServer,
} from '../browser-process.ts';
import { reportJourney } from './report.ts';
import type { Journey } from './report.ts';
import { applyGuide, command, prepare } from './setup.ts';
import { verify } from './verify.ts';

const fixture = async function fixture(
	app: string
): Promise<{ projectUrl: string; close: () => Promise<void> }> {
	// Resolve the existing acceptance backend's SDK imports from the npm install.
	const outfile = join(app, '.journey-fixture.mjs');
	await build({
		bundle: true,
		entryPoints: [
			resolve(
				import.meta.dirname,
				'../../internals/fixtures/acceptance/src/fixture.ts'
			),
		],
		format: 'esm',
		outfile,
		packages: 'external',
		platform: 'node',
	});
	const { startExampleFixture } = await import(pathToFileURL(outfile).href);
	return startExampleFixture();
};

const availablePort = async function availablePort() {
	const socket = createServer();
	socket.listen(0, '127.0.0.1');
	await once(socket, 'listening');
	const address = socket.address();
	socket.close();
	await once(socket, 'close');
	if (!address || typeof address === 'string') {
		throw new Error('No local port');
	}
	return address.port;
};

const exercise = async function exercise(
	{ app, env }: { app: string; env: NodeJS.ProcessEnv },
	journey: Journey,
	dir: string
) {
	const { step } = journey;
	const backend = await step('fixture', () => fixture(app));
	let server: ReturnType<typeof startProcess> | undefined;
	try {
		await step('quickstart', () =>
			applyGuide(app, journey, backend.projectUrl)
		);
		await step('build', () => command(app, env, 'npm', 'run', 'build'));
		const url = await step('serve', async () => {
			const port = String(await availablePort());
			const origin = `http://127.0.0.1:${port}`;
			const args =
				journey.framework === 'nextjs'
					? ['next', 'start', '--hostname', '127.0.0.1']
					: ['astro', 'preview', '--host', '127.0.0.1'];
			server = startProcess(
				[
					join(app, 'node_modules/.bin', args[0]),
					...args.slice(1),
					'--port',
					port,
				],
				{ cwd: app, env }
			);
			await waitForServer(origin, server);
			return origin;
		});
		await verify(url, backend.projectUrl, journey, dir);
	} finally {
		await step('cleanup', async () => {
			const outcomes = await Promise.allSettled([
				backend.close(),
				server && stopProcess(server.child),
			]);
			const failures = outcomes.filter(
				(outcome) => outcome.status === 'rejected'
			);
			if (failures.length) {
				const message = failures
					.map((outcome) => String(outcome.reason))
					.join(', ');
				console.error('Cleanup failed', JSON.stringify(message));
				throw new Error(message);
			}
		});
	}
};

if (import.meta.main) {
	const base = resolve('artifacts/journeys');
	await mkdir(base, { recursive: true });
	const dir = await mkdtemp(join(base, 'run-'));
	console.log('Evidence', dir);
	const result = await reportJourney(
		process.argv.slice(2),
		dir,
		async (journey) => {
			const root = await mkdtemp(join(tmpdir(), 'inth-journey-'));
			try {
				await exercise(await prepare(root, journey), journey, dir);
			} finally {
				await rm(root, { force: true, maxRetries: 3, recursive: true });
			}
		}
	);
	if (result.status !== 'PASS') {
		process.exitCode = 1;
	}
}
