/**
 * What a script gates on under contract 2 (impl/sdk.md §3.9). Nothing
 * bypasses its gate. Reached through the contract-2 gate readers
 * (`../../libs/page-globals`), so a contract-1 page carries none of it.
 */
import { warnInDevelopment } from '../../libs/is-production';
import type { Script } from '../../libs/script-loader/script.model';
import { loaderRuleOf } from '../catalogue-rule';
import { declarationGate, iabNeedsFrom, purposeKey } from '../gate-key';
import type { DeclarationGate, GateDeclaration, KeySource } from '../gate-key';
import { categoryConditionNames } from './category-condition';

/** Non-enumerable marker set by the script loader on scripts built from `scriptRegistry.load`. */
const REMOTE_SCRIPT_SYMBOL = Symbol.for('inth.remoteScript');

const isRemoteScript = (script: Script): boolean =>
	(script as unknown as Record<symbol, unknown>)[REMOTE_SCRIPT_SYMBOL] === true;

/** What decides the gate of a script that sets `alwaysLoad`, as `operationKeyOf` reads it. */
const alwaysLoadGate = function alwaysLoadGate(script: Script): string {
	if (script.service || script.vendor) {
		return 'its service';
	}
	if (script.purpose) {
		return `purpose '${script.purpose}'`;
	}
	if (script.category === undefined) {
		return "purpose 'necessary'";
	}
	return typeof script.category === 'string'
		? `category '${script.category}'`
		: "its category condition and purpose 'necessary'";
};

const warned = new Set<string>();

const warnOnce = (message: string): void => {
	if (!warned.has(message)) {
		warned.add(message);
		warnInDevelopment(message);
	}
};

/**
 * What a script gates on. Its loader rule comes from the catalogue only;
 * see `../catalogue-rule`. A script that sets `alwaysLoad` is reported
 * once, in development builds.
 */
export const scriptDeclaration = function scriptDeclaration(
	script: Script
): GateDeclaration {
	if (script.alwaysLoad) {
		warnOnce(
			`[inth] Script "${script.id}" sets alwaysLoad, which contract 2 ignores: it gates on ${alwaysLoadGate(script)}. Name the operation that may run before a choice instead.`
		);
	}
	return {
		alwaysLoad: script.alwaysLoad,
		category: script.category,
		iab: iabNeedsFrom(script),
		load: loaderRuleOf(script),
		operation: script.operation,
		purpose: script.purpose,
		service: script.service,
		vendor: script.vendor,
	};
};

const remoteCategoryMapped = (
	decl: GateDeclaration,
	snapshot: KeySource
): boolean => {
	const named = decl.service ?? decl.vendor;
	const targetKey =
		named !== undefined && decl.operation !== undefined
			? `${named}/${decl.operation}`
			: named;
	if (
		named !== undefined &&
		(snapshot.gates?.has(targetKey as string) === true ||
			snapshot.gates?.has(named) === true)
	) {
		return true;
	}
	const fallbackTarget = decl.purpose ?? decl.category;
	if (fallbackTarget === undefined) {
		return true;
	}
	const names =
		typeof fallbackTarget === 'string'
			? [fallbackTarget]
			: categoryConditionNames(fallbackTarget);
	return (
		names !== null &&
		names.length > 0 &&
		names.every((name) => {
			const key = purposeKey(name, snapshot);
			return key !== null && snapshot.gates?.has(key) === true;
		})
	);
};

/**
 * Evaluates the contract-2 gate for `script`. In-code and remote scripts
 * (`scriptRegistry.load`) apply the same rule through {@link declarationGate}:
 * declared service/operation gates win, and undeclared `vendor` or `service`
 * names fall back to their purpose or category. A remote integration whose
 * category condition cannot be mapped to a gate under the active policy stays
 * closed and reports a development warning.
 */
export const contractTwoScriptGate = function contractTwoScriptGate(
	script: Script,
	snapshot: KeySource & {
		readonly externalPermissions?: unknown;
		readonly session?: { readonly held?: boolean } | null;
	},
	treeHas: Parameters<typeof declarationGate>[2]
): DeclarationGate {
	const decl = scriptDeclaration(script);
	if (!isRemoteScript(script)) {
		return declarationGate(decl, snapshot, treeHas);
	}
	const externalOnly =
		snapshot.policy === null &&
		snapshot.externalPermissions !== undefined &&
		(snapshot.gates?.size ?? 0) > 0;
	if (
		(snapshot.policy === null && !externalOnly) ||
		snapshot.session?.held === true
	) {
		return { gate: null, open: false, operation: null };
	}
	if (!remoteCategoryMapped(decl, snapshot)) {
		if (snapshot.policy !== null) {
			const fallbackTarget = decl.purpose ?? decl.category;
			warnOnce(
				`[inth] Remote script "${script.id}" category condition (${JSON.stringify(fallbackTarget)}) cannot be mapped to a gate under the active policy, so it does not load.`
			);
		}
		return { gate: null, open: false, operation: null };
	}
	return declarationGate(decl, snapshot, treeHas);
};
