import type { SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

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

/**
 * Run a command until it succeeds, stopping its process group after each
 * attempt's wall-clock limit. A browser download can stall at 0% with the
 * socket still open, which Playwright's idle timeout never notices.
 */
export const runBounded = async function runBounded(
	command: string[],
	{ attempts = 3, timeout = 300_000, backoff = 15_000 } = {},
	options: SpawnOptions = {}
): Promise<void> {
	for (let attempt = 1; ; attempt += 1) {
		const running = startProcess(command, options);
		running.child.stdout?.pipe(process.stdout, { end: false });
		running.child.stderr?.pipe(process.stderr, { end: false });
		let timer: ReturnType<typeof setTimeout> | undefined;
		// oxlint-disable-next-line no-await-in-loop -- Attempts are sequential.
		const outcome = await Promise.race([
			once(running.child, 'close').then(
				([code, signal]) => (code === 0 ? 'ok' : `exited ${code ?? signal}`),
				(error: Error) => `failed to start: ${error.message}`
			),
			new Promise<string>((resolve) => {
				timer = setTimeout(
					() => resolve(`timed out after ${timeout / 1000}s`),
					timeout
				);
			}),
		]);
		clearTimeout(timer);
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

export const installBrowsers = async function installBrowsers(
	root = '.',
	withDependencies = false
) {
	const env = {
		...process.env,
		PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT:
			process.env.PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT ?? '30000',
	};
	for (const [version, cli] of browserInstallations(root)) {
		process.stdout.write(`Installing Chromium for Playwright ${version}.\n`);
		// Install system libraries apart from the bounded download so a
		// stopped attempt never interrupts apt.
		if (withDependencies) {
			// oxlint-disable-next-line no-await-in-loop -- Apt and browser installations share locks.
			await runCommand(['bun', cli, 'install-deps', 'chromium']);
		}
		// oxlint-disable-next-line no-await-in-loop -- Apt and browser installations share locks.
		await runBounded(['bun', cli, 'install', 'chromium'], {}, { env });
	}
};

if (import.meta.main) {
	await installBrowsers('.', process.argv.includes('--with-deps'));
}
