/**
 * The snapshot a deferred provider renders before its policy arrives, with
 * none of the kernel's code. A module of its own, so a first-load chunk can
 * import it without `./deferred-boot`'s request helpers: a bundler that
 * splits by file (esbuild, in Angular's builder) puts every module a
 * first-load import reaches next to it, even the engine's.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	ConsentSnapshot,
	KernelBranding,
	KernelConfig,
	KernelOverrides,
} from '../consent-kernel.model';
import { DEFAULT_BRANDING } from '../consent-kernel.model';
import type { EvaluationPolicy } from '../consent-record/types';
import { deepFreeze } from '../libs/freeze-data.model';

/** The provider options a pending snapshot depends on. @internal */
export interface PendingSnapshotOptions {
	/** Server-resolved branding when first paint already carries it. */
	branding?: KernelBranding;
	consentCategories?: KernelConfig['consentCategories'];
	overrides?: KernelOverrides;
	/** The browser's Global Privacy Control signal, as the engine reads it. */
	gpc?: boolean;
}

const UNCONFIGURED = Object.freeze({
	policy: null,
	status: 'unconfigured',
}) as ConsentSnapshot['resolution'];

/** Categories the safe fallback asks about, in canonical order. */
const FALLBACK_SCOPE = [
	'analytics',
	'experience',
	'functionality',
	'marketing',
] as const;

/** A year, the safe fallback's validity for a choice and a notice. */
const FALLBACK_VALIDITY_MS = 31_536_000_000;

/**
 * The rule every unresolved policy runs on: the schema's safe opt-in
 * fallback (`safeFallbackPolicyInput`), written out, so this module does
 * not carry the schema's policy code. A test pins it to the schema's.
 */
const fallbackRule = (): ConsentSnapshot['policyRule'] => ({
	actions: {
		allowed: ['accept', 'customize', 'reject'],
		equivalent: [['accept', 'reject']],
		required: ['accept', 'reject'],
	},
	copyRevision: null,
	id: 'inth_safe_fallback',
	model: 'opt-in',
	preselectedCategories: [],
	privacySignals: { gpc: { denyCategories: [] } },
	prompt: 'choice',
	proof: { storeIp: false, storeLanguage: false, storeUserAgent: false },
	rights: ['disclosure', 'preferences'],
	scope: [...FALLBACK_SCOPE],
	scopeMode: 'strict',
	validity: { choiceMs: FALLBACK_VALIDITY_MS, noticeMs: FALLBACK_VALIDITY_MS },
});

/**
 * The evaluator's projection of the safe fallback, as
 * `buildEvaluationPolicy` in `../policy` computes it. A test pins it.
 */
const fallbackEvaluationPolicy = (
	consentCategories: readonly string[] | null
): NonNullable<ConsentSnapshot['evaluationPolicy']> => {
	const policy: {
		-readonly [Key in keyof EvaluationPolicy]: EvaluationPolicy[Key];
	} = {
		choice: {
			fingerprint:
				'd169d76d5a2089f5014b12710174cf6c0003c0007d864f5c5344c33d9913fc6a',
			maxAgeMs: FALLBACK_VALIDITY_MS,
		},
		choiceScope: consentCategories
			? FALLBACK_SCOPE.filter((category) =>
					consentCategories.includes(category)
				)
			: [...FALLBACK_SCOPE],
		gpcDenyCategories: [],
		legacyMaterialFingerprint: null,
		model: 'opt-in',
		notice: {
			fingerprint:
				'225bfd4968084006c76c6cf002aa1b15d3b39a5d923324eb53822bf675f23aff',
			maxAgeMs: FALLBACK_VALIDITY_MS,
		},
		prompt: 'choice',
		scope: [...FALLBACK_SCOPE],
		scopeMode: 'strict',
	};
	return policy;
};

/**
 * The snapshot a hosted kernel starts from before its policy arrives, for
 * a visitor whose records are not read yet: policy pending, nothing but
 * `necessary` granted, no surface shown. The same snapshot
 * `pendingSnapshot` in `deferred-snapshot` builds with the kernel's
 * evaluator (a test keeps them equal), without that evaluator: under the
 * safe fallback with no records, the answer is fixed.
 *
 * @param options - Categories, overrides and the GPC signal.
 * @returns A frozen snapshot.
 * @internal
 */
export const pendingBootSnapshot = function pendingBootSnapshot(
	options: PendingSnapshotOptions
): ConsentSnapshot {
	const consentCategories = options.consentCategories?.length
		? [...new Set(options.consentCategories)].sort()
		: null;
	const override = options.overrides?.gpc;
	const detected = options.gpc === true;
	const snapshot: ConsentSnapshot = {
		activeUI: 'none',
		branding: options.branding ?? DEFAULT_BRANDING,
		consentCategories,
		// Not DENIED_CONSENTS: importing it would list one more chunk in
		// every first-load preload map.
		effectivePermissions: {
			analytics: false,
			experience: false,
			functionality: false,
			marketing: false,
			necessary: true,
		},
		evaluatedAt: 0,
		evaluationPolicy: fallbackEvaluationPolicy(consentCategories),
		experiment: null,
		experimentPending: false,
		explicitChoice: null,
		externalPermissions: undefined,
		hosting: null,
		iab: null,
		location: null,
		model: 'opt-in',
		nextDeadline: null,
		noticeDismissal: null,
		optOut: null,
		overrides: { ...options.overrides },
		policyPending: true,
		policyRule: fallbackRule(),
		policySnapshotToken: null,
		privacySignals: {
			gpc: { active: override ?? detected, detected, override },
		},
		promptRequirement: { kind: 'choice', reason: 'missing' },
		resolution: UNCONFIGURED,
		restrictions: {},
		revision: 0,
		scriptRegistry: null,
		subject: null,
		surfaceShownAt: { banner: null, dialog: null },
		translations: null,
		unclaimed: null,
		user: null,
		userConsentPending: false,
		vendorChoice: null,
		vendors: null,
	} as ConsentSnapshot;
	deepFreeze(snapshot);
	return snapshot;
};
