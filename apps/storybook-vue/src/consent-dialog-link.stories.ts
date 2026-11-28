import { linkOpensDialog } from '@inth/conformance/play/consent-dialog-link';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import type { Meta, StoryObj } from '@storybook/vue3-vite';

import ConsentDialogLink from '../../../packages/sdk/vue/src/runtime/components/consent-dialog-link.vue';
import ConsentDialog from '../../../packages/sdk/vue/src/runtime/components/dialog/manager.vue';
import { useStorybookConsent as setupStorybookConsent } from './storybook-consent-fixtures';

const meta = {
	component: ConsentDialogLink,
	parameters: {
		layout: 'centered',
	},
	title: 'COMPONENTS - VUE/Core/Consent Dialog Link',
} satisfies Meta<typeof ConsentDialogLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: linkOpensDialog,
	render: () => ({
		components: { ConsentDialog, ConsentDialogLink },
		setup() {
			setupStorybookConsent(null, undefined, {
				consents: {
					experience: false,
					functionality: false,
					marketing: false,
					measurement: false,
				},
				place: 'DE',
			});
			return { buttonClass: buttonStyles.button };
		},
		template: `
			<div style="padding: 2rem;">
				<ConsentDialogLink :class="buttonClass" data-mode="stroke" data-size="small" data-variant="neutral" />
				<ConsentDialog />
			</div>
		`,
	}),
};
