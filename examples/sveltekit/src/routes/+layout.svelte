<!-- #region docs:layout -->
<script lang="ts">
	import { ConsentBanner, PrivacyChoicesLink } from '@inth/svelte';
	import { InthProvider } from '@inth/svelte/kit';

	import { scripts } from '../lib/scripts';

	let { children, data } = $props();
</script>

<InthProvider
	state={data.consent}
	{scripts}
>
	{@render children()}
	<footer>
		<PrivacyChoicesLink />
	</footer>
	<ConsentBanner />
</InthProvider>
<!-- #endregion docs:layout -->
