/**
 * External consent platforms (`consentSource`, `webViewConsentSource()`,
 * `externalPermissions`) on the contract-2 consent session.
 *
 * Turns an external platform's permissions into in-memory grants and refusals
 * that the engine's `gate()` honours without ever writing to the outbox,
 * sending `/v1/consent/commands`, or persisting stored consent records.
 * Global Privacy Control (`signal-active`) and exercised rights
 * (`right-exercised`) remain enforced by `gate()` and always win over an
 * external grant.
 */

import type { Envelope } from '@inth/policy-packs/envelope';
import type { Deliveries, GateResult } from '@inth/policy-packs/gate';
import type { Grant, Refusal, SessionState } from '@inth/policy-packs/state';
import type {
	OperationKey,
	Purpose,
	ResolvedOperation,
} from '@inth/policy-packs/types';
import {
	OPTIONAL_PURPOSES,
	PURPOSES,
	syntheticKey,
} from '@inth/policy-packs/vocabulary';

import type { ConsentState } from '../consent-kernel.model';
import type { ExternalConsentSource } from '../runtime/consent-runtime.model';
import type { ClientPolicy } from './client-policy.model';
import type { SessionGateResult } from './session';

const PERSISTENT_FIRST_LAYER_KINDS: ReadonlySet<string> = new Set([
	'notice-at-collection-link',
	'right-link',
	'signal-status',
]);

/** Normalize external CMP permissions; omitted optional categories fail closed. */
export const normalizeSessionExternalPermissions =
	function normalizeSessionExternalPermissions(
		permissions: Partial<ConsentState>
	): Readonly<ConsentState> {
		return Object.freeze({
			experience: permissions.experience === true,
			functionality: permissions.functionality === true,
			marketing: permissions.marketing === true,
			measurement: permissions.measurement === true,
			necessary: true,
		});
	};

/**
 * Project external permissions onto a session state in memory as grants and
 * refusals. Never mutates the mirror, outbox, or stored record; keeps all
 * rights, signals, and objections intact so GPC and exercised rights still win.
 */
export const withExternalPermissions = function withExternalPermissions(
	policy: ClientPolicy,
	state: SessionState,
	permissions: Readonly<ConsentState>,
	at: string
): SessionState {
	const grants: Grant[] = [...state.grants];
	const refusals: Refusal[] = [...state.refusals];
	let { seq } = state;

	for (const purpose of OPTIONAL_PURPOSES) {
		const target = syntheticKey(purpose);
		seq += 1;
		if (permissions[purpose]) {
			grants.push({
				at,
				by: 'subject',
				purpose,
				requestId: 'external',
				scope: 'device',
				seq,
				target,
			});
		} else {
			refusals.push({
				at,
				purpose,
				requestId: 'external',
				scope: 'device',
				seq,
				target,
			});
		}
	}

	for (const op of policy.operations) {
		const allGranted = op.purposes.every(
			(purpose) => purpose === 'necessary' || permissions[purpose]
		);
		seq += 1;
		if (allGranted) {
			grants.push({
				at,
				by: 'subject',
				requestId: 'external',
				scope: 'device',
				seq,
				target: op.key,
			});
		} else {
			refusals.push({
				at,
				requestId: 'external',
				scope: 'device',
				seq,
				target: op.key,
			});
		}

		for (const constraint of policy.constraints) {
			if (
				constraint.operation !== op.key ||
				constraint.requirement !== 'consent' ||
				!constraint.separate
			) {
				continue;
			}
			const allowed =
				constraint.purpose === 'necessary' || permissions[constraint.purpose];
			seq += 1;
			if (allowed) {
				grants.push({
					activity: constraint.activity,
					at,
					by: 'subject',
					purpose: constraint.purpose,
					requestId: 'external',
					scope: 'device',
					seq,
					target: op.key,
				});
			} else {
				refusals.push({
					activity: constraint.activity,
					at,
					purpose: constraint.purpose,
					requestId: 'external',
					scope: 'device',
					seq,
					target: op.key,
				});
			}
		}
	}

	return {
		...state,
		grants,
		refusals,
		seq,
	};
};

/**
 * In-memory notice and objection-route deliveries while an external platform
 * owns the first layer, so Inth suppressing its own banner never falsely blocks
 * an externally granted operation with `notice-undelivered`.
 */
