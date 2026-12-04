import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentDevTools } from '@inth/angular/devtools';
import {
	devToolsPresentation,
	devToolsScripts,
	devToolsSubjectId,
	getDevToolsCategories,
} from '@inth/conformance/fixtures/devtools';
import { devToolsFlow, devToolsReady } from '@inth/conformance/play/devtools';

import { consentApplication } from './storybook-consent-fixtures';

/** The DevTools panel on the policies session. */
const meta = {
	parameters: { layout: 'fullscreen' },
	render: () => ({
		applicationConfig: consentApplication({
			options: {
				consentCategories: [...getDevToolsCategories()],
				presentation: devToolsPresentation,
				reloadOnConsentRevoked: false,
				scripts: devToolsScripts,
			},
			sessionOptions: { place: 'DE', subjectId: devToolsSubjectId },
		}),
		moduleMetadata: { imports: [ConsentDevTools] },
		props: { getConsentCategories: getDevToolsCategories },
		template: `<inth-consent-dev-tools
			defaultOpen
			[getConsentCategories]="getConsentCategories"
		/>`,
	}),
	tags: ['devtools'],
	title: 'COMPONENTS - ANGULAR/Core/DevTools',
} satisfies Meta;
export default meta;
type Story = StoryObj;

export const Default: Story = { play: devToolsReady };
export const ConsentAndScriptsFlow: Story = { play: devToolsFlow };
