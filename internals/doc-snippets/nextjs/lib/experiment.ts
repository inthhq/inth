import type { InthProviderCallbacks } from '@inth/nextjs';
import { defineExperiment } from '@inth/nextjs/engine';

/** `control` uses your base theme; `bold` tests higher-contrast primary buttons and tighter corners. */
export const bannerExperiment = defineExperiment({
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

export const experimentCallbacks = {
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
