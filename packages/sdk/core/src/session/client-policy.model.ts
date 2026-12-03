/**
 * The resolved policy the server sent on `/init` (contract 2), decoded into
 * the engine's `ResolvedPolicy` so the client gates with the same code the
 * server runs (impl/sdk.md §2.2). The browser never resolves.
 */

import type {
	Activity,
	AgeInput,
	Constraint,
	OperationKey,
	Purpose,
	ResolvedOperation,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import {
	isSyntheticKey,
	PURPOSES,
	SEMANTICS,
} from '@inth/policy-packs/vocabulary';
import type { ScriptRegistryWire } from '@inth/sdk-schema/types';
import type { V3InitOutput } from '@inth/sdk-schema/v3';

/**
 * Consent per operation when `vendors = 'choice'` or the purpose mixes
 * requirements across its site operations; else per purpose (spec §3).
 * Kept local so `toClientPolicy` does not pull `@inth/policy-packs/gate`
 * into the deferred root chunk.
 */
const purposeGranularity = function purposeGranularity(
	vendors: ResolvedPolicy['duties']['vendors'],
	operations: readonly ResolvedOperation[],
	constraints: ReadonlyMap<OperationKey, readonly Constraint[]>,
	purpose: Purpose
): 'purpose' | 'operation' {
	const siteOps = operations.filter(
		(op) =>
			!op.synthetic && !isSyntheticKey(op.key) && op.purposes.includes(purpose)
	);
	if (siteOps.length === 0) {
		return 'purpose';
	}
	if (vendors === 'choice') {
		return 'operation';
	}
	const signatures = new Set<string>();
	for (const op of siteOps) {
		const requirements = (constraints.get(op.key) ?? [])
			.filter((c) => c.purpose === purpose)
			.map((c) => c.requirement);
		signatures.add([...new Set(requirements)].sort().join(','));
	}
	return signatures.size > 1 ? 'operation' : 'purpose';
};

/**
 * Semantics flags this SDK implements (api.md §3.6). The engine's gate keeps
 * an operation that requires another flag closed (`unsupported-semantics`,
 * D11, §10.12). Import `SEMANTICS` directly (not `SEMANTICS_BY_VERSION['2.0']`)
 * so IIFE bundlers do not constant-fold the bracket lookup to `undefined`.
 */
export const SUPPORTED_SEMANTICS: readonly string[] = SEMANTICS;

/** `ResolvedPolicy` without `explain`, plus the grant granularity (§2.2). */
export interface ClientPolicy extends ResolvedPolicy {
	readonly grantGranularity: Readonly<Record<Purpose, 'purpose' | 'operation'>>;
}

/** Everything else `/init` carries that the session reads. */
export interface PolicyView {
	readonly policy: ClientPolicy;
	readonly ageBounds: readonly number[];
	readonly branding?: V3InitOutput['branding'];
	readonly registration: 'known' | 'unknown' | 'none';
	readonly services: V3InitOutput['envelopeInputs']['services'];
	readonly wording: V3InitOutput['wording'];
	readonly adapters: V3InitOutput['envelopeInputs']['adapters'];
	readonly legalLinks: Readonly<Record<string, string>>;
	readonly scriptRegistry: Readonly<ScriptRegistryWire> | null;
	readonly unclaimed?: Readonly<{ expiresAt: string }> | null;
	readonly hashes: {
		readonly artifact: string;
		readonly release: string;
		readonly config: string;
		readonly registration: string | null;
		readonly policy: string;
		readonly templateSet: string;
	};
	readonly resolution: V3InitOutput['resolution'];
}

const toAgeInput = function toAgeInput(
	input: V3InitOutput['resolution']['age']['input']
): AgeInput {
	if (input === 'unknown') {
		return 'unknown';
	}
	const range: { atLeast?: number; below?: number } = {};
	if (input.atLeast !== undefined) {
		range.atLeast = input.atLeast;
	}
	if (input.below !== undefined) {
		range.below = input.below;
	}
	return range;
};

const vendorOf = function vendorOf(
	init: V3InitOutput,
	key: OperationKey,
	service: string | null
): string | null {
	const entry = init.envelopeInputs.services.find(
		(s) => s.operations.includes(key) || s.id === service
	);
	return entry?.vendor.id ?? null;
};

/** Decodes the `/init` schema-3 policy into the engine's resolved policy. */
export const toClientPolicy = function toClientPolicy(
	init: V3InitOutput
): ClientPolicy {
	const wire = init.policy;
	const activitiesByOperation = new Map<
		OperationKey,
		Map<string, Set<Activity>>
	>();
	for (const c of wire.constraints) {
		const byPack = activitiesByOperation.get(c.operation) ?? new Map();
		const activities = byPack.get(c.pack) ?? new Set<Activity>();
		activities.add(c.activity);
		byPack.set(c.pack, activities);
		activitiesByOperation.set(c.operation, byPack);
	}
	const operations: ResolvedOperation[] = wire.operations.map((op) => {
		const isPurposeKey = isSyntheticKey(op.id);
		const service =
			isPurposeKey || op.synthetic
				? null
				: (op.service ?? op.id.split('/')[0] ?? null);
		const byPack = activitiesByOperation.get(op.id) ?? new Map();
		const resolved: ResolvedOperation = {
			activitiesByPack: Object.fromEntries(
				[...byPack.entries()].map(([pack, set]) => [pack, [...set].sort()])
			),
			key: op.id,
			purposes: [
				op.purpose,
				...(op.alsoServes ?? []).filter((q) => q !== op.purpose),
			],
			service,
			synthetic: op.synthetic,
			vendor:
				isPurposeKey || op.synthetic
					? null
					: (op.vendor ?? vendorOf(init, op.id, service)),
		};
		// The gate keeps an operation off when the client lacks a flag (D11).
		return op.requires === undefined || op.requires.length === 0
			? resolved
			: { ...resolved, requires: [...op.requires].sort() };
	});
	const base: ResolvedPolicy = {
		age: {
			input: toAgeInput(init.resolution.age.input),
			normalised: toAgeInput(init.resolution.age.input),
		},
		agentOptOutRequiresSignedPermission:
			init.envelopeInputs.agentOptOutRequiresSignedPermission,
		artifact: init.artifact.digest,
		block: wire.presentation.block === true,
		close: wire.presentation.close,
		constraints: wire.constraints.map((c) => ({ ...c })),
		container: wire.presentation.container,
		coverage: { ...wire.coverage },
		duties: wire.duties,
		edgeStyle: wire.presentation.edgeStyle,
		engine: init.artifact.engine,
		hash: wire.hash,
		// Notice ids are qualified row ids (`${packId}:${rowId}`, §10.12).
		notices: wire.notices.map((n) => ({ ...n })),
		operations,
		preselected: [...(wire.presentation.preselected ?? [])],
		reaskAfter: init.envelopeInputs.reaskAfter,
		rights: wire.rights.map((r) => ({
			...r,
			key: r.id,
			sources: [],
		})),
		signals: wire.signals.map((s) => ({ ...s })),
		templateSet: wire.templateSet ?? init.wording.templateSet,
	};
	if (wire.presentation.appearance !== undefined) {
		base.appearance = wire.presentation.appearance;
	}
	const adapters = wire.adapters ?? [];
	if (adapters.length > 0) {
		base.adapters = adapters.map((a) =>
			a.options === undefined
				? { kind: a.kind, version: a.version }
				: { kind: a.kind, options: a.options, version: a.version }
		);
	}
	const constraintsByOp = new Map<OperationKey, Constraint[]>();
	for (const c of base.constraints) {
		const list = constraintsByOp.get(c.operation);
		if (list) {
			list.push(c);
		} else {
			constraintsByOp.set(c.operation, [c]);
		}
	}
	const granularity = Object.fromEntries(
		PURPOSES.map((q) => [
			q,
			purposeGranularity(
				base.duties.vendors,
				base.operations,
				constraintsByOp,
				q
			),
		])
	) as Record<Purpose, 'purpose' | 'operation'>;
	return { ...base, grantGranularity: granularity };
};

/** The whole `/init` schema-3 response as the session reads it. */
export const toPolicyView = function toPolicyView(
	init: V3InitOutput
): PolicyView {
	const view: {
		-readonly [Key in keyof PolicyView]: PolicyView[Key];
	} = {
		adapters: init.policy.adapters ?? [],
		ageBounds: init.ageBounds,
		hashes: {
			artifact: init.artifact.digest,
			config: init.artifact.config,
			policy: init.policy.hash,
			registration: init.artifact.registration,
			release: init.artifact.release,
			templateSet: init.wording.templateSet,
		},
		legalLinks: init.envelopeInputs.legalLinks,
		policy: toClientPolicy(init),
		registration: init.resolution.registration,
		resolution: init.resolution,
		scriptRegistry:
			(init.scriptRegistry as Readonly<ScriptRegistryWire> | undefined) ?? null,
		services: init.envelopeInputs.services,
		unclaimed: init.unclaimed ?? null,
		wording: init.wording,
	};
	if (init.branding !== undefined) {
		view.branding = init.branding;
	}
	return view;
};
