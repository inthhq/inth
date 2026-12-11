import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'אַלץ אָננעמען',
		acknowledge: 'פֿאַרשטאַנען',
		close: 'פֿאַרמאַכן',
		customize: 'צופּאַסן',
		dismiss: 'באַהאַלטן',
		opensInNewTab: 'עפֿנט זיך אין אַ נײַעם טאַב',
		rejectAll: 'אַלץ אָפּװאַרפֿן',
		save: 'אײַנשטעלונגען אױפֿהיטן',
		securedBy: 'הסכּמה דורך',
	},
	consentGate: {
		actionButton: 'אַקטיװירן הסכּמה פֿאַר {category}',
		error: 'מע האָט נישט געקענט לאָדן דעם אינהאַלט.',
		loading: 'דער אינהאַלט לאָדט זיך…',
		policyBlocked:
			'דער אינהאַלט איז נישט צוגענגלעך לױט די הסכּמה־כּללים אין אײַער געגנט.',
		title: 'גיט הסכּמה פֿאַר {category} כּדי צו זען דעם אינהאַלט.',
	},
	consentManagerDialog: {
		description:
			'פּאַסט דאָ צו אײַערע פּריװאַטקײט־אײַנשטעלונגען. איר קענט אױסקלײַבן װעלכע סאָרטן קוקיס און נאָכשפּיר־טעכנאָלאָגיעס איר דערלױבט.',
		title: 'פּריװאַטקײט־אײַנשטעלונגען',
		vendors: {
			disabledByCategory: 'שאַלט אײַן די דאָזיקע קאַטעגאָריע כּדי אױסצוקלײַבן פֿירמעס.',
			privacyPolicy: 'פּריװאַטקײט־כּללים',
			switchLabel: 'דערלױבן {vendor}',
			title: 'פֿירמעס ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'די דאָזיקע קוקיס העלפֿן אונדז פֿאַרשטײן װי באַזוכער ניצן די װעבזײַט, און זי פֿאַרבעסערן.',
			title: 'אַנאַליז',
		},
		experience: {
			description:
				'די דאָזיקע קוקיס העלפֿן אונדז געבן אַ בעסערע באַניצער־דערפֿאַרונג און אױספּרוּװן נײַע פֿונקציעס.',
			title: 'דערפֿאַרונג',
		},
		functionality: {
			description:
				'די דאָזיקע קוקיס מאַכן מעגלעך נאָך פֿונקציעס און לאָזן צופּאַסן די װעבזײַט פֿאַר אײַך.',
			title: 'פֿונקציאָנאַליטעט',
		},
		marketing: {
			description:
				'די דאָזיקע קוקיס װערן גענוצט צו װײַזן פּאַסיקע רעקלאַמעס און מעסטן װי װירקזאַם זײ זײַנען.',
			title: 'מאַרקעטינג',
		},
		necessary: {
			description:
				'די דאָזיקע קוקיס זײַנען נײטיק כּדי די װעבזײַט זאָל אַרבעטן װי געהעריק, און מע קען זײ נישט אָפּשטעלן.',
			title: 'שטרענג נײטיק',
		},
	},
	cookieBanner: {
		description:
			'די װעבזײַט ניצט קוקיס כּדי צו פֿאַרבעסערן אײַער דערפֿאַרונג, אַנאַליזירן די באַזוכן אױף דער װעבזײַט, און װײַזן אינהאַלט צוגעפּאַסט פֿאַר אײַך.',
		noticeDescription:
			'מיר ניצן קוקיס און ענלעכע טעכנאָלאָגיעס כּדי צו פֿירן די װעבזײַט, מעסטן די באַזוכן, און צופּאַסן אינהאַלט און רעקלאַמעס. איר קענט זיך אָפּזאָגן אָדער ענדערן אײַערע אײַנשטעלונגען צו יעדער צײַט.',
		noticeTitle: 'פּריװאַטקײט־מעלדונג',
		title: 'אײַער פּריװאַטקײט איז אונדז װיכטיק',
	},
	iab: {
		app: {
			consentStorage:
				'אײַערע ברירות װערן אױפֿגעהיט אױף דעם מכשיר, אינעם נאָרמאַלן אײַנשטעלונג־אױפֿהאַלט פֿון דער אַפּ אונטער IABTCF־שליסלען, פֿאַר ביז {days} טעג. די אױפֿהיט־צײַט באַנײַט זיך װען איר דערהײַנטיקט אײַערע ברירות.',
			description:
				'מיר און אונדזערע שותּפֿים ({partnerCount}) היטן אױף און/אָדער לײענען אינפֿאָרמאַציע אױף אײַער מכשיר, און באַאַרבעטן פּערזענלעכע דאַטן, װי אײנציקאַרטיקע קענצײכנס און דאַטן װעגן אײַער בלעטערן, פֿאַר דער אַפּ, פֿאַר די פֿאָלגנדיקע צװעקן:',
			legitimateInterestExplanation:
				'טײל שותּפֿים באַאַרבעטן פּערזענלעכע דאַטן, װי אײנציקאַרטיקע קענצײכנס און דאַטן װעגן אײַער בלעטערן, אױפֿן יסוד פֿון זײער לעגיטימען אינטערעס, אַנשטאָט צו בעטן אײַער הסכּמה. דאָס גילט נאָר פֿאַר דער אַפּ. איר האָט דאָס רעכט זיך קעגנצושטעלן דעם באַאַרבעטן פֿאַר יעדן צװעק און יעדן שותּף.',
			scopeServiceSpecific:
				'אײַער הסכּמה גילט נאָר פֿאַר דער אַפּ, און װעט נישט װירקן אױף אַנדערע דינסטן.',
			withdraw:
				'איר קענט צו יעדער צײַט ענדערן אײַערע ברירות אָדער צוריקנעמען אײַער הסכּמה אין די פּריװאַטקײט־אײַנשטעלונגען פֿון דער אַפּ.',
		},
		banner: {
			andMore: 'און נאָך {count}...',
			description:
				'מיר און אונדזערע שותּפֿים ({partnerCount}) היטן אױף און/אָדער לײענען אינפֿאָרמאַציע אױף אײַער מכשיר, און באַאַרבעטן פּערזענלעכע דאַטן, װי אײנציקאַרטיקע קענצײכנס און דאַטן װעגן אײַער בלעטערן, פֿאַר דער װעבזײַט, פֿאַר די פֿאָלגנדיקע צװעקן:',
			legitimateInterestNotice:
				'טײל שותּפֿים טענהן אַ לעגיטימען אינטערעס צו באַאַרבעטן אײַערע דאַטן. איר האָט דאָס רעכט זיך קעגנצושטעלן דעם באַאַרבעטן, צופּאַסן אײַערע ברירות, און צוריקנעמען אײַער הסכּמה צו יעדער צײַט.',
			partnersLink: 'שותּפֿים ({count})',
			scopeGroup:
				'אײַער ברירה גילט פֿאַר אַלע אונדזערע װעבזײַטן אין דער דאָזיקער גרופּע.',
			scopeServiceSpecific:
				'אײַער הסכּמה גילט נאָר פֿאַר דער װעבזײַט, און װעט נישט װירקן אױף אַנדערע דינסטן.',
			title: 'פּריװאַטקײט־אײַנשטעלונגען',
		},
		common: {
			acceptAll: 'אַלץ אָננעמען',
			alwaysOn: 'שטענדיק אָן',
			clearSelection: 'אױסמעקן',
			customPartner: 'אײגענער שותּף, נישט רעגיסטרירט בײַ IAB',
			customize: 'צופּאַסן',
			loadError: 'מע קען נישט לאָדן די באַשטימונגען.',
			loading: 'לאָדט זיך...',
			rejectAll: 'אַלץ אָפּװאַרפֿן',
			retry: 'פּרוּװט נאָך אַ מאָל',
			saveSettings: 'אײַנשטעלונגען אױפֿהיטן',
			showingSelectedVendor: 'מע װײַזט די אױסגעקליבענע פֿירמע',
		},
		preferenceCenter: {
			description:
				'פּאַסט דאָ צו אײַערע פּריװאַטקײט־אײַנשטעלונגען. איר קענט אױסקלײַבן װעלכע סאָרטן קוקיס און נאָכשפּיר־טעכנאָלאָגיעס איר דערלױבט.',
			features: {
				description:
					'די דאָזיקע מיטלען פֿון באַאַרבעטן מעג מען ניצן נאָר פֿאַר אײן אָדער מער צװעקן, װאָס פֿאַר זײ גיט מען אײַך אַ ברירה אין דער דאָזיקער מעלדונג.',
				title: 'אײגנשאַפֿטן',
			},
			footer: {
				consentStorage:
					'די הסכּמה־אײַנשטעלונגען װערן אױפֿגעהיט אין אַ קוקי מיטן נאָמען "euconsent-v2" פֿאַר {days} טעג. די אױפֿהיט־צײַט קען זיך באַנײַען װען איר דערהײַנטיקט אײַערע אײַנשטעלונגען.',
			},
			purposeItem: {
				examples: 'בײַשפּילן',
				legitimateInterest: 'לעגיטימער אינטערעס',
				objectButton: 'זיך קעגנשטעלן',
				objected: 'קעגנגעשטעלט',
				partners: 'שותּפֿים: {count}',
				partnersUsingPurpose: 'שותּפֿים װאָס ניצן דעם צװעק',
				rightToObject:
					'איר האָט דאָס רעכט זיך קעגנצושטעלן דעם באַאַרבעטן אױפֿן יסוד פֿון לעגיטימען אינטערעס.',
				vendorsUseLegitimateInterest:
					'פֿירמעס װאָס טענהן אַ לעגיטימען אינטערעס: {count}',
				withYourPermission: 'מיט אײַער דערלױבעניש',
			},
			specialPurposes: {
				title: 'נײטיקע פֿונקציעס (פֿאַרלאַנגט)',
				tooltip:
					'די דאָזיקע זײַנען נײטיק כּדי די װעבזײַט זאָל אַרבעטן און זײַן זיכער. לױט IAB TCF קענט איר זיך נישט קעגנשטעלן די דאָזיקע ספּעציעלע צװעקן.',
			},
			tabs: {
				purposes: 'צװעקן',
				vendors: 'פֿירמעס',
			},
			title: 'פּריװאַטקײט־אײַנשטעלונגען',
			vendorList: {
				adTechProvidersHeading: 'רעקלאַמע־טעכנאָלאָגיע פֿירמעס פֿון Google',
				adTechProvidersNotice:
					'Google אַרבעט מיט די דאָזיקע רעקלאַמע־טעכנאָלאָגיע פֿירמעס אױסערן ראַם פֿון IAB. אײַער הסכּמה דערגרײכט אַ פֿירמע נאָר אױב איר שאַלט זי אײַן, און דערלױבט אױך אױפֿהיטן אױף אײַער מכשיר און רעקלאַמעס צוגעפּאַסט פֿאַר אײַך.',
				consentCount: '{count} מיט צושטימונג',
				consentFor: 'הסכּמה פֿאַר {name}',
				customVendorsHeading: 'אײגענע שותּפֿים',
				customVendorsNotice:
					'די דאָזיקע זײַנען אײגענע שותּפֿים װאָס זײַנען נישט רעגיסטרירט בײַם IAB ראַם פֿאַר דורכזיכטיקײט און הסכּמה (TCF). זײ באַאַרבעטן דאַטן לױט אײַער הסכּמה, און זײערע פּריװאַטקײט־כּללים קענען זיך אונטערשײדן פֿון די כּללים פֿון פֿירמעס װאָס זײַנען רעגיסטרירט בײַ IAB.',
				dataCategories: 'דאַטן־קאַטעגאָריעס',
				dataCategoryFallback: 'דאַטן־קאַטעגאָריע {id}',
				features: 'אײגנשאַפֿטן',
				iabVendorsHeading: 'פֿירמעס רעגיסטרירט בײַ IAB',
				iabVendorsNotice:
					'די דאָזיקע שותּפֿים זײַנען רעגיסטרירט בײַם IAB ראַם פֿאַר דורכזיכטיקײט און הסכּמה (TCF), אַן אינדוסטריע־סטאַנדאַרט פֿאַר פֿירן הסכּמה',
				legitimateInterest: 'לעגיטימער אינטערעס',
				legitimateInterestCount: 'לעגיטימער אינטערעס: {count}',
				maxAge: 'מאַקסימאַלע דױער אין טעג: {days}',
				maxAgeRefreshes: '(באַנײַט זיך)',
				noVendorsFound:
					'מע האָט נישט געפֿונען קײן פֿירמעס װאָס שטימען מיט "{searchTerm}"',
				nonCookieAccess: 'צוטריט אָן קוקיס',
				partnerCount: 'שותּפֿים: {count}',
				partnerPlural: 'שותּפֿים',
				partnerSingular: 'שותּף',
				privacyPolicy: 'פּריװאַטקײט־כּללים',
				purposeCount: 'צװעקן: {count}',
				purposeFallback: 'צװעק {id}',
				purposes: 'צװעקן',
				requiredNotice:
					'נײטיק כּדי די װעבזײַט זאָל אַרבעטן, מע קען עס נישט אָפּשטעלן',
				retainedDays: 'אױפֿגעהיט פֿאַר אַ צאָל טעג: {days}',
				retention: 'אױפֿהיט־צײַט אין טעג: {days}',
				search: 'זוכן פֿירמעס...',
				showMorePartners: 'װײַזן מער שותּפֿים',
				showingCount: '{filtered} פֿון {total} פֿירמעס',
				specialFeatures: 'ספּעציעלע אײגנשאַפֿטן',
				specialPurposes: 'ספּעציעלע צװעקן',
				storageDisclosure: 'אינפֿאָרמאַציע װעגן אױפֿהיטן',
				usesCookies: 'ניצט קוקיס',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'קוקיס־כּללים',
		privacyPolicy: 'פּריװאַטקײט־כּללים',
		termsOfService: 'באַניץ־באַדינגונגען',
	},
	optOut: {
		action: 'אָפּזאָגן',
		done: 'פֿאַרטיק',
		headingAll:
			'פֿאַרקויף און טיילן פֿון אײַערע פּערזענלעכע אינפֿאָרמאַציע און געצילטע רעקלאַמע',
		headingSaleAndShare: 'פֿאַרקויף און טיילן פֿון אײַערע פּערזענלעכע אינפֿאָרמאַציע',
		headingSaleAndTargetedAds:
			'פֿאַרקויף פֿון אײַערע פּערזענלעכע אינפֿאָרמאַציע און געצילטע רעקלאַמע',
		lockedByAccount:
			'אײַער קאָנטע האָט זיך אָפּגעזאָגט, און איר קענט דאָס ענדערן נאָך אַרײַנשרייבן.',
		lockedByGpc:
			'דער Global Privacy Control סיגנאַל פֿון אײַער בלעטערער איז אָן, אַזוי בלײַבט דאָס אויס.',
		notOptedOut: 'איר האָט זיך נישט אָפּגעזאָגט אויף דעם בלעטערער.',
		optInCancel: 'בלײַבן אָפּגעזאָגט',
		optInConfirm: 'ווידער אײַנשטימען',
		optInDescription: 'באַשטעטיקן ענדיקט דײַן אָפּזאָג אויף דעם בלעטערער.',
		optInDescriptionWithRights:
			'באַשטעטיקן ענדיקט דײַן אָפּזאָג פֿון {rights} אויף דעם בלעטערער.',
		optInLink: 'ווידער אײַנשטימען…',
		optInTitle: 'ווידער אײַנשטימען?',
		receiptAccount: 'איר זענט אָפּגעזאָגט אין דעם בלעטערער און אין אייער קאָנטע.',
		receiptAccountWithRights:
			'איר זענט אָפּגעזאָגט פֿון {rights} אין דעם בלעטערער און אין אייער קאָנטע.',
		receiptBrowser: 'איר זענט אָפּגעזאָגט אין דעם בלעטערער.',
		receiptBrowserWithRights:
			'איר זענט אָפּגעזאָגט פֿון {rights} אין דעם בלעטערער.',
		recordedLabel: 'פֿאַרשריבן',
		referenceLabel: 'רעפֿערענץ',
		rightsAll: 'פֿאַרקויף, טיילן און געצילטע רעקלאַמע',
		rightsSaleAndShare: 'פֿאַרקויף און טיילן',
		rightsSaleAndTargetedAds: 'פֿאַרקויף און געצילטע רעקלאַמע',
		statusRequest: 'אָפּזאָג־בקשה אָנגענומען',
		statusSignal: 'אָפּזאָג־פּרעפֿערענץ סיגנאַל אָנגענומען',
	},
	privacyChoices: {
		acceptAll: 'אַלץ אָננעמען',
		advertisingFollowsSale: 'רעקלאַמע גײט נאָך אײַער אױסװאַל אױבן.',
		advertisingTitle: 'רעקלאַמע',
		allow: 'דערלױבן',
		alwaysOn: 'שטענדיק אָן',
		announceChoicesSaved: 'ברירות אױפֿגעהיט.',
		announceOptionalOff: 'אָפּציאָנעלע באַניצן אױסגעלאָשן.',
		announceSaved: '{message} אױפֿגעהיט.',
		askAll:
			'פֿאַרקױפֿן אָדער טײלן אײַערע פּערזענלעכע אינפֿאָרמאַציע, אױך פֿאַר געצילטע רעקלאַמע',
		askSaleAndShare: 'פֿאַרקױפֿן אָדער טײלן אײַערע פּערזענלעכע אינפֿאָרמאַציע',
		askSaleAndTargetedAds:
			'פֿאַרקױפֿן אײַערע פּערזענלעכע אינפֿאָרמאַציע אָדער זי ניצן פֿאַר געצילטע רעקלאַמע',
		bannerAllowedRightsOff:
			'אָפּציאָנעלע קוקיס זענען דערלױבט. {rights} בלײַבן אױס. איר קענט דאָס ענדערן אין „אײַערע פּריוואַטקײט־אױסוואַלן“.',
		bannerAllowedRightsOffGpc:
			'אָפּציאָנעלע קוקיס זענען דערלױבט. {rights} בלײַבן אױס צוליב אײַער Global Privacy Control סיגנאַל. איר קענט דאָס ענדערן אין „אײַערע פּריוואַטקײט־אױסוואַלן“.',
		bannerRejected:
			'אָפּציאָנעלע קוקיס זענען אָפּגעװאָרפֿן. איר קענט דאָס ענדערן אין „אײַערע פּריוואַטקײט־אױסוואַלן“.',
		barDescription:
			'מיר ניצן קוקיס כּדי צו פֿאַרבעסערן אײַער דערפֿאַרונג און אַנאַליזירן די באַזוכן.',
		businessFallback: 'די װעבזײַט',
		choiceRecorded: 'אױסװאַל פֿאַרשריבן.',
		choicesSaved:
			'אױסװאַלן אױפֿגעהיט. איר קענט זײ ענדערן אין „אײַערע פּריוואַטקײט־אױסוואַלן“.',
		choose: 'אױסקלײַבן',
		chooseWhatToAllow: 'אױסקלײַבן װאָס צו דערלױבן',
		close: 'פֿאַרמאַכן',
		confirm: 'באַשטעטיקן',
		confirmDescriptionOptIn:
			'{business} װעט מעגן {rights}. איר קענט דאָס ענדערן צו יעדער צײַט.',
		confirmDescriptionOptOut:
			'{business} װעט מעגן {rights}. איר קענט זיך װידער אָפּזאָגן צו יעדער צײַט.',
		confirmKeepOptedOut: 'בלײַבן אָפּגעזאָגט',
		confirmOptBackIn: 'באַשטעטיקט אַז איר װילט זיך װידער אײַנשרײַבן.',
		confirmTitleOptIn: 'דערלױבן {rights}?',
		confirmTitleOptOut: 'װידער דערלױבן {rights}?',
		copyFailed: 'נישט געלונגען צו קאָפּירן. צײכנט אָן און קאָפּירט אײַער רעפֿערענץ:',
		copyFailedAnnouncement:
			'נישט געלונגען צו קאָפּירן. אײַער פֿולע רעפֿערענץ װערט געװיזן אין דער באַשטעטיקונג.',
		copyReference: 'קאָפּירן רעפֿערענץ',
		dialogIntro: 'אײַערע אױסװאַלן װירקן תּיכּף.',
		dialogTitle: 'אײַערע פּריוואַטקײט־אױסוואַלן',
		done: 'פֿאַרטיק',
		dontAllow: 'נישט דערלױבן',
		euDialogIntro:
			'קלײַבט אױס װעלכע אָפּציאָנעלע קוקיס {business} מעג ניצן. אָפּציאָנעלע קוקיס בלײַבן אױס סײַדן איר שאַלט זײ אײַן.',
		euDialogTitle: 'פּריװאַטקײט־אײַנשטעלונגען',
		gpcNote:
			'אײַער בלעטערער האָט געשיקט אַ Global Privacy Control סיגנאַל, אַזױ אַז {business} {rights} {scope}. „דערלױבן“ איז נישט צו באַקומען בעת דער סיגנאַל איז אָן.',
		justNow: 'נאָר װאָס',
		needsGuardian: 'דאַרף אַ טאַטע־מאַמע אָדער אַפּוטרופּוס',
		nestedSheetNote:
			'ענדערונגען װירקן װען איר היט זײ אױף אין פּריװאַטקײט־אײַנשטעלונגען.',
		notAvailableHere: 'נישט פֿאַראַן װוּ איר זענט.',
		noticeBarDescription:
			'מיר ניצן קוקיס כּדי צו פֿירן די װעבזײַט, מעסטן די באַזוכן און צופּאַסן רעקלאַמעס. איר קענט זיך אָפּזאָגן צו יעדער צײַט.',
		noticeBarDescriptionGpc:
			'מיר ניצן קוקיס כּדי צו פֿירן די װעבזײַט און מעסטן די באַזוכן. אײַער Global Privacy Control סיגנאַל װערט רעספּעקטירט.',
		noticeGpcHonored:
			'דער Global Privacy Control סיגנאַל פֿון אײַער בלעטערער װערט רעספּעקטירט.',
		noticeRightsAction: 'נישט פֿאַרקױפֿן און נישט טײלן מײַנע דאַטן',
		nudge: 'קלײַבט פֿריִער אױס אײנעם פֿון די צװײ קנעפּלעך.',
		offBecauseOptedOut: 'אױסגעלאָשן װײַל איר האָט זיך אָפּגעזאָגט.',
		optInBarDescription:
			'{business} פֿרעגט אײַך פֿאַרן ניצן אָפּציאָנעלע קוקיס אָדער {rights}.',
		optInDescription:
			'מיט אײַער דערלױבעניש װעט {business} ניצן אָפּציאָנעלע קוקיס פֿאַר װעבזײַט־פֿונקציעס און אַנאַליז, און {rights}. גאָרנישט װערט נישט אײַנגעשאַלטן סײַדן איר דערלױבט עס.',
		optInTitle: 'אײַערע פּריוואַטקײט־אױסוואַלן',
		optOutOption: 'אָפּזאָגן',
		panelExpanded: 'מער אָפּציעס װערן געװיזן.',
		policyColumn: 'פּריװאַטקײט־כּללים',
		preferencesClose: 'פֿאַרמאַכן אײַנשטעלונגען',
		preferencesOnCount: '{count} אָן',
		preferencesSheetIntro: 'ענדערונגען װירקן תּיכּף.',
		preferencesSummary: 'װעבזײַט־פֿונקציעס און אַנאַליז',
		preferencesTitle: 'אײַנשטעלונגען',
		privacyLinks: 'פּריװאַטקײט־לינקען',
		purposeColumn: 'צװעק',
		receiptAllowed: 'דערלױבט: {rights}',
		receiptDetails: 'פּרטים',
		receiptFromGpc: 'פֿון אײַער Global Privacy Control סיגנאַל',
		receiptLive: 'מיר רעספּעקטירן Global Privacy Control פֿון דעם בלעטערער',
		receiptLiveDetail: 'געלײענט פֿון אײַער בלעטערער בײַ יעדן באַזוך.',
		receiptOptedOut: 'אָפּגעזאָגט פֿון {rights}',
		receiptRecorded: 'פֿאַרשריבן {date}',
		receiptReference: 'רעפֿערענץ',
		receiptSavedAccount: 'אױפֿגעהיט אין אײַער קאָנטע · {date}',
		receiptSavedBrowser: 'אױפֿגעהיט פֿאַר דעם בלעטערער · {date}',
		receiptScopeAccount: 'גילט פֿאַר דעם בלעטערער און אײַער קאָנטע בײַ {business}.',
		receiptScopeAccountUnnamed: 'גילט פֿאַר דעם בלעטערער און אײַער קאָנטע.',
		receiptScopeBrowser:
			'גילט פֿאַר דעם בלעטערער. שרײַבט זיך אַרײַן כּדי עס זאָל גילטן אױך פֿאַר אײַער קאָנטע.',
		receiptViaGpc: 'Global Privacy Control סיגנאַל',
		referenceCopied: 'רעפֿערענץ קאָפּירט.',
		refuseAll:
			'װעט נישט פֿאַרקױפֿן אָדער טײלן אײַערע פּערזענלעכע אינפֿאָרמאַציע און װעט זי נישט ניצן פֿאַר געצילטע רעקלאַמע',
		refuseSaleAndShare:
			'װעט נישט פֿאַרקױפֿן אָדער טײלן אײַערע פּערזענלעכע אינפֿאָרמאַציע',
		refuseSaleAndTargetedAds:
			'װעט נישט פֿאַרקױפֿן אײַערע פּערזענלעכע אינפֿאָרמאַציע און װעט זי נישט ניצן פֿאַר געצילטע רעקלאַמע',
		rejectAll: 'אַלץ אָפּװאַרפֿן',
		requestHonored: 'בקשה אָפּגעהיט',
		rightsAllowed: '{rights}: דערלױבט.',
		rightsNotAllowed: '{rights}: נישט דערלױבט.',
		rightsOptedOut: 'אָפּגעזאָגט פֿון {rights}.',
		saleAllowed: '{business} מעג {rights}.',
		saleGroupOptIn: 'דערלױבן {rights}',
		saleGroupSaleAndTargetedAds:
			'זיך אָפּזאָגן פֿון פֿאַרקױף פֿון מײַנע פּערזענלעכע דאַטן און פֿון געצילטע רעקלאַמע',
		saleOffByDefault:
			'אױס פֿון אָנהײב אָן. {business} {rights} סײַדן איר דערלױבט עס.',
		saleRefused: '{business} {rights} {scope}.',
		saveChoices: 'אױסװאַלן אױפֿהיטן',
		saveInSettings: 'היט אױף אײַערע אױסװאַלן אין פּריװאַטקײט־אײַנשטעלונגען',
		savedAutomatically: 'אױטאָמאַטיש אױפֿגעהיט',
		savedCue: 'אױפֿגעהיט',
		scopeAccount: 'אין דעם בלעטערער אָדער פֿאַר אײַער קאָנטע בײַ {business}',
		scopeAccountUnnamed: 'אין דעם בלעטערער אָדער פֿאַר אײַער קאָנטע',
		scopeBrowser: 'אין דעם בלעטערער',
		shortAll: 'פֿאַרקױפֿן אָדער טײלן אײַערע דאַטן פֿאַר רעקלאַמעס',
		shortSaleAndShare: 'פֿאַרקױפֿן אָדער טײלן אײַערע דאַטן',
		shortSaleAndTargetedAds: 'פֿאַרקױפֿן אײַערע דאַטן אָדער זײ ניצן פֿאַר רעקלאַמעס',
		staleView:
			'אַ ברירה האָט זיך געביטן זינט איר האָט דאָס געעפֿנט. קוקט איבער און היט אױף נאָך אַ מאָל.',
		stateOff: 'אױס',
		stateOn: 'אָן',
		switchColumn: 'אָן',
		switchedOff: '{name} אױס.',
		switchedOn: '{name} אָן.',
		titleAll: 'פֿאַרקױף, טײלן און געצילטע רעקלאַמע',
		titleSaleAndShare: 'פֿאַרקױף און טײלן',
		titleSaleAndTargetedAds: 'פֿאַרקױף און געצילטע רעקלאַמע',
		vendorColumn: 'פֿירמע',
		vendorPolicy: 'פּריװאַטקײט־כּללים פֿון {vendor}',
		vendorsClose: 'פֿאַרמאַכן פֿירמעס פֿאַר {category}',
		vendorsFor: 'פֿאַר {category}',
		vendorsHide: 'באַהאַלטן {count} פֿירמעס',
		vendorsHideOne: 'באַהאַלטן 1 פֿירמע',
		vendorsOnCount: '{count} אָן',
		vendorsTable: 'פֿירמעס פֿאַר {category}',
		vendorsView: 'װײַזן {count} פֿירמעס',
		vendorsViewOne: 'װײַזן 1 פֿירמע',
		yourChoices: 'אײַערע ברירות',
		yourRights: 'אײַערע רעכט',
	},
	rights: {
		californiaPrivacyChoices: 'אײַערע קאַליפֿאָרניע פּריוואַטקײט־אױסוואַלן',
		optOut: 'נישט פֿאַרקױפֿן און נישט טײלן מײַנע דאַטן',
		preferences: 'ענדערן אײַנשטעלונגען',
		privacyChoices: 'אײַערע פּריוואַטקײט־אױסוואַלן',
	},
};

export default translations;
