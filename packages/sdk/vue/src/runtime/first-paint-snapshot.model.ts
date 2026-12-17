/**
 * Lightweight first-paint snapshot and transport helpers carried from SSR into
 * browser hydration. Kept free of UI surface/controller and `toClientPolicy` /
 * `vocabulary` imports so deferred Nuxt startup stays minimal before the
 * consent engine chunk loads.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot, KernelOverrides } from '@inth/sdk/engine';
import type { V3InitOutput } from '@inth/sdk/schema/v3';
import type { FirstPaintPayload } from '@inth/sdk/server';
import type { FirstPaint, V2Transport } from '@inth/sdk/session';

/**
 * JSON-serializable server first paint passed from SSR to browser hydration.
 *
 * @internal
 */
export interface NuxtFirstPaint {
	readonly contract: 2;
	readonly payload: FirstPaintPayload;
	readonly envelope: FirstPaint['envelope'];
	readonly init: V3InitOutput;
	readonly now: number;
	readonly overrides?: KernelOverrides;
}

/**
 * Packs a server {@link FirstPaint} into plain JSON for the Nuxt payload.
 *
 * @internal
 */
export const toNuxtFirstPaint = function toNuxtFirstPaint(
	paint: FirstPaint,
	payload: FirstPaintPayload,
	now: number,
	overrides?: KernelOverrides
): NuxtFirstPaint {
	const packed: {
		contract: 2;
		envelope: FirstPaint['envelope'];
		init: V3InitOutput;
		now: number;
		overrides?: KernelOverrides;
		payload: FirstPaintPayload;
	} = {
		contract: 2,
		envelope: paint.envelope,
		init: paint.init,
		now,
		payload,
	};
	if (overrides && Object.keys(overrides).length > 0) {
		packed.overrides = overrides;
	}
	return packed;
};

const OPEN_GATE = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([]),
});

const CLOSED_GATE = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([]),
});

const locationFromTerritory = (
	territory: string | null | undefined,
	fallback: ConsentSnapshot['location']
): ConsentSnapshot['location'] => {
	if (!territory || territory.startsWith('*')) {
		return fallback;
	}
	const dash = territory.indexOf('-');
	return dash > 0
		? Object.freeze({
				countryCode: territory.slice(0, dash),
				regionCode: territory.slice(dash + 1) || null,
			})
		: Object.freeze({
				countryCode: territory,
				regionCode: null,
			});
};

const deferredPolicySummary = (
	init: V3InitOutput
): NonNullable<ConsentSnapshot['policy']> => {
	const wire = init.policy;
	const granularity =
		wire.settings.vendors === 'choice' ? 'operation' : 'purpose';
	const age =
		init.resolution.age.input === 'unknown'
			? ('unknown' as const)
			: { ...init.resolution.age.input };
	const summary: Record<string, unknown> = {
		age: { input: age, normalised: age },
		agentOptOutRequiresSignedPermission:
			init.envelopeInputs.agentOptOutRequiresSignedPermission,
		artifact: init.artifact.digest,
		block: wire.presentation.block === true,
		close: wire.presentation.close,
		constraints: wire.constraints,
		container: wire.presentation.container,
		coverage: wire.coverage,
		edgeStyle: wire.presentation.edgeStyle,
		engine: init.artifact.engine,
		grantGranularity: {
			analytics: granularity,
			experience: granularity,
			functionality: granularity,
			marketing: granularity,
			necessary: granularity,
		},
		hash: wire.hash,
		notices: wire.notices,
		operations: wire.operations.map((op) => ({
			activitiesByPack: {},
			key: op.id,
			purposes: [
				op.purpose,
				...(op.alsoServes ?? []).filter((q) => q !== op.purpose),
			],
			service:
				op.synthetic || op.id.startsWith('purpose:')
					? null
					: (op.service ?? op.id.split('/')[0] ?? null),
			synthetic: op.synthetic,
			vendor:
				op.synthetic || op.id.startsWith('purpose:')
					? null
					: (op.vendor ?? null),
		})),
		preselected: wire.presentation.preselected ?? [],
		reaskAfter: init.envelopeInputs.reaskAfter,
		rights: wire.rights.map((r) => ({ ...r, key: r.id, sources: [] })),
		settings: wire.settings,
		signals: wire.signals,
		templateSet: wire.templateSet ?? init.wording.templateSet,
	};
	if (wire.adapters?.length) {
		summary.adapters = wire.adapters;
	}
	if (wire.presentation.appearance !== undefined) {
		summary.appearance = wire.presentation.appearance;
	}
	return Object.freeze(summary) as unknown as NonNullable<
		ConsentSnapshot['policy']
	>;
};

