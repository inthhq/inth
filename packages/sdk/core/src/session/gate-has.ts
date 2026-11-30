/**
 * `has()` under contract 2 (impl/sdk.md §3.5): reads the session's gates
 * and never re-evaluates. Registered with `hasIn` by the contract-2 kernel
 * and session, so only a page that runs contract 2 carries it.
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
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
 * Legacy `vendor`-sourced entries associated with a frozen `codeServices`
 * record, kept off `ConsentSnapshot` so contract-1 and snapshot shapes stay
 * unchanged while readers keep `vendor` and `service` in separate branches.
 */
const vendorMaps = new WeakMap<
	Readonly<Record<string, HasCondition<AllConsentNames>>>,
	Readonly<Record<string, HasCondition<AllConsentNames>>>
>();

/** Associates legacy `vendor` entries with a `codeServices` map. @internal */
export const attachCodeVendors = function attachCodeVendors(
	codeServices: Readonly<Record<string, HasCondition<AllConsentNames>>>,
	codeVendors: Readonly<Record<string, HasCondition<AllConsentNames>>>
): void {
	vendorMaps.set(codeServices, codeVendors);
};

/** Reads legacy `vendor` entries associated with a `codeServices` map. @internal */
export const codeVendorsOf = function codeVendorsOf(
	codeServices: Readonly<Record<string, HasCondition<AllConsentNames>>>
): Readonly<Record<string, HasCondition<AllConsentNames>>> | undefined {
	return vendorMaps.get(codeServices);
};

/**
 * §10.5: the synthetic gate a code-held service reads while `/init` reports
 * its registration unknown, or `null` when it has none (or holds a tree).
 */
export const unregisteredServiceKey = function unregisteredServiceKey(
	source: Pick<GateSource, 'codeServices' | 'registration'>,
	service: string
): string | null {
	const target = source.codeServices?.[service];
	return source.registration === 'unknown' &&
		typeof target === 'string' &&
		isPurpose(target)
		? syntheticKey(target)
		: null;
};

const purposeGateKey = (
	source: Pick<GateSource, 'gates'>,
	purpose: AllConsentNames
): string => {
	const site = `site-${purpose}`;
	if (source.gates.has(site)) {
		return site;
	}
	return syntheticKey(purpose);
};

/**
 * Target (single purpose or category condition tree) for a code-declared
 * service or vendor when the policy does not list it.
 *
 * Legacy `vendor` entries and modern `service` entries stay in separate
 * branches so making `service` strict again later is a one-line change here.
 * Under `registration === 'known'` (policy compiled with a code registration
 * that omitted this name), returns `null`.
 */
export const codeDeclaredTarget = function codeDeclaredTarget(
	source: Pick<GateSource, 'codeServices' | 'codeVendors' | 'registration'>,
	key: string
): HasCondition<AllConsentNames> | null {
	if (source.registration === 'known') {
		return null;
	}
	const vendorTarget = source.codeVendors?.[key];
	if (vendorTarget !== undefined) {
		return vendorTarget;
	}
	const serviceTarget = source.codeServices?.[key];
	if (serviceTarget !== undefined) {
		return serviceTarget;
	}
	return null;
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

const legacyLeaf = function legacyLeaf(
	source: GateSource,
	condition: LegacyCondition
): boolean {
	if (typeof condition === 'string') {
		return (
			isPurpose(condition) &&
			open(
				source,
				source.leafKey
					? source.leafKey(condition)
					: purposeGateKey(source, condition)
			)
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

const evaluateCodeTarget = (
	source: GateSource,
	target: HasCondition<AllConsentNames>
): boolean => {
	if (typeof target === 'string') {
		return isPurpose(target) && open(source, purposeGateKey(source, target));
	}
	return legacyLeaf(
		{ ...source, leafKey: (purpose) => purposeGateKey(source, purpose) },
		target
	);
};

/**
 * Whether the visitor switched this service off on the device before the
 * site moved to policies. A gate the policy holds under the name decides
 * first, so every reader asks this only for a name the policy does not hold.
 */
export const isRefusedOnDevice = function isRefusedOnDevice(
	source: { readonly refusedServices?: readonly string[] | null },
	service: string
): boolean {
	return source.refusedServices?.includes(service) === true;
};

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
	if (isRefusedOnDevice(source, service)) {
		return false;
	}
	const unregistered = unregisteredServiceKey(source, service);
	if (unregistered !== null) {
		warnOnce(
			source,
			`Inth: service "${service}" is not registered; run \`inth policy register\`.`
		);
		return open(source, unregistered);
	}
	if (source.registration === 'unknown') {
		const unregisteredTarget = source.codeServices?.[service];
		if (unregisteredTarget !== undefined) {
			warnOnce(
				source,
				`Inth: service "${service}" is not registered; run \`inth policy register\`.`
			);
			return evaluateCodeTarget(source, unregisteredTarget);
		}
	}
	const declared = codeDeclaredTarget(source, service);
	if (declared !== null) {
		return evaluateCodeTarget(source, declared);
	}
	warnOnce(
		source,
		`Inth: service "${service}" is not in the policy and names no category; it will not run. Name a category.`
	);
	return false;
};

const operationGate = function operationGate(
	source: GateSource,
	service: string,
	operation: string
): boolean {
	const key = `${service}/${operation}`;
	if (!ID_PATTERN.test(service) || !ID_PATTERN.test(operation)) {
		warnOnce(source, `Inth: operation "${key}" is not in the policy.`);
		return false;
	}
	if (source.gates.has(key)) {
		return open(source, key);
	}
	if (!source.gates.has(service)) {
		if (isRefusedOnDevice(source, service)) {
			return false;
		}
		const declared =
			codeDeclaredTarget(source, key) ?? codeDeclaredTarget(source, service);
		if (declared !== null) {
			return evaluateCodeTarget(source, declared);
		}
	}
	warnOnce(source, `Inth: operation "${key}" is not in the policy.`);
	return false;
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
		Partial<
			Pick<
				ConsentSnapshot,
				'externalPermissions' | 'refusedServices' | 'session'
			>
		>
): GateSource {
	const policy = snapshot.policy ?? null;
	const externalOnly =
		policy === null &&
		snapshot.externalPermissions !== undefined &&
		(snapshot.gates?.size ?? 0) > 0;
	const codeServices = snapshot.codeServices ?? undefined;
	return {
		available:
			(policy !== null || externalOnly) && snapshot.session?.held !== true,
		codeServices,
		codeVendors: codeServices ? codeVendorsOf(codeServices) : undefined,
		contract: 2,
		gates: snapshot.gates ?? NO_GATES,
		refusedServices: snapshot.refusedServices,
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
		return isPurpose(target) && open(source, purposeGateKey(source, target));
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
