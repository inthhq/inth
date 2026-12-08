import type { AllConsentNames, Script } from '@inth/sdk/engine';

import type { RemoteEnumOption } from '../../remote-define';

/** `loadMode` for vendors that can load before a choice or wait for it. */
export const loadModeOption = {
	default: 'always',
	kind: 'enum',
	label: 'Load mode',
	values: ['always', 'after-consent'],
} as const satisfies RemoteEnumOption;

/** Remote category choices for multi-purpose integrations. */
export type RemoteCategoryChoice =
	| 'analytics'
	| 'marketing'
	| 'functionality'
	| 'analytics-and-marketing';

/**
 * Expands a remote `category` enum choice into its runtime consent condition.
 * `'analytics-and-marketing'` becomes `{ or: ['analytics', 'marketing'] }`.
 */
export const resolveRemoteCategory = function resolveRemoteCategory(
	choice: RemoteCategoryChoice
):
	| 'analytics'
	| 'marketing'
	| 'functionality'
	| { or: ['analytics', 'marketing'] } {
	return choice === 'analytics-and-marketing'
		? { or: ['analytics', 'marketing'] }
		: choice;
};

const CONSENT_CATEGORY_SET: ReadonlySet<string> = new Set<AllConsentNames>([
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
]);

const isConsentCategory = (key: string): key is AllConsentNames =>
	CONSENT_CATEGORY_SET.has(key);

/**
 * Attaches explicit `consentCategories` on an npm helper's `Script` when the
 * caller passed a custom `consentMapping`. Built-in default vendor signal
 * tables stay out of `consentCategories` so they do not pull unused toggles
 * into category-only preference panels.
 */
export const withExplicitConsentCategories =
	function withExplicitConsentCategories(
		script: Script,
		consentMapping: Record<string, string[]> | undefined
	): Script {
		if (!consentMapping) {
			return script;
		}
		const categories = Object.keys(consentMapping).filter(isConsentCategory);
		return categories.length > 0
			? { ...script, consentCategories: categories }
			: script;
	};
