<script lang="ts">
	import { ConsentDialog } from '@inth/svelte';

	import type { StorybookOptOutSeedKind } from '../../storybook-session-policy';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	type OptOutDialogKind = 'not-opted-out' | 'request' | 'confirmed' | 'gpc';

	const { kind }: { kind: OptOutDialogKind } = $props();

	const optOutSeed = $derived<StorybookOptOutSeedKind>(
		kind === 'not-opted-out' ? 'none' : kind
	);
	const optOutLink = $derived(
		kind === 'gpc' ? 'privacy-choices' : 'do-not-sell'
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
		presentation: { optOutLink },
	}}
>
	<ConsentDialog
		disableAnimation
		open
	/>
</StorybookConsentProvider>
