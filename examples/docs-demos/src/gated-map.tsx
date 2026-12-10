import { ConsentBanner, ConsentGate } from '@inth/react';

import { mountDemo } from './demo';

import './gated-video.css';
import './gated-map.css';

/**
 * A stand-in for a Google Maps iframe: the demos have no network, so the
 * map of Pigeonpost's lofts is drawn here. Inth treats it like the real
 * iframe.
 */
const LoftMap = () => (
	<div className="pp-map">
		<svg
			viewBox="0 0 320 180"
			aria-hidden="true"
		>
			<path
				className="pp-map-river"
				d="M0 120 C60 100 90 140 150 118 S250 80 320 104"
			/>
			<path
				className="pp-map-road"
				d="M30 0 L90 180 M200 0 L170 180 M0 50 L320 64 M0 160 L320 150"
			/>
			<circle
				cx="96"
				cy="64"
				r="6"
			/>
			<circle
				cx="188"
				cy="58"
				r="6"
			/>
			<circle
				cx="236"
				cy="150"
				r="6"
			/>
		</svg>
		<p className="pp-video-title">3 lofts near you</p>
	</div>
);

mountDemo(ConsentBanner, {
	page: {
		aside: (
			<figure className="pp-video-figure">
				<ConsentGate
					category="functionality"
					className="pp-video-gate"
				>
					<LoftMap />
				</ConsentGate>
				<figcaption className="pp-muted">
					Stand-in for a Google Maps embed, gated on Functionality.
				</figcaption>
			</figure>
		),
	},
});
