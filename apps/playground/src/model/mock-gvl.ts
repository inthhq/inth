import type { GlobalVendorList } from '@inth/sdk/engine';

/**
 * Self-contained IAB TCF 2.4 Global Vendor List for the SDK playground so
 * IAB mode works offline and in isolated Matrix/Gallery cells with zero
 * external network calls.
 */
export const SANDBOX_GVL: GlobalVendorList = {
	features: {
		1: {
			description:
				'Information about your activity on this service may be matched and combined with other information relating to you from various sources.',
			id: 1,
			illustrations: [
				'A retailer combines the data it collected with data from a partner to reach you with an offer.',
			],
			name: 'Match and combine data from other data sources',
		},
		2: {
			description:
				'In support of the purposes explained in this notice, your device might be considered as likely linked to other devices that belong to you or your household.',
			id: 2,
			illustrations: [],
			name: 'Link different devices',
		},
		3: {
			description:
				'Your device might be distinguished from other devices based on information it automatically sends when accessing the Internet.',
			id: 3,
			illustrations: [],
			name: 'Identify devices based on information transmitted automatically',
		},
	},
	gvlSpecificationVersion: 3,
	lastUpdated: '2026-01-15T16:00:23Z',
	purposes: {
		1: {
			description:
				'Cookies, device or similar online identifiers together with other information can be stored or read on your device to recognise it each time it connects to an app or to a website.',
			id: 1,
			illustrations: [
				'Most purposes explained in this notice rely on the storage or accessing of information from your device.',
			],
			name: 'Store and/or access information on a device',
		},
		10: {
			description:
				'Information about your activity on this service can be used to improve existing systems and software and to develop new products.',
			id: 10,
			illustrations: [],
			name: 'Develop and improve services',
		},
		11: {
			description:
				'Content presented to you on this service can be based on limited data, such as the website or app you are using or your non-precise location.',
			id: 11,
			illustrations: [],
			name: 'Use limited data to select content',
		},
		2: {
			description:
				'Advertising presented to you on this service can be based on limited data, such as the website or app you are using or your non-precise location.',
			id: 2,
			illustrations: [],
			name: 'Use limited data to select advertising',
		},
		3: {
			description:
				'Information about your activity on this service can be stored and combined with other information about you to build a profile for personalised advertising.',
			id: 3,
			illustrations: [],
			name: 'Create profiles for personalised advertising',
		},
		4: {
			description:
				'Advertising presented to you on this service can be based on your advertising profiles.',
			id: 4,
			illustrations: [],
			name: 'Use profiles to select personalised advertising',
		},
		5: {
			description:
				'Information about your activity on this service can be stored and combined to build a profile for personalised content.',
			id: 5,
			illustrations: [],
			name: 'Create profiles to personalise content',
		},
		6: {
			description:
				'Content presented to you on this service can be based on your content personalisation profiles.',
			id: 6,
			illustrations: [],
			name: 'Use profiles to select personalised content',
		},
		7: {
			description:
				'Information regarding which advertising is presented to you and how you interact with it can be used to determine how well an advert has worked.',
			id: 7,
			illustrations: [],
			name: 'Measure advertising performance',
		},
		8: {
			description:
				'Information regarding which content is presented to you and how you interact with it can be used to determine whether the content reached its intended audience.',
			id: 8,
			illustrations: [],
			name: 'Measure content performance',
		},
		9: {
			description:
				'Reports can be generated based on the combination of data sets regarding your interactions and those of other users with advertising or content.',
			id: 9,
			illustrations: [],
			name: 'Understand audiences through statistics or combinations of data',
		},
	},
	specialFeatures: {
		1: {
			description:
				'With your acceptance, your precise location (within a radius of less than 500 metres) may be used in support of the purposes explained in this notice.',
			id: 1,
			illustrations: [],
			name: 'Use precise geolocation data',
		},
		2: {
			description:
				'With your acceptance, certain characteristics specific to your device might be requested and used to distinguish it from other devices.',
			id: 2,
			illustrations: [],
			name: 'Identify devices based on information actively requested',
		},
	},
	specialPurposes: {
		1: {
			description:
				'Your data can be used to monitor for and prevent unusual and possibly fraudulent activity and ensure systems and processes work properly and securely.',
			id: 1,
			illustrations: [],
			name: 'Ensure security, prevent and detect fraud, and fix errors',
		},
		2: {
			description:
				'Certain information is used to ensure technical compatibility of the content or advertising and to facilitate transmission to your device.',
			id: 2,
			illustrations: [],
			name: 'Deliver and present advertising and content',
		},
	},
	stacks: {
		1: {
			description: 'Advertising can be presented based on limited data.',
			id: 1,
			name: 'Advertising based on limited data and advertising measurement',
			purposes: [2, 7],
			specialFeatures: [],
		},
		2: {
			description:
				'Advertising can be personalised based on a profile and measured across audiences.',
			id: 2,
			name: 'Personalised advertising profile and target audience measurement',
			purposes: [3, 4, 9],
			specialFeatures: [],
		},
		3: {
			description: 'Content can be personalised based on a profile.',
			id: 3,
			name: 'Content personalisation',
			purposes: [5, 6, 11],
			specialFeatures: [],
		},
		4: {
			description: 'Content performance can be measured and products improved.',
			id: 4,
			name: 'Content measurement and product development',
			purposes: [8, 10],
			specialFeatures: [],
		},
	},
	standardTexts: {
		features:
			'These means of processing can be used solely in pursuit of one or several purposes for which you are given a choice in this notice.',
	},
	tcfPolicyVersion: 5,
	vendorListVersion: 142,
	vendors: {
		1: {
			cookieMaxAgeSeconds: 7776000,
			cookieRefresh: true,
			features: [1, 2, 3],
			flexiblePurposes: [],
			id: 1,
			legIntPurposes: [],
			name: 'Exponential Interactive, Inc d/b/a VDX.tv',
			purposes: [1, 2, 3, 4, 7, 9, 10],
			specialFeatures: [1],
			specialPurposes: [1, 2],
			urls: [{ langId: 'en', privacy: 'https://vdx.tv/privacy/' }],
			usesCookies: true,
			usesNonCookieAccess: false,
		},
		10: {
			cookieMaxAgeSeconds: 31536000,
			cookieRefresh: true,
			features: [2, 3],
			flexiblePurposes: [],
			id: 10,
			legIntPurposes: [2, 7, 9, 10],
			name: 'Index Exchange, Inc.',
			purposes: [1],
			specialFeatures: [],
			specialPurposes: [1, 2],
			urls: [
				{ langId: 'en', privacy: 'https://www.indexexchange.com/privacy/' },
			],
			usesCookies: true,
			usesNonCookieAccess: false,
		},
		2: {
			cookieMaxAgeSeconds: 31536000,
			cookieRefresh: true,
			features: [1, 2, 3],
			flexiblePurposes: [2, 7, 8, 9],
			id: 2,
			legIntPurposes: [],
			name: 'Captify Technologies Limited',
			purposes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
			specialFeatures: [],
			specialPurposes: [1, 2],
			urls: [
				{
					langId: 'en',
					privacy: 'https://www.captifytechnologies.com/privacy-notice/',
				},
			],
			usesCookies: true,
			usesNonCookieAccess: true,
		},
		755: {
			cookieMaxAgeSeconds: 63072000,
			cookieRefresh: true,
			features: [1, 2, 3],
			flexiblePurposes: [2, 7, 9, 10, 11],
			id: 755,
			legIntPurposes: [],
			name: 'Google Advertising Products',
			purposes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
			specialFeatures: [1, 2],
			specialPurposes: [1, 2],
			urls: [{ langId: 'en', privacy: 'https://policies.google.com/privacy' }],
			usesCookies: true,
			usesNonCookieAccess: true,
		},
	},
};
