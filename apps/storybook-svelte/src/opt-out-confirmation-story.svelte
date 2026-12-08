<script lang="ts">
	import type { OptOutLinkVariant } from '@inth/sdk/engine';
	import {
		ConsentBanner,
		OptOutConfirmation,
		PrivacyChoicesLink,
	} from '@inth/svelte';

	import type { StorybookOptOutConfirmationKind } from '../../storybook-consent-policy';
	import PageSettingsLink from './page-settings-link.svelte';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let {
		variant = 'request' as StorybookOptOutConfirmationKind,
		optOutLink = 'do-not-sell' as OptOutLinkVariant,
	}: {
		variant?: StorybookOptOutConfirmationKind;
		optOutLink?: OptOutLinkVariant;
	} = $props();
</script>

<StorybookConsentProvider
	sessionOptions={{
		gpc: variant === 'signal',
		optOut: variant,
		place: 'US-CA',
	}}
	optOut={variant}
	options={{
		...editableConsentOptions,
		presentation: { optOutLink },
		reloadOnConsentRevoked: false,
	}}
>
	{#if variant === 'signal'}
		<PrivacyChoicesLink />
		<PageSettingsLink />
		<ConsentBanner disableAnimation />
	{:else if variant === 'account-adopted'}
		<OptOutConfirmation
			disableAnimation
			open
		/>
		<ConsentBanner disableAnimation />
	{:else}
		<OptOutConfirmation
			disableAnimation
			open
		/>
	{/if}
</StorybookConsentProvider>
