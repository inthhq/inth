<script lang="ts">
	import { InthProvider } from '@inth/svelte';
	import { untrack } from 'svelte';
	import type { Snippet } from 'svelte';

	import type { ConsentManagerOptions } from '../../../packages/sdk/svelte/src/lib/manager-options.model';
	import {
		isAccountOptOutSeed,
		STORYBOOK_ACCOUNT_USER,
	} from '../../storybook-session-policy';
	import type {
		StorybookOptOutSeedKind,
		StorybookSessionOptions,
	} from '../../storybook-session-policy';
	import {
		buildConsentOptions,
		resetStorybookConsentState,
		seedTCString,
	} from './storybook-consent-fixtures';
	import type { ConsentRecord } from './storybook-consent-fixtures';
	import StorybookSessionSeeder from './storybook-session-seeder.svelte';

	const props = $props<{
		children: Snippet;
		options?: Partial<ConsentManagerOptions>;
		sessionOptions?: StorybookSessionOptions;
		storedConsent?: ConsentRecord;
		optOut?: StorybookOptOutSeedKind;
		tcString?: string | null;
	}>();

	const initialStoredConsent = untrack(() => props.storedConsent);
	const initialOptOut = untrack(() => props.optOut);
	const initialSessionOptions = untrack(() => props.sessionOptions);
	const initialTcString = untrack(() => props.tcString ?? null);
	const rawOptions = untrack(() => props.options) ?? {};

	const effectiveSessionOptions: StorybookSessionOptions = {
		consents: initialStoredConsent,
		optOut: initialOptOut,
		...initialSessionOptions,
	};
	const isAccount = isAccountOptOutSeed(effectiveSessionOptions.optOut);
	const gpc =
		effectiveSessionOptions.gpc ??
		(effectiveSessionOptions.optOut === 'gpc' ||
			effectiveSessionOptions.optOut === 'signal');

	const baseOverrides: Partial<ConsentManagerOptions> = {};
	if (gpc) {
		baseOverrides.overrides = { gpc: true };
	}
	if (isAccount) {
		baseOverrides.user = STORYBOOK_ACCOUNT_USER;
	}
	const mergedOptions: ConsentManagerOptions = buildConsentOptions(
		effectiveSessionOptions,
		{
			...baseOverrides,
			...rawOptions,
		}
	);

	// A stored choice is there before the page renders, as React's fixture
	// boots it from storage: the story renders once it is recorded.
	let seeded = $state(!initialStoredConsent);

	if (typeof window !== 'undefined') {
		resetStorybookConsentState();
		seedTCString(initialTcString);
	}
</script>

<InthProvider options={mergedOptions}>
	{#if initialStoredConsent || initialOptOut}
		<StorybookSessionSeeder
			consents={initialStoredConsent}
			optOut={initialOptOut}
			withServices={effectiveSessionOptions.withServices}
			onseeded={() => {
				seeded = true;
			}}
		/>
	{/if}
	{#if seeded}
		{@render props.children()}
	{/if}
</InthProvider>
