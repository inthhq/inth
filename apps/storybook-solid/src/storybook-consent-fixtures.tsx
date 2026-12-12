import { policies } from '@inth/sdk/session';
import { createSessionTestingTransport, territoryOf } from '@inth/sdk/testing';
import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';

import { useKernel } from '../../../packages/sdk/solid/src/context';
import { InthProvider } from '../../../packages/sdk/solid/src/index';
import type { InthProviderOptions } from '../../../packages/sdk/solid/src/index';
import {
	seedStorybookChoice,
	storybookPresentation,
} from '../../storybook-consent-policy';
import {
	createStorybookSessionFactory,
	isAccountOptOutSeed,
	seedStorybookSessionKernel,
	STORYBOOK_ACCOUNT_USER,
} from '../../storybook-session-policy';
import type {
	StorybookSessionDeps,
	StorybookSessionOptions,
} from '../../storybook-session-policy';

type ConsentRecord = Record<string, boolean>;

const sessionFactory = createStorybookSessionFactory({
	createSessionTestingTransport,
	// The factory always passes a transport, which is the overload that
	// returns a contract with its own backend.
	policies: policies as StorybookSessionDeps['policies'],
});

const createStorybookSessionContract = sessionFactory.createContract;

interface StorybookProviderProps {
	children?: JSX.Element;
	options?: Partial<InthProviderOptions>;
	/** Explicit policies-session options (e.g. `{ place: 'DE', withServices: true }`). */
	session?: StorybookSessionOptions;
	/** Alias for `session` used by layout and blocking stories. */
	sessionOptions?: StorybookSessionOptions;
	storedConsent?: ConsentRecord;
}

const clearCookies = function clearCookies() {
	for (const cookie of document.cookie.split(';')) {
		const name = cookie.split('=')[0]?.trim();
		if (name) {
			document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
		}
	}
};

const resetStorybookConsentState = function resetStorybookConsentState() {
	window.localStorage.clear();
	clearCookies();
};

export const editableConsentOptions: Partial<InthProviderOptions> = {
	consentCategories: [
		'necessary',
		'functionality',
		'analytics',
		'experience',
		'marketing',
	],
};

export const editableStoredConsent: ConsentRecord = {
	analytics: false,
	experience: false,
	functionality: false,
	marketing: false,
	necessary: true,
};

/**
 * Provider options on the policies session, as React's Storybook builds
 * them: the shared session contract from `storybook-session-policy.ts` when
 * the story names session options, otherwise the in-memory testing
 * transport for the visitor's place (Germany unless `overrides` say
 * otherwise). A Storybook build is a production build, where `testing()`
 * refuses to run, so the stories build its contract themselves.
 */
const sessionProviderOptions = function sessionProviderOptions(
	options: Partial<InthProviderOptions>,
	sessionOptions?: StorybookSessionOptions
): InthProviderOptions {
	if (!sessionOptions) {
		const territory =
			territoryOf(options.overrides?.country, options.overrides?.region) ??
			'DE';
		return {
			...options,
			contract: policies({
				transport: createSessionTestingTransport({ iab: false, territory }),
			}),
		};
	}
	const result: InthProviderOptions = {
		...options,
		contract: createStorybookSessionContract(sessionOptions),
	};
	const gpc =
		sessionOptions.gpc ??
		(sessionOptions.optOut === 'gpc' || sessionOptions.optOut === 'signal');
	if (gpc) {
		result.overrides = { ...options.overrides, gpc: true };
	}
	if (isAccountOptOutSeed(sessionOptions.optOut)) {
		result.user = options.user ?? STORYBOOK_ACCOUNT_USER;
	}
	return result;
};

/** Records a story's seeded choices once the session's policy has resolved. */
const SessionSeeder = (props: { session: StorybookSessionOptions }) => {
	const kernel = useKernel();
	onSettled(() => {
		let seeded = false;
		const trySeed = () => {
			if (seeded || kernel.getSnapshot().policyPending) {
				return;
			}
			seeded = true;
			void seedStorybookSessionKernel(kernel, props.session);
		};
		trySeed();
		return kernel.subscribe(trySeed);
	});
	return null;
};

/**
 * The stories' provider. It mirrors React Storybook's
 * `StorybookConsentProvider` prop for prop, so a story pairs with React's
 * on the same policy, place and seeded choices.
 */
export const StorybookConsentProvider = (props: StorybookProviderProps) => {
	const rawSession = props.session ?? props.sessionOptions;
	resetStorybookConsentState();
	if (props.storedConsent && !rawSession) {
		seedStorybookChoice(props.storedConsent);
	}
	const mergedSession: StorybookSessionOptions | undefined = rawSession
		? { consents: props.storedConsent, ...rawSession }
		: undefined;
	// Without session options the stored record boots the session, which
	// takes only its refusals from a record of that age; the seeder records
	// the grants, as the other adapters' fixtures do.
	const seed =
		mergedSession ??
		(props.storedConsent ? { consents: props.storedConsent } : null);
	const seedsChoices = Boolean(seed && (seed.consents || seed.optOut));
	const options = sessionProviderOptions(
		{ presentation: storybookPresentation, ...props.options },
		mergedSession
	);
	return (
		<InthProvider options={options}>
			{seedsChoices && seed ? <SessionSeeder session={seed} /> : null}
			{props.children}
		</InthProvider>
	);
};
