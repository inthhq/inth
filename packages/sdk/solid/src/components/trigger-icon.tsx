import type { KernelBranding } from '@inth/sdk/engine';
import type { ConsentBannerTriggerIcon } from '@inth/sdk/schema/config';
import { Match, Switch } from 'solid-js';
import type { Component } from 'solid-js';

import { ConsentBrandingIcon } from './branding-icon';
import { ConsentPrivacyChoicesIcon } from './privacy-choices-icon';

/** Props for {@link ConsentTriggerIcon}. */
export interface ConsentTriggerIconProps {
	/**
	 * `branding`, `fingerprint`, `settings`, or the choicemark
	 * (`privacy-choices`) by default.
	 */
	icon?: ConsentBannerTriggerIcon;
	/** The branding the backend sent; picks the brand mark. */
	branding?: KernelBranding;
}

/**
 * The consent trigger's icon, shared by the single button and the
 * toolbar's preferences item. It is decorative; the control carries the
 * accessible name.
 */
export const ConsentTriggerIcon: Component<ConsentTriggerIconProps> = (
	props
) => (
	<Switch fallback={<ConsentPrivacyChoicesIcon />}>
		<Match when={props.icon === 'branding'}>
			<ConsentBrandingIcon branding={props.branding} />
		</Match>
		<Match when={props.icon === 'fingerprint'}>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
				<path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
				<path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
				<path d="M2 12a10 10 0 0 1 18-6" />
				<path d="M2 16h.01" />
				<path d="M21.8 16c.2-2 .131-5.354 0-6" />
				<path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
				<path d="M8.65 22c.21-.66.45-1.32.57-2" />
				<path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
			</svg>
		</Match>
		<Match when={props.icon === 'settings'}>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
			>
				<circle
					cx="12"
					cy="12"
					r="3"
				/>
				<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
			</svg>
		</Match>
	</Switch>
);
