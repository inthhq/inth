/**
 * Framework-agnostic fixture data for consent storybook stories.
 * Each framework's Storybook wraps these in its own provider components.
 */

export const editableConsentOptions = {
	consentCategories: [
		'necessary',
		'functionality',
		'analytics',
		'experience',
		'marketing',
	],
};

export const editableStoredConsent: Record<string, boolean> = {
	analytics: false,
	experience: false,
	functionality: false,
	marketing: false,
	necessary: true,
};

export * from './policy-records';
export * from './policy-scenarios';
export * from './policy-contract-cases';
