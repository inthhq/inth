import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const hasNamedKey = function hasNamedKey(
	record: unknown,
	key: string
): boolean {
	return (
		typeof record === 'object' &&
		record !== null &&
		!Array.isArray(record) &&
		Object.hasOwn(record, key)
	);
};

/**
 * Whether `<projectRoot>/package.json` lists `packageName` under
 * `dependencies` or `devDependencies`.
 *
 * Returns `false` when `package.json` is absent, unreadable, or malformed.
 *
 * @param projectRoot - Absolute path to the Expo app project root.
 * @param packageName - Package specifier to look up.
 * @returns `true` when `packageName` is declared in `dependencies` or `devDependencies`.
 */
export const hasPackageDependency = function hasPackageDependency(
	projectRoot: string,
	packageName: string
): boolean {
	let raw: string;
	try {
		raw = readFileSync(join(projectRoot, 'package.json'), 'utf8');
	} catch {
		return false;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return false;
	}

	if (typeof parsed !== 'object' || parsed === null) {
		return false;
	}

	const manifest = parsed as {
		dependencies?: unknown;
		devDependencies?: unknown;
	};

	return (
		hasNamedKey(manifest.dependencies, packageName) ||
		hasNamedKey(manifest.devDependencies, packageName)
	);
};
