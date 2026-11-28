/**
 * Shared setup for the Vue banner and dialog stories on the policies session.
 */
import type { V2Presentation } from '@inth/conformance/fixtures/v2-envelopes';
import { defineComponent, h } from 'vue';

import type {
	ConsentContainer,
	ConsentEdgeStyle,
} from '../../../packages/sdk/core/src/libs/consent-layout.model';
import PrivacyChoicesLink from '../../../packages/sdk/vue/src/runtime/components/privacy-choices-link.vue';
import { useConsentActiveUI } from '../../../packages/sdk/vue/src/runtime/composables/use-consent-active-ui';
import type { ConsentConfig } from '../../../packages/sdk/vue/src/runtime/config';
import { storybookPlaceForRegion } from '../../storybook-session-policy';
import type { StorybookSessionOptions } from '../../storybook-session-policy';

export type Region = 'eu' | 'us-opt-in' | 'us-notice' | 'us-opt-out';

/** Build policies-session options for a region + container placement. */
export const regionSessionOptions = function regionSessionOptions(
	region: Region,
	container?: ConsentContainer,
	options: {
		blockUntilChoice?: boolean;
		edgeStyle?: ConsentEdgeStyle;
		gpc?: boolean;
	} = {}
): StorybookSessionOptions {
	const presentation: V2Presentation | undefined = container
		? {
				block: options.blockUntilChoice ?? false,
				close: false,
				container,
				edgeStyle: options.edgeStyle ?? 'inset',
			}
		: undefined;
	return {
		gpc: options.gpc,
		place: storybookPlaceForRegion(region),
		presentation,
	};
};

/** The provider config for a container story. */
export const containerConfig = function containerConfig(
	options: { blockUntilChoice?: boolean } = {}
): Partial<ConsentConfig> {
	const config: Record<string, unknown> = {
		legalLinks: {
			cookiePolicy: { href: '#cookies' },
			privacyPolicy: { href: '#privacy' },
		},
	};
	if (options.blockUntilChoice) {
		config.presentation = { prompt: { blockUntilChoice: true } };
	}
	return config as Partial<ConsentConfig>;
};

const pageStyle = {
	fontFamily: 'system-ui, sans-serif',
	lineHeight: 1.6,
	margin: '0 auto',
	maxWidth: '720px',
	minHeight: '160vh',
	padding: '48px 24px',
};

const intro = () => [
	h('h1', 'Acme Outdoor'),
	h(
		'p',
		'Tents, packs and stoves for every season. Browse the catalogue, read the field guides, or find a store near you.'
	),
];

/** The site's own link to the dialog, where the stock link does not render. */
const SettingsLink = defineComponent({
	name: 'StorySettingsLink',
	props: { label: { required: true, type: String } },
	setup(props) {
		const activeUI = useConsentActiveUI();
		return () =>
			h(
				'button',
				{
					'data-testid': 'consent-dialog-trigger',
					onClick: () => {
						activeUI.value = 'dialog';
					},
					style: {
						background: 'none',
						border: 0,
						color: 'inherit',
						cursor: 'pointer',
						font: 'inherit',
						padding: 0,
						textDecoration: 'underline',
					},
					type: 'button',
				},
				props.label
			);
	},
});

/**
 * A plain page under the banner, with the stock "Your Privacy Choices" link.
 */
export const BannerDemoPage = defineComponent({
	name: 'BannerDemoPage',
	setup() {
		return () =>
			h('main', { style: pageStyle }, [
				...intro(),
				h('p', [
					h('a', { href: '#catalogue' }, 'Catalogue'),
					' · ',
					h('a', { href: '#guides' }, 'Field guides'),
				]),
				h('footer', { style: { marginTop: '48px' } }, [h(PrivacyChoicesLink)]),
			]);
	},
});

/** A plain page under the dialog, with the persistent page links. */
export const DialogDemoPage = defineComponent({
	name: 'DialogDemoPage',
	props: { region: { required: true, type: String } },
	setup(props) {
		return () =>
			h('main', { style: pageStyle }, [
				...intro(),
				h(
					'footer',
					{ style: { display: 'flex', gap: '24px', marginTop: '48px' } },
					[
						props.region === 'eu'
							? h(SettingsLink, { label: 'Privacy settings' })
							: null,
						props.region === 'us-opt-in'
							? h(SettingsLink, { label: 'Your Privacy Choices' })
							: null,
						props.region === 'eu' || props.region === 'us-opt-in'
							? null
							: h(PrivacyChoicesLink),
					]
				),
			]);
	},
});
