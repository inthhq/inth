/* oxlint-disable react/iframe-missing-sandbox -- The fixed cross-origin player needs scripts and its own origin for playback. */
// #region docs:api-video-embed title="src/video-embed.tsx"
import { ConsentGate } from '@inth/solid';

export const VideoEmbed = () => (
	<ConsentGate
		category="analytics"
		placeholder={
			<div class="placeholder">
				<p>Allow analytics to load this YouTube video.</p>
				<ConsentGate.Button category="analytics">
					Choose video permissions
				</ConsentGate.Button>
			</div>
		}
	>
		<iframe
			title="YouTube video"
			sandbox="allow-scripts allow-same-origin allow-presentation"
			src="https://www.youtube-nocookie.com/embed/czTksCF6X8Y?playsinline=1"
			allow="encrypted-media; picture-in-picture"
			allowfullscreen
		/>
	</ConsentGate>
);
// #endregion docs:api-video-embed
