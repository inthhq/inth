<script lang="ts">
	import { ConsentBanner, ConsentDialogLink, InthProvider } from '@inth/svelte';

	import '../app.css';

	let { children } = $props();

	const projectUrl = 'https://your-project.inth.app';
</script>

<!-- The banner offers the categories the site declares. -->
<InthProvider
	consentCategories={['measurement', 'marketing']}
	{projectUrl}
	persistence={false}
>
	{@render children()}
	<ConsentDialogLink />
	<!-- #region docs:slot -->
	<ConsentBanner class="p-[7px] dark:p-[11px]" />
	<!-- #endregion docs:slot -->
</InthProvider>
