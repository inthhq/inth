/**
 * Eligibility evaluation.
 *
 * Pure functions: given a snapshot (or a normalized script + a
 * `ReconcilePass`), decide whether the script is allowed to mount.
 *
 * The pass shape is built once per reconcile and shared across every
 * script in that reconcile.
 */

import type { ConsentSnapshot } from '../../consent-kernel.model';
import type { AllConsentNames } from '../../consent/consent-types';
import type { HasCondition } from '../../libs/has';
import { CONTRACT_TWO_BUILD } from './contract-two-build';
import { legacyCategoryOf } from './legacy-category';
import type {
	NormalizedScript,
	ReconcilePass,
	ScriptLoaderTools,
} from './script-loader.model';

/**
 * Whether scripts wait for policy or `userConsent`. An external CMP owns the
 * outcome, so its permissions decide at once, as the category gate does.
 * Local copy of `@inth/sdk-core`'s `consentPending`: this chunk imports
 * values only from its own folder.
 */
export const isConsentPending = (
	snapshot: Pick<
		ConsentSnapshot,
		'externalPermissions' | 'policyPending' | 'userConsentPending'
	>
): boolean =>
	!snapshot.externalPermissions &&
	(snapshot.policyPending || snapshot.userConsentPending === true);

/**
 * Whether `/init` failed and left the policy pending, with no `userConsent`
 * on its way. A `necessary` script that names a vendor then loads instead
 * of waiting on a retry that may never answer; the browser's own vendor
 * choices still apply, and the remembered script registry list, when there
 * is one, pins what it loads.
 */
export const isInitFailed = (
	snapshot: Pick<
		ConsentSnapshot,
		'policyPending' | 'resolution' | 'userConsentPending'
	>
): boolean =>
	snapshot.policyPending &&
	snapshot.resolution.status === 'failed' &&
	snapshot.userConsentPending !== true;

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

	if (CONTRACT_TWO_BUILD && pass.snapshot.contract === 2) {
		return (
			pass.tools.contractTwo()?.script(script, pass.snapshot).open === true
		);
	}

	if (entry.hasIabMeta) {
		if (isConsentPending(pass.snapshot)) {
			return false;
		}
		return pass.tools.evaluate(script, pass.snapshot);
	}

	if (entry.simpleCategory) {
		if (!(entry.simpleCategory in pass.consents)) {
			throw new Error(
				`Consent category "${entry.simpleCategory}" not found in consent state`
			);
		}
		if (
			isConsentPending(pass.snapshot) &&
			(entry.simpleCategory !== 'necessary' ||
				(entry.vendor !== null && !isInitFailed(pass.snapshot)))
		) {
			return false;
		}
		return (
			(pass.consents[entry.simpleCategory] || false) &&
			vendorAllowed(entry, pass)
		);
	}

	if (isConsentPending(pass.snapshot)) {
		return false;
	}

	if (CONTRACT_TWO_BUILD) {
		const category = legacyCategoryOf(script);
		return (
			category !== undefined &&
			pass.tools.has(category, pass.consents) &&
			vendorAllowed(entry, pass)
		);
	}
	return (
		pass.tools.has(
			script.category as HasCondition<AllConsentNames>,
			pass.consents
		) && vendorAllowed(entry, pass)
	);
};

/**
 * Decide whether a normalized script should be mounted given the
 * current pass. Pure.
 *
 * Decision order:
 * 0. Under contract 2 the script's gate decides alone, read by the
 *    contract-2 gate readers (`../../libs/page-globals`).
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
		(entry.script.alwaysLoad === true &&
			!(CONTRACT_TWO_BUILD && pass.snapshot.contract === 2)) ||
		hasConsent
	);
};