/**
 * Seeds a deferred stand-in kernel's initial snapshot with server first-paint
 * gates, wording, location, experiment, first layer, and a lightweight policy
 * summary without pulling `toClientPolicy` or `@inth/policies/vocabulary` into
 * the startup bundle. The full `ClientPolicy` attaches when the deferred engine
 * loads.
 *
 * @internal
 */
export const applyDeferredFirstPaintToSnapshot =
	function applyDeferredFirstPaintToSnapshot(
		base: ConsentSnapshot,
		paint: NuxtFirstPaint,
		policy: ConsentSnapshot['policy'] = deferredPolicySummary(paint.init)
	): ConsentSnapshot {
		const openSet = new Set<string>(paint.payload.open);
		const gates = new Map<
			string,
			{
				readonly nextChangeAt: string | null;
				readonly open: boolean;
				readonly reasons: readonly { readonly kind: string }[];
			}
		>(
			paint.payload.operations.map((key: string) => [
				key,
				openSet.has(key) ? OPEN_GATE : CLOSED_GATE,
			])
		);
		const effectivePermissions = {
			analytics: openSet.has('purpose:analytics'),
			experience: openSet.has('purpose:experience'),
			functionality: openSet.has('purpose:functionality'),
			marketing: openSet.has('purpose:marketing'),
			necessary: openSet.has('purpose:necessary'),
		};
		const { firstLayer } = paint.payload;
		const activeUI =
			base.externalPermissions !== undefined || firstLayer === 'none'
				? ('none' as const)
				: ('banner' as const);
		const promptRequirement =
			firstLayer === 'none'
				? ({ kind: 'none' } as const)
				: ({ kind: firstLayer, reason: 'missing' } as const);

		const location = locationFromTerritory(
			paint.init.resolution.place.territory,
			base.location
		);
		let { experiment } = base;
		if (paint.payload.experiment !== undefined) {
			experiment = paint.payload.experiment
				? Object.freeze({
						acknowledgedDiagnostics: false,
						arm: paint.payload.experiment.arm,
						assignedBy: 'host' as const,
						id: paint.payload.experiment.id,
					})
				: null;
		}

		const overrides = paint.overrides
			? Object.freeze({ ...paint.overrides, ...base.overrides })
			: base.overrides;

		return Object.freeze({
			...base,
			activeUI,
			branding: paint.payload.branding ?? paint.init.branding ?? base.branding,
			contract: 2,
			effectivePermissions: Object.freeze(effectivePermissions),
			evaluatedAt: paint.now,
			experiment,
			experimentPending: false,
			firstLayer,
			gates,
			location,
			model: 'policies',
			overrides,
			policy,
			policyPending: false,
			promptRequirement,
			registration:
				paint.payload.registration ?? paint.init.resolution.registration,
			scriptRegistry: paint.init.scriptRegistry ?? base.scriptRegistry,
			signals: Object.freeze({ gpc: paint.payload.gpc }),
			wording: paint.init.wording,
		});
	};

/**
 * Wraps a {@link V2Transport} so the first `init()` call reuses the
 * server-relayed `V3InitOutput` when language and age match, avoiding a
 * redundant `/v1/consent/init` round trip during hydration.
 *
 * @internal
 */
export const withInitialInit = function withInitialInit(
	transport: V2Transport,
	initialInit: V3InitOutput
): V2Transport {
	let used = false;
	let overriddenTerritory: string | null | undefined;
	return {
		commands: (batch) => transport.commands(batch),
		impressions: transport.impressions
			? (body) => transport.impressions?.(body) ?? Promise.resolve()
			: undefined,
		init(query) {
			if (!used) {
				used = true;
				const sameLang =
					query.lang === undefined ||
					query.lang.toLowerCase() ===
						initialInit.wording.language.toLowerCase();
				const sameAge =
					query.age === undefined ||
					(query.age === 'unknown' &&
						initialInit.resolution.age.input === 'unknown');
				const sameTerritory =
					overriddenTerritory === undefined ||
					overriddenTerritory === null ||
					overriddenTerritory.toUpperCase() ===
						initialInit.resolution.place.territory?.toUpperCase();
				if (sameLang && sameAge && sameTerritory) {
					return Promise.resolve(initialInit);
				}
			}
			return transport.init(query);
		},
		invalidate: transport.invalidate
			? () => transport.invalidate?.()
			: undefined,
		setTerritory: transport.setTerritory
			? (territory) => {
					overriddenTerritory = territory;
					transport.setTerritory?.(territory);
				}
			: undefined,
		state: (request) => transport.state(request),
	};
};
