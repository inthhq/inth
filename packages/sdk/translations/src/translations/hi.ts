import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'सभी स्वीकार करें',
		acknowledge: 'ठीक है',
		close: 'बंद करें',
		customize: 'अनुकूलित करें',
		dismiss: 'बंद करें',
		opensInNewTab: 'नए टैब में खुलता है',
		rejectAll: 'सभी अस्वीकार करें',
		save: 'सेटिंग्स सेव करें',
		securedBy: 'सहमति प्रबंधन:',
	},
	consentGate: {
		actionButton: '{category} सहमति सक्षम करें',
		error: 'This content could not be loaded.',
		loading: 'Loading content…',
		policyBlocked: 'यह सामग्री आपके क्षेत्र की सहमति नीति के अंतर्गत उपलब्ध नहीं है।',
		title: 'इस सामग्री को देखने के लिए {category} सहमति स्वीकार करें।',
	},
	consentManagerDialog: {
		description:
			'यहां अपनी गोपनीयता सेटिंग्स अनुकूलित करें। आप चुन सकते हैं कि किस प्रकार की कुकीज़ और ट्रैकिंग तकनीकों की अनुमति देनी है।',
		title: 'गोपनीयता सेटिंग्स',
		vendors: {
			disabledByCategory: 'विक्रेता चुनने के लिए यह श्रेणी चालू करें।',
			privacyPolicy: 'गोपनीयता नीति',
			switchLabel: '{vendor} को अनुमति दें',
			title: 'विक्रेता ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'ये कुकीज़ हमें यह समझने में मदद करती हैं कि विज़िटर वेबसाइट के साथ कैसे इंटरैक्ट करते हैं और इसके प्रदर्शन को बेहतर बनाते हैं।',
			title: 'एनालिटिक्स',
		},
		experience: {
			description:
				'ये कुकीज़ हमें बेहतर उपयोगकर्ता अनुभव प्रदान करने और नई सुविधाओं का परीक्षण करने में मदद करती हैं।',
			title: 'अनुभव',
		},
		functionality: {
			description:
				'ये कुकीज़ वेबसाइट की उन्नत कार्यक्षमता और वैयक्तिकरण को सक्षम करती हैं।',
			title: 'कार्यक्षमता',
		},
		marketing: {
			description:
				'इन कुकीज़ का उपयोग प्रासंगिक विज्ञापन देने और उनकी प्रभावशीलता को ट्रैक करने के लिए किया जाता है।',
			title: 'मार्केटिंग',
		},
		necessary: {
			description:
				'ये कुकीज़ वेबसाइट के सही ढंग से काम करने के लिए आवश्यक हैं और इन्हें अक्षम नहीं किया जा सकता।',
			title: 'अत्यंत आवश्यक',
		},
	},
	cookieBanner: {
		description:
			'यह साइट आपके ब्राउज़िंग अनुभव को बेहतर बनाने, साइट ट्रैफ़िक का विश्लेषण करने और व्यक्तिगत सामग्री दिखाने के लिए कुकीज़ का उपयोग करती है।',
		noticeDescription:
			'हम इस साइट को चलाने, ट्रैफ़िक मापने और सामग्री तथा विज्ञापनों को वैयक्तिकृत करने के लिए कुकीज़ और समान तकनीकों का उपयोग करते हैं। आप किसी भी समय ऑप्ट आउट कर सकते हैं या अपनी प्राथमिकताएँ प्रबंधित कर सकते हैं।',
		noticeTitle: 'गोपनीयता सूचना',
		title: 'हम आपकी गोपनीयता को महत्व देते हैं',
	},
	iab: {
		app: {
			consentStorage:
				'आपकी पसंद इस डिवाइस पर, ऐप के मानक सेटिंग्स स्टोरेज में IABTCF कुंजियों के अंतर्गत, अधिकतम {days} दिनों के लिए संग्रहीत की जाती है। जब आप अपनी पसंद अपडेट करते हैं तो भंडारण अवधि रीफ्रेश हो जाती है।',
			description:
				'हम और हमारे {partnerCount} साझेदार आपके डिवाइस पर जानकारी संग्रहीत और/या एक्सेस करते हैं तथा व्यक्तिगत डेटा, जैसे विशिष्ट पहचानकर्ता और ब्राउज़िंग डेटा, को इस ऐप के लिए संसाधित करते हैं, ताकि:',
			legitimateInterestExplanation:
				'कुछ साझेदार सहमति मांगने के बजाय अपने वैध हित के आधार पर व्यक्तिगत डेटा, जैसे विशिष्ट पहचानकर्ता और ब्राउज़िंग डेटा, को संसाधित करते हैं। यह केवल इस ऐप पर लागू होता है। आपको प्रत्येक उद्देश्य और प्रत्येक साझेदार के लिए इस प्रसंस्करण पर आपत्ति करने का अधिकार है।',
			scopeServiceSpecific:
				'आपकी सहमति केवल इस ऐप पर लागू होती है और अन्य सेवाओं को प्रभावित नहीं करेगी।',
			withdraw:
				'आप इस ऐप में गोपनीयता सेटिंग्स से किसी भी समय अपनी पसंद बदल सकते हैं या अपनी सहमति वापस ले सकते हैं।',
		},
		banner: {
			andMore: 'और {count} अधिक...',
			description:
				'हम और हमारे {partnerCount} साझेदार आपके डिवाइस पर जानकारी संग्रहीत और/या एक्सेस करते हैं तथा व्यक्तिगत डेटा, जैसे विशिष्ट पहचानकर्ता और ब्राउज़िंग डेटा, को इस वेबसाइट के लिए संसाधित करते हैं, ताकि:',
			legitimateInterestNotice:
				'कुछ साझेदार आपके डेटा को संसाधित करने के लिए वैध हित का दावा करते हैं। आपको इस प्रसंस्करण पर आपत्ति करने, अपनी पसंद को अनुकूलित करने और किसी भी समय अपनी सहमति वापस लेने का अधिकार है।',
			partnersLink: '{count} साझेदार',
			scopeGroup: 'आपकी पसंद हमारे समूह की सभी वेबसाइटों पर लागू होती है।',
			scopeServiceSpecific:
				'आपकी सहमति केवल इस वेबसाइट पर लागू होती है और अन्य सेवाओं को प्रभावित नहीं करेगी।',
			title: 'गोपनीयता सेटिंग्स',
		},
		common: {
			acceptAll: 'सभी स्वीकार करें',
			alwaysOn: 'हमेशा चालू',
			clearSelection: 'साफ़ करें',
			customPartner: 'IAB के साथ पंजीकृत नहीं कस्टम साझेदार',
			customize: 'अनुकूलित करें',
			loadError: 'प्राथमिकताएं लोड नहीं हो सकीं।',
			loading: 'लोड हो रहा है...',
			rejectAll: 'सभी अस्वीकार करें',
			retry: 'फिर से कोशिश करें',
			saveSettings: 'सेटिंग्स सहेजें',
			showingSelectedVendor: 'चयनित विक्रेता दिखाया जा रहा है',
		},
		preferenceCenter: {
			description:
				'यहां अपनी गोपनीयता सेटिंग्स अनुकूलित करें। आप चुन सकते हैं कि किस प्रकार की कुकीज़ और ट्रैकिंग तकनीकों की अनुमति देनी है।',
			features: {
				description:
					'प्रसंस्करण के इन तरीकों का उपयोग केवल सिर्फ़ एक या कई मकसदों के लिए किया जा सकता है, जिनके लिए आपको इस सूचना में विकल्प दिया गया है।',
				title: 'विशेषताएं',
			},
			footer: {
				consentStorage:
					'सहमति प्राथमिकताएं "euconsent-v2" नामक कुकी में {days} दिनों के लिए संग्रहीत की जाती हैं। जब आप अपनी प्राथमिकताएं अपडेट करते हैं तो भंडारण अवधि को रीफ्रेश किया जा सकता है।',
			},
			purposeItem: {
				examples: 'उदाहरण',
				legitimateInterest: 'वैध हित',
				objectButton: 'आपत्ति करें',
				objected: 'आपत्ति की गई',
				partners: '{count} साझेदार',
				partnersUsingPurpose: 'इस उद्देश्य का उपयोग करने वाले साझेदार',
				rightToObject:
					'आपको वैध हित के आधार पर प्रसंस्करण पर आपत्ति करने का अधिकार है।',
				vendorsUseLegitimateInterest: '{count} विक्रेता वैध हित का दावा करते हैं',
				withYourPermission: 'आपकी अनुमति से',
			},
			specialPurposes: {
				title: 'आवश्यक कार्य (अनिवार्य)',
				tooltip:
					'ये साइट की कार्यक्षमता और सुरक्षा के लिए आवश्यक हैं। IAB TCF के अनुसार, आप इन विशेष उद्देश्यों पर आपत्ति नहीं कर सकते।',
			},
			tabs: {
				purposes: 'उद्देश्य',
				vendors: 'विक्रेता',
			},
			title: 'गोपनीयता सेटिंग्स',
			vendorList: {
				adTechProvidersHeading: 'Google विज्ञापन तकनीक प्रदाता',
				adTechProvidersNotice:
					'Google इन विज्ञापन तकनीक प्रदाताओं के साथ IAB फ्रेमवर्क के बाहर काम करता है। आपकी सहमति किसी प्रदाता तक तभी पहुँचती है जब आप उसे चालू करते हैं और साथ ही अपने डिवाइस पर जानकारी संग्रहीत करने और वैयक्तिकृत विज्ञापनों की अनुमति देते हैं।',
				consentCount: '{count} सहमति के आधार पर',
				consentFor: '{name} के लिए सहमति',
				customVendorsHeading: 'कस्टम साझेदार',
				customVendorsNotice:
					'ये कस्टम साझेदार हैं जो IAB पारदर्शिता और सहमति फ्रेमवर्क (TCF) के साथ पंजीकृत नहीं हैं। वे आपकी सहमति के आधार पर डेटा संसाधित करते हैं और IAB-पंजीकृत विक्रेताओं की तुलना में भिन्न गोपनीयता प्रथाएं रख सकते हैं।',
				dataCategories: 'डेटा श्रेणियां',
				dataCategoryFallback: 'डेटा श्रेणी {id}',
				features: 'विशेषताएं',
				iabVendorsHeading: 'IAB पंजीकृत विक्रेता',
				iabVendorsNotice:
					'ये साझेदार IAB पारदर्शिता और सहमति फ्रेमवर्क (TCF) के साथ पंजीकृत हैं, जो सहमति प्रबंधन के लिए एक उद्योग मानक है।',
				legitimateInterest: 'वैध हित',
				legitimateInterestCount: '{count} वैध हित पर',
				maxAge: 'अधिकतम आयु: {days} दिन',
				noVendorsFound: '"{searchTerm}" से मेल खाने वाला कोई विक्रेता नहीं मिला',
				nonCookieAccess: 'गैर-कुकी एक्सेस',
				partnerPlural: 'साझेदार',
				partnerSingular: 'साझेदार',
				privacyPolicy: 'गोपनीयता नीति',
				purposeCount: '{count} उद्देश्य',
				purposeFallback: 'उद्देश्य {id}',
				purposes: 'उद्देश्य',
				requiredNotice: 'साइट की कार्यक्षमता के लिए आवश्यक, अक्षम नहीं किया जा सकता',
				retainedDays: 'प्रतिधारण: {days} दिन',
				retention: 'प्रतिधारण: {days} दिन',
				search: 'विक्रेता खोजें...',
				showMorePartners: 'और साझेदार दिखाएं',
				showingCount: '{total} में से {filtered} विक्रेता',
				specialFeatures: 'विशेष विशेषताएं',
				specialPurposes: 'विशेष उद्देश्य',
				storageDisclosure: 'भंडारण प्रकटीकरण',
				usesCookies: 'कुकीज़ का उपयोग करता है',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'कुकी नीति',
		privacyPolicy: 'गोपनीयता नीति',
		termsOfService: 'सेवा की शर्तें',
	},
	optOut: {
		action: 'ऑप्ट आउट करें',
		done: 'पूर्ण',
		headingAll: 'आपकी व्यक्तिगत जानकारी की बिक्री और साझाकरण तथा लक्षित विज्ञापन',
		headingSaleAndShare: 'आपकी व्यक्तिगत जानकारी की बिक्री और साझाकरण',
		headingSaleAndTargetedAds: 'आपकी व्यक्तिगत जानकारी की बिक्री और लक्षित विज्ञापन',
		lockedByAccount:
			'आपके खाते ने ऑप्ट-आउट किया है, और आप साइन इन करने के बाद इसे बदल सकते हैं।',
		lockedByGpc:
			'आपके ब्राउज़र का Global Privacy Control सिग्नल चालू है, इसलिए यह बंद रहता है।',
		notOptedOut: 'आपने इस ब्राउज़र पर ऑप्ट आउट नहीं किया है।',
		optInCancel: 'ऑप्ट-आउट बने रहें',
		optInConfirm: 'फिर से ऑप्ट-इन करें',
		optInDescription: 'पुष्टि करने से इस ब्राउज़र पर आपका ऑप्ट-आउट समाप्त हो जाता है।',
		optInDescriptionWithRights:
			'पुष्टि करने से इस ब्राउज़र पर {rights} से आपका ऑप्ट-आउट समाप्त हो जाता है।',
		optInLink: 'फिर से ऑप्ट-इन करें…',
		optInTitle: 'क्या फिर से ऑप्ट-इन करें?',
		receiptAccount: 'आप इस ब्राउज़र और अपने खाते में ऑप्ट-आउट हो गए हैं।',
		receiptAccountWithRights:
			'आप इस ब्राउज़र और अपने खाते में {rights} से ऑप्ट-आउट हो गए हैं।',
		receiptBrowser: 'आप इस ब्राउज़र में ऑप्ट-आउट हो गए हैं।',
		receiptBrowserWithRights: 'आप इस ब्राउज़र में {rights} से ऑप्ट-आउट हो गए हैं।',
		recordedLabel: 'दर्ज किया गया',
		referenceLabel: 'संदर्भ',
		rightsAll: 'बिक्री, साझाकरण और लक्षित विज्ञापन',
		rightsSaleAndShare: 'बिक्री और साझाकरण',
		rightsSaleAndTargetedAds: 'बिक्री और लक्षित विज्ञापन',
		statusRequest: 'ऑप्ट-आउट अनुरोध का सम्मान किया गया',
		statusSignal: 'ऑप्ट-आउट प्राथमिकता सिग्नल का सम्मान किया गया',
	},
	privacyChoices: {
		acceptAll: 'सभी स्वीकार करें',
		advertisingFollowsSale: 'विज्ञापन ऊपर दी गई आपकी पसंद के अनुसार चलता है।',
		advertisingTitle: 'विज्ञापन',
		allow: 'अनुमति दें',
		alwaysOn: 'हमेशा चालू',
		announceChoicesSaved: 'विकल्प सहेजे गए।',
		announceOptionalOff: 'वैकल्पिक उपयोग बंद किए गए।',
		announceSaved: '{message} सहेजा गया।',
		askAll: 'लक्षित विज्ञापनों के लिए भी, आपकी व्यक्तिगत जानकारी बेच या साझा कर',
		askSaleAndShare: 'आपकी व्यक्तिगत जानकारी बेच या साझा कर',
		askSaleAndTargetedAds:
			'आपकी व्यक्तिगत जानकारी बेच या लक्षित विज्ञापनों के लिए इस्तेमाल कर',
		bannerAllowedRightsOff:
			'वैकल्पिक कुकीज़ की अनुमति दी गई। {rights} बंद रहेंगे। आप इसे “आपकी गोपनीयता प्राथमिकताएं” में बदल सकते हैं।',
		bannerAllowedRightsOffGpc:
			'वैकल्पिक कुकीज़ की अनुमति दी गई। आपके Global Privacy Control सिग्नल के कारण {rights} बंद रहेंगे। आप इसे “आपकी गोपनीयता प्राथमिकताएं” में बदल सकते हैं।',
		bannerRejected:
			'वैकल्पिक कुकीज़ अस्वीकार की गईं। आप इसे “आपकी गोपनीयता प्राथमिकताएं” में बदल सकते हैं।',
		barDescription:
			'हम आपके अनुभव को बेहतर बनाने और ट्रैफ़िक का विश्लेषण करने के लिए कुकीज़ का उपयोग करते हैं।',
		businessFallback: 'यह साइट',
		choiceRecorded: 'पसंद दर्ज की गई।',
		choicesSaved: 'पसंद सहेजी गईं। आप इन्हें “आपकी गोपनीयता प्राथमिकताएं” में बदल सकते हैं।',
		choose: 'चुनें',
		chooseWhatToAllow: 'चुनें कि किसकी अनुमति देनी है',
		close: 'बंद करें',
		confirm: 'पुष्टि करें',
		confirmDescriptionOptIn:
			'{business} {rights} सकेगी। आप इसे किसी भी समय बदल सकते हैं।',
		confirmDescriptionOptOut:
			'{business} {rights} सकेगी। आप किसी भी समय फिर से ऑप्ट आउट कर सकते हैं।',
		confirmKeepOptedOut: 'ऑप्ट-आउट बने रहें',
		confirmOptBackIn: 'पुष्टि करें कि आप फिर से सहमति देना चाहते हैं।',
		confirmTitleOptIn: '{rights} की अनुमति दें?',
		confirmTitleOptOut: '{rights} की फिर से अनुमति दें?',
		copyFailed: 'कॉपी नहीं हो सका। अपना संदर्भ चुनकर कॉपी करें:',
		copyFailedAnnouncement:
			'कॉपी नहीं हो सका। आपका पूरा संदर्भ रसीद में दिखाया गया है।',
		copyReference: 'संदर्भ कॉपी करें',
		dialogIntro: 'आपकी पसंद तुरंत लागू होती हैं।',
		dialogTitle: 'आपकी गोपनीयता प्राथमिकताएं',
		done: 'पूर्ण',
		dontAllow: 'अनुमति न दें',
		euDialogIntro:
			'चुनें कि {business} किन वैकल्पिक कुकीज़ का उपयोग कर सकती है। जब तक आप वैकल्पिक कुकीज़ चालू नहीं करते, वे बंद रहती हैं।',
		euDialogTitle: 'गोपनीयता सेटिंग्स',
		gpcNote:
			'आपके ब्राउज़र ने Global Privacy Control सिग्नल भेजा है, इसलिए {business} {scope} {rights}। जब तक सिग्नल चालू है, “अनुमति दें” विकल्प उपलब्ध नहीं है।',
		justNow: 'अभी-अभी',
		needsGuardian: 'माता-पिता या अभिभावक की आवश्यकता है',
		nestedSheetNote: 'बदलाव तब लागू होते हैं जब आप गोपनीयता सेटिंग्स में सेव करते हैं।',
		notAvailableHere: 'आपके स्थान पर उपलब्ध नहीं है।',
		noticeBarDescription:
			'हम इस साइट को चलाने, ट्रैफ़िक मापने और विज्ञापनों को वैयक्तिकृत करने के लिए कुकीज़ का उपयोग करते हैं। आप किसी भी समय ऑप्ट आउट कर सकते हैं।',
		noticeBarDescriptionGpc:
			'हम इस साइट को चलाने और ट्रैफ़िक मापने के लिए कुकीज़ का उपयोग करते हैं। आपके Global Privacy Control सिग्नल का सम्मान किया जा रहा है।',
		noticeGpcHonored:
			'आपके ब्राउज़र के Global Privacy Control सिग्नल का सम्मान किया जा रहा है।',
		noticeRightsAction: 'मेरा डेटा न बेचें और न साझा करें',
		nudge: 'पहले दोनों में से कोई एक बटन चुनें।',
		offBecauseOptedOut: 'आपने ऑप्ट-आउट किया है, इसलिए बंद है।',
		optInBarDescription:
			'{business} वैकल्पिक कुकीज़ का उपयोग करने या {rights} से पहले आपसे पूछती है।',
		optInDescription:
			'आपकी अनुमति मिलने पर, {business} वेबसाइट की सुविधाओं और एनालिटिक्स के लिए वैकल्पिक कुकीज़ का उपयोग करेगी, और {rights} सकेगी। जब तक आप अनुमति नहीं देते, कुछ भी चालू नहीं होता।',
		optInTitle: 'आपकी गोपनीयता प्राथमिकताएं',
		optOutOption: 'ऑप्ट आउट करें',
		panelExpanded: 'और विकल्प दिखाए गए।',
		policyColumn: 'गोपनीयता नीति',
		preferencesClose: 'प्राथमिकताएँ बंद करें',
		preferencesOnCount: '{count} चालू',
		preferencesSheetIntro: 'बदलाव तुरंत लागू होते हैं।',
		preferencesSummary: 'साइट की सुविधाएँ और एनालिटिक्स',
		preferencesTitle: 'प्राथमिकताएँ',
		privacyLinks: 'गोपनीयता लिंक',
		purposeColumn: 'उद्देश्य',
		receiptAllowed: '{rights} की अनुमति दी गई',
		receiptDetails: 'विवरण',
		receiptFromGpc: 'आपके Global Privacy Control सिग्नल से',
		receiptLive:
			'इस ब्राउज़र के Global Privacy Control सिग्नल का सम्मान किया जा रहा है',
		receiptLiveDetail: 'हर विज़िट पर आपके ब्राउज़र से पढ़ा जाता है।',
		receiptOptedOut: '{rights} से ऑप्ट आउट किया गया',
		receiptRecorded: 'दर्ज किया गया: {date}',
		receiptReference: 'संदर्भ',
		receiptSavedAccount: 'आपके खाते में सहेजा गया · {date}',
		receiptSavedBrowser: 'इस ब्राउज़र के लिए सहेजा गया · {date}',
		receiptScopeAccount: 'इस ब्राउज़र और आपके {business} खाते पर लागू होता है।',
		receiptScopeAccountUnnamed: 'इस ब्राउज़र और आपके खाते पर लागू होता है।',
		receiptScopeBrowser:
			'इस ब्राउज़र पर लागू होता है। इसे अपने खाते पर भी लागू करने के लिए साइन इन करें।',
		receiptViaGpc: 'Global Privacy Control सिग्नल',
		referenceCopied: 'संदर्भ कॉपी किया गया।',
		refuseAll:
			'आपकी व्यक्तिगत जानकारी नहीं बेचेगी, साझा नहीं करेगी और लक्षित विज्ञापनों के लिए उसका उपयोग नहीं करेगी',
		refuseSaleAndShare: 'आपकी व्यक्तिगत जानकारी नहीं बेचेगी और साझा नहीं करेगी',
		refuseSaleAndTargetedAds:
			'आपकी व्यक्तिगत जानकारी नहीं बेचेगी और लक्षित विज्ञापनों के लिए उसका उपयोग नहीं करेगी',
		rejectAll: 'सभी अस्वीकार करें',
		requestHonored: 'अनुरोध स्वीकार किया गया',
		rightsAllowed: '{rights} की अनुमति दी गई।',
		rightsNotAllowed: '{rights} की अनुमति नहीं दी गई।',
		rightsOptedOut: '{rights} से ऑप्ट आउट किया गया।',
		saleAllowed: '{business} {rights} सकती है।',
		saleGroupOptIn: '{rights} की अनुमति दें',
		saleGroupSaleAndTargetedAds:
			'मेरे व्यक्तिगत डेटा की बिक्री और लक्षित विज्ञापन से ऑप्ट आउट करें',
		saleOffByDefault:
			'डिफ़ॉल्ट रूप से बंद। जब तक आप अनुमति नहीं देते, {business} {rights}।',
		saleRefused: '{business} {scope} {rights}।',
		saveChoices: 'पसंद सेव करें',
		saveInSettings: 'अपनी पसंद गोपनीयता सेटिंग्स में सेव करें',
		savedAutomatically: 'अपने आप सहेजा गया',
		savedCue: 'सहेजा गया',
		scopeAccount: 'इस ब्राउज़र पर या आपके {business} खाते के लिए',
		scopeAccountUnnamed: 'इस ब्राउज़र पर या आपके खाते के लिए',
		scopeBrowser: 'इस ब्राउज़र पर',
		shortAll: 'विज्ञापनों के लिए आपका डेटा बेचने या साझा करने',
		shortSaleAndShare: 'आपका डेटा बेचने या साझा करने',
		shortSaleAndTargetedAds: 'आपका डेटा बेचने या विज्ञापनों के लिए उसका उपयोग करने',
		staleView: 'इसे खोलने के बाद एक विकल्प बदल गया है। समीक्षा करें और फिर से सहेजें।',
		stateOff: 'बंद',
		stateOn: 'चालू',
		switchColumn: 'चालू',
		switchedOff: '{name} बंद।',
		switchedOn: '{name} चालू।',
		titleAll: 'बिक्री, साझाकरण और लक्षित विज्ञापन',
		titleSaleAndShare: 'बिक्री और साझाकरण',
		titleSaleAndTargetedAds: 'बिक्री और लक्षित विज्ञापन',
		vendorColumn: 'विक्रेता',
		vendorPolicy: '{vendor} की गोपनीयता नीति',
		vendorsClose: '{category} के विक्रेता बंद करें',
		vendorsFor: '{category} के लिए',
		vendorsHide: '{count} विक्रेता छिपाएँ',
		vendorsHideOne: '1 विक्रेता छिपाएँ',
		vendorsOnCount: '{count} चालू',
		vendorsTable: '{category} के विक्रेता',
		vendorsView: '{count} विक्रेता देखें',
		vendorsViewOne: '1 विक्रेता देखें',
		yourChoices: 'आपके विकल्प',
		yourRights: 'आपके अधिकार',
	},
	rights: {
		californiaPrivacyChoices: 'आपकी कैलिफ़ोर्निया गोपनीयता प्राथमिकताएं',
		optOut: 'मेरा डेटा न बेचें और न साझा करें',
		preferences: 'प्राथमिकताएँ प्रबंधित करें',
		privacyChoices: 'आपकी गोपनीयता प्राथमिकताएं',
	},
};

export default translations;
