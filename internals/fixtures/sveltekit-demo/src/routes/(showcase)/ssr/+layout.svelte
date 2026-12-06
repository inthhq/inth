<script lang="ts">
	import { baseTranslations } from '@inth/sdk/translations/all';
	import {
		ConsentBanner,
		ConsentBannerTrigger,
		InthProvider,
		IABConsentBanner,
	} from '@inth/svelte';
	import { testing } from '@inth/svelte/testing';

	let { children } = $props();
</script>

<InthProvider
	options={{
		mode: testing({
			purposes: ['necessary', 'marketing', 'analytics'],
			territory: 'GB',
		}),
		consentCategories: ['necessary', 'marketing', 'analytics'],
		iab: {
			enabled: false,
			cmpId: 2,
			customVendors: [
				{
					id: 'internal-analytics',
					name: 'Example Analytics',
					privacyPolicyUrl: 'https://www.google.com',
					purposes: [1, 8],
					dataCategories: [1, 2, 6, 8],
					usesCookies: true,
					cookieMaxAgeSeconds: 31536000,
					usesNonCookieAccess: true,
					specialFeatures: [1, 2],
				},
			],
		},
		overrides: { country: 'GB', region: 'CA' },
		scripts: [
			{
				id: 'example-analytics-iab',
				src: 'https://www.example.com/analytics.js',
				category: 'analytics',
				vendorId: 1,
			},
			{
				id: 'example-analytics-custom',
				src: 'https://www.example.com/custom-analytics.js',
				category: 'analytics',
				vendorId: 'internal-analytics',
			},
		],
		storageConfig: {
			crossSubdomain: true,
		},
		legalLinks: {
			privacyPolicy: {
				href: '/legal/privacy-policy',
			},
			termsOfService: {
				href: '/legal/terms-of-service',
			},
		},
		user: {
			id: '123',
			identityProvider: 'custom',
		},
		i18n: {
			messages: {
				zh: { ...baseTranslations.zh },
				en: { ...baseTranslations.en },
				fr: { ...baseTranslations.fr },
				de: { ...baseTranslations.de },
			},
		},
	}}
>
	<ConsentBanner />
	<IABConsentBanner />
	<ConsentBannerTrigger />
	{@render children()}
</InthProvider>
