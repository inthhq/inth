<script lang="ts">
	import BenchShell from '$lib/bench-shell.svelte';
	import { benchConsentCategories } from '$lib/fixture';
	import { InthProvider, manifest } from '@inth/svelte';

	let { children } = $props();
</script>

<InthProvider
	options={{
		mode: manifest({
			projectUrl: '/api/bench-consent',
			source: 'runtime',
		}),
		projectUrl: '/api/bench-consent',
		consentCategories: [...benchConsentCategories],
		disableAnimation: true,
		trapFocus: false,
	}}
>
	<BenchShell scenario="client-manifest">
		{@render children()}
	</BenchShell>
</InthProvider>
