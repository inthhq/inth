import {
	devToolsPresentation,
	devToolsScripts,
	devToolsSubjectId,
	getDevToolsCategories,
} from '@inth/conformance/fixtures/devtools';
import { devToolsFlow, devToolsReady } from '@inth/conformance/play/devtools';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { onUnmounted } from 'vue';

import { DevTools } from '../../../packages/sdk/vue/src/devtools';
import type { ConsentConfig } from '../../../packages/sdk/vue/src/runtime/config';
import { createVueConsentKernelContext } from '../../../packages/sdk/vue/src/runtime/create-vue-consent-kernel-context';
import {
	createStorybookSessionContract,
	provideStorybookConsentContext,
	storybookConsentConfig,
} from './storybook-consent-fixtures';

const meta = {
	component: DevTools,
	parameters: { layout: 'fullscreen' },
	tags: ['devtools'],
	title: 'COMPONENTS - VUE/Core/DevTools',
} satisfies Meta<typeof DevTools>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: devToolsReady,
	render: () => ({
		components: { DevTools },
		setup() {
			const config = {
				...storybookConsentConfig,
				consentCategories: [...getDevToolsCategories()],
				contract: createStorybookSessionContract({
					place: 'DE',
					subjectId: devToolsSubjectId,
				}),
				presentation: devToolsPresentation,
				reloadOnConsentRevoked: false,
				scripts: devToolsScripts,
			} as ConsentConfig;
			const context = createVueConsentKernelContext({ config });
			provideStorybookConsentContext(null, context, config);
			context.start();
			onUnmounted(() => {
				context.dispose();
			});
			return { getDevToolsCategories };
		},
		template:
			'<DevTools default-open :get-consent-categories="getDevToolsCategories" />',
	}),
};
export const ConsentAndScriptsFlow: Story = { ...Default, play: devToolsFlow };
