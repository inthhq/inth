import type {
	ConsentPresentation,
	KernelConfig,
	KernelTransport,
} from '@inth/sdk-core';
import type { Script } from '@inth/sdk-core/modules/script-loader';
import {
	readPolicyResolutionWire,
	resolvePolicyRules,
	writePolicyResolutionWire,
} from '@inth/sdk-schema/types';

/** A transport factory that hands the provider `transport`. */
const customMode = <Transport>(transport: Transport) =>
	Object.assign(() => transport, { kind: 'custom' as const });

export const devToolsCategories = [
	'necessary',
	'measurement',
	'marketing',
] as const;
export const getDevToolsCategories = () => devToolsCategories;

/**
 * The subject every framework's DevTools story starts with, so their
 * Policy tabs show the same ID instead of one generated at startup.
 */
export const devToolsSubjectId = '019b796d-d600-7000-8000-000000000000';

export const devToolsPrefetch = {
	initialLocation: { countryCode: 'CA', regionCode: 'QC' },
	initialOverrides: { country: 'CA', language: 'en', region: 'QC' },
	initialPolicyResolution: readPolicyResolutionWire(
		writePolicyResolutionWire(
			resolvePolicyRules({
				countryCode: 'CA',
				regionCode: 'QC',
				rules: [
					{
						categories: ['measurement', 'marketing'],
						id: 'devtools-conformance',
						match: { isDefault: true },
						model: 'opt-in',
						prompt: 'choice',
						scopeMode: 'permissive',
					},
				],
			})
		)
	),
	// A fixed subject, so every framework's Policy tab shows the same ID
	// instead of one generated at startup.
	initialRecords: { subject: { subjectId: 'sub_2VZxR7YmNpKq3WfLs8TgHd' } },
	now: Date.UTC(2026, 0, 1, 12),
} satisfies KernelConfig;

const transport: KernelTransport = {
	init: () =>
		Promise.resolve({
			location: devToolsPrefetch.initialLocation,
			policyResolution: writePolicyResolutionWire(
				devToolsPrefetch.initialPolicyResolution
			),
		}),
	save: () => Promise.resolve({ ok: true }),
};

export const devToolsScripts: Script[] = [
	{ callbackOnly: true, category: 'necessary', id: 'essential-callback' },
	{
		anonymizeId: false,
		category: 'measurement',
		id: 'analytics-fixture',
		src: 'data:text/javascript,void%200',
	},
	{
		anonymizeId: false,
		category: 'marketing',
		id: 'retained-pixel',
		persistAfterConsentRevoked: true,
		textContent: 'void 0;',
	},
];

/** The same explicit host presentation is supplied by every framework fixture. */
export const devToolsPresentation = {
	preferences: { uiProfile: 'balanced' },
	prompt: { uiProfile: 'balanced' },
} satisfies ConsentPresentation;

/** No external requests or persisted consent in comparison stories. */
export const devToolsProviderOptions = {
	consentCategories: [...devToolsCategories],
	mode: customMode(transport),
	persistence: false,
	presentation: devToolsPresentation,
	// Keep the accept/reject play sequence in one document.
	reloadOnConsentRevoked: false,
	scripts: devToolsScripts,
};
