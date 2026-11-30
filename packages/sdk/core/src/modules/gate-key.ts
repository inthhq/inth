/**
 * The gate a script, tag, iframe or network rule waits for under contract
 * 2 (impl/sdk.md §3.9). Every declaration resolves to one operation key:
 *
 * - `service` (or a legacy `vendor` slug) + `operation` → `service/operation`;
 * - `service` alone → the service's base operation, or for a code-held
 *   service `/init` has not registered, its synthetic purpose gate (§10.5);
 * - a `service` or `operation` outside the §10.1 id pattern → never open;
 * - `purpose` (or a legacy single-category string) → `site-${purpose}` once
 *   the policy declares it, else the synthetic `purpose:${purpose}`;
 * - a legacy category tree → `has()` over the purpose gates, except that a
 *   `necessary` leaf reads the `necessary` purpose's key above.
 *
 * A catalogue loader rule (`load: { anyOf }` / `{ allOf }`) replaces the key
 * with a set of operations. No declaration bypasses its gate.
 *
 * Imports no engine code: the script loader, the iframe blocker and the
 * network blocker ship in `@inth/sdk`.
 *
 * @packageDocumentation
 */

import type { ConsentSnapshot, SnapshotGate } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import { warnInDevelopment } from '../libs/is-production';
import {
	codeDeclaredTarget,
	codeVendorsOf,
	ID_PATTERN,
	isRefusedOnDevice,
	unregisteredServiceKey,
} from '../session/gate-has';

/** A catalogue loader rule: which operations a loaded resource needs. */
export type LoaderRule =
	| { readonly anyOf: readonly string[] }
	| { readonly allOf: readonly string[] };

/** IAB TCF needs declared on a contract-2 gate. */
export interface IABGateNeeds {
	readonly vendorId?: number | string;
	readonly purposes?: readonly number[];
	readonly legIntPurposes?: readonly number[];
	readonly specialFeatures?: readonly number[];
}

/** Vendor check registered by the TCF module on a contract-2 session. */
export type IABVendorGateCheck = (needs: IABGateNeeds) => boolean;

/** Normalizes modern `iab` or legacy top-level IAB fields into {@link IABGateNeeds}. */
export const iabNeedsFrom = function iabNeedsFrom(target: {
	iab?: IABGateNeeds;
	vendorId?: number | string;
	iabPurposes?: readonly number[];
	iabLegIntPurposes?: readonly number[];
	iabSpecialFeatures?: readonly number[];
}): IABGateNeeds | undefined {
	if (target.iab !== undefined) {
		return target.iab;
	}
	if (
		target.vendorId !== undefined ||
		target.iabPurposes?.length ||
		target.iabLegIntPurposes?.length ||
		target.iabSpecialFeatures?.length
	) {
		return {
			legIntPurposes: target.iabLegIntPurposes,
			purposes: target.iabPurposes,
			specialFeatures: target.iabSpecialFeatures,
			vendorId: target.vendorId,
		};
	}
	return undefined;
};

/** The gate fields a script, tag, iframe or network rule can carry. */
export interface GateDeclaration {
	service?: string;
	operation?: string;
	purpose?: string;
	load?: LoaderRule;
	/** IAB TCF needs; checked alongside the purpose gate when `iab-tcf` applies. */
	iab?: IABGateNeeds;
	/** @deprecated Use `purpose` or `service`. */
	category?: HasCondition<AllConsentNames>;
	/** @deprecated Use `service`. */
	vendor?: string;
	/** Starts the script regardless of consent; callbacks still receive the real gate state. */
	alwaysLoad?: boolean;
}

export interface DeclarationGate {
	open: boolean;
	/** The operation key, or `null` for a loader rule or a category tree. */
	operation: string | null;
	gate: SnapshotGate | null;
	/**
	 * Set when the named service's own answer is no, whatever its category
	 * says: `'device'` when the visitor switched it off on this device,
	 * `'policy'` when the policy holds a gate under its name and that gate is
	 * closed. A vendor that is on the page anyway is then told everything is
	 * denied and gets no event.
	 */
	refused?: 'device' | 'policy';
}

const PURPOSES: ReadonlySet<string> = new Set<AllConsentNames>([
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
]);

