/**
 * What a script gates on under contract 2 (impl/sdk.md §3.9). Nothing
 * bypasses its gate. Reached through the contract-2 gate readers
 * (`../../libs/page-globals`), so a contract-1 page carries none of it.
 */
import { warnInDevelopment } from '../../libs/is-production';
import type { Script } from '../../libs/script-loader/script.model';
import { loaderRuleOf } from '../catalogue-rule';
import { iabNeedsFrom } from '../gate-key';
import type { GateDeclaration } from '../gate-key';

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

/**
 * What a script gates on. Its loader rule comes from the catalogue only;
 * see `../catalogue-rule`. A script that sets `alwaysLoad` is reported
 * once, in development builds.
 */
export const scriptDeclaration = function scriptDeclaration(
	script: Script
): GateDeclaration {
	if (script.alwaysLoad) {
		const message = `[inth] Script "${script.id}" sets alwaysLoad, which contract 2 ignores: it gates on ${alwaysLoadGate(script)}. Name the operation that may run before a choice instead.`;
		if (!warned.has(message)) {
			warned.add(message);
			warnInDevelopment(message);
		}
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
