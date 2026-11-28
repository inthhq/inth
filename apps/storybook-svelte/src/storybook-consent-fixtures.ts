import { policyPacks } from '@inth/sdk/session';
import { createSessionTestingTransport } from '@inth/sdk/testing';

import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';
import type { ConsentManagerOptions } from '../../../packages/sdk/svelte/src/lib/manager-options.model';
import { enTranslations } from '../../../packages/sdk/translations/src/index';
import {
	storybookIABPresentation,
	storybookPresentation,
} from '../../storybook-consent-policy';
import { createStorybookSessionFactory } from '../../storybook-session-policy';
import type { StorybookSessionOptions } from '../../storybook-session-policy';

type ConsentRecord = Record<string, boolean>;

const sessionFactory = createStorybookSessionFactory({
	createSessionTestingTransport,
	policyPacks,
});

export const createStorybookSessionContract = sessionFactory.createContract;

const clearCookies = function clearCookies() {
	for (const cookie of document.cookie.split(';')) {
		const name = cookie.split('=')[0]?.trim();
		if (name) {
			document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
		}
	}
};

export const resetStorybookConsentState =
	function resetStorybookConsentState() {
		if (typeof window === 'undefined') {
			return;
		}

		window.localStorage.clear();
		clearCookies();
	};

export const seedTCString = function seedTCString(tcString: string | null) {
	if (!tcString) {
		window.localStorage.removeItem('euconsent-v2');
		return;
	}

	window.localStorage.setItem('euconsent-v2', tcString);
};

export const buildConsentOptions = (
	sessionOptions: StorybookSessionOptions = {},
	extra: Partial<ConsentManagerOptions> = {}
): ConsentManagerOptions => ({
	contract: createStorybookSessionContract(sessionOptions),
	iframeBlocker: false,
	persistence: false,
	presentation: storybookPresentation,
	reloadOnConsentRevoked: false,
	translations: { language: 'en', translations: enTranslations },
	...extra,
});

export const defaultConsentOptions: ConsentManagerOptions =
	buildConsentOptions();

export const editableConsentOptions: Partial<ConsentManagerOptions> = {
	consentCategories: [
		'necessary',
		'functionality',
		'measurement',
		'experience',
		'marketing',
	],
};

export const editableStoredConsent: ConsentRecord = {
	experience: false,
	functionality: false,
	marketing: false,
	measurement: false,
	necessary: true,
};

export const buildIABOptions = (
	extra: Partial<ConsentManagerOptions> = {}
): ConsentManagerOptions => ({
	...buildConsentOptions({ iab: true, territory: 'DE' }),
	iab: { cmpId: 160, cmpVersion: 1, gvl: mockGVL },
	presentation: storybookIABPresentation,
	...extra,
});

export const defaultIABOptions: ConsentManagerOptions = buildIABOptions();

export type { ConsentRecord };