/**
 * The key a purpose gates on: `site-${purpose}` once declared (§10.1),
 * else the synthetic `purpose:${purpose}` gate. When a policy does not
 * declare `site-necessary`, a `necessary` claim reads `purpose:necessary`
 * so every reader agrees with `has('necessary')`.
 */
export const purposeKey = function purposeKey(
	purpose: string,
	snapshot: Pick<ConsentSnapshot, 'policy'>
): string | null {
	if (!PURPOSES.has(purpose)) {
		return null;
	}
	const site = `site-${purpose}`;
	if (snapshot.policy?.operations.some((op) => op.key === site)) {
		return site;
	}
	return `purpose:${purpose}`;
};

/** The snapshot fields a declaration's gate is read from. */
export type KeySource = Pick<
	ConsentSnapshot,
	'codeServices' | 'gates' | 'iabVendorCheck' | 'policy' | 'registration'
> &
	Partial<Pick<ConsentSnapshot, 'refusedServices'>>;

/**
 * Whether an undeclared `service` or `vendor` may gate on its code-declared
 * purpose or category. Kept in separate branches so making `service` strict
 * again later is a one-line change here. Under `registration === 'known'`
 * (policy compiled with a code registration that omitted this name), stays
 * closed.
 */
const allowsCodeDeclaration = (
	declaration: GateDeclaration,
	snapshot: KeySource
): boolean => {
	if (snapshot.registration === 'known') {
		return false;
	}
	if (declaration.service !== undefined) {
		return true;
	}
	if (declaration.vendor !== undefined) {
		return true;
	}
	return false;
};

const policyHasKey = (key: string, snapshot: KeySource): boolean =>
	snapshot.gates?.has(key) === true ||
	snapshot.policy?.operations.some((op) => op.key === key) === true;

const policyHasService = (service: string, snapshot: KeySource): boolean =>
	snapshot.gates?.has(service) === true ||
	snapshot.policy?.operations.some(
		(op) =>
			op.service === service ||
			op.key === service ||
			op.key.startsWith(`${service}/`)
	) === true;

const declarationTarget = (
	declaration: GateDeclaration
): HasCondition<AllConsentNames> | string | undefined => {
	if (declaration.purpose !== undefined) {
		return declaration.purpose;
	}
	return declaration.category;
};

const registeredTarget = (
	targetKey: string,
	service: string,
	snapshot: KeySource
): HasCondition<AllConsentNames> | null => {
	const codeServices = snapshot.codeServices ?? undefined;
	if (codeServices === undefined) {
		return null;
	}
	const source = {
		codeServices,
		codeVendors: codeVendorsOf(codeServices),
		registration: snapshot.registration ?? undefined,
	};
	return (
		codeDeclaredTarget(source, targetKey) ?? codeDeclaredTarget(source, service)
	);
};

type ResolvedService =
	| { readonly kind: 'invalid' }
	| { readonly kind: 'refused' }
	| { readonly kind: 'declared'; readonly key: string }
	| { readonly kind: 'unregistered'; readonly key: string }
	| {
			readonly kind: 'code-purpose';
			readonly key: string | null;
			readonly name: string;
	  }
	| {
			readonly kind: 'code-tree';
			readonly key: null;
			readonly name: string;
			readonly tree: HasCondition<AllConsentNames>;
	  }
	| {
			readonly kind: 'undeclared-closed';
			readonly key: string;
			readonly name: string;
	  };

const resolveUnregisteredService = (
	service: string,
	snapshot: KeySource
): ResolvedService | null => {
	const unregistered = unregisteredServiceKey(
		{
			codeServices: snapshot.codeServices ?? undefined,
			registration: snapshot.registration ?? undefined,
		},
		service
	);
	if (unregistered !== null) {
		return { key: unregistered, kind: 'unregistered' };
	}
	if (snapshot.registration === 'unknown') {
		const unregisteredTree = snapshot.codeServices?.[service];
		if (typeof unregisteredTree === 'object' && unregisteredTree !== null) {
			return {
				key: null,
				kind: 'code-tree',
				name: service,
				tree: unregisteredTree,
			};
		}
	}
	return null;
};