export const externalDeliveries = function externalDeliveries(
	policy: ClientPolicy,
	at: string
): Deliveries {
	const notices: Record<string, string> = {};
	for (const notice of policy.notices) {
		notices[notice.version] = at;
	}
	const objectionRoutes = policy.operations.map((op) => op.key);
	return { notices, objectionRoutes };
};

/**
 * Enforce an external refusal on non-consent operations (opt-out, notice,
 * objectable, exempt optional purposes) without overriding engine restrictions
 * (`signal-active`, `right-exercised`, `prohibited`, `objected`, etc.).
 */
export const applyExternalGateDenial = function applyExternalGateDenial(
	op: ResolvedOperation,
	result: GateResult,
	permissions: Readonly<ConsentState>
): SessionGateResult {
	if (!result.open) {
		return result;
	}
	const denied = op.purposes.find(
		(purpose): purpose is Exclude<Purpose, 'necessary'> =>
			purpose !== 'necessary' && !permissions[purpose]
	);
	if (denied === undefined) {
		return result;
	}
	return {
		...result,
		open: false,
		reasons: [
			...result.reasons,
			{ grantBy: 'person', kind: 'no-grant', purpose: denied },
		],
	};
};

/**
 * Strip the first layer from an envelope while an external source is in charge
 * so Inth never shows a banner, while keeping persistent rights links and the
 * settings link reachable.
 */
export const externalEnvelope = function externalEnvelope(
	env: Envelope
): Envelope {
	const controls = env.controls.filter(
		(control) =>
			control.layer !== 'first' ||
			control.id === 'links:settings' ||
			PERSISTENT_FIRST_LAYER_KINDS.has(control.kind)
	);
	return {
		...env,
		blocking: false,
		controls,
		firstLayer: 'none',
	};
};

/**
 * Synthesize purpose gates directly from external permissions when a session
 * kernel runs with an external source and no backend/policy (e.g. `testing()`).
 */
export const externalPurposeGates = function externalPurposeGates(
	permissions: Readonly<ConsentState>
): ReadonlyMap<OperationKey, SessionGateResult> {
	const gates = new Map<OperationKey, SessionGateResult>();
	for (const purpose of PURPOSES) {
		const open = purpose === 'necessary' || permissions[purpose];
		gates.set(
			syntheticKey(purpose),
			open
				? { nextChangeAt: null, open: true, reasons: [] }
				: {
						nextChangeAt: null,
						open: false,
						reasons: [{ grantBy: 'person', kind: 'no-grant', purpose }],
					}
		);
	}
	return gates;
};

/** Initial normalized external permissions when configured, else `null`. */
export const initSessionExternalPermissions =
	function initSessionExternalPermissions(options: {
		consentSource?: ExternalConsentSource;
		externalPermissions?: Partial<ConsentState>;
	}): Readonly<ConsentState> | null {
		if (
			options.consentSource === undefined &&
			options.externalPermissions === undefined
		) {
			return null;
		}
		return normalizeSessionExternalPermissions(
			options.externalPermissions ?? {}
		);
	};

/**
 * Subscribe to an `ExternalConsentSource` safely, failing closed on errors
 * and ignoring notifications after disposal.
 */
export const connectSessionExternalSource =
	function connectSessionExternalSource(
		source: ExternalConsentSource,
		handlers: {
			onPermissions: (permissions: Readonly<ConsentState>) => void;
			onFailure: (error: unknown) => void;
		}
	): () => void {
		let disposed = false;
		const sync = (): void => {
			if (disposed) {
				return;
			}
			let raw: Partial<ConsentState> | null = null;
			try {
				raw = source.getPermissions();
			} catch {
				// Fail closed.
			}
			handlers.onPermissions(normalizeSessionExternalPermissions(raw ?? {}));
		};
		let unsubscribe: (() => void) | undefined;
		try {
			unsubscribe = source.subscribe(sync);
		} catch (error) {
			handlers.onPermissions(normalizeSessionExternalPermissions({}));
			handlers.onFailure(error);
			disposed = true;
			return () => undefined;
		}
		sync();
		return () => {
			disposed = true;
			unsubscribe?.();
		};
	};
