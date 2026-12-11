/**
 * Stamps SHA-384 Subresource Integrity (`integrity="sha384-..."`) hashes for
 * every companion script file into the built IIFE bundles under `dist/`.
 *
 * Topological order guarantees zero circular dependencies:
 * 1. Hash leaf parts (`agent`, `card`, `drawer`, `manifests`, `pill`, `session`, `strip`).
 * 2. Stamp leaf hashes into mid-level bundles (`inth.engine.js`, `inth.iab.js`,
 *    `inth.headless.js`, `inth.testing.js`), clearing any unused sentinel.
 * 3. Hash the stamped `inth.engine.js`.
 * 4. Stamp all 8 hashes (leaf parts + `engine`) into `inth.js` and `inth.hosted.js`.
 * 5. Verify zero `__INTH_SRI_` sentinels remain in any IIFE bundle and every
 *    embedded hash matches the actual file bytes on disk.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LEAF_PARTS = [
	['inth.agent.js', '__INTH_SRI_AGENT__'],
	['inth.card.js', '__INTH_SRI_CARD__'],
	['inth.drawer.js', '__INTH_SRI_DRAWER__'],
	['inth.manifests.js', '__INTH_SRI_MANIFESTS__'],
	['inth.pill.js', '__INTH_SRI_PILL__'],
	['inth.session.js', '__INTH_SRI_SESSION__'],
	['inth.strip.js', '__INTH_SRI_STRIP__'],
] as const;

const ENGINE_PART = ['inth.engine.js', '__INTH_SRI_ENGINE__'] as const;

const MID_LEVEL_BUNDLES = [
	'inth.engine.js',
	'inth.iab.js',
	'inth.headless.js',
	'inth.testing.js',
] as const;

const ROOT_BUNDLES = ['inth.js', 'inth.hosted.js'] as const;

const sha384Integrity = (content: Buffer | string): string =>
	`sha384-${createHash('sha384').update(content).digest('base64')}`;

const replaceAllSentinels = (
	source: string,
	replacements: ReadonlyMap<string, string>
): string => {
	let output = source;
	for (const [sentinel, value] of replacements) {
		if (output.includes(sentinel)) {
			output = output.replaceAll(sentinel, value);
		}
	}
	return output;
};

/**
 * Stamps SHA-384 companion script hashes across `distDir` and verifies the
 * complete integrity chain on disk.
 */
export const stampPartIntegrity = function stampPartIntegrity(
	distDir: string
): Record<string, string> {
	const absDir = resolve(distDir);
	const hashes: Record<string, string> = {};
	const leafReplacements = new Map<string, string>();

	// 1. Compute SHA-384 integrity for every leaf companion file.
	for (const [fileName, sentinel] of LEAF_PARTS) {
		const filePath = join(absDir, fileName);
		if (!existsSync(filePath)) {
			throw new Error(`Missing companion bundle for SRI stamping: ${filePath}`);
		}
		const content = readFileSync(filePath);
		if (content.toString('utf8').includes('__INTH_SRI_')) {
			throw new Error(
				`Leaf companion bundle ${fileName} unexpectedly contains an __INTH_SRI_ sentinel`
			);
		}
		const integrity = sha384Integrity(content);
		hashes[fileName] = integrity;
		leafReplacements.set(sentinel, integrity);
	}

	// 2. Stamp leaf hashes into mid-level bundles (engine, iab, headless, testing).
	const midReplacements = new Map<string, string>([
		...leafReplacements,
		[ENGINE_PART[1], ''],
	]);
	for (const fileName of MID_LEVEL_BUNDLES) {
		const filePath = join(absDir, fileName);
		if (!existsSync(filePath)) {
			continue;
		}
		const original = readFileSync(filePath, 'utf8');
		const stamped = replaceAllSentinels(original, midReplacements);
		if (stamped !== original) {
			writeFileSync(filePath, stamped, 'utf8');
		}
	}

	// 3. Hash the stamped inth.engine.js.
	const enginePath = join(absDir, ENGINE_PART[0]);
	if (!existsSync(enginePath)) {
		throw new Error(`Missing engine bundle for SRI stamping: ${enginePath}`);
	}
	const engineIntegrity = sha384Integrity(readFileSync(enginePath));
	hashes[ENGINE_PART[0]] = engineIntegrity;

	// 4. Stamp all 8 companion hashes (leaf parts + stamped engine) into inth.js & inth.hosted.js.
	const rootReplacements = new Map<string, string>([
		...leafReplacements,
		[ENGINE_PART[1], engineIntegrity],
	]);
	for (const fileName of ROOT_BUNDLES) {
		const filePath = join(absDir, fileName);
		if (!existsSync(filePath)) {
			throw new Error(`Missing root bundle for SRI stamping: ${filePath}`);
		}
		const original = readFileSync(filePath, 'utf8');
		const stamped = replaceAllSentinels(original, rootReplacements);
		writeFileSync(filePath, stamped, 'utf8');
		hashes[fileName] = sha384Integrity(Buffer.from(stamped, 'utf8'));
	}

	// 5. Verify zero unstamped sentinels remain and all embedded hashes match disk.
	const allChecked = [
		...ROOT_BUNDLES,
		...MID_LEVEL_BUNDLES,
		...LEAF_PARTS.map(([fileName]) => fileName),
	];
	for (const fileName of allChecked) {
		const filePath = join(absDir, fileName);
		if (!existsSync(filePath)) {
			continue;
		}
		const text = readFileSync(filePath, 'utf8');
		if (text.includes('__INTH_SRI_')) {
			throw new Error(
				`Unstamped __INTH_SRI_ sentinel remains in ${fileName} after stamping`
			);
		}
	}

	for (const fileName of ROOT_BUNDLES) {
		const text = readFileSync(join(absDir, fileName), 'utf8');
		for (const required of [
			'inth.engine.js',
			'inth.session.js',
			'inth.card.js',
			'inth.strip.js',
			'inth.pill.js',
			'inth.drawer.js',
		]) {
			const expected = sha384Integrity(readFileSync(join(absDir, required)));
			if (!text.includes(expected)) {
				throw new Error(
					`${fileName} does not contain expected SHA-384 SRI hash for ${required}`
				);
			}
		}
	}

	const midExpected: readonly (readonly [string, readonly string[]])[] = [
		[
			'inth.engine.js',
			['inth.session.js', 'inth.manifests.js', 'inth.agent.js'],
		],
		['inth.iab.js', ['inth.session.js', 'inth.manifests.js', 'inth.agent.js']],
		['inth.headless.js', ['inth.manifests.js', 'inth.agent.js']],
	];
	for (const [bundleName, companions] of midExpected) {
		const bundlePath = join(absDir, bundleName);
		if (!existsSync(bundlePath)) {
			throw new Error(
				`Missing expected bundle for SRI verification: ${bundlePath}`
			);
		}
		const bundleText = readFileSync(bundlePath, 'utf8');
		for (const required of companions) {
			const expected = sha384Integrity(readFileSync(join(absDir, required)));
			if (!bundleText.includes(expected)) {
				throw new Error(
					`${bundleName} does not contain expected SHA-384 SRI hash for ${required}`
				);
			}
		}
	}

	return hashes;
};

const isDirectRun =
	process.argv[1] !== undefined &&
	resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
	const targetDir =
		process.argv[2] ??
		resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
	stampPartIntegrity(targetDir);
}
