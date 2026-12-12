import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'सर्व स्वीकारा',
		acknowledge: 'ठीक आहे',
		close: 'बंद करा',
		customize: 'सानुकूलित करा',
		dismiss: 'लपवा',
		opensInNewTab: 'नवीन टॅबमध्ये उघडते',
		rejectAll: 'सर्व नाकारा',
		save: 'सेटिंग्ज जतन करा',
		securedBy: 'संमती प्रदाता:',
	},
	consentGate: {
		actionButton: '{category} श्रेणीला संमती द्या',
		error: 'ही सामग्री लोड करता आली नाही.',
		loading: 'सामग्री लोड होत आहे…',
		policyBlocked: 'आपल्या प्रदेशाच्या संमती धोरणानुसार ही सामग्री उपलब्ध नाही.',
		title: 'ही सामग्री पाहण्यासाठी {category} श्रेणीला संमती द्या.',
	},
	consentManagerDialog: {
		description:
			'आपली गोपनीयता सेटिंग्ज येथे बदला. कोणत्या प्रकारच्या कुकीज आणि ट्रॅकिंग तंत्रज्ञानांना परवानगी द्यायची, ते आपण निवडू शकता.',
		title: 'गोपनीयता सेटिंग्ज',
		vendors: {
			disabledByCategory: 'विक्रेते निवडण्यासाठी ही श्रेणी सुरू करा.',
			privacyPolicy: 'गोपनीयता धोरण',
			switchLabel: '{vendor} ला परवानगी द्या',
			title: 'विक्रेते ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'अभ्यागत वेबसाइट कशी वापरतात हे समजून घेण्यास आणि तिची कामगिरी सुधारण्यास या कुकीज आम्हाला मदत करतात.',
			title: 'विश्लेषण',
		},
		experience: {
			description:
				'या कुकीज आम्हाला अधिक चांगला वापरकर्ता अनुभव देण्यास आणि नवीन वैशिष्ट्यांची चाचणी घेण्यास मदत करतात.',
			title: 'अनुभव',
		},
		functionality: {
			description: 'या कुकीज वेबसाइटवरील प्रगत कार्यक्षमता आणि वैयक्तिकरण शक्य करतात.',
			title: 'कार्यक्षमता',
		},
		marketing: {
			description:
				'या कुकीज संबंधित जाहिराती दाखवण्यासाठी आणि त्यांची परिणामकारकता मोजण्यासाठी वापरल्या जातात.',
			title: 'मार्केटिंग',
		},
		necessary: {
			description:
				'वेबसाइट योग्यरित्या चालण्यासाठी या कुकीज आवश्यक आहेत आणि त्या बंद करता येत नाहीत.',
			title: 'अत्यावश्यक',
		},
	},
	cookieBanner: {
		description:
			'आपला ब्राउझिंग अनुभव सुधारण्यासाठी, साइटवरील ट्रॅफिकचे विश्लेषण करण्यासाठी आणि वैयक्तिकृत सामग्री दाखवण्यासाठी ही साइट कुकीज वापरते.',
		noticeDescription:
			'ही साइट चालवण्यासाठी, ट्रॅफिक मोजण्यासाठी आणि सामग्री व जाहिराती वैयक्तिकृत करण्यासाठी आम्ही कुकीज आणि तत्सम तंत्रज्ञान वापरतो. आपण कधीही यातून बाहेर पडू शकता किंवा आपली प्राधान्ये व्यवस्थापित करू शकता.',
		noticeTitle: 'गोपनीयता सूचना',
		title: 'आम्ही आपल्या गोपनीयतेचा आदर करतो',
	},
	iab: {
		app: {
			consentStorage:
				'आपल्या निवडी या डिव्हाइसवर, ॲपच्या मानक सेटिंग्ज स्टोरेजमध्ये IABTCF कीजखाली, जास्तीत जास्त {days} दिवसांसाठी साठवल्या जातात. आपण निवडी बदलता तेव्हा साठवणुकीचा कालावधी नव्याने सुरू होतो.',
			description:
				'आम्ही आणि आमचे {partnerCount} भागीदार या ॲपसाठी पुढील उद्देशांकरिता आपल्या डिव्हाइसवर माहिती साठवतो आणि/किंवा ॲक्सेस करतो, तसेच युनिक आयडेंटिफायर आणि ब्राउझिंग डेटा यांसारख्या वैयक्तिक डेटावर प्रक्रिया करतो:',
			legitimateInterestExplanation:
				'काही भागीदार संमती मागण्याऐवजी त्यांच्या कायदेशीर हिताच्या आधारावर युनिक आयडेंटिफायर आणि ब्राउझिंग डेटा यांसारख्या वैयक्तिक डेटावर प्रक्रिया करतात. हे फक्त या ॲपवर लागू होते. प्रत्येक उद्देश आणि प्रत्येक भागीदारासाठी या प्रक्रियेला आक्षेप घेण्याचा आपल्याला अधिकार आहे.',
			scopeServiceSpecific:
				'आपली संमती फक्त या ॲपवर लागू होते आणि इतर सेवांवर तिचा परिणाम होणार नाही.',
			withdraw:
				'आपण या ॲपमधील गोपनीयता सेटिंग्जमधून कधीही आपल्या निवडी बदलू शकता किंवा आपली संमती मागे घेऊ शकता.',
		},
		banner: {
			andMore: 'आणि आणखी {count}...',
			description:
				'आम्ही आणि आमचे {partnerCount} भागीदार या वेबसाइटसाठी पुढील उद्देशांकरिता आपल्या डिव्हाइसवर माहिती साठवतो आणि/किंवा ॲक्सेस करतो, तसेच युनिक आयडेंटिफायर आणि ब्राउझिंग डेटा यांसारख्या वैयक्तिक डेटावर प्रक्रिया करतो:',
			legitimateInterestNotice:
				'काही भागीदार आपल्या डेटावर प्रक्रिया करण्यासाठी कायदेशीर हिताचा दावा करतात. या प्रक्रियेला आक्षेप घेण्याचा, आपल्या निवडी सानुकूलित करण्याचा आणि कधीही आपली संमती मागे घेण्याचा आपल्याला अधिकार आहे.',
			partnersLink: '{count} भागीदार',
			scopeGroup: 'आपली निवड या समूहातील आमच्या सर्व वेबसाइट्सवर लागू होते.',
			scopeServiceSpecific:
				'आपली संमती फक्त या वेबसाइटवर लागू होते आणि इतर सेवांवर तिचा परिणाम होणार नाही.',
			title: 'गोपनीयता सेटिंग्ज',
		},
		common: {
			acceptAll: 'सर्व स्वीकारा',
			alwaysOn: 'नेहमी सुरू',
			clearSelection: 'साफ करा',
			customPartner: 'IAB कडे नोंदणी नसलेला सानुकूल भागीदार',
			customize: 'सानुकूलित करा',
			loadError: 'प्राधान्ये लोड करता आली नाहीत.',
			loading: 'लोड होत आहे...',
			rejectAll: 'सर्व नाकारा',
			retry: 'पुन्हा प्रयत्न करा',
			saveSettings: 'सेटिंग्ज जतन करा',
			showingSelectedVendor: 'निवडलेला विक्रेता दाखवला जात आहे',
		},
		preferenceCenter: {
			description:
				'आपली गोपनीयता सेटिंग्ज येथे बदला. कोणत्या प्रकारच्या कुकीज आणि ट्रॅकिंग तंत्रज्ञानांना परवानगी द्यायची, ते आपण निवडू शकता.',
			features: {
				description:
					'प्रक्रियेच्या या पद्धती फक्त अशा एक किंवा अधिक उद्देशांसाठी वापरल्या जाऊ शकतात, ज्यांच्यासाठी या सूचनेत आपल्याला निवड दिली आहे.',
				title: 'वैशिष्ट्ये',
			},
			footer: {
				consentStorage:
					'संमती प्राधान्ये "euconsent-v2" नावाच्या कुकीमध्ये {days} दिवसांसाठी साठवली जातात. आपण प्राधान्ये बदलता तेव्हा साठवणुकीचा कालावधी नव्याने सुरू होऊ शकतो.',
			},
			purposeItem: {
				examples: 'उदाहरणे',
				legitimateInterest: 'कायदेशीर हित',
				objectButton: 'आक्षेप घ्या',
				objected: 'आक्षेप घेतला',
				partners: '{count} भागीदार',
				partnersUsingPurpose: 'हा उद्देश वापरणारे भागीदार',
				rightToObject:
					'कायदेशीर हिताच्या आधारावर होणाऱ्या प्रक्रियेला आक्षेप घेण्याचा आपल्याला अधिकार आहे.',
				vendorsUseLegitimateInterest:
					'कायदेशीर हिताचा दावा करणारे विक्रेते: {count}',
				withYourPermission: 'आपल्या परवानगीने',
			},
			specialPurposes: {
				title: 'आवश्यक कार्ये (अनिवार्य)',
				tooltip:
					'साइटची कार्यक्षमता आणि सुरक्षिततेसाठी ही आवश्यक आहेत. IAB TCF नुसार, आपण या विशेष उद्देशांना आक्षेप घेऊ शकत नाही.',
			},
			tabs: {
				purposes: 'उद्देश',
				vendors: 'विक्रेते',
			},
			title: 'गोपनीयता सेटिंग्ज',
			vendorList: {
				adTechProvidersHeading: 'Google जाहिरात तंत्रज्ञान प्रदाते',
				adTechProvidersNotice:
					'Google या जाहिरात तंत्रज्ञान प्रदात्यांसोबत IAB फ्रेमवर्कच्या बाहेर काम करते. आपण एखादा प्रदाता सुरू केला आणि डिव्हाइसवर माहिती साठवण्यास व वैयक्तिकृत जाहिरातींना परवानगी दिली, तरच आपली संमती त्या प्रदात्यापर्यंत पोहोचते.',
				consentCount: '{count} संमतीच्या आधारे',
				consentFor: '{name} साठी संमती',
				customVendorsHeading: 'सानुकूल भागीदार',
				customVendorsNotice:
					'हे IAB पारदर्शकता आणि संमती फ्रेमवर्क (TCF) कडे नोंदणी नसलेले सानुकूल भागीदार आहेत. ते आपल्या संमतीच्या आधारावर डेटावर प्रक्रिया करतात आणि त्यांच्या गोपनीयता पद्धती IAB-नोंदणीकृत विक्रेत्यांपेक्षा वेगळ्या असू शकतात.',
				dataCategories: 'डेटा श्रेणी',
				dataCategoryFallback: 'डेटा श्रेणी {id}',
				features: 'वैशिष्ट्ये',
				iabVendorsHeading: 'IAB नोंदणीकृत विक्रेते',
				iabVendorsNotice:
					'हे भागीदार IAB पारदर्शकता आणि संमती फ्रेमवर्क (TCF) कडे नोंदणीकृत आहेत. संमती व्यवस्थापनासाठी हे एक उद्योग मानक आहे',
				legitimateInterest: 'कायदेशीर हित',
				legitimateInterestCount: '{count} कायदेशीर हितावर',
				maxAge: 'कमाल कालावधी: {days} दिवस',
				maxAgeRefreshes: '(नूतनीकरण होते)',
				noVendorsFound: '"{searchTerm}" शी जुळणारे कोणतेही विक्रेते सापडले नाहीत',
				nonCookieAccess: 'कुकीशिवाय ॲक्सेस',
				partnerCount: '{count} भागीदार',
				partnerPlural: 'भागीदार',
				partnerSingular: 'भागीदार',
				privacyPolicy: 'गोपनीयता धोरण',
				purposeCount: '{count} उद्देश',
				purposeFallback: 'उद्देश {id}',
				purposes: 'उद्देश',
				requiredNotice: 'साइट चालण्यासाठी आवश्यक, बंद करता येत नाही',
				retainedDays: 'साठवले जाते: {days} दिवस',
				retention: 'साठवण कालावधी: {days} दिवस',
				search: 'विक्रेते शोधा...',
				showMorePartners: 'आणखी भागीदार दाखवा',
				showingCount: 'विक्रेते: {total} पैकी {filtered}',
				specialFeatures: 'विशेष वैशिष्ट्ये',
				specialPurposes: 'विशेष उद्देश',
				storageDisclosure: 'साठवणुकीची माहिती',
				usesCookies: 'कुकीज वापरते',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'कुकी धोरण',
		privacyPolicy: 'गोपनीयता धोरण',
		termsOfService: 'सेवा अटी',
	},
	optOut: {
		action: 'ऑप्ट आउट करा',
		done: 'पूर्ण झाले',
		headingAll: 'तुमच्या वैयक्तिक माहितीची विक्री आणि शेअरिंग तसेच लक्ष्यित जाहिराती',
		headingSaleAndShare: 'तुमच्या वैयक्तिक माहितीची विक्री आणि शेअरिंग',
		headingSaleAndTargetedAds:
			'तुमच्या वैयक्तिक माहितीची विक्री आणि लक्ष्यित जाहिराती',
		lockedByAccount:
			'तुमच्या खात्याने ऑप्ट-आउट केले आहे, आणि साइन इन केल्यानंतर तुम्ही हे बदलू शकता.',
		lockedByGpc:
			'तुमच्या ब्राउझरचा Global Privacy Control सिग्नल सुरू आहे, त्यामुळे हे बंद राहते.',
		notOptedOut: 'तुम्ही या ब्राउझरवर ऑप्ट आउट केलेले नाही.',
		optInCancel: 'ऑप्ट-आउट राहा',
		optInConfirm: 'पुन्हा ऑप्ट-इन करा',
		optInDescription: 'पुष्टी केल्याने या ब्राउझरवरील तुमचे ऑप्ट-आउट समाप्त होते.',
		optInDescriptionWithRights:
			'पुष्टी केल्याने या ब्राउझरवरील {rights} साठी तुमचे ऑप्ट-आउट समाप्त होते.',
		optInLink: 'पुन्हा ऑप्ट-इन करा…',
		optInTitle: 'पुन्हा ऑप्ट-इन करायचे का?',
		receiptAccount: 'तुम्ही या ब्राउझरवर आणि तुमच्या खात्यावर ऑप्ट-आउट केले आहे.',
		receiptAccountWithRights:
			'तुम्ही या ब्राउझरवर आणि तुमच्या खात्यावर {rights} मधून ऑप्ट-आउट केले आहे.',
		receiptBrowser: 'तुम्ही या ब्राउझरवर ऑप्ट-आउट केले आहे.',
		receiptBrowserWithRights: 'तुम्ही या ब्राउझरवर {rights} मधून ऑप्ट-आउट केले आहे.',
		recordedLabel: 'नोंदवलेले',
		referenceLabel: 'संदर्भ',
		rightsAll: 'विक्री, शेअरिंग आणि लक्ष्यित जाहिरात',
		rightsSaleAndShare: 'विक्री आणि शेअरिंग',
		rightsSaleAndTargetedAds: 'विक्री आणि लक्ष्यित जाहिरात',
		statusRequest: 'ऑप्ट-आउट विनंती मान्य केली गेली',
		statusSignal: 'ऑप्ट-आउट प्राधान्य सिग्नल मान्य केले गेले',
	},
	privacyChoices: {
		acceptAll: 'सर्व स्वीकारा',
		advertisingFollowsSale: 'जाहिराती वरील तुमच्या निवडीनुसार चालतात.',
		advertisingTitle: 'जाहिराती',
		allow: 'परवानगी द्या',
		alwaysOn: 'नेहमी सुरू',
		announceChoicesSaved: 'निवडी जतन केल्या गेल्या.',
		announceOptionalOff: 'पर्यायी वापर बंद केले गेले.',
		announceSaved: '{message} जतन केले.',
		askAll:
			'लक्ष्यित जाहिरातींसह इतर कारणांसाठी तुमची वैयक्तिक माहिती विकू किंवा शेअर करू',
		askSaleAndShare: 'तुमची वैयक्तिक माहिती विकू किंवा शेअर करू',
		askSaleAndTargetedAds:
			'तुमची वैयक्तिक माहिती विकू किंवा ती लक्ष्यित जाहिरातींसाठी वापरू',
		bannerAllowedRightsOff:
			'ऐच्छिक कुकीजना परवानगी दिली आहे. {rights} बंद राहतील. तुम्ही हे "तुमच्या गोपनीयतेच्या निवडी" मध्ये बदलू शकता.',
		bannerAllowedRightsOffGpc:
			'ऐच्छिक कुकीजना परवानगी दिली आहे. तुमच्या Global Privacy Control सिग्नलमुळे {rights} बंद राहतील. तुम्ही हे "तुमच्या गोपनीयतेच्या निवडी" मध्ये बदलू शकता.',
		bannerRejected:
			'ऐच्छिक कुकीज नाकारल्या आहेत. तुम्ही हे "तुमच्या गोपनीयतेच्या निवडी" मध्ये बदलू शकता.',
		barDescription:
			'तुमचा अनुभव सुधारण्यासाठी आणि ट्रॅफिकचे विश्लेषण करण्यासाठी आम्ही कुकीज वापरतो.',
		businessFallback: 'ही साइट',
		choiceRecorded: 'निवड नोंदवली.',
		choicesSaved:
			'निवडी जतन केल्या. तुम्ही त्या "तुमच्या गोपनीयतेच्या निवडी" मध्ये बदलू शकता.',
		choose: 'निवडा',
		chooseWhatToAllow: 'कशाला परवानगी द्यायची ते निवडा',
		close: 'बंद करा',
		confirm: 'पुष्टी करा',
		confirmDescriptionOptIn: '{business} {rights} शकेल. तुम्ही हे कधीही बदलू शकता.',
		confirmDescriptionOptOut:
			'{business} {rights} शकेल. तुम्ही कधीही पुन्हा ऑप्ट आउट करू शकता.',
		confirmKeepOptedOut: 'ऑप्ट-आउट राहा',
		confirmOptBackIn: 'आपण पुन्हा संमती देऊ इच्छिता याची पुष्टी करा.',
		confirmTitleOptIn: '{rights} यांना परवानगी द्यायची का?',
		confirmTitleOptOut: '{rights} यांना पुन्हा परवानगी द्यायची का?',
		copyFailed: 'कॉपी करता आले नाही. तुमचा संदर्भ निवडा आणि कॉपी करा:',
		copyFailedAnnouncement:
			'कॉपी करता आले नाही. तुमचा संपूर्ण संदर्भ पावतीमध्ये दाखवला आहे.',
		copyReference: 'संदर्भ कॉपी करा',
		dialogIntro: 'तुमच्या निवडी लगेच लागू होतात.',
		dialogTitle: 'तुमच्या गोपनीयतेच्या निवडी',
		done: 'पूर्ण झाले',
		dontAllow: 'परवानगी देऊ नका',
		euDialogIntro:
			'{business} कोणत्या ऐच्छिक कुकीज वापरू शकते ते निवडा. तुम्ही सुरू केल्याशिवाय ऐच्छिक कुकीज बंद राहतात.',
		euDialogTitle: 'गोपनीयता सेटिंग्ज',
		gpcNote:
			'तुमच्या ब्राउझरने Global Privacy Control सिग्नल पाठवला आहे, त्यामुळे {business} {scope} {rights}. सिग्नल सुरू असताना परवानगी द्या हा पर्याय उपलब्ध नाही.',
		justNow: 'आत्ताच',
		needsGuardian: 'पालक किंवा अभिभावकाची आवश्यकता आहे',
		nestedSheetNote: 'तुम्ही गोपनीयता सेटिंग्जमध्ये जतन केल्यावर बदल लागू होतात.',
		notAvailableHere: 'आपल्या ठिकाणी उपलब्ध नाही.',
		noticeBarDescription:
			'ही साइट चालवण्यासाठी, ट्रॅफिक मोजण्यासाठी आणि जाहिराती वैयक्तिकृत करण्यासाठी आम्ही कुकीज वापरतो. तुम्ही कधीही ऑप्ट आउट करू शकता.',
		noticeBarDescriptionGpc:
			'ही साइट चालवण्यासाठी आणि ट्रॅफिक मोजण्यासाठी आम्ही कुकीज वापरतो. तुमच्या Global Privacy Control सिग्नलचे पालन केले जाते.',
		noticeGpcHonored:
			'तुमच्या ब्राउझरच्या Global Privacy Control सिग्नलचे पालन केले जात आहे.',
		noticeRightsAction: 'माझा डेटा विकू किंवा शेअर करू नका',
		nudge: 'आधी दोनपैकी एक बटण निवडा.',
		offBecauseOptedOut: 'आपण नाकारले असल्यामुळे बंद आहे.',
		optInBarDescription:
			'{business} ऐच्छिक कुकीज वापरण्यापूर्वी किंवा {rights} तुमची परवानगी मागते.',
		optInDescription:
			'तुमच्या परवानगीने, {business} साइट वैशिष्ट्ये आणि विश्लेषणासाठी ऐच्छिक कुकीज वापरेल आणि {rights} शकेल. तुम्ही परवानगी दिल्याशिवाय काहीही सुरू केले जात नाही.',
		optInTitle: 'तुमच्या गोपनीयतेच्या निवडी',
		optOutOption: 'ऑप्ट आउट करा',
		panelExpanded: 'आणखी पर्याय दाखवले आहेत.',
		policyColumn: 'गोपनीयता धोरण',
		preferencesClose: 'प्राधान्ये बंद करा',
		preferencesOnCount: '{count} सुरू',
		preferencesSheetIntro: 'बदल लगेच लागू होतात.',
		preferencesSummary: 'साइट वैशिष्ट्ये आणि विश्लेषण',
		preferencesTitle: 'प्राधान्ये',
		privacyLinks: 'गोपनीयता दुवे',
		purposeColumn: 'उद्देश',
		receiptAllowed: 'परवानगी दिली: {rights}',
		receiptDetails: 'तपशील',
		receiptFromGpc: 'तुमच्या Global Privacy Control सिग्नलवरून',
		receiptLive: 'या ब्राउझरच्या Global Privacy Control चे पालन केले जात आहे',
		receiptLiveDetail: 'प्रत्येक भेटीत तुमच्या ब्राउझरमधून वाचले जाते.',
		receiptOptedOut: 'ऑप्ट आउट केले: {rights}',
		receiptRecorded: 'नोंदवले: {date}',
		receiptReference: 'संदर्भ',
		receiptSavedAccount: 'तुमच्या खात्यात जतन केले · {date}',
		receiptSavedBrowser: 'या ब्राउझरसाठी जतन केले · {date}',
		receiptScopeAccount: 'या ब्राउझरला आणि तुमच्या {business} खात्याला लागू होते.',
		receiptScopeAccountUnnamed: 'या ब्राउझरला आणि तुमच्या खात्याला लागू होते.',
		receiptScopeBrowser:
			'या ब्राउझरला लागू होते. तुमच्या खात्यालाही लागू करण्यासाठी साइन इन करा.',
		receiptViaGpc: 'Global Privacy Control सिग्नल',
		referenceCopied: 'संदर्भ कॉपी केला.',
		refuseAll:
			'तुमची वैयक्तिक माहिती विकणार किंवा शेअर करणार नाही, तसेच ती लक्ष्यित जाहिरातींसाठी वापरणार नाही',
		refuseSaleAndShare: 'तुमची वैयक्तिक माहिती विकणार किंवा शेअर करणार नाही',
		refuseSaleAndTargetedAds:
			'तुमची वैयक्तिक माहिती विकणार नाही किंवा ती लक्ष्यित जाहिरातींसाठी वापरणार नाही',
		rejectAll: 'सर्व नाकारा',
		requestHonored: 'विनंती मान्य केली गेली',
		rightsAllowed: '{rights}: परवानगी दिली.',
		rightsNotAllowed: '{rights}: परवानगी नाही.',
		rightsOptedOut: '{rights} मधून ऑप्ट आउट केले.',
		saleAllowed: '{business} {rights} शकते.',
		saleGroupOptIn: '{rights}: परवानगी द्या',
		saleGroupSaleAndTargetedAds:
			'माझ्या वैयक्तिक डेटाची विक्री आणि लक्ष्यित जाहिराती यांमधून ऑप्ट आउट करा',
		saleOffByDefault:
			'डीफॉल्टनुसार बंद. तुम्ही परवानगी दिल्याशिवाय {business} {rights}.',
		saleRefused: '{business} {scope} {rights}.',
		saveChoices: 'निवडी जतन करा',
		saveInSettings: 'तुमच्या निवडी गोपनीयता सेटिंग्जमध्ये जतन करा',
		savedAutomatically: 'आपोआप जतन होते',
		savedCue: 'जतन केले',
		scopeAccount: 'या ब्राउझरवर किंवा तुमच्या {business} खात्यासाठी',
		scopeAccountUnnamed: 'या ब्राउझरवर किंवा तुमच्या खात्यासाठी',
		scopeBrowser: 'या ब्राउझरवर',
		shortAll: 'जाहिरातींसाठी तुमचा डेटा विकण्यापूर्वी किंवा शेअर करण्यापूर्वी',
		shortSaleAndShare: 'तुमचा डेटा विकण्यापूर्वी किंवा शेअर करण्यापूर्वी',
		shortSaleAndTargetedAds:
			'तुमचा डेटा विकण्यापूर्वी किंवा तो जाहिरातींसाठी वापरण्यापूर्वी',
		staleView: 'हे उघडल्यानंतर एक निवड बदलली आहे. पुनरावलोकन करा आणि पुन्हा जतन करा.',
		stateOff: 'बंद',
		stateOn: 'सुरू',
		switchColumn: 'सुरू',
		switchedOff: '{name} बंद.',
		switchedOn: '{name} सुरू.',
		titleAll: 'विक्री, शेअरिंग आणि लक्ष्यित जाहिराती',
		titleSaleAndShare: 'विक्री आणि शेअरिंग',
		titleSaleAndTargetedAds: 'विक्री आणि लक्ष्यित जाहिराती',
		vendorColumn: 'विक्रेता',
		vendorPolicy: '{vendor} चे गोपनीयता धोरण',
		vendorsClose: '{category} विक्रेते बंद करा',
		vendorsFor: '{category} साठी',
		vendorsHide: '{count} विक्रेते लपवा',
		vendorsHideOne: '1 विक्रेता लपवा',
		vendorsOnCount: '{count} सुरू',
		vendorsTable: '{category} विक्रेते',
		vendorsView: '{count} विक्रेते पहा',
		vendorsViewOne: '1 विक्रेता पहा',
		yourChoices: 'आपल्या निवडी',
		yourRights: 'आपले हक्क',
	},
	rights: {
		californiaPrivacyChoices: 'तुमच्या कॅलिफोर्निया गोपनीयतेच्या निवडी',
		optOut: 'माझा डेटा विकू किंवा शेअर करू नका',
		preferences: 'प्राधान्ये व्यवस्थापित करा',
		privacyChoices: 'तुमच्या गोपनीयतेच्या निवडी',
	},
};

export default translations;
