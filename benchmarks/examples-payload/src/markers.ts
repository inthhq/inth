/**
 * Boundary detection by marker strings.
 *
 * Examples don't emit source maps, so the runner can't attribute bytes to
 * modules. Instead each boundary has strings that only its code carries,
 * and an asset that contains one counts toward that boundary. Every marker
 * is ASCII, because some minifiers escape non-ASCII characters.
 */
import type { ExamplesPayloadBoundaryMetric } from '@inth/benchmarking/examples-payload';

export type MarkerTable = Record<ExamplesPayloadBoundaryMetric, string[]>;

/** Markers that don't depend on the fixture backend. */
export const STATIC_MARKERS: Omit<MarkerTable, 'snapshotBytes'> = {
	// A tool name only `@inth/sdk/agent` carries.
	agentBytes: ['consent_snapshot'],
	// `@inth/sdk/devtools` class names.
	devtoolsBytes: ['inth-dev-tools__'],
	// The CMP API global from `@inth/sdk/iab`.
	iabBytes: ['__tcfapi'],
	// The cookie banner title in German and French.
	nonEnLocaleBytes: ['Wir respektieren deine', 'Nous respectons votre vie'],
	// A rule id from `recommendedPolicyRules()` that the fixture doesn't use.
	offlinePolicyBytes: ['quebec_opt_in'],
	// A compile error code only `@inth/policies/compile` declares.
	policyCompileBytes: ['unknown-ignore-without-counsel'],
	// A gate reason of `@inth/policies/gate`, the engine a contract-2
	// first load carries.
	policyPacksBytes: ['unsupported-semantics'],
	// The project tighten row prefix of `@inth/policies/resolve`.
	policyResolverBytes: ['project:tighten/'],
	// The contract-1 rule evaluator's policy checks (`createEvaluationPolicy`,
	// which `evaluateConsentRecord` reads).
	policyV1Bytes: ['GPC mapping cannot deny', 'Unknown policy prompt'],
	// Errors only `resolveInitFromManifest` throws: the code `manifest()`
	// loads to resolve a policy in the browser.
	resolverBytes: ['Unsupported pack field', 'Invalid matchers'],
	// An error code only the formatter of `@inth/policies/wording` declares.
	wordingFormatterBytes: ['locked-slot'],
};

interface FixtureManifestFields {
	revision?: unknown;
	policyPacks?: { fingerprints?: { policy?: unknown } }[];
	policyRules?: { fingerprints?: { policy?: unknown } }[];
	policies?: unknown;
}

/**
 * Strings that only a copy of the fixture manifest carries: its revision
 * hash and the fingerprints (or schema-3 policy hashes) of policies the
 * `/init` answer doesn't resolve. A server-rendered page legitimately carries
 * the resolved policy's fingerprint/hash and artifact digest, so those would
 * not show a snapshot. Policy ids aren't used because the fixture's ids
 * (`europe_opt_in`) also appear in the preset code.
 *
 * @param manifest - The manifest the fixture backend serves.
 * @param init - The `/init` answer the fixture backend serves.
 * @returns The snapshot markers, never empty.
 * @throws {Error} When no marker is left to detect a snapshot by.
 */
export const snapshotMarkersOf = function snapshotMarkersOf(
	manifest: unknown,
	init: unknown = null
): string[] {
	const initText = JSON.stringify(init) ?? '';
	const fields = (manifest ?? {}) as FixtureManifestFields;
	const markers: string[] = [];
	if (typeof fields.revision === 'string') {
		markers.push(fields.revision);
	}
	for (const pack of [
		...(fields.policyPacks ?? []),
		...(fields.policyRules ?? []),
	]) {
		const policy = pack.fingerprints?.policy;
		if (typeof policy === 'string') {
			markers.push(policy);
		}
	}
	if (
		typeof fields.policies === 'object' &&
		fields.policies !== null &&
		!Array.isArray(fields.policies)
	) {
		for (const policyHash of Object.keys(fields.policies)) {
			if (policyHash.length > 0) {
				markers.push(policyHash);
			}
		}
	}
	const unique = markers.filter((marker) => !initText.includes(marker));
	if (unique.length === 0) {
		throw new Error(
			'The fixture manifest has no revision or unresolved policy fingerprints to detect a snapshot by.'
		);
	}
	return unique;
};

/**
 * The full marker table for a run.
 *
 * @param manifest - The manifest the fixture backend serves.
 * @param init - The `/init` answer the fixture backend serves.
 */
export const markerTableFor = function markerTableFor(
	manifest: unknown,
	init: unknown = null
): MarkerTable {
	return {
		...STATIC_MARKERS,
		snapshotBytes: snapshotMarkersOf(manifest, init),
	};
};

/**
 * Which boundaries a piece of code carries.
 *
 * @param code - Asset or document text.
 * @param markers - Marker table for the run.
 * @returns The boundary metrics whose markers appear in `code`.
 */
export const findBoundaries = function findBoundaries(
	code: string,
	markers: MarkerTable
): ExamplesPayloadBoundaryMetric[] {
	return (Object.keys(markers) as ExamplesPayloadBoundaryMetric[]).filter(
		(metric) => markers[metric].some((marker) => code.includes(marker))
	);
};
