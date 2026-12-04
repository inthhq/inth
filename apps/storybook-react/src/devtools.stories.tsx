import {
	devToolsPresentation,
	devToolsScripts,
	devToolsSubjectId,
	getDevToolsCategories,
} from '@inth/conformance/fixtures/devtools';
import { devToolsFlow, devToolsReady } from '@inth/conformance/play/devtools';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { DevTools } from '../../../packages/sdk/react/src/devtools';
import { StorybookConsentProvider } from './storybook-consent-fixtures';

const devToolsOptions = {
	consentCategories: [...getDevToolsCategories()],
	persistence: false,
	presentation: devToolsPresentation,
	reloadOnConsentRevoked: false,
	scripts: devToolsScripts,
};

const meta = {
	component: DevTools,
	parameters: { layout: 'fullscreen' },
	tags: ['devtools'],
	title: 'COMPONENTS - REACT/Core/DevTools',
} satisfies Meta<typeof DevTools>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: devToolsReady,
	render: () => (
		<StorybookConsentProvider
			options={devToolsOptions}
			sessionOptions={{ place: 'DE', subjectId: devToolsSubjectId }}
		>
			<DevTools
				defaultOpen
				getConsentCategories={getDevToolsCategories}
			/>
		</StorybookConsentProvider>
	),
};

export const ConsentAndScriptsFlow: Story = { ...Default, play: devToolsFlow };
