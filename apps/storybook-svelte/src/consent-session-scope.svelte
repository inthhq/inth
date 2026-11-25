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

	let {
		session,
		page = false,
	}: {
		session: SvelteConsentSession;
		/** The page under the prompt, as the contract-1 container stories have it. */
		page?: boolean;
	} = $props();

	setConsentSession(untrack(() => session));

	const options = {
		...editableConsentOptions,
		// The host's URLs; the pack labels them (`link.*`).
		legalLinks: {
			cookiePolicy: { href: '#cookies' },
			privacyPolicy: { href: '#privacy' },
		},
	};
</script>

<StorybookConsentProvider {options}>
	{#if page}
		<main
			style="font-family: system-ui, sans-serif; line-height: 1.6; margin: 0 auto; max-width: 720px; min-height: 160vh; padding: 48px 24px;"
		>
			<h1>Acme Outdoor</h1>
			<p>
				Tents, packs and stoves for every season. Browse the catalogue, read the
				field guides, or find a store near you.
			</p>
			<p>
				<a href="#catalogue">Catalogue</a> · <a href="#guides">Field guides</a>
			</p>
		</main>
	{/if}
	<ConsentBanner />
	<ConsentDialog />
	<!-- Where focus returns after a choice, as on a real page. -->
	<ConsentDialogTrigger />
</StorybookConsentProvider>
