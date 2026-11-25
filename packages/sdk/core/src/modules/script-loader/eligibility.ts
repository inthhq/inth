/**
 * Eligibility evaluation.
 *
 * Pure functions: given a snapshot (or a normalized script + a
 * `ReconcilePass`), decide whether the script is allowed to mount.
 *
 * The pass shape is built once per reconcile and shared across every
 * script in that reconcile.
 */

import type { ConsentSnapshot } from '../../types';
import type { DeclarationGate, GateDeclaration } from '../gate-key';
import { legacyCategoryOf } from './legacy-category';
import type {
	NormalizedScript,
	ReconcilePass,
	Script,
	ScriptLoaderTools,
} from './types';

/**
 * Build the per-pass eligibility context from a snapshot. The kernel snapshot
 * already contains policy-effective consents, so modules must not re-apply
 * policy scope here.
 */
export const buildReconcilePass = function buildReconcilePass(
	snapshot: ConsentSnapshot,
	tools: ScriptLoaderTools
): ReconcilePass {
	return {
		consents: tools.gateState(snapshot).effectivePermissions,
		iab: snapshot.iab,
		isIabMode: !tools.vendorAxisActive(snapshot),
		snapshot,
		tools,
		vendorDenied: tools.deniedVendors(snapshot),
	};
};

/** Whether the pass denies this script's vendor. Inert in IAB mode. */
const vendorAllowed = function vendorAllowed(
	entry: NormalizedScript,
	pass: ReconcilePass
): boolean {
	return (
		entry.vendor === null ||
		pass.isIabMode ||
		pass.vendorDenied === null ||
		!pass.vendorDenied.has(entry.vendor)
	);
};

/** What decides the gate of a script that sets `alwaysLoad`, as `operationKeyOf` reads it. */
const alwaysLoadGate = function alwaysLoadGate(script: Script): string {
	if (script.service || script.vendor) {
		return 'its service';
	}
	if (script.purpose) {
		return `purpose '${script.purpose}'`;
	}
	return typeof script.category === 'string'
		? `category '${script.category}'`
		: "purpose 'necessary'";
};

/**
 * What a script gates on under contract 2. Its loader rule comes from the
 * catalogue only; see `../catalogue-rule`.
 */
export const scriptDeclaration = function scriptDeclaration(
	script: Script,
	tools: Pick<ScriptLoaderTools, 'deprecated' | 'loaderRule'>
): GateDeclaration {
	const load = tools.loaderRule(script);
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
	tools: Pick<ScriptLoaderTools, 'deprecated' | 'gate' | 'loaderRule'>
): DeclarationGate {
	return tools.gate(scriptDeclaration(script, tools), snapshot);
};

/**
 * Evaluate the script's consent condition without applying `alwaysLoad`.
 * Always-loaded scripts still need the real result for their lifecycle
 * callbacks so consent-aware SDKs can switch tracking on and off.
 */
export const hasScriptConsent = function hasScriptConsent(
	entry: NormalizedScript,
	pass: ReconcilePass
): boolean {
	const { script } = entry;

	if (pass.snapshot.contract === 2) {
		return scriptGate(script, pass.snapshot, pass.tools).open;
	}

	if (entry.hasIabMeta) {
		return pass.tools.evaluate(script, pass.snapshot);
	}

	if (entry.simpleCategory) {
		if (!(entry.simpleCategory in pass.consents)) {
			throw new Error(
				`Consent category "${entry.simpleCategory}" not found in consent state`
			);
		}
		return (
			(pass.consents[entry.simpleCategory] || false) &&
			vendorAllowed(entry, pass)
		);
	}

	const category = legacyCategoryOf(script);
	return (
		category !== undefined &&
		pass.tools.has(category, pass.consents) &&
		vendorAllowed(entry, pass)
	);
};

/**
 * Decide whether a normalized script should be mounted given the
 * current pass. Pure.
 *
 * Decision order:
 * 0. Under contract 2 the script's gate decides alone (`scriptGate`).
 * 1. `alwaysLoad` short-circuits to `true` regardless of consent.
 * 2. In IAB mode, scripts with IAB metadata route through
 *    `hasIABConsent`. If IAB metadata is declared but no IAB slice
 *    exists, the script is denied.
 * 3. Scripts with a single-category string consult the consent record
 *    directly. An unknown category throws — config bug, not user data.
 * 4. Otherwise the category tree is evaluated through `has`.
 * 5. Outside IAB mode, a script whose `vendor` the subject turned off is
 *    denied even when its category passes.
 */
export const isEligible = function isEligible(
	entry: NormalizedScript,
	pass: ReconcilePass,
	hasConsent: boolean = hasScriptConsent(entry, pass)
): boolean {
	return (
		hasConsent ||
		(entry.script.alwaysLoad === true && pass.snapshot.contract !== 2)
	);
};
