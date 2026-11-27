<script lang="ts">
	import type { OptOutLinkVariant } from '@inth/sdk/engine';
	import {
		ConsentDialog,
		ConsentDialogLink,
		OptOutConfirmation,
	} from '@inth/svelte';

	import type { StorybookOptOutConfirmationKind } from '../../storybook-consent-policy';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let {
		variant = 'request' as StorybookOptOutConfirmationKind,
		optOutLink = 'do-not-sell' as OptOutLinkVariant,
	}: {
		variant?: StorybookOptOutConfirmationKind;
		optOutLink?: OptOutLinkVariant;
	} = $props();

	const showLink = $derived(
		variant === 'signal' || variant === 'account-adopted'
	);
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
	{#if showLink}
		<ConsentDialogLink right="opt-out" />
		<OptOutConfirmation disableAnimation />
		<ConsentDialog disableAnimation />
	{:else}
		<OptOutConfirmation
			disableAnimation
			open
		/>
	{/if}
</StorybookConsentProvider>
