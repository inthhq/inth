// #region docs:experiment-consent title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/react';
import type { InthProviderCallbacks } from '@inth/react';
import { defineExperiment } from '@inth/react/engine';
import type { ReactNode } from 'react';

import { scripts } from './scripts';

const projectUrl = 'https://your-project.inth.app';

// `control` uses your base theme. `bold` tests higher-contrast primary buttons
// and tighter corners.
const bannerExperiment = defineExperiment({
	arms: {
		bold: {
			theme: {
				colors: { primary: '#0a0a0a', primaryHover: '#262626' },
				radius: { lg: '4px' },
			},
		},
	},
	id: 'banner-theme',
});

const pushToDataLayer = (event: Record<string, unknown>) => {
	const page = window as Window & { dataLayer?: unknown[] };
	page.dataLayer ??= [];
	page.dataLayer.push(event);
};

// Forward each impression and choice made under an arm to your analytics.
const callbacks = {
	onChoiceRecorded: ({ consentAction, experiment }) => {
		if (experiment) {
			pushToDataLayer({
				arm: experiment.arm,
				consent_action: consentAction,
				event: 'inth_choice_recorded',
				experiment_id: experiment.id,
			});
		}
	},
	onSurfaceShown: ({ experiment, surface }) => {
		if (experiment) {
			pushToDataLayer({
				arm: experiment.arm,
				event: 'inth_surface_shown',
				experiment_id: experiment.id,
				surface,
			});
		}
	},
} satisfies InthProviderCallbacks;

export const Consent = ({
	arm,
	children,
}: {
	/**
	 * The arm your flag provider resolved. Omit it to let Inth pick, or pass
	 * `off` to leave this visitor out of the experiment.
	 */
	arm?: 'control' | 'bold' | 'off';
	children: ReactNode;
}) => (
	<InthProvider
		options={{
			callbacks,
			experiment: arm === 'off' ? undefined : { ...bannerExperiment, arm },
			projectUrl,
			scripts,
		}}
	>
		{children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:experiment-consent
