import type { Meta, StoryObj } from '@storybook/vue3-vite';

import ConsentGate from '../../../packages/sdk/vue/src/runtime/components/consent-gate.vue';
import { useStorybookConsent as setupStorybookConsent } from './storybook-consent-fixtures';

const meta = {
	component: ConsentGate,
	parameters: {
		layout: 'centered',
	},
	title: 'COMPONENTS - VUE/Core/Consent Gate',
} satisfies Meta<typeof ConsentGate>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderConsentGate = (granted: boolean) => ({
	components: { ConsentGate },
	setup() {
		setupStorybookConsent(null, undefined, {
			consents: { marketing: granted },
			place: 'DE',
		});
	},
	template: `
		<div style="width: 32rem;">
			<div>
				<ConsentGate category="marketing">
					<template #placeholder>
						<div data-testid="consent-gate-placeholder">Marketing content requires consent.</div>
					</template>
					<div data-testid="parity-consent-gate-content" style="border-radius: 1rem; padding: 1.25rem; background: var(--inth-surface); border: 1px solid var(--inth-border);">
						Embedded marketing content is now visible.
					</div>
				</ConsentGate>
			</div>
		</div>
	`,
});

export const Placeholder: Story = {
	render: () => renderConsentGate(false),
};

export const GrantedContent: Story = {
	render: () => renderConsentGate(true),
};
