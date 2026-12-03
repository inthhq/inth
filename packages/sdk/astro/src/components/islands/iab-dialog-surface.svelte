<!--
	The IAB TCF preference centre, on its own chunk.

	The TCF surface is only loaded when an IAB policy opens the TCF dialog.
-->
<script
	lang="ts"
	module
>
	export { mount, unmount } from 'svelte';
</script>

<script lang="ts">
	import type { ConsentRuntime } from '@inth/sdk/runtime';
	import { IABConsentDialog } from '@inth/svelte';
	import { ConsentRuntimeProvider } from '@inth/svelte/dialog-panel';

	let {
		options,
		runtime,
		tab,
	}: {
		options: Record<string, unknown>;
		runtime: ConsentRuntime;
		tab?: 'purposes' | 'vendors';
	} = $props();
</script>

<ConsentRuntimeProvider
	{runtime}
	options={options as never}
>
	<IABConsentDialog initialTab={tab} />
</ConsentRuntimeProvider>
