import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'Приеми всички',
		acknowledge: 'Добре',
		close: 'Затвори',
		customize: 'Персонализирай',
		dismiss: 'Затвори',
		opensInNewTab: 'отваря се в нов раздел',
		rejectAll: 'Отхвърли всички',
		save: 'Запази настройките',
		securedBy: 'Съгласие чрез',
	},
	consentGate: {
		actionButton: 'Активирайте съгласие за {category}',
		error: 'This content could not be loaded.',
		loading: 'Loading content…',
		policyBlocked:
			"This content is unavailable under your region's consent policy.",
		title: 'Приемете съгласие за {category}, за да видите това съдържание.',
	},
	consentManagerDialog: {
		description:
			'Персонализирайте вашите настройки за поверителност тук. Можете да изберете кои видове бисквитки и технологии за проследяване разрешавате.',
		title: 'Настройки за поверителност',
		vendors: {
			disabledByCategory: 'Включете тази категория, за да изберете доставчици.',
			privacyPolicy: 'Политика за поверителност',
			switchLabel: 'Разреши {vendor}',
			title: 'Доставчици ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'Тези бисквитки ни помагат да разберем как посетителите взаимодействат с уебсайта и да подобрим неговата производителност.',
			title: 'Аналитика',
		},
		experience: {
			description:
				'Тези бисквитки ни помагат да осигурим по-добро потребителско изживяване и да тестваме нови функции.',
			title: 'Потребителско изживяване',
		},
		functionality: {
			description:
				'Тези бисквитки позволяват подобрена функционалност и персонализиране на уебсайта.',
			title: 'Функционалност',
		},
		marketing: {
			description:
				'Тези бисквитки се използват за показване на подходящи реклами и проследяване на тяхната ефективност.',
			title: 'Маркетинг',
		},
		necessary: {
			description:
				'Тези бисквитки са от съществено значение за правилното функциониране на уебсайта и не могат да бъдат деактивирани.',
			title: 'Строго необходими',
		},
	},
	cookieBanner: {
		description:
			'Този сайт използва бисквитки, за да подобри вашето потребителско изживяване, да анализира трафика на сайта и да показва персонализирано съдържание.',
		noticeDescription:
			'Използваме бисквитки и подобни технологии, за да поддържаме този сайт, да измерваме трафика и да персонализираме съдържанието и рекламите. Можете да се откажете или да управлявате предпочитанията си по всяко време.',
		noticeTitle: 'Известие за поверителност',
		title: 'Ценим вашата поверителност',
	},
	iab: {
		app: {
			consentStorage:
				'Изборът ви се съхранява на това устройство, в стандартното хранилище за настройки на приложението под ключове IABTCF, за срок до {days} дни. Срокът на съхранение се подновява, когато актуализирате избора си.',
			description:
				'Ние и {partnerCount, plural, one {нашият # партньор} other {нашите # партньора}} съхраняваме и/или осъществяваме достъп до информация на вашето устройство и обработваме лични данни, като уникални идентификатори и данни за сърфиране, за това приложение, за да:',
			legitimateInterestExplanation:
				'Някои партньори обработват лични данни, като уникални идентификатори и данни за сърфиране, на основание на своя законен интерес, вместо да искат съгласието ви. Това важи само за това приложение. Имате право да възразите срещу тази обработка за всяка цел и за всеки партньор.',
			scopeServiceSpecific:
				'Вашето съгласие важи само за това приложение и няма да повлияе на други услуги.',
			withdraw:
				'Можете да промените избора си или да оттеглите съгласието си по всяко време от Настройки за поверителност в това приложение.',
		},
		banner: {
			andMore: 'И още {count, plural, one {# партньор} other {# партньора}}...',
			description:
				'Ние и нашите {partnerCount} партньори съхраняваме и/или осъществяваме достъп до информация на вашето устройство и обработваме лични данни, като уникални идентификатори и данни за сърфиране, за този уебсайт, за да:',
			legitimateInterestNotice:
				'Някои партньори претендират за законен интерес да обработват вашите данни. Имате право да възразите срещу тази обработка, да персонализирате вашите избори и да оттеглите съгласието си по всяко време.',
			partnersLink: '{count, plural, one {# партньор} other {# партньора}}',
			scopeGroup:
				'Вашият избор се прилага към всички наши уебсайтове в тази група.',
			scopeServiceSpecific:
				'Вашето съгласие важи само за този уебсайт и няма да повлияе на други услуги.',
			title: 'Настройки за поверителност',
		},
		common: {
			acceptAll: 'Приеми всички',
			alwaysOn: 'Винаги включено',
			clearSelection: 'Изчисти',
			customPartner: 'Персонализиран партньор, нерегистриран в IAB',
			customize: 'Персонализирай',
			loadError: 'Предпочитанията не можаха да се заредят.',
			loading: 'Зареждане...',
			rejectAll: 'Отхвърли всички',
			retry: 'Опитайте отново',
			saveSettings: 'Запази настройките',
			showingSelectedVendor: 'Показване на избран доставчик',
		},
		preferenceCenter: {
			description:
				'Персонализирайте вашите настройки за поверителност тук. Можете да изберете кои видове бисквитки и технологии за проследяване разрешавате.',
			features: {
				description:
					'Тези средства за обработка могат да се използват единствено за една или няколко от целите, за които в това известие можете да направите избор.',
				title: 'Функции',
			},
			footer: {
				consentStorage:
					'Предпочитанията за съгласие се съхраняват в бисквитка с име "euconsent-v2" за {days} дни. Срокът на съхранение може да бъде подновен, когато актуализирате вашите предпочитания.',
			},
			purposeItem: {
				examples: 'Примери',
				legitimateInterest: 'Законен интерес',
				objectButton: 'Възразявам',
				objected: 'Възразено',
				partners: '{count, plural, one {# партньор} other {# партньора}}',
				partnersUsingPurpose: 'Партньори, използващи тази цел',
				rightToObject:
					'Имате право да възразите срещу обработка, базирана на законен интерес.',
				vendorsUseLegitimateInterest:
					'{count, plural, one {# доставчик претендира} other {# доставчика претендират}} за законен интерес',
				withYourPermission: 'С вашето разрешение',
			},
			specialPurposes: {
				title: 'Основни функции (задължителни)',
				tooltip:
					'Те са необходими за функционалността и сигурността на сайта. Съгласно IAB TCF не можете да възразите срещу тези специални цели.',
			},
			tabs: {
				purposes: 'Цели',
				vendors: 'Доставчици',
			},
			title: 'Настройки за поверителност',
			vendorList: {
				adTechProvidersHeading: 'Доставчици на рекламни технологии на Google',
				adTechProvidersNotice:
					'Google работи с тези доставчици на рекламни технологии извън рамката на IAB. Вашето съгласие достига до даден доставчик само ако го включите и разрешите също съхраняването на информация на вашето устройство и персонализираната реклама.',
				consentCount: '{count} със съгласие',
				consentFor: 'Съгласие за {name}',
				customVendorsHeading: 'Персонализирани партньори',
				customVendorsNotice:
					'Това са персонализирани партньори, които не са регистрирани в IAB Transparency & Consent Framework (TCF). Те обработват данни въз основа на вашето съгласие и може да имат различни практики за поверителност от регистрираните в IAB доставчици.',
				dataCategories: 'Категории данни',
				dataCategoryFallback: 'Категория данни {id}',
				features: 'Функции',
				iabVendorsHeading: 'Регистрирани доставчици в IAB',
				iabVendorsNotice:
					'Тези партньори са регистрирани в IAB Transparency & Consent Framework (TCF), индустриален стандарт за управление на съгласието',
				legitimateInterest: 'Законен интерес',
				legitimateInterestCount: '{count} на основание законен интерес',
				maxAge: 'Максимална давност: {days} д',
				noVendorsFound: 'Няма доставчици, които отговарят на „{searchTerm}“',
				nonCookieAccess: 'Достъп без бисквитки',
				partnerPlural: 'партньора',
				partnerSingular: 'партньор',
				privacyPolicy: 'Политика за поверителност',
				purposeCount: '{count} цели',
				purposeFallback: 'Цел {id}',
				purposes: 'Цели',
				requiredNotice:
					'Необходимо за функционалността на сайта, не може да бъде деактивирано',
				retainedDays: 'Съхранение: {days} д',
				retention: 'Съхранение: {days} д',
				search: 'Търсене на доставчици...',
				showMorePartners: 'Показване на още партньори',
				showingCount:
					'{filtered} от {total, plural, one {# доставчик} other {# доставчика}}',
				specialFeatures: 'Специални функции',
				specialPurposes: 'Специални цели',
				storageDisclosure: 'Декларация за съхранение',
				usesCookies: 'Използва бисквитки',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'Политика за бисквитки',
		privacyPolicy: 'Политика за поверителност',
		termsOfService: 'Общи условия',
	},
	optOut: {
		action: 'Отказ',
		done: 'Готово',
		headingAll:
			'Продажба и споделяне на личните ви данни и таргетирана реклама',
		headingSaleAndShare: 'Продажба и споделяне на личните ви данни',
		headingSaleAndTargetedAds:
			'Продажба на личните ви данни и таргетирана реклама',
		lockedByAccount:
			'Вашият акаунт е заявил отказ и можете да промените това след влизане.',
		lockedByGpc:
			'Сигналът Global Privacy Control на браузъра ви е включен, затова тази настройка остава изключена.',
		notOptedOut: 'Не сте се отказали в този браузър.',
		optInCancel: 'Остани отказан',
		optInConfirm: 'Включи се отново',
		optInDescription: 'Потвърждаването прекратява отказа ви в този браузър.',
		optInDescriptionWithRights:
			'Потвърждаването прекратява отказа ви от {rights} в този браузър.',
		optInLink: 'Включи се отново…',
		optInTitle: 'Да се включите ли отново?',
		receiptAccount: 'Отказали сте се в този браузър и в акаунта си.',
		receiptAccountWithRights:
			'Отказали сте се от {rights} в този браузър и в акаунта си.',
		receiptBrowser: 'Отказали сте се в този браузър.',
		receiptBrowserWithRights: 'Отказали сте се от {rights} в този браузър.',
		recordedLabel: 'Записано',
		referenceLabel: 'Референтен номер',
		rightsAll: 'продажба, споделяне и насочена реклама',
		rightsSaleAndShare: 'продажба и споделяне',
		rightsSaleAndTargetedAds: 'продажба и насочена реклама',
		statusRequest: 'Заявката за отказ е уважена',
		statusSignal: 'Сигналът за предпочитание за отказ е уважен',
	},
	privacyChoices: {
		acceptAll: 'Приеми всички',
		advertisingFollowsSale: 'Рекламата следва избора ви по-горе.',
		advertisingTitle: 'Реклама',
		allow: 'Разреши',
		alwaysOn: 'Винаги включено',
		announceChoicesSaved: 'Изборът е запазен.',
		announceOptionalOff: 'Незадължителните употреби са изключени.',
		announceSaved: '{message} Запазено.',
		askAll:
			'да продава или споделя личните ви данни, включително за таргетирана реклама',
		askSaleAndShare: 'да продава или споделя личните ви данни',
		askSaleAndTargetedAds:
			'да продава личните ви данни или да ги използва за таргетирана реклама',
		bannerAllowedRightsOff:
			'Незадължителните бисквитки са разрешени. {rights} остават изключени. Можете да промените това във „Вашите избори за поверителност“.',
		bannerAllowedRightsOffGpc:
			'Незадължителните бисквитки са разрешени. {rights} остават изключени заради вашия сигнал Global Privacy Control. Можете да промените това във „Вашите избори за поверителност“.',
		bannerRejected:
			'Незадължителните бисквитки са отхвърлени. Можете да промените това във „Вашите избори за поверителност“.',
		barDescription:
			'Използваме бисквитки, за да подобрим изживяването ви и да анализираме трафика.',
		businessFallback: 'този сайт',
		choiceRecorded: 'Изборът е записан.',
		choicesSaved:
			'Изборите са запазени. Можете да ги промените във „Вашите избори за поверителност“.',
		choose: 'Избери',
		chooseWhatToAllow: 'Избери какво да разрешиш',
		close: 'Затвори',
		confirm: 'Потвърди',
		confirmDescriptionOptIn:
			'{business} може {rights}. Можете да промените това по всяко време.',
		confirmDescriptionOptOut:
			'{business} може {rights}. Можете да се откажете отново по всяко време.',
		confirmKeepOptedOut: 'Остани отказан',
		confirmOptBackIn: 'Потвърдете, че искате да се включите отново.',
		confirmTitleOptIn: 'Да се разреши ли {rights}?',
		confirmTitleOptOut: 'Да се разреши ли отново {rights}?',
		copyFailed:
			'Копирането не бе успешно. Изберете и копирайте референтния си номер:',
		copyFailedAnnouncement:
			'Копирането не бе успешно. Пълният ви референтен номер е показан в потвърждението.',
		copyReference: 'Копирай референтния номер',
		dialogIntro: 'Изборите ви се прилагат веднага.',
		dialogTitle: 'Вашите избори за поверителност',
		done: 'Готово',
		dontAllow: 'Не разрешавай',
		euDialogIntro:
			'Изберете кои незадължителни бисквитки може да използва {business}. Незадължителните бисквитки остават изключени, освен ако не ги включите.',
		euDialogTitle: 'Настройки за поверителност',
		gpcNote:
			'Браузърът ви изпрати сигнал Global Privacy Control, затова {business} {rights} {scope}. „Разреши“ не е налично, докато сигналът е включен.',
		justNow: 'току-що',
		needsGuardian: 'Изисква родител или настойник',
		nestedSheetNote:
			'Промените се прилагат, когато запазите в „Настройки за поверителност“.',
		notAvailableHere: 'Не е налично във вашия регион.',
		noticeBarDescription:
			'Използваме бисквитки, за да поддържаме този сайт, да измерваме трафика и да персонализираме рекламите. Можете да се откажете по всяко време.',
		noticeBarDescriptionGpc:
			'Използваме бисквитки, за да поддържаме този сайт и да измерваме трафика. Вашият сигнал Global Privacy Control се зачита.',
		noticeGpcHonored:
			'Сигналът Global Privacy Control на браузъра ви се зачита.',
		noticeRightsAction: 'Не продавайте и не споделяйте данните ми',
		nudge: 'Първо изберете един от двата бутона.',
		offBecauseOptedOut: 'Изключено, защото се отказахте.',
		optInBarDescription:
			'{business} пита, преди да използва незадължителни бисквитки или {rights}.',
		optInDescription:
			'С ваше разрешение {business} ще използва незадължителни бисквитки за функции на сайта и анализи и ще може {rights}. Нищо не се включва, освен ако не го разрешите.',
		optInTitle: 'Вашите избори за поверителност',
		optOutOption: 'Отказ',
		panelExpanded: 'Показани са още опции.',
		policyColumn: 'Политика за поверителност',
		preferencesClose: 'Затвори предпочитанията',
		preferencesOnCount: 'Включени: {count}',
		preferencesSheetIntro: 'Промените се прилагат веднага.',
		preferencesSummary: 'Функции на сайта и анализи',
		preferencesTitle: 'Предпочитания',
		privacyLinks: 'Връзки за поверителност',
		purposeColumn: 'Цел',
		receiptAllowed: 'Разрешено: {rights}',
		receiptDetails: 'Подробности',
		receiptFromGpc: 'от вашия сигнал Global Privacy Control',
		receiptLive: 'Зачита се сигналът Global Privacy Control от този браузър',
		receiptLiveDetail: 'Чете се от браузъра ви при всяко посещение.',
		receiptOptedOut: 'Отказ от {rights}',
		receiptRecorded: 'Записано: {date}',
		receiptReference: 'Референтен номер',
		receiptSavedAccount: 'Запазено в акаунта ви · {date}',
		receiptSavedBrowser: 'Запазено за този браузър · {date}',
		receiptScopeAccount: 'Важи за този браузър и за вашия акаунт в {business}.',
		receiptScopeAccountUnnamed: 'Важи за този браузър и за вашия акаунт.',
		receiptScopeBrowser:
			'Важи за този браузър. Влезте в профила си, за да важи и за акаунта ви.',
		receiptViaGpc: 'Сигнал Global Privacy Control',
		referenceCopied: 'Референтният номер е копиран.',
		refuseAll:
			'няма да продава или споделя личните ви данни, нито да ги използва за таргетирана реклама',
		refuseSaleAndShare: 'няма да продава или споделя личните ви данни',
		refuseSaleAndTargetedAds:
			'няма да продава личните ви данни, нито да ги използва за таргетирана реклама',
		rejectAll: 'Отхвърли всички',
		requestHonored: 'Заявката е изпълнена',
		rightsAllowed: '{rights}: разрешено.',
		rightsNotAllowed: '{rights}: не е разрешено.',
		rightsOptedOut: 'Отказахте се от {rights}.',
		saleAllowed: '{business} може {rights}.',
		saleGroupOptIn: 'Разреши {rights}',
		saleGroupSaleAndTargetedAds:
			'Отказ от продажбата на личните ми данни и от таргетирана реклама',
		saleOffByDefault:
			'Изключено по подразбиране. {business} {rights}, освен ако не го разрешите.',
		saleRefused: '{business} {rights} {scope}.',
		saveChoices: 'Запази изборите',
		saveInSettings: 'Запазете изборите си в „Настройки за поверителност“',
		savedAutomatically: 'Запазва се автоматично',
		savedCue: 'Запазено',
		scopeAccount: 'в този браузър или за вашия акаунт в {business}',
		scopeAccountUnnamed: 'в този браузър или за вашия акаунт',
		scopeBrowser: 'в този браузър',
		shortAll: 'да продава или споделя данните ви за реклами',
		shortSaleAndShare: 'да продава или споделя данните ви',
		shortSaleAndTargetedAds:
			'да продава данните ви или да ги използва за реклами',
		staleView:
			'Избор се е променил, откакто отворихте това. Прегледайте и запазете отново.',
		stateOff: 'Изключено',
		stateOn: 'Включено',
		switchColumn: 'Включено',
		switchedOff: '{name}: изключено.',
		switchedOn: '{name}: включено.',
		titleAll: 'Продажба, споделяне и таргетирана реклама',
		titleSaleAndShare: 'Продажба и споделяне',
		titleSaleAndTargetedAds: 'Продажба и таргетирана реклама',
		vendorColumn: 'Доставчик',
		vendorPolicy: 'Политика за поверителност на {vendor}',
		vendorsClose: 'Затвори доставчиците за {category}',
		vendorsFor: 'за {category}',
		vendorsHide: 'Скрий {count} доставчици',
		vendorsHideOne: 'Скрий 1 доставчик',
		vendorsOnCount: 'Включени: {count}',
		vendorsTable: 'Доставчици за {category}',
		vendorsView: 'Виж {count} доставчици',
		vendorsViewOne: 'Виж 1 доставчик',
		yourChoices: 'Вашият избор',
		yourRights: 'Вашите права',
	},
	rights: {
		californiaPrivacyChoices: 'Вашите избори за поверителност в Калифорния',
		optOut: 'Не продавайте и не споделяйте данните ми',
		preferences: 'Управление на предпочитанията',
		privacyChoices: 'Вашите избори за поверителност',
	},
};
export default translations;
