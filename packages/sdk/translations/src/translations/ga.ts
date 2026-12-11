import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'Glac le Gach Rud',
		acknowledge: 'OK',
		close: 'Dún',
		customize: 'Saincheap',
		dismiss: 'Dún',
		opensInNewTab: 'osclaítear i gcluaisín nua é',
		rejectAll: 'Diúltaigh do Gach Rud',
		save: 'Sábháil Socruithe',
		securedBy: 'Toiliú ó',
	},
	consentGate: {
		actionButton: 'Cumasaigh toiliú {category}',
		error: 'This content could not be loaded.',
		loading: 'Loading content…',
		policyBlocked:
			"This content is unavailable under your region's consent policy.",
		title: 'Glac le toiliú {category} chun an t-ábhar seo a fheiceáil.',
	},
	consentManagerDialog: {
		description:
			'Saincheap do shocruithe príobháideachais anseo. Is féidir leat na cineálacha fianán agus teicneolaíochtaí rianaithe a cheadaíonn tú a roghnú.',
		title: 'Socruithe Príobháideachais',
		vendors: {
			disabledByCategory:
				'Cuir an chatagóir seo ar siúl chun soláthróirí a roghnú.',
			privacyPolicy: 'Beartas príobháideachta',
			switchLabel: 'Ceadaigh {vendor}',
			title: 'Soláthróirí ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'Cabhraíonn na fianáin seo linn tuiscint a fháil ar conas a idirghníomhaíonn cuairteoirí leis an suíomh gréasáin agus a fheidhmíocht a fheabhsú.',
			title: 'Anailísíocht',
		},
		experience: {
			description:
				'Cabhraíonn na fianáin seo linn taithí úsáideora níos fearr a sholáthar agus gnéithe nua a thástáil.',
			title: 'Taithí',
		},
		functionality: {
			description:
				'Cumasaíonn na fianáin seo feidhmiúlacht fheabhsaithe agus pearsantú an tsuímh ghréasáin.',
			title: 'Feidhmiúlacht',
		},
		marketing: {
			description:
				'Úsáidtear na fianáin seo chun fógraí ábhartha a sheachadadh agus a n-éifeachtacht a rianú.',
			title: 'Margaíocht',
		},
		necessary: {
			description:
				'Tá na fianáin seo riachtanach chun go bhfeidhmeoidh an suíomh gréasáin i gceart agus ní féidir iad a dhíchumasú.',
			title: 'Fíor-Riachtanach',
		},
	},
	cookieBanner: {
		description:
			'Úsáideann an suíomh seo fianáin chun do thaithí bhrabhsála a fheabhsú, trácht suímh a anailísiú, agus ábhar pearsantaithe a thaispeáint.',
		noticeDescription:
			'Úsáidimid fianáin agus teicneolaíochtaí comhchosúla chun an suíomh seo a rith, trácht a thomhas, agus ábhar agus fógraí a phearsantú. Is féidir leat rogha an diúltaithe a dhéanamh nó do roghanna a bhainistiú am ar bith.',
		noticeTitle: 'Fógra príobháideachais',
		title: 'Tugaimid luach do do phríobháideachas',
	},
	iab: {
		app: {
			consentStorage:
				'Stóráiltear do roghanna ar an ngléas seo, i stóras caighdeánach socruithe na haipe faoi eochracha IABTCF, ar feadh suas le {days} lá. Athnuachantar an tréimhse stórála nuair a nuashonraíonn tú do roghanna.',
			description:
				'Stórálaimid agus/nó faighimid rochtain ar fhaisnéis ar do ghléas, muid féin agus ár {partnerCount} comhpháirtí, agus próiseálaimid sonraí pearsanta, amhail aitheantóirí uathúla agus sonraí brabhsála, don aip seo, chun:',
			legitimateInterestExplanation:
				'Próiseálann roinnt comhpháirtithe sonraí pearsanta, amhail aitheantóirí uathúla agus sonraí brabhsála, ar bhonn a leasa dhlisteanaigh in ionad toiliú a iarraidh. Baineann sé seo leis an aip seo amháin. Tá an ceart agat cur in aghaidh an phróiseála seo do gach cuspóir agus do gach comhpháirtí.',
			scopeServiceSpecific:
				'Baineann do thoiliú leis an aip seo amháin agus ní dhéanfaidh sé difear do sheirbhísí eile.',
			withdraw:
				'Is féidir leat do roghanna a athrú nó do thoiliú a tharraingt siar am ar bith ó Socruithe príobháideachais san aip seo.',
		},
		banner: {
			andMore: 'Agus {count} eile...',
			description:
				'Stórálaimid agus/nó faighimid rochtain ar fhaisnéis ar do ghléas, muid féin agus ár {partnerCount} comhpháirtí, agus próiseálaimid sonraí pearsanta, amhail aitheantóirí uathúla agus sonraí brabhsála, don suíomh gréasáin seo, chun:',
			legitimateInterestNotice:
				'Éilíonn roinnt comhpháirtithe leas dlisteanach chun do shonraí a phróiseáil. Tá an ceart agat cur in aghaidh an phróiseála seo, do roghanna a shaincheapadh, agus do thoiliú a tharraingt siar am ar bith.',
			partnersLink: '{count} comhpháirtí',
			scopeGroup:
				'Baineann do rogha le gach ceann dár láithreáin ghréasáin sa ghrúpa seo.',
			scopeServiceSpecific:
				'Baineann do thoiliú leis an suíomh gréasáin seo amháin agus ní dhéanfaidh sé difear do sheirbhísí eile.',
			title: 'Socruithe príobháideachais',
		},
		common: {
			acceptAll: 'Glac le gach rud',
			alwaysOn: 'Ar siúl i gcónaí',
			clearSelection: 'Glan',
			customPartner: 'Comhpháirtí saincheaptha nach bhfuil cláraithe le IAB',
			customize: 'Saincheap',
			loadError: 'Níorbh fhéidir na roghanna a lódáil.',
			loading: 'Á lódáil...',
			rejectAll: 'Diúltaigh do gach rud',
			retry: 'Bain triail eile as',
			saveSettings: 'Sábháil socruithe',
			showingSelectedVendor: 'Díoltóir roghnaithe á thaispeáint',
		},
		preferenceCenter: {
			description:
				'Saincheap do shocruithe príobháideachais anseo. Is féidir leat na cineálacha fianán agus teicneolaíochtaí rianaithe a cheadaíonn tú a roghnú.',
			features: {
				description:
					'These means of processing can be used solely in pursuit of one or several purposes for which you are given a choice in this notice.',
				title: 'Gnéithe',
			},
			footer: {
				consentStorage:
					'Stóráiltear roghanna toilithe i bhfianán darb ainm "euconsent-v2" ar feadh {days} lá. D\'fhéadfaí an tréimhse stórála a athnuachan nuair a nuashonraíonn tú do roghanna.',
			},
			purposeItem: {
				examples: 'Samplaí',
				legitimateInterest: 'Leas dlisteanach',
				objectButton: 'Cuir in aghaidh',
				objected: 'Curtha in aghaidh',
				partners: '{count} comhpháirtí',
				partnersUsingPurpose: 'Comhpháirtithe a úsáideann an cuspóir seo',
				rightToObject:
					'Tá an ceart agat cur in aghaidh próiseála bunaithe ar leas dlisteanach.',
				vendorsUseLegitimateInterest:
					'Éilíonn {count} soláthróir leas dlisteanach',
				withYourPermission: 'Le do chead',
			},
			specialPurposes: {
				title: 'Feidhmeanna riachtanacha (éigeantach)',
				tooltip:
					"Tá siad seo riachtanach d'fheidhmiúlacht agus slándáil an tsuímh. De réir IAB TCF, ní féidir leat cur in aghaidh na gcuspóirí speisialta seo.",
			},
			tabs: {
				purposes: 'Cuspóirí',
				vendors: 'Soláthróirí',
			},
			title: 'Socruithe príobháideachais',
			vendorList: {
				adTechProvidersHeading:
					'Soláthróirí teicneolaíochta fógraíochta Google',
				adTechProvidersNotice:
					'Oibríonn Google leis na soláthróirí teicneolaíochta fógraíochta seo lasmuigh de chreat IAB. Ní shroicheann do thoiliú soláthraí ach amháin má chasann tú air é agus má cheadaíonn tú freisin stóráil faisnéise ar do ghléas agus fógraíocht phearsantaithe.',
				consentCount: '{count} le toiliú',
				consentFor: 'Toiliú do {name}',
				customVendorsHeading: 'Comhpháirtithe saincheaptha',
				customVendorsNotice:
					"Is comhpháirtithe saincheaptha iad seo nach bhfuil cláraithe le Creat Trédhearcachta agus Toilithe IAB (TCF). Próiseálann siad sonraí bunaithe ar do thoiliú agus d'fhéadfadh cleachtais phríobháideachta éagsúla a bheith acu ó dhíoltóirí cláraithe IAB.",
				dataCategories: 'Catagóirí sonraí',
				dataCategoryFallback: 'Catagóir sonraí {id}',
				features: 'Gnéithe',
				iabVendorsHeading: 'Soláthróirí cláraithe IAB',
				iabVendorsNotice:
					'Tá na comhpháirtithe seo cláraithe le Creat Trédhearcachta agus Toilithe IAB (TCF), caighdeán tionscail chun toiliú a bhainistiú',
				legitimateInterest: 'Leas dlisteanach',
				legitimateInterestCount: '{count} ar bhonn leasa dhlisteanaigh',
				maxAge: 'Uasaois: {days}l',
				noVendorsFound:
					'Níor aimsíodh aon soláthróir a mheaitseálann "{searchTerm}"',
				nonCookieAccess: 'Rochtain neamh-fhianán',
				partnerPlural: 'comhpháirtí',
				partnerSingular: 'comhpháirtí',
				privacyPolicy: 'Beartas príobháideachta',
				purposeCount: '{count} cuspóir',
				purposeFallback: 'Cuspóir {id}',
				purposes: 'Cuspóirí',
				requiredNotice:
					"Riachtanach d'fheidhmiúlacht an tsuímh, ní féidir é a dhíchumasú",
				retainedDays: 'Coinneáil: {days}l',
				retention: 'Coinneáil: {days}l',
				search: 'Cuardaigh soláthróirí...',
				showMorePartners: 'Taispeáin tuilleadh comhpháirtithe',
				showingCount: '{filtered} as {total} soláthróir',
				specialFeatures: 'Gnéithe speisialta',
				specialPurposes: 'Cuspóirí speisialta',
				storageDisclosure: 'Nochtadh stórála',
				usesCookies: 'Úsáideann fianáin',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'Beartas Fianán',
		privacyPolicy: 'Beartas Príobháideachta',
		termsOfService: 'Téarmaí Seirbhíse',
	},
	optOut: {
		action: 'Diúltaigh',
		done: 'Déanta',
		headingAll:
			'Díol agus comhroinnt do chuid faisnéise pearsanta agus fógraíocht spriocdhírithe',
		headingSaleAndShare: 'Díol agus comhroinnt do chuid faisnéise pearsanta',
		headingSaleAndTargetedAds:
			'Díol do chuid faisnéise pearsanta agus fógraíocht spriocdhírithe',
		lockedByAccount:
			'Tá do chuntas tar éis diúltú, agus is féidir leat é seo a athrú tar éis duit síniú isteach.',
		lockedByGpc:
			'Tá comhartha Global Privacy Control do bhrabhsálaí ar siúl, mar sin fanann sé seo múchta.',
		notOptedOut: 'Níor dhiúltaigh tú ar an mbrabhsálaí seo.',
		optInCancel: 'Fan diúltaithe',
		optInConfirm: 'Roghnaigh isteach arís',
		optInDescription:
			'Cuireann deimhniú deireadh le do dhiúltú ar an mbrabhsálaí seo.',
		optInDescriptionWithRights:
			'Cuireann deimhniú deireadh le do dhiúltú do {rights} ar an mbrabhsálaí seo.',
		optInLink: 'Roghnaigh isteach arís…',
		optInTitle: 'Roghnaigh isteach arís?',
		receiptAccount:
			'Tá tú tar éis diúltú sa bhrabhsálaí seo agus ar do chuntas.',
		receiptAccountWithRights:
			'Tá tú tar éis diúltú do {rights} sa bhrabhsálaí seo agus ar do chuntas.',
		receiptBrowser: 'Tá tú tar éis diúltú sa bhrabhsálaí seo.',
		receiptBrowserWithRights:
			'Tá tú tar éis diúltú do {rights} sa bhrabhsálaí seo.',
		recordedLabel: 'Taifeadta',
		referenceLabel: 'Tagairt',
		rightsAll: 'díol, comhroinnt agus fógraíocht spriocdhírithe',
		rightsSaleAndShare: 'díol agus comhroinnt',
		rightsSaleAndTargetedAds: 'díol agus fógraíocht spriocdhírithe',
		statusRequest: 'Iarratas diúltaithe comhlíonta',
		statusSignal: 'Comhartha rogha diúltaithe comhlíonta',
	},
	privacyChoices: {
		acceptAll: 'Glac le Gach Rud',
		advertisingFollowsSale: 'Leanann an fhógraíocht an rogha a rinne tú thuas.',
		advertisingTitle: 'Fógraíocht',
		allow: 'Ceadaigh',
		alwaysOn: 'Ar siúl i gcónaí',
		announceChoicesSaved: 'Roghanna sábháilte.',
		announceOptionalOff: 'Úsáidí roghnacha múchta.',
		announceSaved: '{message} Sábháilte.',
		askAll:
			'do chuid faisnéise pearsanta a dhíol nó a chomhroinnt, lena n-áirítear le haghaidh fógraíocht spriocdhírithe',
		askSaleAndShare: 'do chuid faisnéise pearsanta a dhíol nó a chomhroinnt',
		askSaleAndTargetedAds:
			'do chuid faisnéise pearsanta a dhíol nó a úsáid le haghaidh fógraíocht spriocdhírithe',
		bannerAllowedRightsOff:
			'Ceadaíodh fianáin roghnacha. {rights}: fós múchta. Is féidir leat é seo a athrú in Do Roghanna Príobháideachais.',
		bannerAllowedRightsOffGpc:
			'Ceadaíodh fianáin roghnacha. {rights}: fós múchta mar gheall ar do chomhartha Global Privacy Control. Is féidir leat é seo a athrú in Do Roghanna Príobháideachais.',
		bannerRejected:
			"Diúltaíodh d'fhianáin roghnacha. Is féidir leat é seo a athrú in Do Roghanna Príobháideachais.",
		barDescription:
			'Úsáidimid fianáin chun do thaithí a fheabhsú agus trácht a anailísiú.',
		businessFallback: 'an suíomh seo',
		choiceRecorded: 'Rogha taifeadta.',
		choicesSaved:
			'Roghanna sábháilte. Is féidir leat iad a athrú in Do Roghanna Príobháideachais.',
		choose: 'Roghnaigh',
		chooseWhatToAllow: 'Roghnaigh a bhfuil le ceadú',
		close: 'Dún',
		confirm: 'Deimhnigh',
		confirmDescriptionOptIn:
			'Féadfaidh {business} {rights}. Is féidir leat é seo a athrú am ar bith.',
		confirmDescriptionOptOut:
			'Féadfaidh {business} {rights}. Is féidir leat diúltú arís am ar bith.',
		confirmKeepOptedOut: 'Fan diúltaithe',
		confirmOptBackIn: 'Deimhnigh gur mhaith leat roghnú isteach arís.',
		confirmTitleOptIn: 'An gceadaíonn tú {rights}?',
		confirmTitleOptOut: 'An gceadaíonn tú {rights} arís?',
		copyFailed: 'Níorbh fhéidir cóipeáil. Roghnaigh agus cóipeáil do thagairt:',
		copyFailedAnnouncement:
			'Níorbh fhéidir cóipeáil. Tá do thagairt iomlán le feiceáil san admháil.',
		copyReference: 'Cóipeáil an tagairt',
		dialogIntro: 'Bíonn feidhm le do roghanna láithreach.',
		dialogTitle: 'Do Roghanna Príobháideachais',
		done: 'Déanta',
		dontAllow: 'Ná ceadaigh',
		euDialogIntro:
			'Roghnaigh na fianáin roghnacha a fhéadfaidh {business} a úsáid. Fanann fianáin roghnacha múchta mura gcuireann tú ar siúl iad.',
		euDialogTitle: 'Socruithe Príobháideachais',
		gpcNote:
			'Sheol do bhrabhsálaí comhartha Global Privacy Control, mar sin ní dhéanfaidh {business} {rights} {scope}. Níl an rogha Ceadaigh ar fáil fad is atá an comhartha ar siúl.',
		justNow: 'díreach anois',
		needsGuardian: 'Teastaíonn tuismitheoir nó caomhnóir',
		nestedSheetNote:
			'Bíonn feidhm le hathruithe nuair a shábhálann tú sna Socruithe Príobháideachais.',
		notAvailableHere: 'Níl ar fáil i do cheantar.',
		noticeBarDescription:
			'Úsáidimid fianáin chun an suíomh seo a rith, trácht a thomhas agus fógraí a phearsantú. Is féidir leat diúltú am ar bith.',
		noticeBarDescriptionGpc:
			'Úsáidimid fianáin chun an suíomh seo a rith agus trácht a thomhas. Tá do chomhartha Global Privacy Control á urramú.',
		noticeGpcHonored:
			'Tá comhartha Global Privacy Control do bhrabhsálaí á urramú.',
		noticeRightsAction: 'Ná díol agus ná roinn mo shonraí',
		nudge: 'Roghnaigh ceann den dá chnaipe ar dtús.',
		offBecauseOptedOut: 'Múchta toisc gur roghnaigh tú amach.',
		optInBarDescription:
			'Iarrann {business} cead roimh fhianáin roghnacha a úsáid nó {rights}.',
		optInDescription:
			"Le do chead, d'úsáidfeadh {business} fianáin roghnacha le haghaidh gnéithe an tsuímh agus anailísíochta, agus d'fhéadfadh sé {rights}. Ní chuirtear aon rud ar siúl mura gceadaíonn tú é.",
		optInTitle: 'Do roghanna príobháideachais',
		optOutOption: 'Diúltaigh',
		panelExpanded: 'Tá tuilleadh roghanna ar taispeáint.',
		policyColumn: 'Beartas príobháideachta',
		preferencesClose: 'Dún na roghanna',
		preferencesOnCount: '{count} ar siúl',
		preferencesSheetIntro: 'Bíonn feidhm le hathruithe láithreach.',
		preferencesSummary: 'Gnéithe an tsuímh agus anailísíocht',
		preferencesTitle: 'Roghanna',
		privacyLinks: 'Naisc phríobháideachais',
		purposeColumn: 'Cuspóir',
		receiptAllowed: 'Ceadaithe: {rights}',
		receiptDetails: 'Sonraí',
		receiptFromGpc: 'ó do chomhartha Global Privacy Control',
		receiptLive: 'Global Privacy Control ón mbrabhsálaí seo á urramú',
		receiptLiveDetail: 'Léitear ó do bhrabhsálaí é ar gach cuairt.',
		receiptOptedOut: 'Diúltaithe: {rights}',
		receiptRecorded: 'Taifeadta: {date}',
		receiptReference: 'Tagairt',
		receiptSavedAccount: 'Sábháilte i do chuntas · {date}',
		receiptSavedBrowser: 'Sábháilte don bhrabhsálaí seo · {date}',
		receiptScopeAccount:
			'Baineann sé leis an mbrabhsálaí seo agus le do chuntas {business}.',
		receiptScopeAccountUnnamed:
			'Baineann sé leis an mbrabhsálaí seo agus le do chuntas.',
		receiptScopeBrowser:
			'Baineann sé leis an mbrabhsálaí seo. Sínigh isteach chun é a chur i bhfeidhm ar do chuntas freisin.',
		receiptViaGpc: 'Comhartha Global Privacy Control',
		referenceCopied: 'Tagairt cóipeáilte.',
		refuseAll:
			'do chuid faisnéise pearsanta a dhíol ná a chomhroinnt, ná a úsáid le haghaidh fógraíocht spriocdhírithe',
		refuseSaleAndShare: 'do chuid faisnéise pearsanta a dhíol ná a chomhroinnt',
		refuseSaleAndTargetedAds:
			'do chuid faisnéise pearsanta a dhíol ná a úsáid le haghaidh fógraíocht spriocdhírithe',
		rejectAll: 'Diúltaigh do Gach Rud',
		requestHonored: 'Iarratas comhlíonta',
		rightsAllowed: '{rights}: ceadaithe.',
		rightsNotAllowed: '{rights}: gan cheadú.',
		rightsOptedOut: 'Diúltaithe: {rights}.',
		saleAllowed: 'Féadfaidh {business} {rights}.',
		saleGroupOptIn: 'Ceadaigh {rights}',
		saleGroupSaleAndTargetedAds:
			"Diúltaigh do dhíol mo shonraí pearsanta agus d'fhógraíocht spriocdhírithe",
		saleOffByDefault:
			'Múchta de réir réamhshocraithe. Ní dhéanfaidh {business} {rights} mura gceadaíonn tú é.',
		saleRefused: 'Ní dhéanfaidh {business} {rights} {scope}.',
		saveChoices: 'Sábháil roghanna',
		saveInSettings: 'Sábháil do roghanna sna Socruithe Príobháideachais',
		savedAutomatically: 'Sábháiltear go huathoibríoch',
		savedCue: 'Sábháilte',
		scopeAccount: 'ar an mbrabhsálaí seo ná i do chuntas {business}',
		scopeAccountUnnamed: 'ar an mbrabhsálaí seo ná i do chuntas',
		scopeBrowser: 'ar an mbrabhsálaí seo',
		shortAll: 'do shonraí a dhíol nó a chomhroinnt le haghaidh fógraí',
		shortSaleAndShare: 'do shonraí a dhíol nó a chomhroinnt',
		shortSaleAndTargetedAds: 'do shonraí a dhíol nó a úsáid le haghaidh fógraí',
		staleView:
			"D'athraigh rogha ó d'oscail tú é seo. Déan athbhreithniú agus sábháil arís.",
		stateOff: 'Múchta',
		stateOn: 'Ar siúl',
		switchColumn: 'Ar siúl',
		switchedOff: '{name} múchta.',
		switchedOn: '{name} ar siúl.',
		titleAll: 'Díol, comhroinnt agus fógraíocht spriocdhírithe',
		titleSaleAndShare: 'Díol agus comhroinnt',
		titleSaleAndTargetedAds: 'Díol agus fógraíocht spriocdhírithe',
		vendorColumn: 'Soláthróir',
		vendorPolicy: 'Beartas príobháideachta {vendor}',
		vendorsClose: 'Dún soláthróirí: {category}',
		vendorsFor: 'don chatagóir {category}',
		vendorsHide: 'Folaigh soláthróirí ({count})',
		vendorsHideOne: 'Folaigh 1 soláthróir',
		vendorsOnCount: '{count} ar siúl',
		vendorsTable: 'Soláthróirí: {category}',
		vendorsView: 'Féach ar sholáthróirí ({count})',
		vendorsViewOne: 'Féach ar 1 soláthróir',
		yourChoices: 'Do roghanna',
		yourRights: 'Do chearta',
	},
	rights: {
		californiaPrivacyChoices: 'Do Roghanna Príobháideachais i gCalifornia',
		optOut: 'Ná díol agus ná roinn mo shonraí',
		preferences: 'Bainistigh roghanna',
		privacyChoices: 'Do Roghanna Príobháideachais',
	},
};
export default translations;