/**
 * Resolves a declaration that names a `service` or legacy `vendor`:
 * - invalid id outside §10.1 -> never open;
 * - key declared in the policy -> that gate (policy wins);
 * - §10.5 unregistered code service (`registration === 'unknown'`) -> its
 *   synthetic purpose gate (or category tree);
 * - service declared in code (inline `purpose`/`category` or the session's
 *   `codeServices` map, under `registration !== 'known'`) -> that purpose or
 *   category condition tree;
 * - neither policy nor code declares it -> closed with a dev warning.
 */
const resolveService = function resolveService(
	declaration: GateDeclaration,
	snapshot: KeySource
): ResolvedService {
	const service = (declaration.service ?? declaration.vendor) as string;
	if (!ID_PATTERN.test(service)) {
		return { kind: 'invalid' };
	}
	const { operation } = declaration;
	if (operation !== undefined && !ID_PATTERN.test(operation)) {
		return { kind: 'invalid' };
	}
	const targetKey =
		operation === undefined ? service : `${service}/${operation}`;
	if (policyHasKey(targetKey, snapshot)) {
		return { key: targetKey, kind: 'declared' };
	}
	if (
		!policyHasService(service, snapshot) &&
		isRefusedOnDevice(snapshot, service)
	) {
		return { kind: 'refused' };
	}
	if (operation === undefined) {
		const unregistered = resolveUnregisteredService(service, snapshot);
		if (unregistered !== null) {
			return unregistered;
		}
	}
	if (
		!policyHasService(service, snapshot) &&
		allowsCodeDeclaration(declaration, snapshot)
	) {
		const target =
			declarationTarget(declaration) ??
			registeredTarget(targetKey, service, snapshot) ??
			undefined;
		if (typeof target === 'string') {
			return {
				key: purposeKey(target, snapshot),
				kind: 'code-purpose',
				name: service,
			};
		}
		if (typeof target === 'object' && target !== null) {
			return { key: null, kind: 'code-tree', name: service, tree: target };
		}
		return { key: targetKey, kind: 'undeclared-closed', name: service };
	}
	return { key: targetKey, kind: 'declared' };
};

const warnedDeclarations = new Set<string>();

const warnDeclarationOnce = (message: string): void => {
	if (!warnedDeclarations.has(message)) {
		warnedDeclarations.add(message);
		warnInDevelopment(message);
	}
};

/**
 * The operation key a declaration gates on, or `null` for a category tree
 * (read with `has()`), an unknown purpose or an invalid id (never open).
 */
export const operationKeyOf = function operationKeyOf(
	declaration: GateDeclaration,
	snapshot: KeySource
): string | null {
	if (declaration.service !== undefined || declaration.vendor !== undefined) {
		const resolved = resolveService(declaration, snapshot);
		return 'key' in resolved ? resolved.key : null;
	}
	const { category } = declaration;
	const purpose =
		declaration.purpose ??
		(typeof category === 'string' ? category : undefined) ??
		(declaration.alwaysLoad && category === undefined
			? 'necessary'
			: undefined);
	return purpose === undefined ? null : purposeKey(purpose, snapshot);
};

const isOpen = (snapshot: KeySource, key: string | null): boolean =>
	key !== null && snapshot.gates?.get(key)?.open === true;

const applyIABCheck = function applyIABCheck(
	result: DeclarationGate,
	declaration: GateDeclaration,
	snapshot: KeySource
): DeclarationGate {
	if (!result.open || declaration.iab === undefined) {
		return result;
	}
	const hasTcf =
		snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true;
	if (!hasTcf) {
		return result;
	}
	const check = snapshot.iabVendorCheck;
	if (!check || check(declaration.iab) !== true) {
		return { ...result, open: false };
	}
	return result;
};

const evaluateCategoryTree = function evaluateCategoryTree(
	tree: HasCondition<AllConsentNames>,
	snapshot: KeySource,
	treeHas: (
		condition: HasCondition<AllConsentNames>,
		leafKey: (purpose: AllConsentNames) => string
	) => boolean
): boolean {
	// A purpose leaf reads `site-${purpose}` when declared, else `purpose:${purpose}`.
	const leafKey = (purpose: AllConsentNames): string =>
		purposeKey(purpose, snapshot) ?? `purpose:${purpose}`;
	return treeHas(tree, leafKey);
};

