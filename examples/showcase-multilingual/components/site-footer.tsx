'use client';

import { useHeadlessConsentUI } from '@inth/nextjs/headless';
import type { ReactNode } from 'react';

import type { Dictionary } from '@/lib/dictionaries';

/** Opens the visitor's privacy choices, under the site's own label. */
const PrivacySettingsButton = ({
	className,
	children,
}: {
	className?: string;
	children: ReactNode;
}) => {
	const { openDialog } = useHeadlessConsentUI();
	return (
		<button
			type="button"
			className={className}
			onClick={openDialog}
		>
			{children}
		</button>
	);
};

export const SiteFooter = ({ copy }: { copy: Dictionary['footer'] }) => (
	<footer className="site-footer">
		<div className="site-footer-inner">
			<p>{copy.note}</p>
			<ul className="footer-links">
				<li>
					<a href="/">{copy.shipping}</a>
				</li>
				<li>
					<a href="/">{copy.wholesale}</a>
				</li>
				<li>
					<a href="/">{copy.contact}</a>
				</li>
				<li>
					<PrivacySettingsButton className="footer-button">
						{copy.privacySettings}
					</PrivacySettingsButton>
				</li>
			</ul>
		</div>
	</footer>
);
