/* oxlint-disable react/iframe-missing-sandbox -- The fixed cross-origin map embed needs scripts and its own origin. */
// #region docs:components-consent-gate title="src/map-embed.tsx"
import { ConsentGate, PrivacyChoicesLink } from '@inth/solid';

export const MapEmbed = () => (
	<ConsentGate
		category="functionality"
		class="map-embed"
		placeholder={
			<>
				<p>Allow functional cookies to load this map.</p>
				<PrivacyChoicesLink />
			</>
		}
	>
		<iframe
			src="https://www.google.com/maps/embed?pb=your_embed_id"
			title="Map of our office"
			loading="lazy"
		/>
	</ConsentGate>
);
// #endregion docs:components-consent-gate
