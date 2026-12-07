/**
 * Copied unchanged from the inth SDK (packages/sdk/core/src/session/wire-state.model.ts at
 * 985865c83), which does not export it. The mock backend applies commands and
 * writes state exactly as the SDK's own in-memory transport does.
 */
/**
 * Serializes an engine `SessionState` into the schema-3 wire `V3State` shape.
 * Shared by the in-memory testing transport (`session-testing.ts`) and the
 * session test fixture backend (`session/__tests__/fixture-backend.ts`) so
 * both stay in lockstep with the wire schema.
 */

import type { SessionState } from '@inth/policies/state';
import type { Purpose, ResolvedPolicy } from '@inth/policies/types';
import type { V3State } from '@inth/sdk-schema/v3';

const purposeOf = (policy: ResolvedPolicy, key: string): Purpose => {
	if (key.startsWith('purpose:')) {
		return key.slice('purpose:'.length) as Purpose;
	}
	return (
		policy.operations.find((o) => o.key === key)?.purposes[0] ?? 'functionality'
	);
};

const signalStatus = (s: SessionState['signals'][number]) => {
	if (s.optedBackInAt === undefined) {
		return 'active' as const;
	}
	return s.absentAfterOptBackIn
		? ('clear' as const)
		: ('opted-back-in' as const);
};

const compareKeys = (a: string, b: string): number => {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
};

const toWireScopeAdapters = (
	records: SessionState['adapters']['device']
): V3State['adapters']['device'] =>
	Object.entries(records)
		.sort(([a], [b]) => compareKeys(a, b))
		.flatMap(([kind, record]) =>
			record === undefined
				? []
				: [
						{
							kind: kind as V3State['adapters']['device'][number]['kind'],
							nativeInput: record.nativeInput,
							output: record.output,
							version: record.version,
						},
					]
		);

/**
 * Engine state → schema-3 wire `V3State`. Anonymous requests receive
 * `revisions['known-person'] = 'root'` and empty known-person adapter records.
 */
export const sessionStateToWire = function sessionStateToWire(
	state: SessionState,
	policy: ResolvedPolicy,
	identified = true
): V3State {
	return {
		adapters: {
			device: toWireScopeAdapters(state.adapters.device),
			'known-person': identified
				? toWireScopeAdapters(state.adapters['known-person'])
				: [],
		},
		grants: state.grants.map((g) => ({
			activity: g.activity,
			actor: g.by,
			at: g.at,
			eventId: g.requestId,
			legacy: g.legacy === true,
			operation: g.target,
			purpose: g.purpose ?? purposeOf(policy, g.target),
			requestId: g.requestId,
			scope: g.scope,
			seq: g.seq,
		})),
		notices: state.acknowledgements.map((a) => ({
			deliveredAt: a.at,
			scope: a.scope,
			version: a.version,
			via: 'acknowledged' as const,
		})),
		objections: state.objections.map((o) => ({
			at: o.at,
			eventId: o.requestId,
			requestId: o.requestId,
			scope: o.scope,
			seq: o.seq,
			target: o.operation.startsWith('purpose:')
				? o.operation
				: `operation:${o.operation}`,
		})),
		pendingOptBackIns: state.pendingOptBackIns.map((p) => ({
			expiresAt: new Date(Date.parse(p.at) + 15 * 60 * 1000).toISOString(),
			requestId: p.requestId,
			right: p.right,
			scope: p.scope,
		})),
		refusals: state.refusals.map((r) => ({
			activity: r.activity,
			at: r.at,
			eventId: r.requestId,
			migratedVendorDenial: r.migrated === true,
			operation: r.target,
			purpose: r.purpose ?? purposeOf(policy, r.target),
			requestId: r.requestId,
			scope: r.scope,
			seq: r.seq,
		})),
		revision: state.seq === 0 ? 'root' : `r${state.seq}`,
		revisions: {
			device: state.revisions.device,
			'known-person': identified ? state.revisions['known-person'] : 'root',
		},
		rights: state.rights.map((r) => ({
			eventId: r.requestId,
			exercisedAt: r.at,
			requestId: r.requestId,
			right: r.right,
			scope: r.scope,
			seq: r.seq,
		})),
		signals: state.signals.map((s) => ({
			activity: s.activity,
			firstSeenAt: s.firstSeenAt,
			optedBackInAt: s.optedBackInAt ?? null,
			optedBackInRevision: s.optedBackInRevision ?? null,
			requestId: s.requestId,
			right: s.right,
			scope: s.scope,
			seq: s.seq,
			signal: 'gpc' as const,
			status: signalStatus(s),
		})),
	};
};
