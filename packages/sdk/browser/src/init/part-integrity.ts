/**
 * Build-time SHA-384 Subresource Integrity hashes for every companion script
 * file loaded by `inth.js`, `inth.hosted.js`, `inth.engine.js`, `inth.iab.js`,
 * and `inth.headless.js`.
 *
 * `scripts/stamp-part-integrity.ts` replaces each `__INTH_SRI_*__` sentinel in
 * the built IIFE bundles right after `rslib build` finishes, in topological
 * order (leaf parts -> `inth.engine.js` -> `inth.js` / `inth.hosted.js`), so
 * every dynamically loaded companion file is cryptographically verified by the
 * browser's native SRI check.
 *
 * @packageDocumentation
 * @internal
 */

import type { InitFile } from './part-src';

const PART_INTEGRITY: Record<InitFile, string> = {
	agent: '__INTH_SRI_AGENT__',
	card: '__INTH_SRI_CARD__',
	drawer: '__INTH_SRI_DRAWER__',
	engine: '__INTH_SRI_ENGINE__',
	manifests: '__INTH_SRI_MANIFESTS__',
	pill: '__INTH_SRI_PILL__',
	session: '__INTH_SRI_SESSION__',
	strip: '__INTH_SRI_STRIP__',
};

/**
 * Returns the SHA-384 `integrity` attribute value (`sha384-...`) for `file`
 * when stamped in a production bundle, or `undefined` when running against
 * unbuilt source (such as unit tests).
 *
 * @internal
 */
export const partIntegrity = function partIntegrity(
	file: InitFile
): string | undefined {
	const value = PART_INTEGRITY[file];
	return value.startsWith('sha384-') ? value : undefined;
};
