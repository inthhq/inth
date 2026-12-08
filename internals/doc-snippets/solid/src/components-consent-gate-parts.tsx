/* oxlint-disable react/iframe-missing-sandbox -- The fixed cross-origin player needs scripts and its own origin for playback. */
// #region docs:components-consent-gate-parts title="src/video-embed.tsx"
import { ConsentGate } from '@inth/solid';

export const VideoEmbed = () => (
	<ConsentGate
		category="marketing"
		placeholder={
			<ConsentGate.Root>
				<ConsentGate.Title category="marketing" />
				<ConsentGate.Button category="marketing">
					Allow video
				</ConsentGate.Button>
			</ConsentGate.Root>
		}
	>
		<iframe
			src="https://www.youtube-nocookie.com/embed/czTksCF6X8Y"
			title="Product demo"
		/>
	</ConsentGate>
);
// #endregion docs:components-consent-gate-parts
