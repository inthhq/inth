<script lang="ts">
	import {
		ConsentBanner,
		InthProvider,
		PrivacyChoicesLink,
	} from '@inth/svelte';

	const projectUrl = 'https://your-project.inth.app';
</script>

<!-- The banner offers the categories the site declares. -->
<InthProvider
	consentCategories={['measurement', 'marketing']}
	{projectUrl}
	persistence={false}
>
	<p
		class="bg-emerald-600 text-white"
		data-testid="tailwind-probe"
	>
		Tailwind utilities are active on this page.
	</p>
	<PrivacyChoicesLink />
	<!-- #region docs:slot -->
	<ConsentBanner class="p-[7px] dark:p-[11px]" />
	<!-- #endregion docs:slot -->
</InthProvider>
