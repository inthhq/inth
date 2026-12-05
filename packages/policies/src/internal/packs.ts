import type { Artifact, CompiledPack } from '../artifact';
import type { Id, Instant } from '../types';
import { activeAt } from './interval';
import { uniqueSorted } from './order';

/**
 * The compiled packs of `ids` in force at `at`, deduplicated and sorted by id,
 * as `resolve` applies them: drops packs covered by an active `not-covered`
 * attestation at `at`, omits ids absent from the artifact, and drops packs
 * whose `effective` window does not include `at`.
 */
export const activePacks = function activePacks(
	artifact: Artifact,
	ids: readonly Id[],
	at: Instant
): CompiledPack[] {
	const notCovered = new Set(
		artifact.config.attestations
			.filter((a) => a.kind === 'not-covered' && activeAt(a.effective, at))
			.map((a) => (a.kind === 'not-covered' ? a.pack : ''))
	);
	return uniqueSorted(ids)
		.filter((id) => !notCovered.has(id))
		.map((id) => artifact.packs[id])
		.filter(
			(pack): pack is CompiledPack =>
				pack !== undefined && activeAt(pack.effective, at)
		);
};
