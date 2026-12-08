// #region docs:components-consent-widget title="src/privacy-settings.tsx"
import { ConsentWidget } from '@inth/solid';

export const PrivacySettings = () => (
	<section aria-labelledby="privacy-settings-title">
		<h1 id="privacy-settings-title">Privacy settings</h1>
		<p>Choose which optional cookies this site may use.</p>
		<ConsentWidget />
	</section>
);
// #endregion docs:components-consent-widget
