<script lang="ts">
	import type {
		V2Place,
		V2Presentation,
	} from '@inth/conformance/fixtures/v2-envelopes';
	import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
	import { createConsentSession } from '@inth/sdk-core/session';
	import type { ConsentSession } from '@inth/sdk-core/session';

	import ConsentSessionScope from './consent-session-scope.svelte';

	let {
		place,
		gpc = false,
		presentation,
		page = false,
	}: {
		place: V2Place;
		gpc?: boolean;
		presentation?: V2Presentation;
		/** The page under the prompt, as the contract-1 container stories have it. */
		page?: boolean;
	} = $props();

	let session = $state.raw<ConsentSession | null>(null);

	$effect(() => {
		const created = createConsentSession({
			age: place === 'joint' ? { atLeast: 13, below: 16 } : undefined,
			contract: 2,
			cookie: null,
			indexedDB: null,
			locks: null,
			readGpc: () => gpc,
			setTimer: null,
			storage: null,
			transport: createMockV2Transport(place, Date.now, { presentation }),
		});
		const begin = async () => {
			await created.start();
			session = created;
		};
		void begin();
	});
</script>

{#if session}
	<ConsentSessionScope
		{session}
		{page}
	/>
{/if}
