import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import {
	setTimeout as delay,
	setInterval as every,
} from 'node:timers/promises';

import { runCommand, startProcess, stopProcess } from './browser-process';
import { readWorkspaces } from './workspaces';

/** Resolve installed versions from each consumer, including nested Bun installs. */
export const browserInstallations = function browserInstallations(root = '.') {
	const installations = new Map<string, string>();
	const directories = [
		'.',
		...readWorkspaces(root).map((item) => item.directory),
	];
	for (const directory of directories) {
		const manifestPath = resolve(root, directory, 'package.json');
		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
		const dependencies = {
			...manifest.dependencies,
			...manifest.devDependencies,
		};
		const require = createRequire(manifestPath);
		for (const name of ['playwright', '@playwright/test']) {
			if (!dependencies[name]) {
				continue;
			}
			const installedPath = require.resolve(`${name}/package.json`);
			const installed = JSON.parse(readFileSync(installedPath, 'utf8'));
			installations.set(
				installed.version,
				join(dirname(installedPath), 'cli.js')
			);
		}
	}
	if (!installations.size) {
		throw new Error(`No installed Playwright consumers found in ${root}`);
	}
	return installations;
};

const silence = async function silence(
	child: ChildProcess,
	idle: number,
	signal: AbortSignal
): Promise<string> {
	const output = { at: Date.now() };
	const touch = () => {
		output.at = Date.now();
	};
	child.stdout?.on('data', touch);
	child.stderr?.on('data', touch);
	for await (const _ of every(idle / 10, undefined, { signal })) {
		if (Date.now() - output.at >= idle) {
			return `printed nothing for ${idle / 1000}s`;
		}
	}
	return 'cancelled';
};

/**
 * Run a command until it succeeds, stopping its process group when an
 * attempt goes quiet. Playwright prints every 10% of a download and every
 * retry of its own, so a long silence means it is stuck.
 */
export const runBounded = async function runBounded(
	command: string[],
	{ attempts = 3, idle = 120_000, backoff = 15_000 } = {},
	options: SpawnOptions = {}
): Promise<void> {
	for (let attempt = 1; ; attempt += 1) {
		const running = startProcess(command, options);
		running.child.stdout?.pipe(process.stdout, { end: false });
		running.child.stderr?.pipe(process.stderr, { end: false });
		const watch = new AbortController();
		// oxlint-disable-next-line no-await-in-loop -- Attempts are sequential.
		const outcome = await Promise.race([
			once(running.child, 'close')
				.then(([code, signal]) =>
					code === 0 ? 'ok' : `exited ${code ?? signal}`
				)
				.catch((error: Error) => `failed to start: ${error.message}`),
			silence(running.child, idle, watch.signal).catch(() => 'cancelled'),
		]);
		watch.abort();
		if (outcome === 'ok') {
			return;
		}
		// oxlint-disable-next-line no-await-in-loop -- Release the install lock before retrying.
		await stopProcess(running.child);
		const message = `${command.join(' ')} ${outcome} (attempt ${attempt}/${attempts})`;
		if (attempt >= attempts) {
			throw new Error(`${message}\n${running.logs()}`);
		}
		process.stderr.write(`${message}; retrying.\n`);
		// oxlint-disable-next-line no-await-in-loop -- Back off between attempts.
		await delay(backoff * attempt);
	}
};

/**
 * Retry a command that must exit on its own (such as `apt-get` via Playwright's
 * `install-deps`) so transient Ubuntu mirror sync 404s or checksum mismatches
 * recover without interrupting an active package manager transaction.
 */
export const runWithRetries = async function runWithRetries(
	command: string[],
	{ attempts = 4, backoff = 3000 } = {},
	options: SpawnOptions = {}
): Promise<void> {
	for (let attempt = 1; ; attempt += 1) {
		try {
			// oxlint-disable-next-line no-await-in-loop -- Attempts are sequential.
			await runCommand(command, options);
			return;
		} catch (error) {
			if (attempt >= attempts) {
				throw error;
			}
			process.stderr.write(
				`${command.join(' ')} failed (attempt ${attempt}/${attempts}); retrying.\n`
			);
			// oxlint-disable-next-line no-await-in-loop -- Back off between attempts.
			await delay(backoff * attempt);
		}
	}
};

export const installBrowsers = async function installBrowsers(
	root = '.',
	withDependencies = false,
	onlyShell = false
) {
	const env = {
		...process.env,
		DEBUG: [process.env.DEBUG, 'pw:install'].filter(Boolean).join(','),
		PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT:
			process.env.PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT ?? '30000',
	};
	for (const [version, cli] of browserInstallations(root)) {
		process.stdout.write(`Installing Chromium for Playwright ${version}.\n`);
		// Install system libraries apart from the bounded download so a
		// stopped attempt never interrupts apt, while still retrying on
		// transient Ubuntu mirror 404s or index sync mismatches.
		if (withDependencies) {
			// oxlint-disable-next-line no-await-in-loop -- Apt and browser installations share locks.
			await runWithRetries(['node', cli, 'install-deps', 'chromium']);
		}
		// Run Playwright on Node: under Bun its download socket timeout never
		// fires, so a download stuck at 0% never gets its own retry.
		// oxlint-disable-next-line no-await-in-loop -- Apt and browser installations share locks.
		await runBounded(
			[
				'node',
				cli,
				'install',
				...(onlyShell ? ['--only-shell'] : []),
				'chromium',
			],
			{},
			{ env }
		);
	}
};

if (import.meta.main) {
	await installBrowsers(
		'.',
		process.argv.includes('--with-deps'),
		process.argv.includes('--only-shell')
	);
}
