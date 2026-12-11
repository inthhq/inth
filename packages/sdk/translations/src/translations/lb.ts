import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'All akzeptéieren',
		acknowledge: 'OK',
		close: 'Zoumaachen',
		customize: 'Upassen',
		dismiss: 'Zoumaachen',
		opensInNewTab: 'gëtt an engem neien Tab opgemaach',
		rejectAll: 'All refuséieren',
		save: 'Astellunge späicheren',
		securedBy: 'Zoustëmmung duerch',
	},
	consentGate: {
		actionButton: '{category} Zoustëmmung aktivéieren',
		error: 'This content could not be loaded.',
		loading: 'Loading content…',
		policyBlocked:
			"This content is unavailable under your region's consent policy.",
		title: 'Akzeptéiert {category} Zoustëmmung fir dësen Inhalt ze gesinn.',
	},
	consentManagerDialog: {
		description:
			'Passt Är Privatsphär Astellungen hei un. Dir kënnt wielen wéi eng Zorte vu Cookien an Tracking-Technologien Dir erlaabt.',
		title: 'Privatsphär Astellungen',
		vendors: {
			disabledByCategory: 'Aktivéiert dës Kategorie fir Ubidder auszewielen.',
			privacyPolicy: 'Dateschutzrichtlinn',
			switchLabel: '{vendor} erlaben',
			title: 'Ubidder ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				"Dës Cookien hëllefen eis ze verstoen wéi d'Besicher mat der Websäit interagéieren an hir Leeschtung verbesseren.",
			title: 'Analytik',
		},
		experience: {
			description:
				'Dës Cookien hëllefen eis eng besser Benotzererfabrung ze bidden an nei Funktiounen ze testen.',
			title: 'Erfahrung',
		},
		functionality: {
			description:
				'Dës Cookien erméiglechen erweidert Funktionalitéit a Personaliséierung vun der Websäit.',
			title: 'Funktionalitéit',
		},
		marketing: {
			description:
				'Dës Cookien ginn benotzt fir relevant Reklammen ze liwweren an hir Wierksamkeet ze verfolgen.',
			title: 'Marketing',
		},
		necessary: {
			description:
				"Dës Cookien si wesentlech fir datt d'Websäit richteg funktionéiert a kënnen net desaktivéiert ginn.",
			title: 'Strikt néideg',
		},
	},
	cookieBanner: {
		description:
			'Dës Websäit benotzt Cookien fir Är Surferfahrung ze verbesseren, Websäit-Verkéier ze analyséieren an personaliséierten Inhalt unzebidden.',
		noticeDescription:
			'Mir benotze Cookien an ähnlech Technologien fir dës Websäit ze bedreiwen, de Verkéier ze moossen an Inhalter a Reklammen ze personaliséieren. Dir kënnt Iech zu all Moment ofmellen oder Är Astellunge verwalten.',
		noticeTitle: 'Dateschutzhiweis',
		title: 'Mir schätzen Är Privatsphär',
	},
	iab: {
		app: {
			consentStorage:
				'Är Wiel gëtt op dësem Apparat gespäichert, am Standard-Astellungsspäicher vun der App ënner IABTCF-Schlësselen, fir maximal {days} Deeg. D’Späicherdauer gëtt erneiert, wann Dir Är Wiel aktualiséiert.',
			description:
				'Mir an eis {partnerCount} Partner späicheren an/oder gräifen op Informatiounen op Ärem Apparat zou a veraarbechten perséinlech Daten, wéi eenzegaarteg Identifizéierer a Browserdaten, fir dës App, fir:',
			legitimateInterestExplanation:
				'E puer Partner veraarbechten perséinlech Daten, wéi eenzegaarteg Identifizéierer a Browserdaten, op Basis vun hirem berechtegten Interessi, amplaz no Ärer Zoustëmmung ze froen. Dat gëllt nëmme fir dës App. Dir hutt d’Recht, géint dës Veraarbechtung fir all Zweck a fir all Partner ze protestéieren.',
			scopeServiceSpecific:
				'Är Zoustëmmung gëllt nëmme fir dës App a wäert aner Servicer net beaflossen.',
			withdraw:
				'Dir kënnt Är Wiel zu all Moment änneren oder Är Zoustëmmung zréckzéien, an de Privatsphär Astellungen vun dëser App.',
		},
		banner: {
			andMore: 'An nach {count}...',
			description:
				'Mir an eis {partnerCount} Partner späicheren an/oder gräifen op Informatiounen op Ärem Apparat zou a veraarbechten perséinlech Daten, wéi eenzegaarteg Identifizéierer a Browserdaten, fir dës Websäit, fir:',
			legitimateInterestNotice:
				'E puer Partner behaapten e berechtegten Interessi fir Är Daten ze veraarbechten. Dir hutt d’Recht géint dës Veraarbechtung ze protestéieren, Är Wiel unzepassen an Är Zoustëmmung zu all Moment zréckzezéien.',
			partnersLink: '{count} Partner',
			scopeGroup: 'Är Auswiel gëllt fir all eis Websäiten an dëser Grupp.',
			scopeServiceSpecific:
				'Är Zoustëmmung gëllt nëmme fir dës Websäit a wäert aner Servicer net beaflossen.',
			title: 'Privatsphär Astellungen',
		},
		common: {
			acceptAll: 'All akzeptéieren',
			alwaysOn: 'Ëmmer un',
			clearSelection: 'Läschen',
			customPartner: 'Benotzerdefinéierte Partner net am IAB registréiert',
			customize: 'Upassen',
			loadError: "D'Astellunge konnten net geluede ginn.",
			loading: 'Lueden...',
			rejectAll: 'All refuséieren',
			retry: 'Nach eng Kéier probéieren',
			saveSettings: 'Astellunge späicheren',
			showingSelectedVendor: 'Gewielten Ubider gëtt ugewisen',
		},
		preferenceCenter: {
			description:
				'Passt Är Privatsphär Astellungen hei un. Dir kënnt wielen wéi eng Zorte vu Cookien an Tracking-Technologien Dir erlaabt.',
			features: {
				description:
					'These means of processing can be used solely in pursuit of one or several purposes for which you are given a choice in this notice.',
				title: 'Fonctiounen',
			},
			footer: {
				consentStorage:
					'Zoustëmmungsvirléiften ginn an engem Cookie mam Numm "euconsent-v2" fir {days} Deeg gespäichert. D’Späicherdauer kann erneiert ginn, wann Dir Är Virléiften aktualiséiert.',
			},
			purposeItem: {
				examples: 'Beispiller',
				legitimateInterest: 'Berechtegten Interessi',
				objectButton: 'Protestéieren',
				objected: 'Protestéiert',
				partners: '{count} Partner',
				partnersUsingPurpose: 'Partner déi dësen Zweck benotzen',
				rightToObject:
					'Dir hutt d’Recht géint d’Veraarbechtung op Basis vu berechtegten Interessi ze protestéieren.',
				vendorsUseLegitimateInterest:
					'{count} Ubidder behaapten berechtegten Interessi',
				withYourPermission: 'Mat Ärer Erlaabnis',
			},
			specialPurposes: {
				title: 'Wichteg Funktiounen (erfuerderlech)',
				tooltip:
					'Dës sinn erfuerderlech fir d’Funktionalitéit an d’Sécherheet vum Site. Geméiss IAB TCF kënnt Dir net géint dës speziell Zwecker protestéieren.',
			},
			tabs: {
				purposes: 'Zwecker',
				vendors: 'Ubidder',
			},
			title: 'Privatsphär Astellungen',
			vendorList: {
				adTechProvidersHeading: 'Google-Ubidder fir Reklammtechnologie',
				adTechProvidersNotice:
					'Google schafft ausserhalb vum IAB-Framework mat dësen Ubidder fir Reklammtechnologie zesummen. Är Zoustëmmung erreecht en Ubidder nëmmen, wann Dir en aktivéiert an och d’Späichere vun Informatiounen op Ärem Apparat a personaliséiert Reklammen erlaabt.',
				consentCount: '{count} mat Zoustëmmung',
				consentFor: 'Zoustëmmung fir {name}',
				customVendorsHeading: 'Benotzerdefinéiert Partner',
				customVendorsNotice:
					'Dëst si benotzerdefinéiert Partner déi net am IAB Transparency & Consent Framework (TCF) registréiert sinn. Si veraarbechten Daten op Basis vun Ärer Zoustëmmung a kënnen aner Dateschutzpraktiken hunn wéi IAB-registréiert Ubidder.',
				dataCategories: 'Datekategorien',
				dataCategoryFallback: 'Datekategorie {id}',
				features: 'Fonctiounen',
				iabVendorsHeading: 'IAB registréiert Ubidder',
				iabVendorsNotice:
					'Dës Partner sinn am IAB Transparency & Consent Framework (TCF) registréiert, en Industriestandard fir d’Gestioun vun der Zoustëmmung',
				legitimateInterest: 'Ber. Interessi',
				legitimateInterestCount: '{count} op Basis vu berechtegtem Interessi',
				maxAge: 'Max Alter: {days}d',
				noVendorsFound:
					'Keng Ubidder fonnt, déi mat „{searchTerm}“ iwwereneestëmmen',
				nonCookieAccess: 'Net-Cookie-Zougang',
				partnerPlural: 'Partner',
				partnerSingular: 'Partner',
				privacyPolicy: 'Dateschutzrichtlinn',
				purposeCount: '{count} Zwecker',
				purposeFallback: 'Zweck {id}',
				purposes: 'Zwecker',
				requiredNotice:
					'Erfuerderlech fir d’Funktionalitéit vum Site, kann net desaktivéiert ginn',
				retainedDays: 'Bewaaren: {days}d',
				retention: 'Bewaaren: {days}d',
				search: 'Ubidder sichen...',
				showMorePartners: 'Méi Partner weisen',
				showingCount: '{filtered} vun {total} Ubidder',
				specialFeatures: 'Speziell Fonctiounen',
				specialPurposes: 'Speziell Zwecker',
				storageDisclosure: 'Späicher-Offenlegung',
				usesCookies: 'Benotzt Cookien',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'Cookie-Politik',
		privacyPolicy: 'Dateschutzrichtlinn',
		termsOfService: 'Notzungsbedingungen',
	},
	optOut: {
		action: 'Ofmellen',
		done: 'Fäerdeg',
		headingAll:
			'Verkaf an Deelen vun Äre perséinlechen Daten an zilgeriicht Reklamm',
		headingSaleAndShare: 'Verkaf an Deelen vun Äre perséinlechen Daten',
		headingSaleAndTargetedAds:
			'Verkaf vun Äre perséinlechen Daten an zilgeriicht Reklamm',
		lockedByAccount:
			'Äre Kont huet ofgeleent, an Dir kënnt dat no der Umeldung änneren.',
		lockedByGpc:
			'D’Global-Privacy-Control-Signal vun Ärem Browser ass aktiv, dowéinst bleift dëst ausgeschalt.',
		notOptedOut: 'Dir hutt Iech an dësem Browser net ofgemellt.',
		optInCancel: 'Ofgemellt bleiwen',
		optInConfirm: 'Erëm zoustëmmen',
		optInDescription:
			'Mat der Bestätegung endegt ären Widdersproch op dësem Browser.',
		optInDescriptionWithRights:
			'Mat der Bestätegung endegt ären Widdersproch géint {rights} op dësem Browser.',
		optInLink: 'Erëm zoustëmmen…',
		optInTitle: 'Erëm zoustëmmen?',
		receiptAccount: 'Dir sidd an dësem Browser an an Ärem Kont ofgemellt.',
		receiptAccountWithRights:
			'Dir sidd an dësem Browser an an Ärem Kont vu {rights} ofgemellt.',
		receiptBrowser: 'Dir sidd an dësem Browser ofgemellt.',
		receiptBrowserWithRights:
			'Dir sidd an dësem Browser vu {rights} ofgemellt.',
		recordedLabel: 'Opgezeechent',
		referenceLabel: 'Referenz',
		rightsAll: 'Verkaf, Weiderginn an gezielter Reklamm',
		rightsSaleAndShare: 'Verkaf a Weiderginn',
		rightsSaleAndTargetedAds: 'Verkaf an gezielter Reklamm',
		statusRequest: 'Ofleenungsufro berücksichtegt',
		statusSignal: 'Ofleenungssignal berücksichtegt',
	},
	privacyChoices: {
		acceptAll: 'All akzeptéieren',
		advertisingFollowsSale: "D'Reklamm riicht sech no Ärer Auswiel hei uewen.",
		advertisingTitle: 'Reklamm',
		allow: 'Erlaben',
		alwaysOn: 'Ëmmer un',
		announceChoicesSaved: 'Wiel gespäichert.',
		announceOptionalOff: 'Optional Notzungen ausgeschalt.',
		announceSaved: '{message} Gespäichert.',
		askAll:
			'Är perséinlech Date verkafen oder deelen, och fir zilgeriicht Reklamm',
		askSaleAndShare: 'Är perséinlech Date verkafen oder deelen',
		askSaleAndTargetedAds:
			'Är perséinlech Date verkafen oder fir zilgeriicht Reklamm benotzen',
		bannerAllowedRightsOff:
			'Optional Cookien erlaabt. {rights} bleiwen ausgeschalt. Dir kënnt dat ënner „Är Dateschutzoptiounen“ änneren.',
		bannerAllowedRightsOffGpc:
			'Optional Cookien erlaabt. {rights} bleiwe wéinst Ärem Global Privacy Control-Signal ausgeschalt. Dir kënnt dat ënner „Är Dateschutzoptiounen“ änneren.',
		bannerRejected:
			'Optional Cookie refuséiert. Dir kënnt dat ënner „Är Dateschutzoptiounen“ änneren.',
		barDescription:
			'Mir benotze Cookien, fir Är Erfahrung ze verbesseren an de Verkéier ze analyséieren.',
		businessFallback: 'dës Websäit',
		choiceRecorded: 'Auswiel opgezeechent.',
		choicesSaved:
			'Auswiel gespäichert. Dir kënnt se ënner „Är Dateschutzoptiounen“ änneren.',
		choose: 'Wielen',
		chooseWhatToAllow: 'Wielt, wat Dir erlaabt',
		close: 'Zoumaachen',
		confirm: 'Bestätegen',
		confirmDescriptionOptIn:
			'{business} däerf dann {rights}. Dir kënnt dat zu all Moment änneren.',
		confirmDescriptionOptOut:
			'{business} däerf dann {rights}. Dir kënnt Iech zu all Moment erëm ofmellen.',
		confirmKeepOptedOut: 'Ofgemellt bleiwen',
		confirmOptBackIn: 'Bestätegt, datt Dir erëm wëllt zoustëmmen.',
		confirmTitleOptIn: 'Erlaben: {rights}?',
		confirmTitleOptOut: 'Erëm erlaben: {rights}?',
		copyFailed:
			'Kopéieren huet net geklappt. Markéiert a kopéiert Är Referenz:',
		copyFailedAnnouncement:
			'Kopéieren huet net geklappt. Är komplett Referenz steet an der Bestätegung.',
		copyReference: 'Referenz kopéieren',
		dialogIntro: 'Är Auswiel gëllt direkt.',
		dialogTitle: 'Är Dateschutzoptiounen',
		done: 'Fäerdeg',
		dontAllow: 'Net erlaben',
		euDialogIntro:
			'Wielt, wéi eng optional Cookien {business} benotzen däerf. Optional Cookie bleiwen ausgeschalt, bis Dir se uschalt.',
		euDialogTitle: 'Privatsphär Astellungen',
		gpcNote:
			"Äre Browser huet e Global Privacy Control-Signal geschéckt. {business} {rights}; dat gëllt {scope}. „Erlaben“ ass net verfügbar, soulaang d'Signal aktiv ass.",
		inlineAll: 'Verkaf, Deelen an zilgeriicht Reklamm',
		inlineSaleAndShare: 'Verkaf an Deelen',
		inlineSaleAndTargetedAds: 'Verkaf an zilgeriicht Reklamm',
		justNow: 'grad elo',
		needsGuardian: 'Braucht en Elterendeel oder e Vormund',
		nestedSheetNote:
			'Ännerunge gëllen, wann Dir an de Privatsphär Astellunge späichert.',
		notAvailableHere: 'Net an Ärer Regioun verfügbar.',
		noticeBarDescription:
			'Mir benotze Cookien, fir dës Websäit ze bedreiwen, de Verkéier ze moossen a Reklammen ze personaliséieren. Dir kënnt Iech zu all Moment ofmellen.',
		noticeBarDescriptionGpc:
			'Mir benotze Cookien, fir dës Websäit ze bedreiwen an de Verkéier ze moossen. Äert Global Privacy Control-Signal gëtt respektéiert.',
		noticeGpcHonored:
			"D'Global Privacy Control-Signal vun Ärem Browser gëtt respektéiert.",
		noticeRightsAction: 'Meng Donnéeën net verkafen oder deelen',
		nudge: "Wielt fir d'éischt ee vun deenen zwee Knäppercher.",
		offBecauseOptedOut: 'Aus, well Dir ofgeleent hutt.',
		optInBarDescription:
			'{business} freet Är Erlaabnes, fir optional Cookien ze benotzen a fir {rights}.',
		optInDescription:
			'Mat Ärer Erlaabnes géif {business} optional Cookie fir Funktioune vun der Websäit an Analytik benotzen an {rights}. Näischt gëtt ageschalt, ouni datt Dir et erlaabt.',
		optInTitle: 'Är Dateschutzoptiounen',
		optOutOption: 'Ofmellen',
		panelExpanded: 'Méi Optioune ginn ugewisen.',
		policyColumn: 'Dateschutzrichtlinn',
		preferencesClose: 'Astellungen zoumaachen',
		preferencesOnCount: '{count} un',
		preferencesSheetIntro: 'Ännerunge gëllen direkt.',
		preferencesSummary: 'Funktioune vun der Websäit an Analytik',
		preferencesTitle: 'Astellungen',
		privacyLinks: 'Dateschutz-Linken',
		purposeColumn: 'Zweck',
		receiptAllowed: 'Erlaabt: {rights}',
		receiptDetails: 'Detailer',
		receiptFromGpc: 'duerch Äert Global Privacy Control-Signal',
		receiptLive:
			"D'Global Privacy Control-Signal vun dësem Browser gëtt respektéiert",
		receiptLiveDetail: 'Gëtt bei all Besuch aus Ärem Browser gelies.',
		receiptOptedOut: 'Ofgemellt vun: {rights}',
		receiptRecorded: 'Opgezeechent: {date}',
		receiptReference: 'Referenz',
		receiptSavedAccount: 'An Ärem Kont gespäichert · {date}',
		receiptSavedBrowser: 'Fir dëse Browser gespäichert · {date}',
		receiptScopeAccount: 'Gëllt fir dëse Browser an Äre {business}-Kont.',
		receiptScopeAccountUnnamed: 'Gëllt fir dëse Browser an Äre Kont.',
		receiptScopeBrowser:
			'Gëllt fir dëse Browser. Mellt Iech un, fir datt et och fir Äre Kont gëllt.',
		receiptViaGpc: 'Global Privacy Control-Signal',
		referenceCopied: 'Referenz kopéiert.',
		refuseAll:
			'verkeeft oder deelt Är perséinlech Daten net a benotzt se net fir zilgeriicht Reklamm',
		refuseSaleAndShare: 'verkeeft oder deelt Är perséinlech Daten net',
		refuseSaleAndTargetedAds:
			'verkeeft Är perséinlech Daten net a benotzt se net fir zilgeriicht Reklamm',
		rejectAll: 'All refuséieren',
		requestHonored: 'Ufro berécksiichtegt',
		rightsAllowed: '{rights}: erlaabt.',
		rightsNotAllowed: '{rights}: net erlaabt.',
		rightsOptedOut: 'Ofgemellt vun: {rights}.',
		saleAllowed: '{business} däerf {rights}.',
		saleGroupOptIn: 'Erlaben: {rights}',
		saleGroupSaleAndTargetedAds:
			'Vum Verkaf vu menge perséinlechen Daten a vun zilgeriichter Reklamm ofmellen',
		saleOffByDefault:
			'Standardméisseg ausgeschalt. {business} {rights}, ausser Dir erlaabt et.',
		saleRefused: '{business} {rights}. Dat gëllt {scope}.',
		saveChoices: 'Auswiel späicheren',
		saveInSettings: 'Späichert Är Auswiel an de Privatsphär Astellungen',
		savedAutomatically: 'Automatesch gespäichert',
		savedCue: 'Gespäichert',
		scopeAccount: 'fir dëse Browser a fir Äre {business}-Kont',
		scopeAccountUnnamed: 'fir dëse Browser a fir Äre Kont',
		scopeBrowser: 'fir dëse Browser',
		shortAll: 'Är Date fir Reklamm ze verkafen oder ze deelen',
		shortSaleAndShare: 'Är Daten ze verkafen oder ze deelen',
		shortSaleAndTargetedAds:
			'Är Daten ze verkafen oder fir Reklamm ze benotzen',
		staleView:
			'Eng Wiel huet sech geännert zënter Dir dëst opgemaach hutt. Iwwerpréift a späichert nach eng Kéier.',
		stateOff: 'Aus',
		stateOn: 'Un',
		switchColumn: 'Un',
		switchedOff: '{name} aus.',
		switchedOn: '{name} un.',
		titleAll: 'Verkaf, Deelen an zilgeriicht Reklamm',
		titleSaleAndShare: 'Verkaf an Deelen',
		titleSaleAndTargetedAds: 'Verkaf an zilgeriicht Reklamm',
		vendorColumn: 'Ubidder',
		vendorPolicy: 'Dateschutzrichtlinn: {vendor}',
		vendorsClose: 'Ubidder zoumaachen: {category}',
		vendorsFor: 'fir {category}',
		vendorsHide: 'Ubidder verstoppen ({count})',
		vendorsHideOne: '1 Ubidder verstoppen',
		vendorsOnCount: '{count} un',
		vendorsTable: 'Ubidder: {category}',
		vendorsView: 'Ubidder weisen ({count})',
		vendorsViewOne: '1 Ubidder weisen',
		yourChoices: 'Är Wiel',
		yourRights: 'Är Rechter',
	},
	rights: {
		californiaPrivacyChoices: 'Är kalifornesch Dateschutzoptiounen',
		optOut: 'Meng Donnéeën net verkafen oder deelen',
		preferences: 'Astellungen verwalten',
		privacyChoices: 'Är Dateschutzoptiounen',
	},
};
export default translations;
