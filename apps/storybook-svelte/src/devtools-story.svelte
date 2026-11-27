<script lang="ts">
	import {
		devToolsPresentation,
		devToolsScripts,
		getDevToolsCategories,
	} from '@inth/conformance/fixtures/devtools';
	import { InthProvider } from '@inth/svelte';

	import { DevTools } from '../../../packages/sdk/svelte/src/lib/devtools';
	import { buildConsentOptions } from './storybook-consent-fixtures';

	const options = buildConsentOptions(
		{ place: 'DE' },
		{
			consentCategories: [...getDevToolsCategories()],
			presentation: devToolsPresentation,
			reloadOnConsentRevoked: false,
			scripts: devToolsScripts,
		}
	);
</script>

<InthProvider {options}>
	<DevTools
		defaultOpen
		getConsentCategories={getDevToolsCategories}
	/>
</InthProvider>
