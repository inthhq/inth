import { effect, inject, provideEnvironmentInitializer } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import { ConsentManager, policyPacks, provideInth } from '@inth/angular';
import type { InthOptions, InthProviderOptions } from '@inth/angular';
import { createSessionTestingTransport } from '@inth/sdk/testing';

import { storybookPresentation } from '../../storybook-consent-policy';
import {
	createStorybookSessionFactory,
	isAccountOptOutSeed,
	seedStorybookSessionKernel,
	STORYBOOK_ACCOUNT_USER,
} from '../../storybook-session-policy';
import type {
	StorybookOptOutSeedKind,
	StorybookSessionOptions,
} from '../../storybook-session-policy';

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

export const editableConsentOptions: Partial<InthOptions> = {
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

/** What a story's application is created with. */
export interface StorybookConsentSetup {
	options?: Partial<InthOptions>;
	sessionOptions?: StorybookSessionOptions;
	storedConsent?: ConsentRecord;
	optOut?: StorybookOptOutSeedKind;
	tcString?: string | null;
}

/**
 * The application config a story renders under: `provideInth()` on the
 * policies session, with optional initial consents/opt-out seeded once init
 * completes.
 */
export const consentApplication = function consentApplication({
	options,
	sessionOptions,
	storedConsent,
	optOut,
	tcString = null,
}: StorybookConsentSetup = {}): ApplicationConfig {
	resetStorybookConsentState();
	seedTCString(tcString);

	const effectiveSessionOptions: StorybookSessionOptions = {
		consents: storedConsent,
		optOut,
		...sessionOptions,
	};
	const gpc =
		effectiveSessionOptions.gpc ??
		(effectiveSessionOptions.optOut === 'gpc' ||
			effectiveSessionOptions.optOut === 'signal');
	const isAccount = isAccountOptOutSeed(effectiveSessionOptions.optOut);

	const base: Record<string, unknown> = {
		contract: createStorybookSessionContract(effectiveSessionOptions),
		iframeBlocker: false,
		persistence: false,
		presentation: storybookPresentation,
		reloadOnConsentRevoked: false,
	};
	if (gpc) {
		base.overrides = { gpc: true };
	}
	if (isAccount) {
		base.user = STORYBOOK_ACCOUNT_USER;
	}
	const merged = {
		...base,
		...options,
	} as InthProviderOptions;

	const needsSeed =
		(storedConsent !== undefined && Object.keys(storedConsent).length > 0) ||
		optOut === 'request' ||
		optOut === 'confirmed';

	return {
		providers: [
			provideInth(merged),
			...(needsSeed
				? [
						provideEnvironmentInitializer(() => {
							const consent = inject(ConsentManager);
							let seeded = false;
							effect(() => {
								if (seeded || consent.policyPending() || !consent.hasPolicy()) {
									return;
								}
								seeded = true;
								void seedStorybookSessionKernel(consent.kernel(), {
									consents: storedConsent,
									optOut,
									withServices: effectiveSessionOptions.withServices,
								});
							});
						}),
					]
				: []),
		],
	};
};

export type { ConsentRecord };
