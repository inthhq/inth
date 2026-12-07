import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2Place,
	V2Presentation,
} from '@inth/conformance/fixtures/v2-envelopes';
import { sessionCustomizeOpen } from '@inth/conformance/play/consent-session';
import { createConsentSession } from '@inth/sdk-core/session';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { defineComponent, onMounted, shallowRef, toRaw } from 'vue';

import ConsentBannerTrigger from '../../../packages/sdk/vue/src/runtime/components/panel-trigger.vue';
import ConsentBanner from '../../../packages/sdk/vue/src/runtime/components/prompt/prompt.vue';
import { provideConsentSession } from '../../../packages/sdk/vue/src/runtime/composables/provide-consent-session';
import type { VueConsentSession } from '../../../packages/sdk/vue/src/runtime/session-surface';
import { useStorybookConsent as setupStorybookConsent } from './storybook-consent-fixtures';

/** Provides the session to the stock components below it. */
const SessionScope = defineComponent({
	components: { ConsentBanner, ConsentBannerTrigger },
	props: {
		session: { required: true, type: Object as () => VueConsentSession },
	},
	setup(props) {
		provideConsentSession(() => props.session);
	},
	template: '<ConsentBanner /><ConsentBannerTrigger />',
});

/**
 * The stock components from a contract-2 envelope, on mocked v2 routes.
 * The project config's presentation lays the banner out (each place has
 * its own; `presentation` replaces it), and every word is the pack's.
 */
const SessionStory = defineComponent({
	components: { SessionScope },
	props: {
		gpc: { default: false, type: Boolean },
		place: { required: true, type: String as () => V2Place },
		presentation: {
			default: undefined,
			type: Object as () => V2Presentation | undefined,
		},
	},
	setup(props) {
		// React's trigger defaults; Vue's are set, as the trigger stories do.
		// The kernel shows the banner, as React's derives it with no choice
		// stored, so Customize can expand it in place.
		setupStorybookConsent('banner', {
			// The host's URLs; the pack labels them (`link.*`).
			legalLinks: {
				cookiePolicy: { href: '#cookies' },
				privacyPolicy: { href: '#privacy' },
			},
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
				// Storybook's args are reactive; the mock clones what it serves.
				transport: createMockV2Transport(props.place, Date.now, {
					presentation: toRaw(props.presentation),
				}),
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

/** DE: a choice with reject on the first layer and per-vendor rows in settings. Card, start. */
export const GermanyChoice: Story = { args: { place: 'DE' } };

/** US-CA: a notice with the right link, its status and the GPC status line. Banner, bottom, flush. */
export const CaliforniaNotice: Story = { args: { gpc: true, place: 'US-CA' } };

/** GB: a choice for marketing; measurement objectable from the persistent settings link. Drawer, end. */
export const UnitedKingdom: Story = { args: { place: 'GB' } };

/**
 * GB with only an objectable use: no first layer, so no banner; the
 * persistent settings link opens settings. The project config's Card at
 * the end would lay a banner out.
 */
export const UnitedKingdomObjection: Story = {
	args: { place: 'GB-objection' },
};

/** GB with the objection on the first layer, as a switch on the banner. Banner, top. */
export const UnitedKingdomFirstLayer: Story = {
	args: { place: 'GB-first-layer' },
};

/** A 13–15 year old: the guardian step needs a parent or guardian. Drawer, bottom, flush. */
export const JointConsent: Story = { args: { place: 'joint' } };

/** DE with a project config that centres a Card, which always blocks the page. Card, centre. */
export const CentredCard: Story = {
	args: {
		place: 'DE',
		presentation: {
			container: { position: 'center', type: 'card' },
			edgeStyle: 'inset',
		},
	},
};

/** DE with Customize pressed: the settings rows and footer open in place. Card, start. */
export const CustomizeOpen: Story = {
	args: { place: 'DE' },
	play: sessionCustomizeOpen,
};

/** Reject, then the trigger reopens the banner with its settings. */
const sessionSettingsOpen: Story['play'] = async () => {
	const body = within(document.body);
	const reject = await body.findByTestId('consent-banner-reject-button');
	await waitFor(() => expect(reject).toBeVisible());
	await userEvent.click(reject);
	await waitFor(() =>
		expect(body.queryByTestId('consent-banner-root')).not.toBeInTheDocument()
	);
	const trigger = await body.findByTestId('consent-dialog-trigger');
	await userEvent.click(
		trigger.tagName === 'BUTTON'
			? trigger
			: (trigger.querySelector<HTMLElement>('button') ?? trigger)
	);
	const root = await body.findByTestId('consent-banner-root');
	await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
};

export const PrivacyChoicesSettingsOpen: Story = {
	args: { place: 'DE' },
	play: sessionSettingsOpen,
};
