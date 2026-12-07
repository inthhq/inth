<script lang="ts">
	import { ConsentWidget } from '@inth/svelte';

	import type { StorybookOptOutSeedKind } from '../../storybook-session-policy';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	type OptOutWidgetKind =
		| 'not-opted-out'
		| 'request'
		| 'confirmed'
		| 'gpc'
		| 'account';

	const { kind }: { kind: OptOutWidgetKind } = $props();

	const optOutSeed = $derived<StorybookOptOutSeedKind>(
		kind === 'not-opted-out' ? 'none' : kind
	);
</script>

<StorybookConsentProvider
	sessionOptions={{
		gpc: kind === 'gpc',
		optOut: optOutSeed,
		place: 'US-CA',
	}}
	optOut={optOutSeed}
	options={{
		...editableConsentOptions,
		presentation: { optOutLink: 'do-not-sell' },
	}}
>
	<div style="width: 32rem;">
		<ConsentWidget />
	</div>
</StorybookConsentProvider>
