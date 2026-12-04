import { policyPacks } from '@inth/sdk/session';
import { createSessionTestingTransport, territoryOf } from '@inth/sdk/testing';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';
import { IABProvider } from '../../../packages/sdk/react/src/iab';
import { InthProvider } from '../../../packages/sdk/react/src/index';
import type { InthProviderOptions } from '../../../packages/sdk/react/src/index';
import { useKernel } from '../../../packages/sdk/react/src/use-kernel';
import type { PolicyRule } from '../../../packages/sdk/schema/src/types';
import {
	seedStorybookChoice,
	storybookIABPolicy,
	storybookIABPresentation,
	storybookPolicy,
	storybookPresentation,
} from '../../storybook-consent-policy';
import {
	createStorybookSessionFactory,
	isAccountOptOutSeed,
	seedStorybookSessionKernel,
	STORYBOOK_ACCOUNT_USER,
} from '../../storybook-session-policy';
import type { StorybookSessionOptions } from '../../storybook-session-policy';

type ConsentRecord = Record<string, boolean>;

const sessionFactory = createStorybookSessionFactory({
	createSessionTestingTransport,
	policyPacks,
});

export const createStorybookSessionContract = sessionFactory.createContract;

/**
 * The stories' policy, as the rules they name. The provider resolves them
 * on the policies session's in-memory transport (`policyPacks`), the one
 * engine the React SDK runs; `testing()` refuses to run in a Storybook
 * build, which is a production build.
 */
interface StorybookRules {
	readonly kind: 'storybook-rules';
	readonly rules: readonly PolicyRule[];
	readonly iab: boolean;
}

/**
 * The `mode` a story names its policy with. Stories keep their contract-1
 * rules; the provider maps each to the session territory that resolves the
 * same regime (see {@link territoryFor}).
 */
export const storybookMode = function storybookMode(
	rules: readonly PolicyRule[],
	options: { iab?: boolean } = {}
): InthProviderOptions['mode'] {
	const marker: StorybookRules = {
		iab: options.iab ?? false,
		kind: 'storybook-rules',
		rules,
	};
	return marker as unknown as InthProviderOptions['mode'];
};

const rulesOf = (mode: unknown): StorybookRules | null =>
	typeof mode === 'object' &&
	mode !== null &&
	(mode as StorybookRules).kind === 'storybook-rules'
		? (mode as StorybookRules)
		: null;

/**
 * The session territory that resolves a story's regime: the EU opt-in pack
 * for an opt-in rule, a US state's opt-out pack for an opt-out rule, and
 * Japan for a rule that owes nothing. A story's `overrides` country and
 * region win, as they pick the visitor's place.
 */
const territoryFor = function territoryFor(
	rules: StorybookRules | null,
	overrides: InthProviderOptions['overrides']
): string {
	const placed = territoryOf(overrides?.country, overrides?.region);
	if (placed) {
		return placed;
	}
	const [rule] = rules?.rules ?? [];
	if (rule?.model === 'opt-out') {
		return 'US-CA';
	}
	if (rule?.model === 'none') {
		return 'JP';
	}
	return 'DE';
};

interface StorybookProviderProps {
	children: ReactNode;
	options?: Partial<InthProviderOptions> & {
		/** Removed with the contract-1 engine; dropped here. */
		prefetch?: unknown;
	};
	/** Explicit policies-session options (e.g. `{ place: 'DE', withServices: true }`). */
	session?: StorybookSessionOptions;
	/** Alias for `session` used by layout and blocking stories. */
	sessionOptions?: StorybookSessionOptions;
	storedConsent?: ConsentRecord;
	tcString?: string | null;
}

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

export const seedStoredConsent = seedStorybookChoice;

export const seedTCString = function seedTCString(tcString: string | null) {
	if (!tcString) {
		window.localStorage.removeItem('euconsent-v2');
		return;
	}

	window.localStorage.setItem('euconsent-v2', tcString);
};

export const defaultConsentOptions: InthProviderOptions = {
	mode: storybookMode([storybookPolicy]),
	presentation: storybookPresentation,
};

