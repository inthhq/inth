/**
 * Builds `packages/policy-packs` and packs it to a tarball at the path given
 * as the first argument, writing `<name>.source.json` beside it with the git
 * commit and a SHA-256 digest over `packages/policy-packs/src`. Publishes
 * nothing.
 *
 * Usage: `vpx scripts/pack-policy-packs.ts <tarball-path>`
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const compareCodeUnits = (a: string, b: string): number => {
	if (a < b) {
		return -1;
	}
	if (a > b) {
		return 1;
	}
	return 0;
};

const listRelativeFiles = function listRelativeFiles(
	rootDir: string,
	prefix = ''
): string[] {
	const current = prefix === '' ? rootDir : path.join(rootDir, prefix);
	const entries = readdirSync(current, { withFileTypes: true });
	const files: string[] = [];
	for (const entry of entries) {
		const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isDirectory()) {
			files.push(...listRelativeFiles(rootDir, relative));
		} else if (entry.isFile()) {
			files.push(relative);
		}
	}
	return files.sort(compareCodeUnits);
};

/**
 * Computes a deterministic SHA-256 hex digest over every file in `srcDir`,
 * sorted by POSIX relative path and framed by path and byte length.
 */
export const hashSourceDirectory = function hashSourceDirectory(
	srcDir: string
): string {
	const hash = createHash('sha256');
	for (const relativePath of listRelativeFiles(srcDir)) {
		const contents = readFileSync(path.join(srcDir, relativePath));
		hash.update(relativePath, 'utf8');
		hash.update('\0');
		hash.update(String(contents.byteLength), 'utf8');
		hash.update('\0');
		hash.update(contents);
		hash.update('\n');
	}
	return hash.digest('hex');
};

/**
 * Metadata file path next to a tarball: strips `.tgz` or `.tar.gz` and
 * appends `.source.json`.
 */
export const sourceMetadataPath = function sourceMetadataPath(
	tarballPath: string
): string {
	const dir = path.dirname(tarballPath);
	const base = path.basename(tarballPath).replace(/(?:\.tar\.gz|\.tgz)$/u, '');
	return path.join(dir, `${base}.source.json`);
};

export interface PackPolicyPacksResult {
	commit: string;
	metadataPath: string;
	srcSha256: string;
	tarballPath: string;
}

const defaultRepoRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * Builds `packages/policy-packs`, packs it into `tarballPath`, and writes
 * `<name>.source.json` alongside it.
 */
export const packPolicyPacks = function packPolicyPacks(
	tarballPath: string,
	options: { repoRoot?: string } = {}
): PackPolicyPacksResult {
	const repoRoot = path.resolve(options.repoRoot ?? defaultRepoRoot);
	const packageDir = path.join(repoRoot, 'packages', 'policy-packs');
	const resolvedTarball = path.resolve(tarballPath);
	const metadataPath = sourceMetadataPath(resolvedTarball);

	mkdirSync(path.dirname(resolvedTarball), { recursive: true });

	execFileSync('pnpm', ['run', 'build'], {
		cwd: packageDir,
		stdio: ['ignore', 'inherit', 'inherit'],
	});
	execFileSync('pnpm', ['pack', '--out', resolvedTarball], {
		cwd: packageDir,
		stdio: ['ignore', 'inherit', 'inherit'],
	});

	const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
		cwd: repoRoot,
		encoding: 'utf8',
	}).trim();
	const srcSha256 = hashSourceDirectory(path.join(packageDir, 'src'));

	writeFileSync(
		metadataPath,
		`${JSON.stringify({ commit, srcSha256 }, null, '\t')}\n`,
		'utf8'
	);

	return {
		commit,
		metadataPath,
		srcSha256,
		tarballPath: resolvedTarball,
	};
};

const scriptPath = fileURLToPath(import.meta.url);
const isMain =
	process.argv[1] !== undefined &&
	path.resolve(process.argv[1]) === path.resolve(scriptPath);

if (isMain) {
	const [, , target] = process.argv;
	if (target === undefined || target.length === 0) {
		process.stderr.write(
			'Usage: vpx scripts/pack-policy-packs.ts <tarball-path>\n'
		);
		process.exitCode = 1;
	} else {
		const result = packPolicyPacks(target);
		process.stdout.write(
			`Packed ${result.tarballPath}\nSource metadata: ${result.metadataPath}\nCommit: ${result.commit}\nSource SHA-256: ${result.srcSha256}\n`
		);
	}
}
