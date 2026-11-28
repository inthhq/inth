<script lang="ts">
	import { getConsentKernel, getConsentManager } from '@inth/svelte';

	import { seedStorybookSessionKernel } from '../../storybook-session-policy';
	import type { StorybookOptOutSeedKind } from '../../storybook-session-policy';

	const {
		consents,
		optOut,
		withServices = false,
	}: {
		consents?: Record<string, boolean>;
		optOut?: StorybookOptOutSeedKind;
		withServices?: boolean;
	} = $props();

	const kernel = getConsentKernel();
	const manager = getConsentManager();
	let seeded = false;

	$effect(() => {
		if (seeded || manager.policyPending || !manager.hasPolicy) {
			return;
		}
		seeded = true;
		void seedStorybookSessionKernel(kernel, {
			consents,
			optOut,
			withServices,
		});
	});
</script>
