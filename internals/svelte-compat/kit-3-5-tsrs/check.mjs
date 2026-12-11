import { spawnSync } from 'node:child_process';
import {
	cpSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const compatDir = import.meta.dirname;
const exampleDir = path.resolve(compatDir, '../../../examples/sveltekit');
const blockTsUrl = pathToFileURL(path.join(compatDir, 'block-ts.mjs')).href;
const svelteKitBin = path.join(compatDir, 'node_modules/.bin/svelte-kit');
const tsrsBin = path.join(compatDir, 'node_modules/.bin/tsrs');

const TYPE_ASSERTION_SOURCE = `import type { InthProviderState } from '@inth/svelte/kit';

import type { LayoutServerData, LayoutServerLoad } from './$types';
import { load } from './+layout.server';

type AssertExact<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
		? true
		: never;

export const checkLoad: LayoutServerLoad = load;
export const checkConsent: AssertExact<
	LayoutServerData['consent'],
	InthProviderState
> = true;
`;

const assert = (condition, message) => {
	if (!condition) {
		throw new Error(message);
	}
};

const run = (command, args, { cwd, env }) => {
	const result = spawnSync(command, args, {
		cwd,
		encoding: 'utf8',
		env,
	});
	if (result.error) {
		throw result.error;
	}
	return result;
};

const workDir = mkdtempSync(path.join(compatDir, '.check-'));

try {
	cpSync(path.join(exampleDir, 'src'), path.join(workDir, 'src'), {
		recursive: true,
	});
	cpSync(
		path.join(exampleDir, 'tsconfig.json'),
		path.join(workDir, 'tsconfig.json')
	);
	cpSync(
		path.join(exampleDir, 'vite.config.ts'),
		path.join(workDir, 'vite.config.ts')
	);
	const envFile = path.join(exampleDir, '.env');
	if (existsSync(envFile)) {
		cpSync(envFile, path.join(workDir, '.env'));
	}
	writeFileSync(
		path.join(workDir, 'package.json'),
		`${JSON.stringify(
			{
				name: '@inth/svelte-compat-kit-3-5-tsrs-staged',
				private: true,
				type: 'module',
			},
			null,
			2
		)}\n`,
		'utf8'
	);

	const tracePath = path.join(workDir, 'compiler-trace.log');
	const existingNodeOptions = process.env.NODE_OPTIONS?.trim();
	const nodeOptions = existingNodeOptions
		? `${existingNodeOptions} --import=${blockTsUrl}`
		: `--import=${blockTsUrl}`;
	const syncEnv = {
		...process.env,
		INTH_TSRS_COMPAT_TRACE: tracePath,
		NODE_OPTIONS: nodeOptions,
	};

	const syncResult = run(svelteKitBin, ['sync'], {
		cwd: workDir,
		env: syncEnv,
	});
	const syncOutput = `${syncResult.stdout}\n${syncResult.stderr}`;
	assert(
		syncResult.status === 0,
		`svelte-kit sync failed (exit ${syncResult.status}):\n${syncOutput}`
	);
	for (const warningCode of [
		'typescript_unsupported',
		'tsconfig_invalid',
		'tsconfig_extends_missing',
	]) {
		assert(
			!syncOutput.includes(warningCode),
			`svelte-kit sync reported ${warningCode}:\n${syncOutput}`
		);
	}

	assert(
		existsSync(tracePath),
		'Expected block-ts.mjs to record compiler resolution trace, but no trace file was written.'
	);
	const traceEntries = new Set(
		readFileSync(tracePath, 'utf8')
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
	);
	assert(
		traceEntries.has('blocked:typescript'),
		`Expected svelte-kit sync to attempt and fail resolving 'typescript'. Trace:\n${[...traceEntries].join('\n')}`
	);
	for (const required of [
		'resolved:tsrs',
		'resolved:tsrs/sync',
		'resolved:tsrs/ast',
	]) {
		assert(
			traceEntries.has(required),
			`Expected svelte-kit sync to resolve '${required.slice('resolved:'.length)}'. Trace:\n${[...traceEntries].join('\n')}`
		);
	}

	const generatedTsconfig = path.join(
		workDir,
		'node_modules/$app/tsconfig.json'
	);
	const generatedTypes = path.join(
		workDir,
		'.svelte-kit/types/src/routes/$types.d.ts'
	);
	assert(
		existsSync(generatedTsconfig),
		`Expected svelte-kit sync to generate ${generatedTsconfig}`
	);
	assert(
		existsSync(generatedTypes),
		`Expected svelte-kit sync to generate ${generatedTypes}`
	);

	const typesContent = readFileSync(generatedTypes, 'utf8');
	assert(
		typesContent.includes('LayoutServerLoad') &&
			typesContent.includes('LayoutServerData'),
		`Generated $types.d.ts does not declare LayoutServerLoad and LayoutServerData:\n${typesContent}`
	);

	writeFileSync(
		path.join(workDir, 'src/routes/check-load-consent.ts'),
		TYPE_ASSERTION_SOURCE,
		'utf8'
	);

	const typecheckResult = run(tsrsBin, ['--noEmit', '-p', 'tsconfig.json'], {
		cwd: workDir,
		env: syncEnv,
	});
	assert(
		typecheckResult.status === 0,
		`tsrs --noEmit failed (exit ${typecheckResult.status}):\n${typecheckResult.stdout}\n${typecheckResult.stderr}`
	);

	console.log(
		'Verified SvelteKit 3.5 + tsrs: blocked typescript, loaded tsrs facade, generated $types, and type-checked examples/sveltekit +layout.server.ts against LayoutServerLoad.'
	);
} finally {
	rmSync(workDir, { force: true, recursive: true });
}