const evaluateNamedGate = function evaluateNamedGate(
	declaration: GateDeclaration,
	snapshot: KeySource,
	treeHas: (
		condition: HasCondition<AllConsentNames>,
		leafKey: (purpose: AllConsentNames) => string
	) => boolean
): DeclarationGate {
	const resolved = resolveService(declaration, snapshot);
	if (snapshot.policy !== null && resolved.kind === 'undeclared-closed') {
		warnDeclarationOnce(
			`Inth: service "${resolved.name}" is not in the policy and names no category; it will not run. Name a category.`
		);
	}
	if (resolved.kind === 'invalid') {
		return applyIABCheck(
			{ gate: null, open: false, operation: null },
			declaration,
			snapshot
		);
	}
	if (resolved.kind === 'refused') {
		return { gate: null, open: false, operation: null, refused: 'device' };
	}
	if (resolved.kind === 'code-tree') {
		const open = evaluateCategoryTree(resolved.tree, snapshot, treeHas);
		return applyIABCheck(
			{ gate: null, open, operation: null },
			declaration,
			snapshot
		);
	}
	if (resolved.key !== null) {
		const gate = snapshot.gates?.get(resolved.key) ?? null;
		const open = gate?.open === true;
		return applyIABCheck(
			resolved.kind === 'declared' && !open
				? { gate, open, operation: resolved.key, refused: 'policy' }
				: { gate, open, operation: resolved.key },
			declaration,
			snapshot
		);
	}
	return applyIABCheck(
		{ gate: null, open: false, operation: null },
		declaration,
		snapshot
	);
};

/**
 * Whether the service a declaration names is refused by its own answer: the
 * visitor switched it off on this device, or the policy holds its gate
 * closed. `undefined` for a declaration that names no service, and for one
 * that only follows its purpose or category.
 */
export const namedServiceRefusal = function namedServiceRefusal(
	declaration: GateDeclaration,
	snapshot: KeySource
): 'device' | 'policy' | undefined {
	if (declaration.service === undefined && declaration.vendor === undefined) {
		return undefined;
	}
	const resolved = resolveService(declaration, snapshot);
	if (resolved.kind === 'refused') {
		return 'device';
	}
	return resolved.kind === 'declared' &&
		snapshot.gates?.get(resolved.key)?.open !== true
		? 'policy'
		: undefined;
};

/**
 * Whether a declaration's consent gate is open in a contract-2 snapshot, with
 * the gate it read. A category tree reads `treeHas`, which callers pass so
 * this module stays free of `has()`'s contract-1 path, with the key each
 * purpose leaf reads.
 */
export const declarationGate = function declarationGate(
	declaration: GateDeclaration,
	snapshot: KeySource,
	treeHas: (
		condition: HasCondition<AllConsentNames>,
		leafKey: (purpose: AllConsentNames) => string
	) => boolean
): DeclarationGate {
	const { load } = declaration;
	if (load) {
		const keys = 'anyOf' in load ? load.anyOf : load.allOf;
		const open =
			keys.length > 0 &&
			('anyOf' in load
				? keys.some((key) => isOpen(snapshot, key))
				: keys.every((key) => isOpen(snapshot, key)));
		return applyIABCheck(
			{ gate: null, open, operation: null },
			declaration,
			snapshot
		);
	}
	if (declaration.service !== undefined || declaration.vendor !== undefined) {
		return evaluateNamedGate(declaration, snapshot, treeHas);
	}
	const key = operationKeyOf(declaration, snapshot);
	if (key !== null) {
		const gate = snapshot.gates?.get(key) ?? null;
		return applyIABCheck(
			{ gate, open: gate?.open === true, operation: key },
			declaration,
			snapshot
		);
	}
	const tree = declaration.category;
	const open =
		tree !== undefined &&
		declaration.purpose === undefined &&
		typeof tree === 'object' &&
		evaluateCategoryTree(tree, snapshot, treeHas);
	return applyIABCheck(
		{ gate: null, open, operation: null },
		declaration,
		snapshot
	);
};
