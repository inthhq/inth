/**
 * The gate a script, tag, iframe or network rule waits for under contract
 * 2 (impl/sdk.md §3.9). Every declaration resolves to one operation key:
 *
 * - `service` (or a legacy `vendor` slug) + `operation` → `service/operation`;
 * - `service` alone → the service's base operation;
 * - `purpose` (or a legacy single-category string) → `site-${purpose}` once
 *   the policy declares it, else the synthetic `purpose:${purpose}`;
 * - a legacy category tree → `has()` over the purpose gates.
 *
 * A catalogue loader rule (`load: { anyOf }` / `{ allOf }`) replaces the key
 * with a set of operations. No declaration bypasses its gate.
 *
 * Imports no engine code: the script loader, the iframe blocker and the
 * network blocker ship in `@inth/sdk`.
 *
 * @packageDocumentation
 */

import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import type { ConsentSnapshot, SnapshotGate } from '../types';

/** A catalogue loader rule: which operations a loaded resource needs. */
export type LoaderRule =
	| { readonly anyOf: readonly string[] }
	| { readonly allOf: readonly string[] };

/** The gate fields a script, tag, iframe or network rule can carry. */
export interface GateDeclaration {
	service?: string;
	operation?: string;
	purpose?: string;
	load?: LoaderRule;
	/** @deprecated Use `purpose` or `service`. */
	category?: HasCondition<AllConsentNames>;
	/** @deprecated Use `service`. */
	vendor?: string;
	/** @deprecated Ignored under contract 2; reads as `purpose: 'necessary'`. */
	alwaysLoad?: boolean;
}

export interface DeclarationGate {
	open: boolean;
	/** The operation key, or `null` for a loader rule or a category tree. */
	operation: string | null;
	gate: SnapshotGate | null;
}

const PURPOSES: ReadonlySet<string> = new Set<AllConsentNames>([
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
]);

/**
 * The key a purpose gates on: `site-${purpose}` once declared (§10.1).
 * Until then a `necessary` claim reads the functionality gate: the engine
 * resolves an unattested custom `necessary` as `functionality`, but the
 * synthetic `purpose:necessary` gate is open wherever necessary is exempt.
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
	return `purpose:${purpose === 'necessary' ? 'functionality' : purpose}`;
};

/**
 * The operation key a declaration gates on, or `null` for a category tree
 * (read with `has()`) or an unknown purpose (never open).
 */
export const operationKeyOf = function operationKeyOf(
	declaration: GateDeclaration,
	snapshot: Pick<ConsentSnapshot, 'policy'>
): string | null {
	const service = declaration.service ?? declaration.vendor;
	if (service !== undefined) {
		return declaration.operation === undefined
			? service
			: `${service}/${declaration.operation}`;
	}
	const purpose =
		declaration.purpose ??
		(typeof declaration.category === 'string'
			? declaration.category
			: undefined) ??
		(declaration.alwaysLoad ? 'necessary' : undefined);
	return purpose === undefined ? null : purposeKey(purpose, snapshot);
};

const isOpen = (snapshot: ConsentSnapshot, key: string): boolean =>
	snapshot.gates.get(key)?.open === true;

/**
 * Whether a declaration may run in a contract-2 snapshot, with the gate it
 * read. A category tree reads `treeHas`, which callers pass so this module
 * stays free of `has()`'s contract-1 path.
 */
export const declarationGate = function declarationGate(
	declaration: GateDeclaration,
	snapshot: ConsentSnapshot,
	treeHas: (condition: HasCondition<AllConsentNames>) => boolean
): DeclarationGate {
	const { load } = declaration;
	if (load) {
		const keys = 'anyOf' in load ? load.anyOf : load.allOf;
		const open =
			keys.length > 0 &&
			('anyOf' in load
				? keys.some((key) => isOpen(snapshot, key))
				: keys.every((key) => isOpen(snapshot, key)));
		return { gate: null, open, operation: null };
	}
	const key = operationKeyOf(declaration, snapshot);
	if (key !== null) {
		const gate = snapshot.gates.get(key) ?? null;
		return { gate, open: gate?.open === true, operation: key };
	}
	const tree = declaration.category;
	const open =
		tree !== undefined &&
		declaration.purpose === undefined &&
		typeof tree === 'object' &&
		treeHas(tree);
	return { gate: null, open, operation: null };
};
