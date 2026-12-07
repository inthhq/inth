'use client';

import { useHeadlessConsentUI } from '@inth/nextjs/headless';
import type { ReactNode } from 'react';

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

export const SiteFooter = () => (
	<footer className="site-footer">
		<div className="site-footer-inner">
			<p>Northwind Coffee. Roasting in Portland, Oregon, since 2014.</p>
			<ul className="footer-links">
				<li>
					<a href="/shipping">Shipping</a>
				</li>
				<li>
					<a href="/wholesale">Wholesale</a>
				</li>
				<li>
					<PrivacySettingsButton className="footer-button">
						Privacy settings
					</PrivacySettingsButton>
				</li>
			</ul>
		</div>
	</footer>
);