export const editableConsentOptions: Partial<InthProviderOptions> = {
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

export const defaultIABOptions: InthProviderOptions = {
	...defaultConsentOptions,
	// The provider cannot see the IABProvider below it.
	mode: storybookMode([storybookIABPolicy], { iab: true }),
	presentation: storybookIABPresentation,
};

/**
 * Provider options on the policies session: when `sessionOptions` is given,
 * build the shared session contract from `storybook-session-policy.ts`;
 * otherwise map legacy rules to an in-memory session contract.
 */
const useSessionOptions = function useSessionOptions(
	options: StorybookProviderProps['options'],
	sessionOptions?: StorybookSessionOptions
): InthProviderOptions {
	const { mode, prefetch, ...rest } = options ?? {};
	void prefetch;
	const rules = rulesOf(mode);
	const territory = territoryFor(rules, rest.overrides);
	const iab = rules?.iab ?? false;
	const sessionKey = sessionOptions ? JSON.stringify(sessionOptions) : null;
	const contractKey = `${iab}:${territory}:${sessionKey ?? ''}`;
	const buildContract = () =>
		sessionOptions
			? createStorybookSessionContract(sessionOptions)
			: policyPacks({
					transport: createSessionTestingTransport({ iab, territory }),
				});
	const [cached, setCached] = useState(() => ({
		contract: buildContract(),
		key: contractKey,
	}));
	let { contract } = cached;
	if (cached.key !== contractKey) {
		contract = buildContract();
		setCached({ contract, key: contractKey });
	}
	if (sessionOptions) {
		const gpc =
			sessionOptions.gpc ??
			(sessionOptions.optOut === 'gpc' || sessionOptions.optOut === 'signal');
		const result: InthProviderOptions = { ...rest, contract };
		if (gpc) {
			result.overrides = { ...rest.overrides, gpc: true };
		}
		if (isAccountOptOutSeed(sessionOptions.optOut)) {
			result.user = rest.user ?? STORYBOOK_ACCOUNT_USER;
		}
		return result;
	}
	return rules || mode === undefined
		? { ...rest, contract }
		: { ...rest, mode };
};

const SessionSeeder = ({ session }: { session: StorybookSessionOptions }) => {
	const kernel = useKernel();
	const seeded = useRef(false);
	useEffect(() => {
		if (seeded.current || !(session.consents || session.optOut)) {
			return;
		}
		const trySeed = () => {
			if (seeded.current || kernel.getSnapshot().policyPending) {
				return;
			}
			seeded.current = true;
			void seedStorybookSessionKernel(kernel, session);
		};
		trySeed();
		return kernel.subscribe(trySeed);
	}, [kernel, session]);
	return null;
};

export const StorybookConsentProvider = ({
	children,
	options,
	session,
	sessionOptions,
	storedConsent,
	tcString = null,
}: StorybookProviderProps) => {
	const rawSession = session ?? sessionOptions;
	const [initialized, setInitialized] = useState(() => {
		resetStorybookConsentState();

		if (storedConsent && !rawSession) {
			seedStoredConsent(storedConsent);
		}

		seedTCString(tcString);
		return true;
	});
	void initialized;
	void setInitialized;

	const mergedSessionOptions = useMemo<StorybookSessionOptions | undefined>(
		() =>
			rawSession
				? {
						consents: storedConsent,
						...rawSession,
					}
				: undefined,
		[rawSession, storedConsent]
	);

	const sessionProviderOptions = useSessionOptions(
		{
			...defaultConsentOptions,
			...options,
		},
		mergedSessionOptions
	);

	// Without session options the stored record boots the session, which
	// takes only its refusals from a record of that age; the seeder records
	// the grants, as the other adapters' fixtures do.
	const seed =
		mergedSessionOptions ??
		(storedConsent ? { consents: storedConsent } : null);
	return (
		<InthProvider options={sessionProviderOptions}>
			{seed ? <SessionSeeder session={seed} /> : null}
			{children}
		</InthProvider>
	);
};

export const StorybookIABProvider = ({
	children,
	options,
	storedConsent,
	tcString = 'COtybn4Otybn4AcABBENAPCgAAAAAAAAAAwAA4AuAAA',
}: StorybookProviderProps) => {
	const [initialized, setInitialized] = useState(() => {
		resetStorybookConsentState();

		if (storedConsent) {
			seedStoredConsent(storedConsent, storybookIABPolicy);
		}

		seedTCString(tcString);
		return true;
	});
	void initialized;
	void setInitialized;

	const sessionOptions = useSessionOptions({
		...defaultIABOptions,
		...options,
	});

	return (
		<InthProvider options={sessionOptions}>
			<IABProvider
				cmpId={160}
				cmpVersion={1}
				gvl={mockGVL}
			>
				{children}
			</IABProvider>
		</InthProvider>
	);
};
