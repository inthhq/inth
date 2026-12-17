import { createHash } from 'node:crypto';
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { runCommand } from './browser-process';
import {
	browserInstallations,
	installBrowsers,
	runBounded,
} from './install-browsers';

const archives = (dir: string) =>
	readdirSync(dir)
		.filter((file) => file.endsWith('.deb'))
		.sort()
		.map((file) => join(dir, file));

interface BrowserDependencies {
	directory: string;
	image: string;
	installations: Map<string, string>;
}

// Apt checks the installed packages when it resolves the local archives.
// Hashing the full dpkg database invalidates every shard after unrelated updates.
export const browserDependencyImage = (root = '/') =>
	createHash('sha256')
		.update(process.arch)
		.update(readFileSync(join(root, 'etc/os-release')))
		.digest('hex');

// The image can change independently of the lockfile. Check the restored
// archives and their target before passing any local file to apt.
const fingerprint = (
	files: string[],
	{ image, installations }: BrowserDependencies
) => {
	const hash = createHash('sha256')
		.update(image)
		.update(JSON.stringify([...installations.keys()].sort()));
	for (const file of files) {
		const contents = readFileSync(file);
		hash
			.update(JSON.stringify([basename(file), contents.length]))
			.update(contents);
	}
	return hash.digest('hex');
};

export const downloadDependencies = async (
	dependencies: BrowserDependencies
) => {
	const { directory, installations } = dependencies;
	rmSync(directory, { force: true, recursive: true });
	mkdirSync(directory, { recursive: true });
	// Playwright supplies the full package list, including the fonts. apt
	// authenticates the packages but leaves them uninstalled for Turbo.
	const config = join(directory, 'apt.conf');
	writeFileSync(
		config,
		[
			'APT::Get::Download-Only "true";',
			`Dir::Cache::archives "${directory}";`,
			'Acquire::http::Timeout "20";',
		].join('\n')
	);
	for (const cli of installations.values()) {
		// oxlint-disable-next-line no-await-in-loop -- apt holds a shared lock. A download-only retry never interrupts dpkg.
		await runBounded(
			['node', cli, 'install-deps', 'chromium'],
			{
				attempts: 4,
				backoff: 3000,
				idle: 90_000,
			},
			{ env: { ...process.env, APT_CONFIG: config } }
		);
	}
	const files = archives(directory);
	writeFileSync(join(directory, 'sha256'), fingerprint(files, dependencies));
	console.log(`Prepared ${files.length} Chromium dependency archives.`);
};

export const installCachedDependencies = async (
	dependencies: BrowserDependencies
): Promise<boolean> => {
	const { directory, installations } = dependencies;
	try {
		const files = archives(directory);
		if (
			readFileSync(join(directory, 'sha256'), 'utf8') !==
			fingerprint(files, dependencies)
		) {
			throw new Error('The image, Playwright versions or archives changed.');
		}
		if (files.length) {
			// Ignore any mirrors configured on the worker. An incompatible
			// base image must fall back to Playwright's normal resolution.
			await runCommand(
				[
					'apt-get',
					'install',
					'-y',
					'--no-remove',
					'--allow-downgrades=false',
					'--no-install-recommends',
					'-o',
					'Dir::Etc::sourceparts=',
					'-o',
					'Dir::Etc::sourcelist=',
					...files,
				],
				{ env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' } }
			);
		}
		for (const cli of installations.values()) {
			// oxlint-disable-next-line no-await-in-loop -- Verify the installed package set for every Playwright version.
			await runCommand(['node', cli, 'install-deps', 'chromium', '--dry-run']);
		}
		console.log(
			`Verified ${files.length} cached Chromium dependency archives.`
		);
		return true;
	} catch (error) {
		console.warn(
			'Falling back to Playwright install-deps.',
			error instanceof Error ? error.message : error
		);
		return false;
	}
};

if (import.meta.main) {
	const download = process.argv.includes('--download');
	if (process.getuid?.() !== 0 || process.platform !== 'linux') {
		if (download) {
			throw new Error('Run ci:playwright-deps in the Ubuntu CI container.');
		}
		await installBrowsers('.', true, true);
	} else {
		const dependencies = {
			directory: resolve('build/ci-playwright-deps'),
			image: browserDependencyImage(),
			installations: browserInstallations(),
		};
		if (download) {
			await downloadDependencies(dependencies);
		} else {
			const installed = await installCachedDependencies(dependencies);
			await installBrowsers('.', !installed, true);
		}
	}
}
