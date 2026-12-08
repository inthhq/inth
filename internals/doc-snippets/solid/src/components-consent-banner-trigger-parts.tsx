// #region docs:components-consent-banner-trigger-parts title="src/privacy-trigger.tsx"
import { ConsentBannerTrigger } from '@inth/solid';

export const PrivacyTrigger = () => (
	<ConsentBannerTrigger.Root
		defaultPosition="bottom-left"
		showWhen="after-consent"
	>
		<ConsentBannerTrigger.Button size="lg">
			<ConsentBannerTrigger.Icon icon="settings" />
			<ConsentBannerTrigger.Text>Privacy</ConsentBannerTrigger.Text>
		</ConsentBannerTrigger.Button>
	</ConsentBannerTrigger.Root>
);
// #endregion docs:components-consent-banner-trigger-parts
