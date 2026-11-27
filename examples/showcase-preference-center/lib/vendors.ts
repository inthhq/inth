import { metaPixel } from '@inth/integrations/meta-pixel';
import { posthog } from '@inth/integrations/posthog';
import type { InthProviderOptions, Script } from '@inth/nextjs';

// Replace the placeholder IDs with your own. Each helper waits for its
// category: PostHog for measurement, Meta Pixel for marketing.
export const scripts: Script[] = [
	posthog({
		id: 'phc_your_project_key',
		initOptions: { cookieless_mode: 'never' },
		loadMode: 'after-consent',
	}),
	metaPixel({ pixelId: 'YOUR_PIXEL_ID' }),
];

// Category names and descriptions in Northwind's words. The banner, the
// dialog and the privacy page all read them from the same translations.
export const i18n = {
	messages: {
		en: {
			consentTypes: {
				marketing: {
					description:
						'Measures our ads on Instagram and Facebook and shows you Northwind ads there. Turning it off means fewer tailored ads, not fewer ads.',
					title: 'Marketing',
				},
				measurement: {
					description:
						'Shows us which pages and coffees people look at, so we can fix what is slow and roast more of what sells.',
					title: 'Analytics',
				},
				necessary: {
					description:
						'Keeps your basket, sign-in and checkout working. The shop cannot run without these, so they are always on.',
					title: 'Strictly necessary',
				},
			},
		},
	},
} satisfies InthProviderOptions['i18n'];
