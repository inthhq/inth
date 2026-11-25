<script lang="ts">
	import {
		ConsentBanner,
		ConsentDialog,
		ConsentDialogTrigger,
		setConsentSession,
	} from '@inth/svelte';
	import type { SvelteConsentSession } from '@inth/svelte';
	import { untrack } from 'svelte';

	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';

	let { session }: { session: SvelteConsentSession } = $props();

	setConsentSession(untrack(() => session));
</script>

<StorybookConsentProvider options={editableConsentOptions}>
	<ConsentBanner />
	<ConsentDialog />
	<ConsentDialogTrigger />
</StorybookConsentProvider>
