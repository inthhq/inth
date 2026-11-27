/**
 * `has()` under contract 2 (impl/sdk.md §3.5): reads the session's gates
 * and never re-evaluates. Registered with `hasIn` by the contract-2 kernel
 * and session, so only a page that runs contract 2 carries it.
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { isProductionBuild } from '../libs/is-production';
import type {
	ContractTwoHas,
	GateSource,
	HasTarget,
	LegacyCondition,
} from './has';

// The engine's `Purpose`, `isPurpose`, `syntheticKey` and `ID_PATTERN`,
// written out: `@inth/sdk` declarations name no engine package.
const PURPOSES: ReadonlySet<string> = new Set<AllConsentNames>([
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
]);
const isPurpose = (value: string): value is AllConsentNames =>
	PURPOSES.has(value);
const syntheticKey = (purpose: AllConsentNames): string => `purpose:${purpose}`;
/** §10.1 service and local operation ids: no `:` or `/`, so never a synthetic or sub-operation key. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const NO_GATES: GateSource['gates'] = new Map();

/**
 * §10.5: the synthetic gate a code-held service reads while `/init` reports
 * its registration unknown, or `null` when it has none.
 */
export const unregisteredServiceKey = function unregisteredServiceKey(
	source: Pick<GateSource, 'codeServices' | 'registration'>,
	service: string
): string | null {
	const purpose = source.codeServices?.[service];
	return source.registration === 'unknown' && purpose !== undefined
		? syntheticKey(purpose === 'necessary' ? 'functionality' : purpose)
		: null;
};

/** Messages each sink was given: once per session, and once per page for snapshots. */
const warned = new WeakMap<(message: string) => void, Set<string>>();
const warnOnce = (source: GateSource, message: string): void => {
	const { warn } = source;
	if (!warn) {
		return;
	}
	const seen = warned.get(warn) ?? new Set<string>();
	warned.set(warn, seen);
	if (!seen.has(message)) {
		seen.add(message);
		warn(message);
	}
};

const open = (source: GateSource, key: string): boolean =>
	source.gates.get(key)?.open === true;

const serviceGate = function serviceGate(
	source: GateSource,
	service: string
): boolean {
	if (!ID_PATTERN.test(service)) {
		warnOnce(source, `Inth: "${service}" is not a service id.`);
		return false;
	}
	if (source.gates.has(service)) {
		return open(source, service);
	}
	const fallback = unregisteredServiceKey(source, service);
	if (fallback !== null) {
		warnOnce(
			source,
			`Inth: service "${service}" is not registered; run \`inth policy register\`.`
		);
		return open(source, fallback);
	}
	warnOnce(
		source,
		`Inth: service "${service}" is not in the policy; declare it to gate it.`
	);
	return false;
};

const operationGate = function operationGate(
	source: GateSource,
	service: string,
	operation: string
): boolean {
	const key = `${service}/${operation}`;
	if (
		!ID_PATTERN.test(service) ||
		!ID_PATTERN.test(operation) ||
		!source.gates.has(key)
	) {
		warnOnce(source, `Inth: operation "${key}" is not in the policy.`);
		return false;
	}
	return open(source, key);
};

const legacyLeaf = function legacyLeaf(
	source: GateSource,
	condition: LegacyCondition
): boolean {
	if (typeof condition === 'string') {
		return (
			isPurpose(condition) &&
			open(source, (source.leafKey ?? syntheticKey)(condition))
		);
	}
	if ('and' in condition) {
		const parts = [condition.and].flat();
		return parts.length > 0 && parts.every((c) => legacyLeaf(source, c));
	}
	if ('or' in condition) {
		return [condition.or].flat().some((c) => legacyLeaf(source, c));
	}
	return 'not' in condition && !legacyLeaf(source, condition.not);
};

const warnInDevelopment = (message: string): void => {
	if (!isProductionBuild()) {
		console.warn(message);
	}
};

/** What `has` reads from a contract-2 snapshot. */
export const snapshotSource = function snapshotSource(
	snapshot: Pick<
		ConsentSnapshot,
		'codeServices' | 'gates' | 'policy' | 'registration'
	> &
		Partial<Pick<ConsentSnapshot, 'externalPermissions' | 'session'>>
): GateSource {
	const policy = snapshot.policy ?? null;
	const externalOnly =
		policy === null &&
		snapshot.externalPermissions !== undefined &&
		(snapshot.gates?.size ?? 0) > 0;
	return {
		available:
			(policy !== null || externalOnly) && snapshot.session?.held !== true,
		codeServices: snapshot.codeServices ?? undefined,
		contract: 2,
		gates: snapshot.gates ?? NO_GATES,
		registration: snapshot.registration ?? undefined,
		// Before `/init` every service is unknown; that is no mistake of the site's.
		warn: policy === null ? undefined : warnInDevelopment,
	};
};

/** `has(target)` over contract-2 gates. */
export const gateHas: ContractTwoHas = function gateHas(
	input: GateSource | ConsentSnapshot,
	target: HasTarget | LegacyCondition
): boolean {
	const source =
		'effectivePermissions' in input ? snapshotSource(input) : input;
	// A tree with `not` would turn closed gates into a grant.
	if (!source.available) {
		return false;
	}
	if (typeof target === 'string') {
		return isPurpose(target) && open(source, syntheticKey(target));
	}
	if ('service' in target && typeof target.service === 'string') {
		return 'operation' in target && target.operation !== undefined
			? operationGate(source, target.service, target.operation)
			: serviceGate(source, target.service);
	}
	warnOnce(
		source,
		'Inth: category conditions are deprecated; pass a purpose or { service }.'
	);
	return legacyLeaf(source, target as LegacyCondition);
};
