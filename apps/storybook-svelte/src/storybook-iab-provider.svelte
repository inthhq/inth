<script lang="ts">
	import { InthProvider } from '@inth/svelte';
	import { untrack } from 'svelte';
	import type { Snippet } from 'svelte';

	import type { ConsentManagerOptions } from '../../../packages/sdk/svelte/src/lib/manager-options.model';
	import {
		buildIABOptions,
		resetStorybookConsentState,
		seedTCString,
	} from './storybook-consent-fixtures';
	import type { ConsentRecord } from './storybook-consent-fixtures';

	const props = $props<{
		children: Snippet;
		options?: Partial<ConsentManagerOptions>;
		storedConsent?: ConsentRecord;
		tcString?: string | null;
	}>();

	const initialTcString = untrack(
		() => props.tcString ?? 'COtybn4Otybn4AcABBENAPCgAAAAAAAAAAwAA4AuAAA'
	);
	const mergedOptions = buildIABOptions(untrack(() => props.options) ?? {});

	if (typeof window !== 'undefined') {
		resetStorybookConsentState();
		seedTCString(initialTcString);
	}
</script>

<InthProvider options={mergedOptions}>
	{@render props.children()}
</InthProvider>
