/**
 * What a script gates on under contract 2 (impl/sdk.md §3.9). Nothing
 * bypasses its gate.
 */
import type { ConsentSnapshot } from '../../types';
import type { DeclarationGate, GateDeclaration } from '../gate-key';
import type { Script, ScriptLoaderTools } from './types';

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

/**
 * What a script gates on under contract 2. Its loader rule comes from the
 * catalogue only; see `../catalogue-rule`.
 */
export const scriptDeclaration = function scriptDeclaration(
	script: Script,
	tools: Pick<ScriptLoaderTools, 'contractTwo' | 'deprecated'>
): GateDeclaration {
	const load = tools.contractTwo()?.loaderRule(script);
	if (script.alwaysLoad) {
		tools.deprecated(
			`[inth] Script "${script.id}" sets alwaysLoad, which contract 2 ignores: it gates on ${alwaysLoadGate(script)}. Name the operation that may run before a choice instead.`
		);
	}
	return {
		alwaysLoad: script.alwaysLoad,
		category: script.category,
		load,
		operation: script.operation,
		purpose: script.purpose,
		service: script.service,
		vendor: script.vendor,
	};
};

/** Contract 2: the script's gate. Nothing bypasses it (impl/sdk.md §3.9). */
export const scriptGate = function scriptGate(
	script: Script,
	snapshot: ConsentSnapshot,
	tools: Pick<ScriptLoaderTools, 'contractTwo' | 'deprecated' | 'gate'>
): DeclarationGate {
	return tools.gate(scriptDeclaration(script, tools), snapshot);
};
