<script lang="ts">
	import {
		ConsentBanner,
		InthProvider,
		PrivacyChoicesLink,
	} from '@inth/svelte';

	import '../app.css';

	let { children } = $props();

	const projectUrl = 'https://your-project.inth.app';
</script>

<!-- Tailwind 3 builds Inth's stylesheet from app.css. -->
<!-- The banner offers the categories the site declares. -->
<InthProvider
	consentCategories={['measurement', 'marketing']}
	{projectUrl}
	persistence={false}
	styles={false}
>
	{@render children()}
	<PrivacyChoicesLink />
	<!-- #region docs:slot -->
	<ConsentBanner class="!p-[7px] dark:!p-[11px]" />
	<!-- #endregion docs:slot -->
</InthProvider>
