import type { LegacyMaterialCompatibility } from './legacy-material-policy.model';

/** Frozen preset receipt inputs. Do not update when current preset behavior changes. */
export const legacyPresetMaterial = {
	californiaOptIn: {
		input: {
			consent: {
				expiryDays: 365,
				gpc: true,
				scopeMode: 'permissive',
			},
			model: 'opt-in',
			proof: {
				storeIp: true,
				storeLanguage: true,
				storeUserAgent: true,
			},
			ui: {
				banner: {
					allowedActions: ['accept', 'reject', 'customize'],
					direction: 'row',
					layout: [['reject', 'accept'], ['customize']],
					primaryActions: ['customize'],
				},
				dialog: {
					allowedActions: ['accept', 'reject', 'customize'],
					direction: 'row',
					layout: [['reject', 'accept'], ['customize']],
					primaryActions: ['customize'],
				},
				mode: 'banner',
			},
		},
		policyFingerprint:
			'd53c71dde91e3b9600ef910f284726d8b9b5e5d97989b355e016d013b6a12b69',
	},
	californiaOptOut: {
		input: {
			consent: {
				expiryDays: 365,
				gpc: true,
				scopeMode: 'permissive',
			},
			model: 'opt-out',
			proof: {
				storeIp: true,
				storeLanguage: true,
				storeUserAgent: true,
			},
			ui: {
				mode: 'none',
			},
		},
		policyFingerprint:
			'2add89cb0c497ef5bccaef815bae6277006e37bdc10d4d0e6b1f494aa754c087',
	},
	europeIab: {
		input: {
			consent: {
				categories: ['*'],
				expiryDays: 365,
				scopeMode: 'permissive',
			},
			model: 'iab',
			proof: {
				storeIp: true,
				storeLanguage: true,
				storeUserAgent: true,
			},
		},
		policyFingerprint:
			'11327138c8fa6cd496a70a1ffd34c523951574c4ad27391c32841704918e6904',
	},
	europeOptIn: {
		input: {
			consent: {
				expiryDays: 365,
				scopeMode: 'permissive',
			},
			model: 'opt-in',
			proof: {
				storeIp: true,
				storeLanguage: true,
				storeUserAgent: true,
			},
			ui: {
				banner: {
					allowedActions: ['accept', 'reject', 'customize'],
					direction: 'row',
					layout: [['reject', 'accept'], ['customize']],
					primaryActions: ['customize'],
				},
				dialog: {
					allowedActions: ['accept', 'reject', 'customize'],
					direction: 'row',
					layout: [['reject', 'accept'], ['customize']],
					primaryActions: ['customize'],
				},
				mode: 'banner',
			},
		},
		policyFingerprint:
			'ff90ea3d646e3f7b15a8f006b93bab0f94cefde8f014495bb5fb33dc988749d7',
	},
	quebecOptIn: {
		input: {
			consent: {
				expiryDays: 365,
				scopeMode: 'permissive',
			},
			model: 'opt-in',
			proof: {
				storeIp: true,
				storeLanguage: true,
				storeUserAgent: true,
			},
			ui: {
				banner: {
					allowedActions: ['accept', 'reject', 'customize'],
					direction: 'row',
					layout: [['reject', 'accept'], ['customize']],
					primaryActions: ['customize'],
				},
				dialog: {
					allowedActions: ['accept', 'reject', 'customize'],
					direction: 'row',
					layout: [['reject', 'accept'], ['customize']],
					primaryActions: ['customize'],
				},
				mode: 'banner',
			},
		},
		policyFingerprint:
			'ff90ea3d646e3f7b15a8f006b93bab0f94cefde8f014495bb5fb33dc988749d7',
	},
	worldOptOutNoPrompt: {
		input: {
			consent: {
				scopeMode: 'permissive',
			},
			model: 'none',
			proof: {
				storeIp: false,
				storeLanguage: false,
				storeUserAgent: true,
			},
			ui: {
				mode: 'none',
			},
		},
		policyFingerprint:
			'6dbadef18c52722fb7abdd2b4218769adbc96a4cc220d66dcff1a418e09022b8',
	},
} satisfies Record<string, LegacyMaterialCompatibility>;
