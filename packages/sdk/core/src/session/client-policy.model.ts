/**
 * The resolved policy the server sent on `/init` (contract 2), decoded into
 * the engine's `ResolvedPolicy` so the client gates with the same code the
 * server runs (impl/sdk.md §2.2). The browser never resolves.
 */

import { grantGranularity } from '@inth/policy-packs/gate';
import type {
	Activity,
	AgeInput,
	OperationKey,
	Purpose,
	ResolvedOperation,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import {
	isSyntheticKey,
	PURPOSES,
	SEMANTICS_BY_VERSION,
} from '@inth/policy-packs/vocabulary';
import type { V2InitOutput } from '@inth/sdk-schema/v2';

/**
 * Semantics flags this SDK implements (api.md §3.6): every flag of the `sem`
 * level it sends. The engine's gate keeps an operation that requires another
 * flag closed (`unsupported-semantics`, D11, §10.12).
 */
export const SUPPORTED_SEMANTICS: readonly string[] =
	SEMANTICS_BY_VERSION['2.0'] ?? [];

/** `ResolvedPolicy` without `explain`, plus the grant granularity (§2.2). */
export interface ClientPolicy extends ResolvedPolicy {
	readonly grantGranularity: Readonly<Record<Purpose, 'purpose' | 'operation'>>;
}

/** Everything else `/init` carries that the session reads. */
export interface PolicyView {
	readonly policy: ClientPolicy;
	readonly ageBounds: readonly number[];
	readonly registration: 'known' | 'unknown' | 'none';
	readonly services: V2InitOutput['envelopeInputs']['services'];
	readonly wording: V2InitOutput['wording'];
	readonly adapters: V2InitOutput['envelopeInputs']['adapters'];
	readonly legalLinks: Readonly<Record<string, string>>;
	readonly hashes: {
		readonly artifact: string;
		readonly release: string;
		readonly config: string;
		readonly registration: string | null;
		readonly policy: string;
		readonly templateSet: string;
	};
	readonly resolution: V2InitOutput['resolution'];
}

const toAgeInput = function toAgeInput(
	input: V2InitOutput['resolution']['age']['input']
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
	init: Omit<V2InitOutput, 'context'>,
	key: OperationKey,
	service: string | null
): string | null {
	const entry = init.envelopeInputs.services.find(
		(s) => s.operations.includes(key) || s.id === service
	);
	return entry?.vendor.id ?? null;
};

/** Decodes the `/init` v2 policy into the engine's resolved policy. */
export const toClientPolicy = function toClientPolicy(
	init: Omit<V2InitOutput, 'context'>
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
		close: init.envelopeInputs.presentation.close,
		constraints: wire.constraints.map((c) => ({ ...c })),
		container: init.envelopeInputs.presentation.container,
		coverage: { ...wire.coverage },
		duties: wire.duties,
		edgeStyle: init.envelopeInputs.presentation.edgeStyle,
		engine: init.artifact.engine,
		hash: wire.hash,
		// Notice ids are qualified row ids (`${packId}:${rowId}`, §10.12).
		notices: wire.notices.map((n) => ({ ...n })),
		operations,
		reaskAfter: init.envelopeInputs.reaskAfter,
		rights: wire.rights.map((r) => ({
			...r,
			key: r.id,
			sources: [],
		})),
		signals: wire.signals.map((s) => ({ ...s })),
		templateSet: init.wording.templateSet,
	};
	const granularity = Object.fromEntries(
		PURPOSES.map((q) => [q, grantGranularity(base, q)])
	) as Record<Purpose, 'purpose' | 'operation'>;
	return { ...base, grantGranularity: granularity };
};

/** The whole `/init` v2 response as the session reads it. */
export const toPolicyView = function toPolicyView(
	init: Omit<V2InitOutput, 'context'>
): PolicyView {
	return {
		adapters: init.envelopeInputs.adapters,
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
		services: init.envelopeInputs.services,
		wording: init.wording,
	};
};
