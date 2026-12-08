/**
 * Shared edge-safe resolver that picks the primary choice policy from a
 * schema-3 manifest and resolves its first-paint state for build-time static
 * banners (used by both `@inth/sdk/build` for React SPAs and `@inth/astro`
 * for prerendered `hosted()` pages).
 *
 * @packageDocumentation
 * @internal
 */
import type { V3InitOutput, V3Manifest, V3Wording } from '@inth/sdk-schema/v3';
import {
	expandManifestWording,
	resolveManifestWordingLanguage,
	V3_FALLBACK_TERRITORY,
} from '@inth/sdk-schema/v3-wire';

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { resolveFirstPaint } from './server';
import type { FirstPaint } from './server';
import type { V2Transport } from './transport';

/** Resolved build-time schema-3 static banner candidate. @internal */
export interface V3StaticBannerFirstPaint {
	branding: ConsentSnapshot['branding'];
	language: string;
	paint: FirstPaint;
	policyHash: string;
	templateSet: string;
}

/**
 * Candidate policies in a schema-3 manifest ordered by how many non-fallback
 * territory rows in `manifest.table` map to each hash, so the most common
 * choice policy (such as `europe-opt-in`) is rendered into static HTML.
 */
const rankedV3Policies = function rankedV3Policies(manifest: V3Manifest) {
	const counts = new Map<string, number>();
	const sampleTerritory = new Map<string, string>();
	for (const [territory, , hash] of manifest.table) {
		if (territory === V3_FALLBACK_TERRITORY) {
			continue;
		}
		counts.set(hash, (counts.get(hash) ?? 0) + 1);
		if (!sampleTerritory.has(hash)) {
			sampleTerritory.set(hash, territory);
		}
	}
	return Object.values(manifest.policies)
		.filter((policy) => policy.settings.firstLayerFloor === 'choice')
		.sort((left, right) => {
			const leftActive = left.coverage.status === 'active' ? 1 : 0;
			const rightActive = right.coverage.status === 'active' ? 1 : 0;
			if (leftActive !== rightActive) {
				return rightActive - leftActive;
			}
			return (counts.get(right.hash) ?? 0) - (counts.get(left.hash) ?? 0);
		})
		.map((policy) => ({
			policy,
			territory: sampleTerritory.get(policy.hash) ?? null,
		}));
};

/**
 * Resolves the primary choice policy's first-paint state from a schema-3
 * manifest, in `options.language`, for build-time static banner rendering.
 *
 * @internal
 */
export const resolveV3StaticBannerFirstPaint =
	async function resolveV3StaticBannerFirstPaint(
		manifest: V3Manifest,
		options: {
			consentCategories?: readonly AllConsentNames[];
			language: string;
			wording?: V3Wording;
		}
	): Promise<V3StaticBannerFirstPaint | undefined> {
		const resolvedLang = resolveManifestWordingLanguage(
			manifest.wording,
			options.language
		);
		const wording =
			expandManifestWording(
				manifest.wording,
				manifest.wording.templateSet,
				resolvedLang
			) ?? options.wording;
		if (!wording) {
			return undefined;
		}
		const branding: ConsentSnapshot['branding'] = manifest.branding ?? 'inth';
		const issuedAtMs = Date.parse(manifest.issuedAt);
		const now = Number.isFinite(issuedAtMs) ? issuedAtMs : Date.now();
		const candidates = await Promise.all(
			rankedV3Policies(manifest).map(async ({ policy, territory }) => {
				const view: V3InitOutput = {
					ageBounds: manifest.ageBounds,
					artifact: manifest.artifact,
					branding,
					envelopeInputs: manifest.envelopeInputs,
					policy: {
						...policy,
						coverage:
							policy.coverage.status === 'active'
								? { ...policy.coverage, territory }
								: policy.coverage,
					},
					resolution: {
						age: { input: 'unknown', source: 'none' },
						at: manifest.issuedAt,
						packs: [],
						place: { source: 'cdn', territory },
						registration: 'none',
					},
					schema: 3,
					scriptRegistry: manifest.scriptRegistry,
					serverTime: manifest.issuedAt,
					wording,
				};
				const transport: V2Transport = {
					commands: () => Promise.reject(new Error('unused')),
					init: () => Promise.resolve(view),
					state: () => Promise.reject(new Error('unused')),
				};
				try {
					const paint = await resolveFirstPaint({
						consentCategories: options.consentCategories,
						headers: {},
						now,
						transport,
					});
					return paint.firstLayer === 'choice'
						? {
								branding,
								language: wording.language,
								paint,
								policyHash: policy.hash,
								templateSet: wording.templateSet,
							}
						: undefined;
				} catch {
					return undefined;
				}
			})
		);
		return candidates.find((candidate) => candidate !== undefined);
	};
