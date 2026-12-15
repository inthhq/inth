import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import semver from 'semver';

export interface Journey {
	framework: 'nextjs' | 'astro';
	path: 'docs' | 'cli';
	version: string;
	broken: boolean;
	versions: Record<string, string>;
	decisions: { choice: string; analytics: boolean; tagRequests: number }[];
	screenshots: string[];
	step: <T>(name: string, run: () => T | Promise<T>) => Promise<T>;
}

export const reportJourney = async function reportJourney(
	args: string[],
	dir: string,
	run: (journey: Journey) => Promise<void>,
	log: (line: string) => void = console.log
) {
	const started = Date.now();
	const [framework, path, version = 'latest', flag] = args;
	const broken = flag === '--broken-doc';
	const steps: { name: string; status: string; ms: number }[] = [];
	const versions: Record<string, string> = { node: process.version };
	const screenshots: string[] = [];
	const decisions: Journey['decisions'] = [];
	let failedStep: string | undefined;
	let error: string | undefined;
	const step = async <T>(name: string, action: () => T | Promise<T>) => {
		const before = Date.now();
		let status = 'PASS';
		try {
			return await action();
		} catch (cause) {
			status = 'FAIL';
			// A later failure during cleanup must not obscure the original step.
			failedStep ??= name;
			error ??= (cause instanceof Error ? cause.message : String(cause)).slice(
				-2000
			);
			throw cause;
		} finally {
			const ms = Date.now() - before;
			steps.push({ ms, name, status });
			log(`${status} ${name} ${ms}ms`);
		}
	};
	try {
		await mkdir(dir, { recursive: true });
		const inputs = await step('inputs', () => {
			if (
				(framework !== 'nextjs' && framework !== 'astro') ||
				(path !== 'docs' && path !== 'cli') ||
				(version !== 'latest' && semver.valid(version) !== version) ||
				(flag !== undefined && (!broken || path !== 'docs')) ||
				args.length > 4
			) {
				throw new Error(
					'Expected nextjs|astro docs|cli [latest|semver] [--broken-doc (docs only)]'
				);
			}
			return { framework, path } as const;
		});
		await run({
			...inputs,
			broken,
			decisions,
			screenshots,
			step,
			version,
			versions,
		});
		if (broken) {
			throw new Error('Broken example unexpectedly passed');
		}
	} catch (cause) {
		failedStep ??= 'runner';
		error ??= (cause instanceof Error ? cause.message : String(cause)).slice(
			-2000
		);
	}
	const result = {
		broken,
		decisions,
		error,
		failedStep,
		framework,
		hostedVerified: false,
		ms: Date.now() - started,
		path,
		schemaVersion: 1,
		screenshots,
		status: failedStep ? 'FAIL' : 'PASS',
		steps,
		target: 'local',
		version,
		versions,
	};
	try {
		await writeFile(
			join(dir, 'journey-report.json'),
			`${JSON.stringify(result, null, 2)}\n`
		);
	} catch (cause) {
		result.status = 'FAIL';
		result.failedStep ??= 'evidence';
		result.error ??= String(cause);
		log('FAIL evidence');
	}
	log(`JOURNEY_RESULT ${JSON.stringify(result)}`);
	return result;
};
