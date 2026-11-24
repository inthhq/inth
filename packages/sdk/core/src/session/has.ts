/**
 * The one `has()` (impl/sdk.md §3.5). Under contract 2 it reads the gates
 * the session computed for the current snapshot and never re-evaluates;
 * under contract 1 it evaluates the legacy condition over category
 * permissions exactly as before.
 */

import type { OperationKey, Purpose } from '@inth/policy-packs/types';
import { isPurpose, syntheticKey } from '@inth/policy-packs/vocabulary';

import type { ConsentState } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { has as hasLegacy } from '../libs/has';
import type { HasCondition } from '../libs/has';

/** `has(purpose)`, `has({ service })`, `has({ service, operation })`. */
export type HasTarget =
	| Purpose
	| { service: string }
	| { service: string; operation: string };

/** @deprecated The category tree of contract 1. */
export type LegacyCondition = HasCondition<AllConsentNames>;

/** What `has` reads under contract 2. */
export interface GateSource {
	readonly contract: 2;
	readonly gates: ReadonlyMap<OperationKey, { readonly open: boolean }>;
	/** `/init`'s registration; `unknown` lets code-only services fall back (§10.5). */
	readonly registration?: 'known' | 'unknown' | 'none';
	/** Code-held services and their resolved purpose (unattested `necessary` is `functionality`). */
	readonly codeServices?: Readonly<Record<string, Purpose>>;
	readonly warn?: (message: string) => void;
}

/** What `has` reads under contract 1. */
export interface PermissionSource {
	readonly contract: 1;
	readonly consents: ConsentState;
}

export type HasSource = GateSource | PermissionSource;

const warned = new Set<string>();
const warnOnce = (source: GateSource, message: string): void => {
	if (warned.has(message)) {
		return;
	}
	warned.add(message);
	source.warn?.(message);
};

const open = (source: GateSource, key: OperationKey): boolean =>
	source.gates.get(key)?.open === true;

const serviceGate = function serviceGate(
	source: GateSource,
	service: string
): boolean {
	if (source.gates.has(service)) {
		return open(source, service);
	}
	const purpose = source.codeServices?.[service];
	if (source.registration === 'unknown' && purpose !== undefined) {
		warnOnce(
			source,
			`Inth: service "${service}" is not registered; run \`inth policy register\`.`
		);
		return open(
			source,
			syntheticKey(purpose === 'necessary' ? 'functionality' : purpose)
		);
	}
	warnOnce(
		source,
		`Inth: service "${service}" is not in the policy; declare it to gate it.`
	);
	return false;
};

const legacyLeaf = function legacyLeaf(
	source: GateSource,
	condition: LegacyCondition
): boolean {
	if (typeof condition === 'string') {
		return isPurpose(condition) && open(source, syntheticKey(condition));
	}
	if ('and' in condition) {
		const parts = [condition.and].flat();
		return parts.length > 0 && parts.every((c) => legacyLeaf(source, c));
	}
	if ('or' in condition) {
		return [condition.or].flat().some((c) => legacyLeaf(source, c));
	}
	return !legacyLeaf(source, condition.not);
};

const isServiceTarget = (
	target: unknown
): target is { service: string; operation?: string } =>
	typeof target === 'object' &&
	target !== null &&
	typeof (target as { service?: unknown }).service === 'string';

/**
 * `has(target)` against one snapshot. Every framework calls this, so they
 * all give one answer at one snapshot.
 */
export const hasIn = function hasIn(
	source: HasSource,
	target: HasTarget | LegacyCondition
): boolean {
	if (source.contract === 1) {
		return isServiceTarget(target)
			? false
			: hasLegacy(target as LegacyCondition, source.consents);
	}
	if (typeof target === 'string') {
		return isPurpose(target) && open(source, syntheticKey(target));
	}
	if (isServiceTarget(target)) {
		if (target.operation === undefined) {
			return serviceGate(source, target.service);
		}
		const key = `${target.service}/${target.operation}`;
		if (target.operation.includes('/') || !source.gates.has(key)) {
			warnOnce(source, `Inth: operation "${key}" is not in the policy.`);
			return false;
		}
		return open(source, key);
	}
	warnOnce(
		source,
		'Inth: category conditions are deprecated; pass a purpose or { service }.'
	);
	return legacyLeaf(source, target as LegacyCondition);
};
