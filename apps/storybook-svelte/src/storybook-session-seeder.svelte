<script lang="ts">
	import { getConsentKernel, getConsentManager } from '@inth/svelte';

	import { getSessionSurface } from '../../../packages/sdk/svelte/src/lib/session-binding';
	import { seedStorybookSessionKernel } from '../../storybook-session-policy';
	import type { StorybookOptOutSeedKind } from '../../storybook-session-policy';

	const {
		consents,
		optOut,
		withServices = false,
		onseeded,
	}: {
		consents?: Record<string, boolean>;
		optOut?: StorybookOptOutSeedKind;
		withServices?: boolean;
		/** Called once the seed is recorded. */
		onseeded?: () => void;
	} = $props();

	const kernel = getConsentKernel();
	const manager = getConsentManager();
	const surface = getSessionSurface();
	let seeded = false;

	const seed = async function seed(): Promise<void> {
		try {
			await seedStorybookSessionKernel(kernel, {
				consents,
				optOut,
				withServices,
			});
			// A stored choice is a returning visitor's, whose first layer never
			// opens: React's fixture boots it from storage. The seed lands after
			// the banner opened, and an open banner stays up for a choice made
			// elsewhere, so end it here, as Vue's fixture does.
			if (consents && Object.keys(consents).length > 0) {
				surface?.store.controller.hideBanner();
			}
		} finally {
			onseeded?.();
		}
	};

	$effect(() => {
		if (seeded || manager.policyPending || !manager.hasPolicy) {
			return;
		}
		seeded = true;
		void seed();
	});
</script>
