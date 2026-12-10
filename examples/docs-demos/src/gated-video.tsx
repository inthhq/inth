import { ConsentBanner, ConsentGate } from '@inth/react';
import { useState } from 'react';

import { mountDemo } from './demo';

import './gated-video.css';

/**
 * A stand-in for a YouTube player: the demos have no network, so the
 * "video" is drawn here. Inth treats it like the real iframe.
 */
const DeliveryVideo = () => {
	const [playing, setPlaying] = useState(false);
	return (
		<div
			className="pp-video"
			data-playing={playing ? '' : undefined}
		>
			<svg
				viewBox="0 0 320 180"
				aria-hidden="true"
			>
				<path
					className="pp-video-route"
					d="M40 130 C100 40 210 160 280 60"
				/>
				<circle
					cx="40"
					cy="130"
					r="5"
				/>
				<circle
					cx="280"
					cy="60"
					r="5"
				/>
				<circle
					className="pp-video-bird"
					r="7"
				/>
			</svg>
			<p className="pp-video-title">How a note gets delivered</p>
			<button
				type="button"
				className="pp-video-play"
				onClick={() => setPlaying((value) => !value)}
			>
				{playing ? 'Pause' : 'Play'} <span className="pp-nums">1:12</span>
			</button>
		</div>
	);
};

mountDemo(ConsentBanner, {
	page: {
		aside: (
			<figure className="pp-video-figure">
				<ConsentGate
					category="marketing"
					className="pp-video-gate"
				>
					<DeliveryVideo />
				</ConsentGate>
				<figcaption className="pp-muted">
					Stand-in for a YouTube embed, gated on Marketing.
				</figcaption>
			</figure>
		),
	},
});
