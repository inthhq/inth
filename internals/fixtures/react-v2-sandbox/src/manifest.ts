/**
 * A schema-3 manifest built from the conformance `/init` fixtures: one row
 * per place, valid for a day from `now`, with a text-free wording reference.
 * The mock backend serves it and `/v1/consent/wording` in manifest mode, and
 * the page bundles both for offline mode.
 */
import { v2InitFor } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2Language,
	V2Place,
} from '@inth/conformance/fixtures/v2-envelopes';
import type { V3Manifest, V3Wording } from '@inth/sdk-schema/v3';

const PLACES: readonly Exclude<V2Place, 'joint'>[] = ['DE', 'GB', 'US-CA'];
const DAY_MS = 24 * 60 * 60 * 1000;

export const sandboxManifest = function sandboxManifest(
	now = Date.now()
): V3Manifest {
	const inits = PLACES.map((place) => v2InitFor(place));
	// DE lists every service; the other places use a subset of them.
	const [de] = inits;
	if (!de) {
		throw new Error('No DE fixture');
	}
	return {
		ageBounds: [],
		artifact: de.artifact,
		envelopeInputs: de.envelopeInputs,
		issuedAt: new Date(now - 60_000).toISOString(),
		policies: Object.fromEntries(
			inits.map((init) => [init.policy.hash, init.policy])
		),
		schema: 3,
		table: inits.map((init) => [
			init.policy.coverage.territory ?? '',
			'unknown',
			init.policy.hash,
		]),
		territories: Object.fromEntries(PLACES.map((place) => [place, {}])),
		validUntil: new Date(now + DAY_MS).toISOString(),
		wording: {
			default: de.wording.default,
			offer: de.wording.offer,
			templateSet: de.wording.templateSet,
		},
	};
};

export const sandboxWording = function sandboxWording(
	language: V2Language = 'en'
): V3Wording {
	return v2InitFor('DE', undefined, language).wording;
};
