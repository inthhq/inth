import { useHeadlessConsentUI } from '@inth/react/headless';
import type { ReactNode } from 'react';

import './backdrop.css';

/** The header link a site keeps to reopen the consent settings. */
export const SettingsLink = () => {
	const { openDialog } = useHeadlessConsentUI();
	return (
		<button
			type="button"
			className="pp-link"
			onClick={openDialog}
		>
			Privacy settings
		</button>
	);
};

/** Wren's delivery, the page's default side panel. */
export const TrackingCard = () => (
	<section
		className="pp-card pp-track"
		aria-label="Delivery PP-21847"
	>
		<p className="pp-track-ref">PP-21847</p>
		<p className="pp-track-status">Wren is in the air</p>
		<p className="pp-muted">Shoreditch loft → Battersea loft</p>
		<progress
			className="pp-track-bar"
			aria-label="Flight progress"
			value={62}
			max={100}
		/>
		<p className="pp-muted pp-nums">4.0 of 6.4&nbsp;km · lands about 11:42</p>
	</section>
);

const settingsLink = <SettingsLink />;
const trackingCard = <TrackingCard />;

/**
 * The page behind every demo: Pigeonpost, a made-up pigeon courier in
 * London. Its content stays in the top half, clear of the banner. The page
 * copy is always British English; the demo itself (`children`) inherits the
 * document language, so a translated banner is announced in its own language.
 */
const homeIntro = (
	<>
		<h1>Letters across London by pigeon, delivered the same morning.</h1>
		<p>
			Hand a sealed note to any of our 14 lofts before 10:00. A bird flies it to
			the loft nearest your recipient, and a courier walks it to the door.
		</p>
		<p className="pp-rates">
			Zones 1–2 £6 · Zones 3–4 £9 · Notes up to 25&nbsp;g
		</p>
	</>
);

export const Backdrop = ({
	children,
	headerEnd = settingsLink,
	intro = homeIntro,
	aside = trackingCard,
}: {
	children?: ReactNode;
	headerEnd?: ReactNode;
	/** The page's main content; the home page by default */
	intro?: ReactNode;
	/** The side panel; `null` gives `intro` the full width */
	aside?: ReactNode;
}) => (
	<div className="pp">
		<div
			className="pp-page"
			lang="en-GB"
			dir="ltr"
		>
			<header className="pp-header">
				<span className="pp-wordmark">Pigeonpost</span>
				<div className="pp-header-end">{headerEnd}</div>
			</header>
			<main
				className="pp-main"
				data-wide={aside === null ? '' : undefined}
			>
				<div className="pp-intro">{intro}</div>
				{aside}
			</main>
		</div>
		{children}
	</div>
);
