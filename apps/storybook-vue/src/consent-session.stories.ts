import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type { V2Place } from '@inth/conformance/fixtures/v2-envelopes';
import { createConsentSession } from '@inth/sdk-core/session';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { defineComponent, onMounted, shallowRef } from 'vue';

import ConsentManager from '../../../packages/sdk/vue/src/runtime/components/manager.vue';
import ConsentDialogTrigger from '../../../packages/sdk/vue/src/runtime/components/panel-trigger.vue';
import ConsentBanner from '../../../packages/sdk/vue/src/runtime/components/prompt.vue';
import { provideConsentSession } from '../../../packages/sdk/vue/src/runtime/composables/session';
import type { VueConsentSession } from '../../../packages/sdk/vue/src/runtime/session-surface';
import { useStorybookConsent as setupStorybookConsent } from './storybook-consent-fixtures';

/** Provides the session to the stock components below it. */
const SessionScope = defineComponent({
	components: { ConsentBanner, ConsentDialogTrigger, ConsentManager },
	props: {
		session: { required: true, type: Object as () => VueConsentSession },
	},
	setup(props) {
		provideConsentSession(() => props.session);
	},
	template: '<ConsentBanner /><ConsentManager /><ConsentDialogTrigger />',
});

/** The stock components from a contract-2 envelope, on mocked v2 routes. */
const SessionStory = defineComponent({
	components: { SessionScope },
	props: {
		gpc: { default: false, type: Boolean },
		place: { required: true, type: String as () => V2Place },
	},
	setup(props) {
		// React's trigger defaults; Vue's are set, as the trigger stories do.
		setupStorybookConsent(null, {
			triggerIcon: 'branding',
			triggerShowWhen: 'always',
		});
		const session = shallowRef<VueConsentSession | null>(null);
		onMounted(async () => {
			const created = createConsentSession({
				age: props.place === 'joint' ? { atLeast: 13, below: 16 } : undefined,
				contract: 2,
				cookie: null,
				indexedDB: null,
				locks: null,
				readGpc: () => props.gpc,
				setTimer: null,
				storage: null,
				transport: createMockV2Transport(props.place),
			});
			await created.start();
			session.value = created as unknown as VueConsentSession;
		});
		return { session };
	},
	template: '<SessionScope v-if="session" :session="session" />',
});

const meta = {
	component: SessionStory,
	parameters: { layout: 'fullscreen' },
	title: 'COMPONENTS - VUE/Core/Consent Session (contract 2)',
} satisfies Meta<typeof SessionStory>;

export default meta;

type Story = StoryObj<typeof meta>;

/** DE: a choice with reject on the first layer and per-vendor rows in settings. */
export const GermanyChoice: Story = { args: { place: 'DE' } };

/** US-CA: a notice with the right link, its status and the GPC status line. */
export const CaliforniaNotice: Story = { args: { gpc: true, place: 'US-CA' } };

/** GB: a choice for marketing; measurement objectable from the persistent settings link. */
export const UnitedKingdom: Story = { args: { place: 'GB' } };

/** A 13–15 year old: the guardian step needs a parent or guardian. */
export const JointConsent: Story = { args: { place: 'joint' } };
