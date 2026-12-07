<script lang="ts">
	import { ConsentWidget } from '@inth/svelte';

	import { storybookVendorStoredConsent } from '../../storybook-consent-policy';
	import { editableConsentOptions } from './storybook-consent-fixtures';
	import StorybookConsentProvider from './storybook-consent-provider.svelte';
</script>

<StorybookConsentProvider
	sessionOptions={{ place: 'DE', withServices: true }}
	options={editableConsentOptions}
	storedConsent={storybookVendorStoredConsent}
>
	<div style="width: 32rem;">
		<ConsentWidget />
	</div>
</StorybookConsentProvider>
