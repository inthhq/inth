'use client';

import { useHeadlessConsentUI } from '@inth/nextjs/headless';
import type { ReactNode } from 'react';

import styles from './site-chrome.module.css';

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
	<footer className={styles.footer}>
		<div className={styles.footerInner}>
			<p className={styles.footerNote}>
				Northwind Coffee Roasters, Portland, Oregon.
			</p>
			<ul className={styles.footerLinks}>
				<li>
					<a href="/">Shipping</a>
				</li>
				<li>
					<a href="/">Wholesale</a>
				</li>
				<li>
					<a href="/">Contact</a>
				</li>
				<li>
					<PrivacySettingsButton className={styles.privacy}>
						Privacy settings
					</PrivacySettingsButton>
				</li>
			</ul>
		</div>
	</footer>
);
