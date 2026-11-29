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

/**
 * Evaluates the contract-2 gate for `script`. Remote scripts (`scriptRegistry.load`)
 * gate on their declared service when the policy defines one, otherwise map their
 * category condition to the policy's purpose gates. A remote integration whose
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
	if (!isRemoteScript(script)) {
		return declarationGate(scriptDeclaration(script), snapshot, treeHas);
	}
	const decl = scriptDeclaration(script);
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
	if (
		script.service !== undefined ||
		(script.vendor !== undefined && snapshot.gates?.has(script.vendor))
	) {
		return declarationGate(decl, snapshot, treeHas);
	}
	const names = categoryConditionNames(script.category);
	const allMapped =
		names !== null &&
		names.length > 0 &&
		names.every((name) => {
			const key = purposeKey(name, snapshot);
			return key !== null && snapshot.gates?.has(key) === true;
		});
	if (!allMapped) {
		if (snapshot.policy !== null) {
			warnOnce(
				`[inth] Remote script "${script.id}" category condition (${JSON.stringify(script.category)}) cannot be mapped to a gate under the active policy, so it does not load.`
			);
		}
		return { gate: null, open: false, operation: null };
	}
	return declarationGate(
		{
			category: script.category,
			iab: decl.iab,
			load: decl.load,
		},
		snapshot,
		treeHas
	);
};
