/**
 * The finite value domains of the enumerated facts (spec §2 `Facts`).
 */

export const ONWARD = ['none', 'improvement-providers', 'other'] as const;
export const SENSITIVE_USE = [
	'requested-goods-or-services',
	'security-and-integrity',
	'short-term-transient',
	'nonpersonalized-advertising',
	'physical-safety',
	'service-quality-or-safety',
	'other',
] as const;
export const VALUE_EXCHANGE = ['none', 'monetary', 'other'] as const;
export const AD_TARGETING = ['none', 'contextual', 'cross-context'] as const;
export const PROFILING = [
	'none',
	'ordinary',
	'high-risk',
	'legal-or-similar-effect',
] as const;

/** Each `in` fact's legal values. */
export const ENUM_FACTS: Readonly<Record<string, readonly string[]>> = {
	adTargeting: AD_TARGETING,
	onwardTransfer: ONWARD,
	profiling: PROFILING,
	sensitiveUsePurpose: SENSITIVE_USE,
	valueExchange: VALUE_EXCHANGE,
};
