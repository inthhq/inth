import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'બધું સ્વીકારો',
		acknowledge: 'ઠીક છે',
		close: 'બંધ કરો',
		customize: 'કસ્ટમાઇઝ કરો',
		dismiss: 'બંધ કરો',
		opensInNewTab: 'નવા ટૅબમાં ખૂલે છે',
		rejectAll: 'બધું નકારો',
		save: 'સેટિંગ્સ સાચવો',
		securedBy: 'સંમતિ સંચાલન:',
	},
	consentGate: {
		actionButton: '{category} સંમતિ સક્ષમ કરો',
		error: 'This content could not be loaded.',
		loading: 'Loading content…',
		policyBlocked: 'આ સામગ્રી તમારા પ્રદેશની સંમતિ નીતિ હેઠળ ઉપલબ્ધ નથી.',
		title: 'આ સામગ્રી જોવા માટે {category} સંમતિ સ્વીકારો.',
	},
	consentManagerDialog: {
		description:
			'અહીં તમારી ગોપનીયતા સેટિંગ્સ કસ્ટમાઇઝ કરો. તમે પસંદ કરી શકો છો કે કયા પ્રકારની કૂકીઝ અને ટ્રેકિંગ ટેકનોલોજીની તમે મંજૂરી આપો છો.',
		title: 'ગોપનીયતા સેટિંગ્સ',
		vendors: {
			disabledByCategory: 'વિક્રેતાઓ પસંદ કરવા માટે આ શ્રેણી ચાલુ કરો.',
			privacyPolicy: 'ગોપનીયતા નીતિ',
			switchLabel: '{vendor}ને મંજૂરી આપો',
			title: 'વિક્રેતાઓ ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'આ કૂકીઝ અમને એ સમજવામાં મદદ કરે છે કે મુલાકાતીઓ વેબસાઇટ સાથે કેવી રીતે ક્રિયાપ્રતિક્રિયા કરે છે અને તેની કામગીરીમાં સુધારો કરે છે.',
			title: 'એનાલિટિક્સ',
		},
		experience: {
			description:
				'આ કૂકીઝ અમને વધુ સારો વપરાશકર્તા અનુભવ પ્રદાન કરવામાં અને નવી સુવિધાઓનું પરીક્ષણ કરવામાં મદદ કરે છે.',
			title: 'અનુભવ',
		},
		functionality: {
			description: 'આ કૂકીઝ વેબસાઇટની ઉન્નત કાર્યક્ષમતા અને વ્યક્તિગતકરણને સક્ષમ કરે છે.',
			title: 'કાર્યક્ષમતા',
		},
		marketing: {
			description:
				'આ કૂકીઝનો ઉપયોગ સંબંધિત જાહેરાતો પહોંચાડવા અને તેમની અસરકારકતાને ટ્રેક કરવા માટે થાય છે.',
			title: 'માર્કેટિંગ',
		},
		necessary: {
			description:
				'આ કૂકીઝ વેબસાઇટને યોગ્ય રીતે કાર્ય કરવા માટે આવશ્યક છે અને તેમને અક્ષમ કરી શકાતી નથી.',
			title: 'સંપૂર્ણપણે જરૂરી',
		},
	},
	cookieBanner: {
		description:
			'આ સાઇટ તમારા બ્રાઉઝિંગ અનુભવને સુધારવા, સાઇટ ટ્રાફિકનું વિશ્લેષણ કરવા અને વ્યક્તિગત સામગ્રી બતાવવા માટે કૂકીઝનો ઉપયોગ કરે છે.',
		noticeDescription:
			'અમે આ સાઇટ ચલાવવા, ટ્રાફિક માપવા અને સામગ્રી તથા જાહેરાતોને વ્યક્તિગત બનાવવા માટે કૂકીઝ અને સમાન તકનીકોનો ઉપયોગ કરીએ છીએ. તમે કોઈપણ સમયે નાપસંદ કરી શકો છો અથવા તમારી પસંદગીઓ મેનેજ કરી શકો છો.',
		noticeTitle: 'ગોપનીયતા સૂચના',
		title: 'અમે તમારી ગોપનીયતાનું મૂલ્ય રાખીએ છીએ',
	},
	iab: {
		app: {
			consentStorage:
				'તમારી પસંદગીઓ આ ડિવાઇસ પર, એપના માનક સેટિંગ્સ સ્ટોરેજમાં IABTCF કી હેઠળ, વધુમાં વધુ {days} દિવસ માટે સંગ્રહિત કરવામાં આવે છે. જ્યારે તમે તમારી પસંદગીઓ અપડેટ કરો છો ત્યારે સંગ્રહ અવધિ તાજી થાય છે.',
			description:
				'અમે અને અમારા {partnerCount} ભાગીદારો તમારા ડિવાઇસ પર માહિતી સંગ્રહિત અને/અથવા ઍક્સેસ કરે છે અને વ્યક્તિગત ડેટા, જેમ કે અનન્ય ઓળખકર્તાઓ અને બ્રાઉઝિંગ ડેટા, આ એપ માટે પ્રક્રિયા કરે છે, જેથી:',
			legitimateInterestExplanation:
				'કેટલાક ભાગીદારો સંમતિ માંગવાને બદલે તેમના કાયદેસર હિતના આધારે અનન્ય ઓળખકર્તાઓ અને બ્રાઉઝિંગ ડેટા જેવા વ્યક્તિગત ડેટા પર પ્રક્રિયા કરે છે. આ ફક્ત આ એપ પર લાગુ થાય છે. તમને દરેક હેતુ અને દરેક ભાગીદાર માટે આ પ્રક્રિયા સામે વાંધો ઉઠાવવાનો અધિકાર છે.',
			scopeServiceSpecific:
				'તમારી સંમતિ ફક્ત આ એપ પર લાગુ થાય છે અને અન્ય સેવાઓને અસર કરશે નહીં.',
			withdraw:
				'તમે આ એપમાં ગોપનીયતા સેટિંગ્સમાંથી કોઈપણ સમયે તમારી પસંદગીઓ બદલી શકો છો અથવા તમારી સંમતિ પાછી ખેંચી શકો છો.',
		},
		banner: {
			andMore: 'અને {count} વધુ...',
			description:
				'અમે અને અમારા {partnerCount} ભાગીદારો તમારા ડિવાઇસ પર માહિતી સંગ્રહિત અને/અથવા ઍક્સેસ કરે છે અને વ્યક્તિગત ડેટા, જેમ કે અનન્ય ઓળખકર્તાઓ અને બ્રાઉઝિંગ ડેટા, આ વેબસાઇટ માટે પ્રક્રિયા કરે છે, જેથી:',
			legitimateInterestNotice:
				'કેટલાક ભાગીદારો તમારો ડેટા પ્રક્રિયા કરવા માટે કાયદેસર હિતનો દાવો કરે છે. તમને આ પ્રક્રિયા સામે વાંધો ઉઠાવવાનો, તમારી પસંદગીઓ કસ્ટમાઇઝ કરવાનો અને કોઈપણ સમયે તમારી સંમતિ પાછી ખેંચવાનો અધિકાર છે.',
			partnersLink: '{count} ભાગીદારો',
			scopeGroup: 'તમારી પસંદગી અમારા સમૂહની વેબસાઇટ્સ પર લાગુ થાય છે.',
			scopeServiceSpecific:
				'તમારી સંમતિ ફક્ત આ વેબસાઇટ પર લાગુ થાય છે અને અન્ય સેવાઓને અસર કરશે નહીં.',
			title: 'ગોપનીયતા સેટિંગ્સ',
		},
		common: {
			acceptAll: 'બધું સ્વીકારો',
			alwaysOn: 'હંમેશા ચાલુ',
			clearSelection: 'સાફ કરો',
			customPartner: 'IAB સાથે નોંધાયેલ નથી તેવો કસ્ટમ ભાગીદાર',
			customize: 'કસ્ટમાઇઝ કરો',
			loadError: 'પસંદગીઓ લોડ કરી શકાઈ નથી.',
			loading: 'લોડ થઈ રહ્યું છે...',
			rejectAll: 'બધું નકારો',
			retry: 'ફરી પ્રયાસ કરો',
			saveSettings: 'સેટિંગ્સ સાચવો',
			showingSelectedVendor: 'પસંદ કરેલ વિક્રેતા બતાવી રહ્યાં છીએ',
		},
		preferenceCenter: {
			description:
				'અહીં તમારી ગોપનીયતા સેટિંગ્સ કસ્ટમાઇઝ કરો. તમે પસંદ કરી શકો છો કે કયા પ્રકારની કૂકીઝ અને ટ્રેકિંગ ટેકનોલોજીની તમે મંજૂરી આપો છો.',
			features: {
				description:
					'These means of processing can be used solely in pursuit of one or several purposes for which you are given a choice in this notice.',
				title: 'સુવિધાઓ',
			},
			footer: {
				consentStorage:
					'સંમતિ પસંદગીઓ "euconsent-v2" નામની કૂકીમાં {days} દિવસ માટે સંગ્રહિત કરવામાં આવે છે. જ્યારે તમે તમારી પસંદગીઓ અપડેટ કરો છો ત્યારે સંગ્રહ અવધિ તાજી કરવામાં આવી શકે છે.',
			},
			purposeItem: {
				examples: 'ઉદાહરણો',
				legitimateInterest: 'કાયદેસર હિત',
				objectButton: 'વાંધો ઉઠાવો',
				objected: 'વાંધો ઉઠાવ્યો',
				partners: '{count} ભાગીદારો',
				partnersUsingPurpose: 'આ હેતુનો ઉપયોગ કરતા ભાગીદારો',
				rightToObject:
					'તમને કાયદેસર હિતના આધારે પ્રક્રિયા સામે વાંધો ઉઠાવવાનો અધિકાર છે.',
				vendorsUseLegitimateInterest: '{count} વિક્રેતાઓ કાયદેસર હિતનો દાવો કરે છે',
				withYourPermission: 'તમારી પરવાનગીથી',
			},
			specialPurposes: {
				title: 'આવશ્યક કાર્યો (ફરજિયાત)',
				tooltip:
					'આ સાઇટની કાર્યક્ષમતા અને સુરક્ષા માટે જરૂરી છે. IAB TCF મુજબ, તમે આ ખાસ હેતુઓ સામે વાંધો ઉઠાવી શકતા નથી.',
			},
			tabs: {
				purposes: 'હેતુઓ',
				vendors: 'વિક્રેતાઓ',
			},
			title: 'ગોપનીયતા સેટિંગ્સ',
			vendorList: {
				adTechProvidersHeading: 'Google જાહેરાત ટેક પ્રદાતાઓ',
				adTechProvidersNotice:
					'Google આ જાહેરાત ટેક પ્રદાતાઓ સાથે IAB ફ્રેમવર્કની બહાર કામ કરે છે. તમારી સંમતિ કોઈ પ્રદાતા સુધી ત્યારે જ પહોંચે છે જ્યારે તમે તેને ચાલુ કરો અને સાથે જ તમારા ડિવાઇસ પર માહિતી સંગ્રહિત કરવાની અને વ્યક્તિગત જાહેરાતોની મંજૂરી આપો.',
				consentCount: '{count} સંમતિના આધારે',
				consentFor: '{name} માટે સંમતિ',
				customVendorsHeading: 'કસ્ટમ ભાગીદારો',
				customVendorsNotice:
					'આ કસ્ટમ ભાગીદારો છે જે IAB પારદર્શિતા અને સંમતિ ફ્રેમવર્ક (TCF) સાથે નોંધાયેલા નથી. તેઓ તમારી સંમતિના આધારે ડેટા પ્રક્રિયા કરે છે અને IAB-નોંધાયેલા વિક્રેતાઓ કરતાં અલગ ગોપનીયતા પ્રથાઓ ધરાવી શકે છે.',
				dataCategories: 'ડેટા શ્રેણીઓ',
				dataCategoryFallback: 'ડેટા શ્રેણી {id}',
				features: 'સુવિધાઓ',
				iabVendorsHeading: 'IAB નોંધાયેલા વિક્રેતાઓ',
				iabVendorsNotice:
					'આ ભાગીદારો IAB પારદર્શિતા અને સંમતિ ફ્રેમવર્ક (TCF) સાથે નોંધાયેલા છે, જે સંમતિ વ્યવસ્થાપન માટેનું ઉદ્યોગ ધોરણ છે.',
				legitimateInterest: 'કાયદેસર હિત',
				legitimateInterestCount: '{count} કાયદેસર હિત પર',
				maxAge: 'મહત્તમ ઉંમર: {days} દિવસ',
				noVendorsFound: '"{searchTerm}" સાથે મેળ ખાતા કોઈ વિક્રેતા મળ્યા નથી',
				nonCookieAccess: 'નોન-કૂકી ઍક્સેસ',
				partnerPlural: 'ભાગીદારો',
				partnerSingular: 'ભાગીદાર',
				privacyPolicy: 'ગોપનીયતા નીતિ',
				purposeCount: '{count} હેતુઓ',
				purposeFallback: 'હેતુ {id}',
				purposes: 'હેતુઓ',
				requiredNotice: 'સાઇટની કાર્યક્ષમતા માટે જરૂરી, અક્ષમ કરી શકાતું નથી',
				retainedDays: 'જાળવણી: {days} દિવસ',
				retention: 'જાળવણી: {days} દિવસ',
				search: 'વિક્રેતાઓ શોધો...',
				showMorePartners: 'વધુ ભાગીદારો બતાવો',
				showingCount: '{total} માંથી {filtered} વિક્રેતાઓ',
				specialFeatures: 'ખાસ સુવિધાઓ',
				specialPurposes: 'ખાસ હેતુઓ',
				storageDisclosure: 'સંગ્રહ જાહેરાત',
				usesCookies: 'કૂકીઝનો ઉપયોગ કરે છે',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'કૂકી નીતિ',
		privacyPolicy: 'ગોપનીયતા નીતિ',
		termsOfService: 'સેવાની શરતો',
	},
	optOut: {
		action: 'ઓપ્ટ આઉટ કરો',
		done: 'પૂર્ણ',
		headingAll: 'તમારી વ્યક્તિગત માહિતીનું વેચાણ અને શેરિંગ તથા લક્ષિત જાહેરાત',
		headingSaleAndShare: 'તમારી વ્યક્તિગત માહિતીનું વેચાણ અને શેરિંગ',
		headingSaleAndTargetedAds: 'તમારી વ્યક્તિગત માહિતીનું વેચાણ અને લક્ષિત જાહેરાત',
		lockedByAccount:
			'તમારા ખાતાએ ઓપ્ટ-આઉટ કર્યું છે, અને તમે સાઇન ઇન કર્યા પછી આ બદલી શકો છો.',
		lockedByGpc:
			'તમારા બ્રાઉઝરનું Global Privacy Control સિગ્નલ ચાલુ છે, તેથી આ બંધ રહે છે.',
		notOptedOut: 'તમે આ બ્રાઉઝર પર ઓપ્ટ આઉટ કર્યું નથી.',
		optInCancel: 'ઑપ્ટ-આઉટ રહો',
		optInConfirm: 'ફરીથી ઑપ્ટ-ઇન કરો',
		optInDescription: 'પુષ્ટિ કરવાથી આ બ્રાઉઝર પર તમારું ઑપ્ટ-આઉટ સમાપ્ત થાય છે.',
		optInDescriptionWithRights:
			'પુષ્ટિ કરવાથી આ બ્રાઉઝર પર {rights} માંથી તમારું ઑપ્ટ-આઉટ સમાપ્ત થાય છે.',
		optInLink: 'ફરીથી ઑપ્ટ-ઇન કરો…',
		optInTitle: 'શું ફરીથી ઑપ્ટ-ઇન કરવું છે?',
		receiptAccount: 'તમે આ બ્રાઉઝર અને તમારા ખાતામાં ઑપ્ટ-આઉટ કર્યું છે.',
		receiptAccountWithRights:
			'તમે આ બ્રાઉઝર અને તમારા ખાતામાં {rights} માંથી ઑપ્ટ-આઉટ કર્યું છે.',
		receiptBrowser: 'તમે આ બ્રાઉઝરમાં ઑપ્ટ-આઉટ કર્યું છે.',
		receiptBrowserWithRights: 'તમે આ બ્રાઉઝરમાં {rights} માંથી ઑપ્ટ-આઉટ કર્યું છે.',
		recordedLabel: 'નોંધાયેલ',
		referenceLabel: 'સંદર્ભ',
		rightsAll: 'વેચાણ, શેરિંગ અને લક્ષિત જાહેરાત',
		rightsSaleAndShare: 'વેચાણ અને શેરિંગ',
		rightsSaleAndTargetedAds: 'વેચાણ અને લક્ષિત જાહેરાત',
		statusRequest: 'ઓપ્ટ-આઉટ વિનંતી માન્ય રાખવામાં આવી',
		statusSignal: 'ઓપ્ટ-આઉટ પસંદગી સિગ્નલ માન્ય રાખવામાં આવ્યું',
	},
	privacyChoices: {
		acceptAll: 'બધું સ્વીકારો',
		advertisingFollowsSale: 'જાહેરાત ઉપરની તમારી પસંદગી મુજબ ચાલે છે.',
		advertisingTitle: 'જાહેરાત',
		allow: 'મંજૂરી આપો',
		alwaysOn: 'હંમેશા ચાલુ',
		announceChoicesSaved: 'પસંદગીઓ સાચવવામાં આવી.',
		announceOptionalOff: 'વૈકલ્પિક ઉપયોગો બંધ કરવામાં આવ્યા.',
		announceSaved: '{message} સાચવ્યું.',
		askAll: 'લક્ષિત જાહેરાતો માટે પણ, તમારી વ્યક્તિગત માહિતી વેચી કે શેર કરી',
		askSaleAndShare: 'તમારી વ્યક્તિગત માહિતી વેચી કે શેર કરી',
		askSaleAndTargetedAds: 'તમારી વ્યક્તિગત માહિતી વેચી કે લક્ષિત જાહેરાતો માટે વાપરી',
		bannerAllowedRightsOff:
			'વૈકલ્પિક કૂકીઝને મંજૂરી આપી. {rights} બંધ રહેશે. તમે આને “તમારી ગોપનીયતા પસંદગીઓ”માં બદલી શકો છો.',
		bannerAllowedRightsOffGpc:
			'વૈકલ્પિક કૂકીઝને મંજૂરી આપી. તમારા Global Privacy Control સિગ્નલને કારણે {rights} બંધ રહેશે. તમે આને “તમારી ગોપનીયતા પસંદગીઓ”માં બદલી શકો છો.',
		bannerRejected:
			'વૈકલ્પિક કૂકીઝ નકારી. તમે આને “તમારી ગોપનીયતા પસંદગીઓ”માં બદલી શકો છો.',
		barDescription:
			'અમે તમારા અનુભવને સુધારવા અને ટ્રાફિકનું વિશ્લેષણ કરવા માટે કૂકીઝનો ઉપયોગ કરીએ છીએ.',
		businessFallback: 'આ સાઇટ',
		choiceRecorded: 'પસંદગી નોંધાઈ.',
		choicesSaved: 'પસંદગીઓ સાચવી. તમે તેમને “તમારી ગોપનીયતા પસંદગીઓ”માં બદલી શકો છો.',
		choose: 'પસંદ કરો',
		chooseWhatToAllow: 'શેની મંજૂરી આપવી તે પસંદ કરો',
		close: 'બંધ કરો',
		confirm: 'પુષ્ટિ કરો',
		confirmDescriptionOptIn:
			'{business} {rights} શકશે. તમે આ કોઈપણ સમયે બદલી શકો છો.',
		confirmDescriptionOptOut:
			'{business} {rights} શકશે. તમે કોઈપણ સમયે ફરીથી ઓપ્ટ આઉટ કરી શકો છો.',
		confirmKeepOptedOut: 'ઑપ્ટ-આઉટ રહો',
		confirmOptBackIn: 'પુષ્ટિ કરો કે તમે ફરીથી સંમતિ આપવા માંગો છો.',
		confirmTitleOptIn: '{rights}ને મંજૂરી આપવી છે?',
		confirmTitleOptOut: '{rights}ને ફરીથી મંજૂરી આપવી છે?',
		copyFailed: 'કૉપિ થઈ શક્યું નહીં. તમારો સંદર્ભ પસંદ કરીને કૉપિ કરો:',
		copyFailedAnnouncement: 'કૉપિ થઈ શક્યું નહીં. તમારો સંપૂર્ણ સંદર્ભ રસીદમાં બતાવ્યો છે.',
		copyReference: 'સંદર્ભ કૉપિ કરો',
		dialogIntro: 'તમારી પસંદગીઓ તરત જ લાગુ થાય છે.',
		dialogTitle: 'તમારી ગોપનીયતા પસંદગીઓ',
		done: 'પૂર્ણ',
		dontAllow: 'મંજૂરી ન આપો',
		euDialogIntro:
			'{business} કઈ વૈકલ્પિક કૂકીઝનો ઉપયોગ કરી શકે તે પસંદ કરો. તમે ચાલુ ન કરો ત્યાં સુધી વૈકલ્પિક કૂકીઝ બંધ રહે છે.',
		euDialogTitle: 'ગોપનીયતા સેટિંગ્સ',
		gpcNote:
			'તમારા બ્રાઉઝરે Global Privacy Control સિગ્નલ મોકલ્યું છે, તેથી {business} {scope} {rights}. સિગ્નલ ચાલુ હોય ત્યાં સુધી “મંજૂરી આપો” વિકલ્પ ઉપલબ્ધ નથી.',
		justNow: 'હમણાં જ',
		needsGuardian: 'માતા-પિતા અથવા વાલીની જરૂર છે',
		nestedSheetNote: 'તમે ગોપનીયતા સેટિંગ્સમાં સાચવો ત્યારે ફેરફારો લાગુ થાય છે.',
		notAvailableHere: 'તમારા સ્થાન પર ઉપલબ્ધ નથી.',
		noticeBarDescription:
			'અમે આ સાઇટ ચલાવવા, ટ્રાફિક માપવા અને જાહેરાતોને વ્યક્તિગત બનાવવા માટે કૂકીઝનો ઉપયોગ કરીએ છીએ. તમે કોઈપણ સમયે ઓપ્ટ આઉટ કરી શકો છો.',
		noticeBarDescriptionGpc:
			'અમે આ સાઇટ ચલાવવા અને ટ્રાફિક માપવા માટે કૂકીઝનો ઉપયોગ કરીએ છીએ. તમારા Global Privacy Control સિગ્નલને માન્ય રાખવામાં આવ્યું છે.',
		noticeGpcHonored:
			'તમારા બ્રાઉઝરના Global Privacy Control સિગ્નલને માન્ય રાખવામાં આવી રહ્યું છે.',
		noticeRightsAction: 'મારો ડેટા વેચશો કે શેર કરશો નહીં',
		nudge: 'પહેલા બેમાંથી એક બટન પસંદ કરો.',
		offBecauseOptedOut: 'તમે નાપસંદ કર્યું હોવાથી બંધ છે.',
		optInBarDescription:
			'{business} વૈકલ્પિક કૂકીઝનો ઉપયોગ કરતાં અથવા {rights} પહેલાં તમને પૂછે છે.',
		optInDescription:
			'તમારી મંજૂરી મળે તો, {business} વેબસાઇટની સુવિધાઓ અને એનાલિટિક્સ માટે વૈકલ્પિક કૂકીઝનો ઉપયોગ કરશે અને {rights} શકશે. તમે મંજૂરી ન આપો ત્યાં સુધી કંઈ ચાલુ થતું નથી.',
		optInTitle: 'તમારી ગોપનીયતા પસંદગીઓ',
		optOutOption: 'ઓપ્ટ આઉટ કરો',
		panelExpanded: 'વધુ વિકલ્પો બતાવ્યા.',
		policyColumn: 'ગોપનીયતા નીતિ',
		preferencesClose: 'પસંદગીઓ બંધ કરો',
		preferencesOnCount: '{count} ચાલુ',
		preferencesSheetIntro: 'ફેરફારો તરત જ લાગુ થાય છે.',
		preferencesSummary: 'સાઇટની સુવિધાઓ અને એનાલિટિક્સ',
		preferencesTitle: 'પસંદગીઓ',
		privacyLinks: 'ગોપનીયતા લિંક્સ',
		purposeColumn: 'હેતુ',
		receiptAllowed: '{rights}ને મંજૂરી આપી',
		receiptDetails: 'વિગતો',
		receiptFromGpc: 'તમારા Global Privacy Control સિગ્નલ પરથી',
		receiptLive:
			'આ બ્રાઉઝરના Global Privacy Control સિગ્નલને માન્ય રાખવામાં આવી રહ્યું છે',
		receiptLiveDetail: 'દરેક મુલાકાત વખતે તમારા બ્રાઉઝરમાંથી વાંચવામાં આવે છે.',
		receiptOptedOut: '{rights} માંથી ઓપ્ટ આઉટ કર્યું',
		receiptRecorded: 'નોંધાયેલ: {date}',
		receiptReference: 'સંદર્ભ',
		receiptSavedAccount: 'તમારા ખાતામાં સાચવ્યું · {date}',
		receiptSavedBrowser: 'આ બ્રાઉઝર માટે સાચવ્યું · {date}',
		receiptScopeAccount: 'આ બ્રાઉઝર અને તમારા {business} ખાતા પર લાગુ થાય છે.',
		receiptScopeAccountUnnamed: 'આ બ્રાઉઝર અને તમારા ખાતા પર લાગુ થાય છે.',
		receiptScopeBrowser:
			'આ બ્રાઉઝર પર લાગુ થાય છે. તમારા ખાતા પર પણ લાગુ કરવા માટે સાઇન ઇન કરો.',
		receiptViaGpc: 'Global Privacy Control સિગ્નલ',
		referenceCopied: 'સંદર્ભ કૉપિ કર્યો.',
		refuseAll:
			'તમારી વ્યક્તિગત માહિતી વેચશે કે શેર કરશે નહીં, અને લક્ષિત જાહેરાતો માટે તેનો ઉપયોગ કરશે નહીં',
		refuseSaleAndShare: 'તમારી વ્યક્તિગત માહિતી વેચશે કે શેર કરશે નહીં',
		refuseSaleAndTargetedAds:
			'તમારી વ્યક્તિગત માહિતી વેચશે નહીં કે લક્ષિત જાહેરાતો માટે તેનો ઉપયોગ કરશે નહીં',
		rejectAll: 'બધું નકારો',
		requestHonored: 'વિનંતી સ્વીકારવામાં આવી',
		rightsAllowed: '{rights}ને મંજૂરી આપી.',
		rightsNotAllowed: '{rights}ને મંજૂરી આપી નથી.',
		rightsOptedOut: '{rights} માંથી ઓપ્ટ આઉટ કર્યું.',
		saleAllowed: '{business} {rights} શકે છે.',
		saleGroupOptIn: '{rights}ને મંજૂરી આપો',
		saleGroupSaleAndTargetedAds:
			'મારા વ્યક્તિગત ડેટાના વેચાણ અને લક્ષિત જાહેરાતમાંથી ઓપ્ટ આઉટ કરો',
		saleOffByDefault:
			'ડિફૉલ્ટ રૂપે બંધ. તમે મંજૂરી ન આપો ત્યાં સુધી {business} {rights}.',
		saleRefused: '{business} {scope} {rights}.',
		saveChoices: 'પસંદગીઓ સાચવો',
		saveInSettings: 'તમારી પસંદગીઓ ગોપનીયતા સેટિંગ્સમાં સાચવો',
		savedAutomatically: 'આપમેળે સાચવ્યું',
		savedCue: 'સાચવ્યું',
		scopeAccount: 'આ બ્રાઉઝર પર કે તમારા {business} ખાતા માટે',
		scopeAccountUnnamed: 'આ બ્રાઉઝર પર કે તમારા ખાતા માટે',
		scopeBrowser: 'આ બ્રાઉઝર પર',
		shortAll: 'જાહેરાતો માટે તમારો ડેટા વેચતાં કે શેર કરતાં',
		shortSaleAndShare: 'તમારો ડેટા વેચતાં કે શેર કરતાં',
		shortSaleAndTargetedAds: 'તમારો ડેટા વેચતાં કે જાહેરાતો માટે વાપરતાં',
		staleView: 'આ ખોલ્યા પછી એક પસંદગી બદલાઈ છે. સમીક્ષા કરો અને ફરીથી સાચવો.',
		stateOff: 'બંધ',
		stateOn: 'ચાલુ',
		switchColumn: 'ચાલુ',
		switchedOff: '{name} બંધ.',
		switchedOn: '{name} ચાલુ.',
		titleAll: 'વેચાણ, શેરિંગ અને લક્ષિત જાહેરાત',
		titleSaleAndShare: 'વેચાણ અને શેરિંગ',
		titleSaleAndTargetedAds: 'વેચાણ અને લક્ષિત જાહેરાત',
		vendorColumn: 'વિક્રેતા',
		vendorPolicy: '{vendor}ની ગોપનીયતા નીતિ',
		vendorsClose: '{category}ના વિક્રેતાઓ બંધ કરો',
		vendorsFor: '{category} માટે',
		vendorsHide: '{count} વિક્રેતાઓ છુપાવો',
		vendorsHideOne: '1 વિક્રેતા છુપાવો',
		vendorsOnCount: '{count} ચાલુ',
		vendorsTable: '{category}ના વિક્રેતાઓ',
		vendorsView: '{count} વિક્રેતાઓ જુઓ',
		vendorsViewOne: '1 વિક્રેતા જુઓ',
		yourChoices: 'તમારી પસંદગીઓ',
		yourRights: 'તમારા અધિકારો',
	},
	rights: {
		californiaPrivacyChoices: 'તમારી કેલિફોર્નિયા ગોપનીયતા પસંદગીઓ',
		optOut: 'મારો ડેટા વેચશો કે શેર કરશો નહીં',
		preferences: 'પસંદગીઓ મેનેજ કરો',
		privacyChoices: 'તમારી ગોપનીયતા પસંદગીઓ',
	},
};

export default translations;
