import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'সব গ্রহণ করুন',
		acknowledge: 'ঠিক আছে',
		close: 'বন্ধ করুন',
		customize: 'কাস্টমাইজ করুন',
		dismiss: 'সরিয়ে দিন',
		opensInNewTab: 'নতুন ট্যাবে খোলে',
		rejectAll: 'সব প্রত্যাখ্যান করুন',
		save: 'সেটিংস সংরক্ষণ করুন',
		securedBy: 'সম্মতি ব্যবস্থাপনায়:',
	},
	consentGate: {
		actionButton: 'এই বিভাগের জন্য সম্মতি দিন: {category}',
		error: 'এই কনটেন্ট লোড করা যায়নি।',
		loading: 'কনটেন্ট লোড হচ্ছে…',
		policyBlocked: 'আপনার অঞ্চলের সম্মতি নীতির কারণে এই কনটেন্ট উপলব্ধ নয়।',
		title: 'এই কনটেন্ট দেখতে এই বিভাগের জন্য সম্মতি দিন: {category}।',
	},
	consentManagerDialog: {
		description:
			'এখানে আপনার গোপনীয়তা সেটিংস কাস্টমাইজ করুন। আপনি কোন ধরনের কুকি ও ট্র্যাকিং প্রযুক্তির অনুমতি দেবেন, তা বেছে নিতে পারেন।',
		title: 'গোপনীয়তা সেটিংস',
		vendors: {
			disabledByCategory: 'ভেন্ডর বেছে নিতে এই বিভাগটি চালু করুন।',
			privacyPolicy: 'গোপনীয়তা নীতি',
			switchLabel: '{vendor}-কে অনুমতি দিন',
			title: 'ভেন্ডর ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'দর্শনার্থীরা কীভাবে ওয়েবসাইট ব্যবহার করেন তা বুঝতে এবং ওয়েবসাইটের পারফরম্যান্স উন্নত করতে এই কুকিগুলো আমাদের সাহায্য করে।',
			title: 'বিশ্লেষণ',
		},
		experience: {
			description:
				'এই কুকিগুলো আমাদের আরও ভালো ব্যবহারকারী অভিজ্ঞতা দিতে এবং নতুন ফিচার পরীক্ষা করতে সাহায্য করে।',
			title: 'অভিজ্ঞতা',
		},
		functionality: {
			description: 'এই কুকিগুলো ওয়েবসাইটে উন্নত সুবিধা ও ব্যক্তিগতকৃত অভিজ্ঞতা চালু করে।',
			title: 'কার্যকারিতা',
		},
		marketing: {
			description:
				'এই কুকিগুলো প্রাসঙ্গিক বিজ্ঞাপন দেখাতে এবং সেগুলোর কার্যকারিতা পরিমাপ করতে ব্যবহার করা হয়।',
			title: 'মার্কেটিং',
		},
		necessary: {
			description:
				'ওয়েবসাইট ঠিকমতো চালানোর জন্য এই কুকিগুলো অপরিহার্য এবং এগুলো বন্ধ করা যায় না।',
			title: 'একান্ত প্রয়োজনীয়',
		},
	},
	cookieBanner: {
		description:
			'আপনার ব্রাউজিং অভিজ্ঞতা উন্নত করতে, সাইটের ট্রাফিক বিশ্লেষণ করতে এবং ব্যক্তিগতকৃত কনটেন্ট দেখাতে এই সাইট কুকি ব্যবহার করে।',
		noticeDescription:
			'এই সাইট চালাতে, ট্রাফিক পরিমাপ করতে এবং কনটেন্ট ও বিজ্ঞাপন ব্যক্তিগতকৃত করতে আমরা কুকি ও একই ধরনের প্রযুক্তি ব্যবহার করি। আপনি যেকোনো সময় প্রত্যাখ্যান করতে বা আপনার পছন্দ পরিবর্তন করতে পারেন।',
		noticeTitle: 'গোপনীয়তা বিজ্ঞপ্তি',
		title: 'আমরা আপনার গোপনীয়তাকে গুরুত্ব দিই',
	},
	iab: {
		app: {
			consentStorage:
				'আপনার পছন্দগুলো এই ডিভাইসে, অ্যাপের স্ট্যান্ডার্ড সেটিংস স্টোরেজে IABTCF কী-এর অধীনে, সর্বোচ্চ {days} দিনের জন্য সংরক্ষণ করা হয়। আপনি পছন্দ আপডেট করলে সংরক্ষণের মেয়াদ নতুন করে শুরু হয়।',
			description:
				'আমরা এবং আমাদের {partnerCount}টি অংশীদার প্রতিষ্ঠান এই অ্যাপের জন্য আপনার ডিভাইসে তথ্য সংরক্ষণ এবং/অথবা অ্যাক্সেস করি, এবং অনন্য শনাক্তকারী ও ব্রাউজিং ডেটার মতো ব্যক্তিগত ডেটা প্রক্রিয়া করি, যাতে:',
			legitimateInterestExplanation:
				'কিছু অংশীদার সম্মতি চাওয়ার পরিবর্তে তাদের বৈধ স্বার্থের ভিত্তিতে অনন্য শনাক্তকারী ও ব্রাউজিং ডেটার মতো ব্যক্তিগত ডেটা প্রক্রিয়া করে। এটি শুধু এই অ্যাপে প্রযোজ্য। প্রতিটি উদ্দেশ্য এবং প্রতিটি অংশীদারের ক্ষেত্রে এই প্রক্রিয়াকরণে আপত্তি জানানোর অধিকার আপনার আছে।',
			scopeServiceSpecific:
				'আপনার সম্মতি শুধু এই অ্যাপে প্রযোজ্য এবং অন্য কোনো পরিষেবাকে প্রভাবিত করবে না।',
			withdraw:
				'আপনি যেকোনো সময় এই অ্যাপের গোপনীয়তা সেটিংস থেকে আপনার পছন্দ পরিবর্তন করতে বা আপনার সম্মতি প্রত্যাহার করতে পারেন।',
		},
		banner: {
			andMore: 'এবং আরও {count}টি...',
			description:
				'আমরা এবং আমাদের {partnerCount}টি অংশীদার প্রতিষ্ঠান এই ওয়েবসাইটের জন্য আপনার ডিভাইসে তথ্য সংরক্ষণ এবং/অথবা অ্যাক্সেস করি, এবং অনন্য শনাক্তকারী ও ব্রাউজিং ডেটার মতো ব্যক্তিগত ডেটা প্রক্রিয়া করি, যাতে:',
			legitimateInterestNotice:
				'কিছু অংশীদার আপনার ডেটা প্রক্রিয়া করার জন্য বৈধ স্বার্থ দাবি করে। এই প্রক্রিয়াকরণে আপত্তি জানানো, আপনার পছন্দ কাস্টমাইজ করা এবং যেকোনো সময় আপনার সম্মতি প্রত্যাহার করার অধিকার আপনার আছে।',
			partnersLink: '{count}টি অংশীদার প্রতিষ্ঠান',
			scopeGroup: 'আপনার পছন্দ এই গ্রুপভুক্ত আমাদের সব ওয়েবসাইটে প্রযোজ্য।',
			scopeServiceSpecific:
				'আপনার সম্মতি শুধু এই ওয়েবসাইটে প্রযোজ্য এবং অন্য কোনো পরিষেবাকে প্রভাবিত করবে না।',
			title: 'গোপনীয়তা সেটিংস',
		},
		common: {
			acceptAll: 'সব গ্রহণ করুন',
			alwaysOn: 'সবসময় চালু',
			clearSelection: 'নির্বাচন মুছুন',
			customPartner: 'IAB-তে নিবন্ধিত নয় এমন কাস্টম অংশীদার',
			customize: 'কাস্টমাইজ করুন',
			loadError: 'পছন্দগুলি লোড করা যায়নি।',
			loading: 'লোড হচ্ছে...',
			rejectAll: 'সব প্রত্যাখ্যান করুন',
			retry: 'আবার চেষ্টা করুন',
			saveSettings: 'সেটিংস সংরক্ষণ করুন',
			showingSelectedVendor: 'নির্বাচিত ভেন্ডর দেখানো হচ্ছে',
		},
		preferenceCenter: {
			description:
				'এখানে আপনার গোপনীয়তা সেটিংস কাস্টমাইজ করুন। আপনি কোন ধরনের কুকি ও ট্র্যাকিং প্রযুক্তির অনুমতি দেবেন, তা বেছে নিতে পারেন।',
			features: {
				description:
					'প্রক্রিয়াকরণের এই উপায়গুলো কেবল এক বা একাধিক উদ্দেশ্য পূরণের জন্য ব্যবহার করা যেতে পারে, যেগুলোর জন্য এই বিজ্ঞপ্তিতে আপনাকে বেছে নেওয়ার সুযোগ দেওয়া হয়েছে।',
				title: 'বৈশিষ্ট্য',
			},
			footer: {
				consentStorage:
					'সম্মতির পছন্দগুলো "euconsent-v2" নামের একটি কুকিতে {days} দিনের জন্য সংরক্ষণ করা হয়। আপনি পছন্দ আপডেট করলে সংরক্ষণের মেয়াদ নতুন করে শুরু হতে পারে।',
			},
			purposeItem: {
				examples: 'উদাহরণ',
				legitimateInterest: 'বৈধ স্বার্থ',
				objectButton: 'আপত্তি জানান',
				objected: 'আপত্তি জানানো হয়েছে',
				partners: '{count} অংশীদার',
				partnersUsingPurpose: 'এই উদ্দেশ্য ব্যবহারকারী অংশীদার',
				rightToObject:
					'বৈধ স্বার্থের ভিত্তিতে প্রক্রিয়াকরণে আপত্তি জানানোর অধিকার আপনার আছে।',
				vendorsUseLegitimateInterest: '{count} ভেন্ডর বৈধ স্বার্থ দাবি করে',
				withYourPermission: 'আপনার অনুমতিতে',
			},
			specialPurposes: {
				title: 'অপরিহার্য কার্যাবলি (বাধ্যতামূলক)',
				tooltip:
					'সাইটের কার্যকারিতা ও নিরাপত্তার জন্য এগুলো প্রয়োজন। IAB TCF অনুযায়ী, এই বিশেষ উদ্দেশ্যগুলোতে আপনি আপত্তি জানাতে পারবেন না।',
			},
			tabs: {
				purposes: 'উদ্দেশ্য',
				vendors: 'ভেন্ডর',
			},
			title: 'গোপনীয়তা সেটিংস',
			vendorList: {
				adTechProvidersHeading: 'Google বিজ্ঞাপন প্রযুক্তি প্রদানকারী',
				adTechProvidersNotice:
					'Google এই বিজ্ঞাপন প্রযুক্তি প্রদানকারীদের সঙ্গে IAB ফ্রেমওয়ার্কের বাইরে কাজ করে। আপনার সম্মতি কোনো প্রদানকারীর কাছে তখনই পৌঁছায়, যখন আপনি সেটি চালু করেন এবং সেই সঙ্গে ডিভাইসে তথ্য সংরক্ষণ ও ব্যক্তিগতকৃত বিজ্ঞাপনেরও অনুমতি দেন।',
				consentCount: '{count}টি সম্মতির ভিত্তিতে',
				consentFor: '{name}-এর জন্য সম্মতি',
				customVendorsHeading: 'কাস্টম অংশীদার',
				customVendorsNotice:
					'এরা কাস্টম অংশীদার, যারা IAB স্বচ্ছতা ও সম্মতি ফ্রেমওয়ার্কে (TCF) নিবন্ধিত নয়। তারা আপনার সম্মতির ভিত্তিতে ডেটা প্রক্রিয়া করে এবং তাদের গোপনীয়তা চর্চা IAB-নিবন্ধিত ভেন্ডরদের থেকে আলাদা হতে পারে।',
				dataCategories: 'ডেটার বিভাগ',
				dataCategoryFallback: 'ডেটার বিভাগ {id}',
				features: 'বৈশিষ্ট্য',
				iabVendorsHeading: 'IAB-নিবন্ধিত ভেন্ডর',
				iabVendorsNotice:
					'এই অংশীদাররা IAB স্বচ্ছতা ও সম্মতি ফ্রেমওয়ার্কে (TCF) নিবন্ধিত, যা সম্মতি ব্যবস্থাপনার একটি শিল্প মানদণ্ড।',
				legitimateInterest: 'বৈধ স্বার্থ',
				legitimateInterestCount: '{count}টি বৈধ স্বার্থের ভিত্তিতে',
				maxAge: 'সর্বোচ্চ মেয়াদ: {days} দিন',
				maxAgeRefreshes: '(নবায়ন হয়)',
				noVendorsFound: '"{searchTerm}"-এর সঙ্গে মেলে এমন কোনো ভেন্ডর পাওয়া যায়নি',
				nonCookieAccess: 'কুকি-বহির্ভূত অ্যাক্সেস',
				partnerCount: '{count} অংশীদার',
				partnerPlural: 'অংশীদার',
				partnerSingular: 'অংশীদার',
				privacyPolicy: 'গোপনীয়তা নীতি',
				purposeCount: '{count}টি উদ্দেশ্য',
				purposeFallback: 'উদ্দেশ্য {id}',
				purposes: 'উদ্দেশ্য',
				requiredNotice: 'সাইটের কার্যকারিতার জন্য প্রয়োজনীয়, বন্ধ করা যায় না',
				retainedDays: 'সংরক্ষিত থাকে: {days} দিন',
				retention: 'সংরক্ষণের মেয়াদ: {days} দিন',
				search: 'ভেন্ডর খুঁজুন...',
				showMorePartners: 'আরও অংশীদার দেখান',
				showingCount: '{total}টির মধ্যে {filtered}টি ভেন্ডর',
				specialFeatures: 'বিশেষ বৈশিষ্ট্য',
				specialPurposes: 'বিশেষ উদ্দেশ্য',
				storageDisclosure: 'স্টোরেজ সংক্রান্ত তথ্য',
				usesCookies: 'কুকি ব্যবহার করে',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'কুকি নীতি',
		privacyPolicy: 'গোপনীয়তা নীতি',
		termsOfService: 'পরিষেবার শর্তাবলি',
	},
	optOut: {
		action: 'অপ্ট আউট করুন',
		done: 'সম্পন্ন',
		headingAll: 'আপনার ব্যক্তিগত তথ্যের বিক্রয় ও শেয়ারিং এবং লক্ষ্যযুক্ত বিজ্ঞাপন',
		headingSaleAndShare: 'আপনার ব্যক্তিগত তথ্যের বিক্রয় ও শেয়ারিং',
		headingSaleAndTargetedAds: 'আপনার ব্যক্তিগত তথ্যের বিক্রয় এবং লক্ষ্যযুক্ত বিজ্ঞাপন',
		lockedByAccount:
			'আপনার অ্যাকাউন্ট থেকে অপ্ট-আউট করা হয়েছে, এবং সাইন ইন করার পর আপনি এটি পরিবর্তন করতে পারবেন।',
		lockedByGpc:
			'আপনার ব্রাউজারের Global Privacy Control সংকেত চালু আছে, তাই এটি বন্ধ থাকবে।',
		notOptedOut: 'আপনি এই ব্রাউজারে অপ্ট আউট করেননি।',
		optInCancel: 'অপ্ট-আউট থাকুন',
		optInConfirm: 'আবার অপ্ট-ইন করুন',
		optInDescription: 'নিশ্চিত করলে এই ব্রাউজারে আপনার অপ্ট-আউট শেষ হবে।',
		optInDescriptionWithRights:
			'নিশ্চিত করলে এই ব্রাউজারে {rights} থেকে আপনার অপ্ট-আউট শেষ হবে।',
		optInLink: 'আবার অপ্ট-ইন করুন…',
		optInTitle: 'আবার অপ্ট-ইন করবেন?',
		receiptAccount: 'এই ব্রাউজার এবং আপনার অ্যাকাউন্টে আপনি অপ্ট-আউট করেছেন।',
		receiptAccountWithRights:
			'এই ব্রাউজার এবং আপনার অ্যাকাউন্টে আপনি {rights} থেকে অপ্ট-আউট করেছেন।',
		receiptBrowser: 'এই ব্রাউজারে আপনি অপ্ট-আউট করেছেন।',
		receiptBrowserWithRights: 'এই ব্রাউজারে আপনি {rights} থেকে অপ্ট-আউট করেছেন।',
		recordedLabel: 'রেকর্ড করা হয়েছে',
		referenceLabel: 'রেফারেন্স',
		rightsAll: 'বিক্রয়, শেয়ারিং এবং লক্ষ্যযুক্ত বিজ্ঞাপন',
		rightsSaleAndShare: 'বিক্রয় এবং শেয়ারিং',
		rightsSaleAndTargetedAds: 'বিক্রয় এবং লক্ষ্যযুক্ত বিজ্ঞাপন',
		statusRequest: 'অপ্ট-আউট অনুরোধ কার্যকর হয়েছে',
		statusSignal: 'অপ্ট-আউট পছন্দের সংকেত কার্যকর হয়েছে',
	},
	privacyChoices: {
		acceptAll: 'সব গ্রহণ করুন',
		advertisingFollowsSale: 'বিজ্ঞাপন আপনার উপরের পছন্দ অনুযায়ী চলে।',
		advertisingTitle: 'বিজ্ঞাপন',
		allow: 'অনুমতি দিন',
		alwaysOn: 'সবসময় চালু',
		announceChoicesSaved: 'পছন্দগুলো সংরক্ষিত হয়েছে।',
		announceOptionalOff: 'ঐচ্ছিক ব্যবহারগুলো বন্ধ করা হয়েছে।',
		announceSaved: '{message} সংরক্ষিত হয়েছে।',
		askAll: 'লক্ষ্যযুক্ত বিজ্ঞাপনসহ নানা কাজে আপনার ব্যক্তিগত তথ্য বিক্রি বা শেয়ার করতে',
		askSaleAndShare: 'আপনার ব্যক্তিগত তথ্য বিক্রি বা শেয়ার করতে',
		askSaleAndTargetedAds:
			'আপনার ব্যক্তিগত তথ্য বিক্রি করতে বা লক্ষ্যযুক্ত বিজ্ঞাপনে ব্যবহার করতে',
		bannerAllowedRightsOff:
			'ঐচ্ছিক কুকির অনুমতি দেওয়া হয়েছে। {rights} বন্ধ থাকছে। আপনি “আপনার গোপনীয়তা পছন্দ” থেকে এটি পরিবর্তন করতে পারেন।',
		bannerAllowedRightsOffGpc:
			'ঐচ্ছিক কুকির অনুমতি দেওয়া হয়েছে। আপনার Global Privacy Control সংকেতের কারণে {rights} বন্ধ থাকছে। আপনি “আপনার গোপনীয়তা পছন্দ” থেকে এটি পরিবর্তন করতে পারেন।',
		bannerRejected:
			'ঐচ্ছিক কুকি প্রত্যাখ্যান করা হয়েছে। আপনি “আপনার গোপনীয়তা পছন্দ” থেকে এটি পরিবর্তন করতে পারেন।',
		barDescription:
			'আপনার অভিজ্ঞতা উন্নত করতে এবং ট্রাফিক বিশ্লেষণ করতে আমরা কুকি ব্যবহার করি।',
		businessFallback: 'এই সাইট',
		choiceRecorded: 'পছন্দ রেকর্ড করা হয়েছে।',
		choicesSaved:
			'পছন্দ সংরক্ষিত হয়েছে। আপনি “আপনার গোপনীয়তা পছন্দ” থেকে সেগুলো পরিবর্তন করতে পারেন।',
		choose: 'বেছে নিন',
		chooseWhatToAllow: 'কীসের অনুমতি দেবেন বেছে নিন',
		close: 'বন্ধ করুন',
		confirm: 'নিশ্চিত করুন',
		confirmDescriptionOptIn:
			'{business} {rights} পারবে। আপনি যেকোনো সময় এটি পরিবর্তন করতে পারেন।',
		confirmDescriptionOptOut:
			'{business} {rights} পারবে। আপনি যেকোনো সময় আবার অপ্ট আউট করতে পারেন।',
		confirmKeepOptedOut: 'অপ্ট-আউট থাকুন',
		confirmOptBackIn: 'আপনি আবার সম্মতি দিতে চান কিনা তা নিশ্চিত করুন।',
		confirmTitleOptIn: '{rights}-এর অনুমতি দেবেন?',
		confirmTitleOptOut: 'আবার {rights}-এর অনুমতি দেবেন?',
		copyFailed: 'কপি করা যায়নি। আপনার রেফারেন্স নির্বাচন করে কপি করুন:',
		copyFailedAnnouncement: 'কপি করা যায়নি। আপনার সম্পূর্ণ রেফারেন্স রসিদে দেখানো আছে।',
		copyReference: 'রেফারেন্স কপি করুন',
		dialogIntro: 'আপনার পছন্দ সঙ্গে সঙ্গে কার্যকর হয়।',
		dialogTitle: 'আপনার গোপনীয়তা পছন্দ',
		done: 'সম্পন্ন',
		dontAllow: 'অনুমতি দেবেন না',
		euDialogIntro:
			'{business} কোন ঐচ্ছিক কুকি ব্যবহার করতে পারবে তা বেছে নিন। আপনি চালু না করলে ঐচ্ছিক কুকি বন্ধ থাকে।',
		euDialogTitle: 'গোপনীয়তা সেটিংস',
		gpcNote:
			'আপনার ব্রাউজার একটি Global Privacy Control সংকেত পাঠিয়েছে, তাই {business} {scope} {rights}। সংকেত চালু থাকা অবস্থায় “অনুমতি দিন” বিকল্পটি পাওয়া যাবে না।',
		justNow: 'এইমাত্র',
		needsGuardian: 'পিতামাতা বা অভিভাবকের প্রয়োজন',
		nestedSheetNote: 'গোপনীয়তা সেটিংসে সংরক্ষণ করলে পরিবর্তন কার্যকর হবে।',
		notAvailableHere: 'আপনার অবস্থানে উপলব্ধ নয়।',
		noticeBarDescription:
			'এই সাইট চালাতে, ট্রাফিক পরিমাপ করতে এবং বিজ্ঞাপন ব্যক্তিগতকৃত করতে আমরা কুকি ব্যবহার করি। আপনি যেকোনো সময় অপ্ট আউট করতে পারেন।',
		noticeBarDescriptionGpc:
			'এই সাইট চালাতে এবং ট্রাফিক পরিমাপ করতে আমরা কুকি ব্যবহার করি। আপনার Global Privacy Control সংকেত মেনে চলা হচ্ছে।',
		noticeGpcHonored: 'আপনার ব্রাউজারের Global Privacy Control সংকেত মেনে চলা হচ্ছে।',
		noticeRightsAction: 'আমার ডেটা বিক্রি বা শেয়ার করবেন না',
		nudge: 'আগে দুটি বোতামের একটি বেছে নিন।',
		offBecauseOptedOut: 'আপনি অপ্ট-আউট করেছেন বলে বন্ধ আছে।',
		optInBarDescription:
			'ঐচ্ছিক কুকি ব্যবহার বা {rights} আগে {business} আপনার অনুমতি চায়।',
		optInDescription:
			'আপনার অনুমতি পেলে {business} সাইটের ফিচার ও বিশ্লেষণের জন্য ঐচ্ছিক কুকি ব্যবহার করবে এবং {rights} পারবে। আপনি অনুমতি না দিলে কিছুই চালু হবে না।',
		optInTitle: 'আপনার গোপনীয়তা পছন্দ',
		optOutOption: 'অপ্ট আউট করুন',
		panelExpanded: 'আরও বিকল্প দেখানো হচ্ছে।',
		policyColumn: 'গোপনীয়তা নীতি',
		preferencesClose: 'পছন্দ বন্ধ করুন',
		preferencesOnCount: '{count}টি চালু',
		preferencesSheetIntro: 'পরিবর্তন সঙ্গে সঙ্গে কার্যকর হয়।',
		preferencesSummary: 'সাইটের ফিচার ও বিশ্লেষণ',
		preferencesTitle: 'পছন্দ',
		privacyLinks: 'গোপনীয়তা লিঙ্ক',
		purposeColumn: 'উদ্দেশ্য',
		receiptAllowed: '{rights}-এর অনুমতি দেওয়া হয়েছে',
		receiptDetails: 'বিস্তারিত',
		receiptFromGpc: 'আপনার Global Privacy Control সংকেত থেকে',
		receiptLive: 'এই ব্রাউজারের Global Privacy Control সংকেত মেনে চলা হচ্ছে',
		receiptLiveDetail: 'প্রতিবার ভিজিটের সময় আপনার ব্রাউজার থেকে পড়া হয়।',
		receiptOptedOut: '{rights} থেকে অপ্ট আউট করা হয়েছে',
		receiptRecorded: 'রেকর্ড করা হয়েছে: {date}',
		receiptReference: 'রেফারেন্স',
		receiptSavedAccount: 'আপনার অ্যাকাউন্টে সংরক্ষিত · {date}',
		receiptSavedBrowser: 'এই ব্রাউজারের জন্য সংরক্ষিত · {date}',
		receiptScopeAccount: 'এই ব্রাউজার এবং আপনার {business} অ্যাকাউন্টে প্রযোজ্য।',
		receiptScopeAccountUnnamed: 'এই ব্রাউজার এবং আপনার অ্যাকাউন্টে প্রযোজ্য।',
		receiptScopeBrowser:
			'এই ব্রাউজারে প্রযোজ্য। আপনার অ্যাকাউন্টেও প্রয়োগ করতে সাইন ইন করুন।',
		receiptViaGpc: 'Global Privacy Control সংকেত',
		referenceCopied: 'রেফারেন্স কপি করা হয়েছে।',
		refuseAll:
			'আপনার ব্যক্তিগত তথ্য বিক্রি বা শেয়ার করবে না, লক্ষ্যযুক্ত বিজ্ঞাপনেও ব্যবহার করবে না',
		refuseSaleAndShare: 'আপনার ব্যক্তিগত তথ্য বিক্রি বা শেয়ার করবে না',
		refuseSaleAndTargetedAds:
			'আপনার ব্যক্তিগত তথ্য বিক্রি করবে না, লক্ষ্যযুক্ত বিজ্ঞাপনেও ব্যবহার করবে না',
		rejectAll: 'সব প্রত্যাখ্যান করুন',
		requestHonored: 'অনুরোধ গৃহীত হয়েছে',
		rightsAllowed: '{rights}-এর অনুমতি দেওয়া হয়েছে।',
		rightsNotAllowed: '{rights}-এর অনুমতি দেওয়া হয়নি।',
		rightsOptedOut: '{rights} থেকে অপ্ট আউট করা হয়েছে।',
		saleAllowed: '{business} {rights} পারবে।',
		saleGroupOptIn: '{rights}-এর অনুমতি দিন',
		saleGroupSaleAndTargetedAds:
			'আমার ব্যক্তিগত ডেটার বিক্রয় এবং লক্ষ্যযুক্ত বিজ্ঞাপন থেকে অপ্ট আউট করুন',
		saleOffByDefault: 'ডিফল্টভাবে বন্ধ। আপনি অনুমতি না দিলে {business} {rights}।',
		saleRefused: '{business} {scope} {rights}।',
		saveChoices: 'পছন্দ সংরক্ষণ করুন',
		saveInSettings: 'গোপনীয়তা সেটিংসে আপনার পছন্দ সংরক্ষণ করুন',
		savedAutomatically: 'স্বয়ংক্রিয়ভাবে সংরক্ষিত হয়',
		savedCue: 'সংরক্ষিত',
		scopeAccount: 'এই ব্রাউজারে বা আপনার {business} অ্যাকাউন্টে',
		scopeAccountUnnamed: 'এই ব্রাউজারে বা আপনার অ্যাকাউন্টে',
		scopeBrowser: 'এই ব্রাউজারে',
		shortAll: 'বিজ্ঞাপনের জন্য আপনার ডেটা বিক্রি বা শেয়ার করার',
		shortSaleAndShare: 'আপনার ডেটা বিক্রি বা শেয়ার করার',
		shortSaleAndTargetedAds: 'আপনার ডেটা বিক্রি বা বিজ্ঞাপনে ব্যবহার করার',
		staleView:
			'এটি খোলার পর একটি পছন্দ পরিবর্তিত হয়েছে। পর্যালোচনা করে আবার সংরক্ষণ করুন।',
		stateOff: 'বন্ধ',
		stateOn: 'চালু',
		switchColumn: 'চালু',
		switchedOff: '{name} বন্ধ।',
		switchedOn: '{name} চালু।',
		titleAll: 'বিক্রয়, শেয়ারিং ও লক্ষ্যযুক্ত বিজ্ঞাপন',
		titleSaleAndShare: 'বিক্রয় ও শেয়ারিং',
		titleSaleAndTargetedAds: 'বিক্রয় ও লক্ষ্যযুক্ত বিজ্ঞাপন',
		vendorColumn: 'ভেন্ডর',
		vendorPolicy: '{vendor}-এর গোপনীয়তা নীতি',
		vendorsClose: '{category} ভেন্ডর বন্ধ করুন',
		vendorsFor: '{category}-এর জন্য',
		vendorsHide: '{count}টি ভেন্ডর লুকান',
		vendorsHideOne: '1টি ভেন্ডর লুকান',
		vendorsOnCount: '{count}টি চালু',
		vendorsTable: '{category} ভেন্ডর',
		vendorsView: '{count}টি ভেন্ডর দেখুন',
		vendorsViewOne: '1টি ভেন্ডর দেখুন',
		yourChoices: 'আপনার পছন্দসমূহ',
		yourRights: 'আপনার অধিকারসমূহ',
	},
	rights: {
		californiaPrivacyChoices: 'আপনার ক্যালিফোর্নিয়া গোপনীয়তা পছন্দ',
		optOut: 'আমার ডেটা বিক্রি বা শেয়ার করবেন না',
		preferences: 'পছন্দ পরিচালনা করুন',
		privacyChoices: 'আপনার গোপনীয়তা পছন্দ',
	},
};

export default translations;
