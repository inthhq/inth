#!/usr/bin/env bun
/**
 * Copy the policy the platform publishes for a default project into this
 * repository, or check the copy.
 *
 * The SDK's testing policy declares a stock list of services. Every policy
 * the platform compiles declares none, and for a while that difference hid
 * a defect: on the policies session no first-party integration loaded for
 * anyone. The browser suites now run the real integrations against what the
 * platform publishes, and that is this fixture: the compiled artifact, the
 * manifest, and the init answer for an opt-in place, an opt-out place and a
 * place that owes nothing.
 *
 * The platform repository writes the files and has a test that fails when
 * they differ from what it publishes. This script keeps the copy honest on
 * this side: `source.json` records the platform commit and each file's
 * SHA-256, `--check` fails on a file that does not match its recorded hash,
 * and, when the platform repository is checked out beside this one, on a
 * file that differs from the platform's own. Without `--check` it copies
 * the files from that checkout and rewrites `source.json`.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Where the copy lives in this repository. */
export const FIXTURE_DIRECTORY = join(
	ROOT,
	'internals/fixtures/platform-default-project'
);

/** The platform repository's folder the files are written to. */
const PLATFORM_PATH = 'packages/policy-release/fixtures/sdk-default-project';

/** What `source.json` records about the copy. */
export interface FixtureSource {
	/** The platform commit the files were copied from. */
	commit: string;
	/** Each file's SHA-256, by file name. */
	files: Record<string, string>;
	/** The files' folder in the platform repository. */
	path: string;
	/** The command that writes the files there. */
	writtenBy: string;
}

const sha256 = (bytes: Buffer): string =>
	createHash('sha256').update(bytes).digest('hex');

/** The fixture files in `directory`, without `source.json`. */
const fixtureFiles = (directory: string): string[] =>
	readdirSync(directory)
		.filter((name) => name.endsWith('.json') && name !== 'source.json')
		.sort();

/** The record `source.json` holds. */
export const readFixtureSource = function readFixtureSource(): FixtureSource {
	return JSON.parse(
		readFileSync(join(FIXTURE_DIRECTORY, 'source.json'), 'utf8')
	) as FixtureSource;
};

/**
 * Every way the copy differs from its record, and from the platform's own
 * files when `platformDirectory` exists. Empty when the copy is sound.
 */
export const fixtureDifferences = function fixtureDifferences(
	platformDirectory?: string
): string[] {
	const source = readFixtureSource();
	const differences: string[] = [];
	const present = fixtureFiles(FIXTURE_DIRECTORY);
	const recorded = Object.keys(source.files).sort();
	for (const name of recorded) {
		if (!present.includes(name)) {
			differences.push(`${name}: recorded in source.json, missing here`);
		}
	}
	for (const name of present) {
		const bytes = readFileSync(join(FIXTURE_DIRECTORY, name));
		if (source.files[name] === undefined) {
			differences.push(`${name}: not recorded in source.json`);
		} else if (source.files[name] !== sha256(bytes)) {
			differences.push(`${name}: does not match its recorded SHA-256`);
		}
		if (platformDirectory !== undefined && existsSync(platformDirectory)) {
			const theirs = join(platformDirectory, name);
			if (!existsSync(theirs)) {
				differences.push(`${name}: the platform no longer writes it`);
			} else if (!readFileSync(theirs).equals(bytes)) {
				differences.push(`${name}: differs from the platform's file`);
			}
		}
	}
	if (platformDirectory !== undefined && existsSync(platformDirectory)) {
		for (const name of fixtureFiles(platformDirectory)) {
			if (!present.includes(name)) {
				differences.push(`${name}: the platform writes it, missing here`);
			}
		}
	}
	return differences;
};

const copyFromPlatform = function copyFromPlatform(platformRoot: string): void {
	const from = join(platformRoot, PLATFORM_PATH);
	mkdirSync(FIXTURE_DIRECTORY, { recursive: true });
	const files: Record<string, string> = {};
	for (const name of fixtureFiles(from)) {
		const bytes = readFileSync(join(from, name));
		writeFileSync(join(FIXTURE_DIRECTORY, name), bytes);
		files[name] = sha256(bytes);
	}
	const commit = execFileSync(
		'git',
		['-C', platformRoot, 'log', '-1', '--format=%H', '--', PLATFORM_PATH],
		{ encoding: 'utf8' }
	).trim();
	const source: FixtureSource = {
		commit,
		files,
		path: PLATFORM_PATH,
		writtenBy: 'pnpm policies:sdk-fixture:write',
	};
	writeFileSync(
		join(FIXTURE_DIRECTORY, 'source.json'),
		`${JSON.stringify(source, null, '\t')}\n`
	);
};

if (import.meta.main) {
	// The platform repository sits beside this one in a full workspace.
	const platformRoot =
		process.env.INTH_PLATFORM_ROOT ?? join(ROOT, '..', 'monorepo');
	if (process.argv.includes('--check')) {
		const differences = fixtureDifferences(join(platformRoot, PLATFORM_PATH));
		if (differences.length > 0) {
			console.error(
				`The default project fixture is out of date:\n  ${differences.join('\n  ')}\nRun: bun scripts/sync-platform-default-project.ts`
			);
			process.exit(1);
		}
		console.log(
			`The default project fixture matches its record (platform commit ${readFixtureSource().commit.slice(0, 12)}).`
		);
	} else {
		if (!existsSync(join(platformRoot, PLATFORM_PATH))) {
			console.error(
				`No platform checkout with the fixture at ${platformRoot}. Set INTH_PLATFORM_ROOT.`
			);
			process.exit(1);
		}
		copyFromPlatform(platformRoot);
		console.log(`Copied the default project fixture from ${platformRoot}.`);
	}
}
