import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'Принять все',
		acknowledge: 'Понятно',
		close: 'Закрыть',
		customize: 'Настроить',
		dismiss: 'Скрыть',
		opensInNewTab: 'открывается в новой вкладке',
		rejectAll: 'Отклонить все',
		save: 'Сохранить настройки',
		securedBy: 'Согласие с помощью',
	},
	consentGate: {
		actionButton: 'Дать согласие на «{category}»',
		error: 'Не удалось загрузить это содержимое.',
		loading: 'Загрузка содержимого…',
		policyBlocked:
			'Это содержимое недоступно согласно политике согласия, действующей в вашем регионе.',
		title:
			'Чтобы просмотреть это содержимое, дайте согласие на категорию «{category}».',
	},
	consentManagerDialog: {
		description:
			'Здесь вы можете изменить настройки конфиденциальности. Выберите, какие типы файлов cookie и технологий отслеживания вы разрешаете.',
		title: 'Настройки конфиденциальности',
		vendors: {
			disabledByCategory: 'Включите эту категорию, чтобы выбрать поставщиков.',
			privacyPolicy: 'Политика конфиденциальности',
			switchLabel: 'Разрешить {vendor}',
			title: 'Поставщики ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'Эти файлы cookie помогают нам понять, как посетители взаимодействуют с сайтом, и улучшить его работу.',
			title: 'Аналитика',
		},
		experience: {
			description:
				'Эти файлы cookie помогают нам сделать сайт удобнее и тестировать новые функции.',
			title: 'Удобство использования',
		},
		functionality: {
			description:
				'Эти файлы cookie обеспечивают расширенные функции и персонализацию сайта.',
			title: 'Функциональность',
		},
		marketing: {
			description:
				'Эти файлы cookie используются для показа релевантной рекламы и оценки её эффективности.',
			title: 'Маркетинг',
		},
		necessary: {
			description:
				'Эти файлы cookie необходимы для правильной работы сайта и не могут быть отключены.',
			title: 'Строго необходимые',
		},
	},
	cookieBanner: {
		description:
			'Этот сайт использует файлы cookie, чтобы сделать работу с ним удобнее, анализировать посещаемость и показывать персонализированный контент.',
		noticeDescription:
			'Мы используем файлы cookie и аналогичные технологии для работы этого сайта, оценки посещаемости и персонализации контента и рекламы. Вы можете в любой момент отказаться или изменить свои настройки.',
		noticeTitle: 'Уведомление о конфиденциальности',
		title: 'Мы ценим вашу конфиденциальность',
	},
	iab: {
		app: {
			consentStorage:
				'Ваш выбор хранится на этом устройстве, в стандартном хранилище настроек приложения под ключами IABTCF, не дольше {days} дн. Срок хранения продлевается, когда вы изменяете свой выбор.',
			description:
				'Мы и наши партнёры ({partnerCount}) храним информацию на вашем устройстве и/или получаем к ней доступ, а также обрабатываем персональные данные, такие как уникальные идентификаторы и данные о просмотре страниц, для этого приложения, чтобы:',
			legitimateInterestExplanation:
				'Некоторые партнёры обрабатывают персональные данные, такие как уникальные идентификаторы и данные о просмотре страниц, на основании своего законного интереса, не запрашивая согласия. Это касается только этого приложения. Вы вправе возразить против такой обработки для каждой цели и каждого партнёра.',
			scopeServiceSpecific:
				'Ваше согласие действует только для этого приложения и не влияет на другие сервисы.',
			withdraw:
				'Вы можете в любой момент изменить свой выбор или отозвать согласие в разделе «Настройки конфиденциальности» этого приложения.',
		},
		banner: {
			andMore: 'И ещё {count}...',
			description:
				'Мы и наши партнёры ({partnerCount}) храним информацию на вашем устройстве и/или получаем к ней доступ, а также обрабатываем персональные данные, такие как уникальные идентификаторы и данные о просмотре страниц, для этого сайта, чтобы:',
			legitimateInterestNotice:
				'Некоторые партнёры заявляют о законном интересе в обработке ваших данных. Вы вправе возразить против такой обработки, изменить свой выбор и в любой момент отозвать согласие.',
			partnersLink: 'партнёры ({count})',
			scopeGroup: 'Ваш выбор распространяется на все наши сайты в этой группе.',
			scopeServiceSpecific:
				'Ваше согласие действует только для этого сайта и не влияет на другие сервисы.',
			title: 'Настройки конфиденциальности',
		},
		common: {
			acceptAll: 'Принять все',
			alwaysOn: 'Всегда включено',
			clearSelection: 'Очистить',
			customPartner: 'Партнёр, не зарегистрированный в IAB',
			customize: 'Настроить',
			loadError: 'Не удалось загрузить настройки.',
			loading: 'Загрузка...',
			rejectAll: 'Отклонить все',
			retry: 'Повторить',
			saveSettings: 'Сохранить настройки',
			showingSelectedVendor: 'Показан выбранный поставщик',
		},
		preferenceCenter: {
			description:
				'Здесь вы можете изменить настройки конфиденциальности. Выберите, какие типы файлов cookie и технологий отслеживания вы разрешаете.',
			features: {
				description:
					'Эти способы обработки могут применяться только для достижения одной или нескольких целей, в отношении которых вам предоставлен выбор в этом уведомлении.',
				title: 'Функции',
			},
			footer: {
				consentStorage:
					'Настройки согласия хранятся в файле cookie «euconsent-v2» в течение {days} дн. Срок хранения может продлеваться, когда вы изменяете настройки.',
			},
			purposeItem: {
				examples: 'Примеры',
				legitimateInterest: 'Законный интерес',
				objectButton: 'Возразить',
				objected: 'Возражение учтено',
				partners: 'Партнёры: {count}',
				partnersUsingPurpose: 'Партнёры, обрабатывающие данные для этой цели',
				rightToObject:
					'Вы вправе возразить против обработки на основании законного интереса.',
				vendorsUseLegitimateInterest:
					'Поставщики, заявляющие о законном интересе: {count}',
				withYourPermission: 'С вашего согласия',
			},
			specialPurposes: {
				title: 'Необходимые функции (обязательные)',
				tooltip:
					'Они необходимы для работы и безопасности сайта. Согласно IAB TCF, вы не можете возразить против этих особых целей.',
			},
			tabs: {
				purposes: 'Цели',
				vendors: 'Поставщики',
			},
			title: 'Настройки конфиденциальности',
			vendorList: {
				adTechProvidersHeading: 'Поставщики рекламных технологий Google',
				adTechProvidersNotice:
					'Google сотрудничает с этими поставщиками рекламных технологий вне рамок IAB. Ваше согласие передаётся поставщику, только если вы включите его, а также разрешите хранение данных на устройстве и персонализированную рекламу.',
				consentCount: 'согласие: {count}',
				consentFor: 'Согласие для {name}',
				customVendorsHeading: 'Другие партнёры',
				customVendorsNotice:
					'Эти партнёры не зарегистрированы в системе обеспечения прозрачности и управления согласием IAB (TCF). Они обрабатывают данные на основании вашего согласия, и их подход к защите конфиденциальности может отличаться от подхода поставщиков, зарегистрированных в IAB.',
				dataCategories: 'Категории данных',
				dataCategoryFallback: 'Категория данных {id}',
				features: 'Функции',
				iabVendorsHeading: 'Поставщики, зарегистрированные в IAB',
				iabVendorsNotice:
					'Эти партнёры зарегистрированы в системе обеспечения прозрачности и управления согласием IAB (TCF) — отраслевом стандарте управления согласием',
				legitimateInterest: 'Законный интерес',
				legitimateInterestCount: 'законный интерес: {count}',
				maxAge: 'Макс. срок: {days} дн.',
				maxAgeRefreshes: '(продлевается)',
				noVendorsFound: 'По запросу «{searchTerm}» поставщики не найдены',
				nonCookieAccess: 'Доступ без файлов cookie',
				partnerCount: 'Партнёры: {count}',
				partnerPlural: 'партнёров',
				partnerSingular: 'партнёр',
				privacyPolicy: 'Политика конфиденциальности',
				purposeCount: 'Цели: {count}',
				purposeFallback: 'Цель {id}',
				purposes: 'Цели',
				requiredNotice: 'Необходимо для работы сайта, нельзя отключить',
				retainedDays: 'Хранится: {days} дн.',
				retention: 'Срок хранения: {days} дн.',
				search: 'Поиск поставщиков...',
				showMorePartners: 'Показать больше партнёров',
				showingCount: 'Показано: {filtered} из {total}',
				specialFeatures: 'Особые функции',
				specialPurposes: 'Особые цели',
				storageDisclosure: 'Сведения о хранении данных',
				usesCookies: 'Использует файлы cookie',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'Политика использования файлов cookie',
		privacyPolicy: 'Политика конфиденциальности',
		termsOfService: 'Условия использования',
	},
	optOut: {
		action: 'Отказаться',
		done: 'Готово',
		headingAll:
			'Продажа и передача ваших персональных данных и таргетированная реклама',
		headingSaleAndShare: 'Продажа и передача ваших персональных данных',
		headingSaleAndTargetedAds:
			'Продажа ваших персональных данных и таргетированная реклама',
		lockedByAccount:
			'Для вашей учётной записи установлен отказ, и вы можете изменить это после входа.',
		lockedByGpc:
			'Сигнал Global Privacy Control в вашем браузере включён, поэтому эта настройка остаётся отключённой.',
		notOptedOut: 'Вы не отказались в этом браузере.',
		optInCancel: 'Оставить отказ',
		optInConfirm: 'Снова согласиться',
		optInDescription: 'Подтверждение отменит ваш отказ в этом браузере.',
		optInDescriptionWithRights:
			'Подтверждение отменит ваш отказ от {rights} в этом браузере.',
		optInLink: 'Снова согласиться…',
		optInTitle: 'Снова согласиться?',
		receiptAccount: 'Вы отказались в этом браузере и в своей учётной записи.',
		receiptAccountWithRights:
			'Вы отказались от {rights} в этом браузере и в своей учётной записи.',
		receiptBrowser: 'Вы отказались в этом браузере.',
		receiptBrowserWithRights: 'Вы отказались от {rights} в этом браузере.',
		recordedLabel: 'Записано',
		referenceLabel: 'Номер обращения',
		rightsAll: 'продажи, передачи и таргетированной рекламы',
		rightsSaleAndShare: 'продажи и передачи',
		rightsSaleAndTargetedAds: 'продажи и таргетированной рекламы',
		statusRequest: 'Запрос на отказ выполнен',
		statusSignal: 'Сигнал предпочтения отказа выполнен',
	},
	privacyChoices: {
		acceptAll: 'Принять все',
		advertisingFollowsSale: 'Реклама зависит от вашего выбора выше.',
		advertisingTitle: 'Реклама',
		allow: 'Разрешить',
		alwaysOn: 'Всегда включено',
		announceChoicesSaved: 'Настройки сохранены.',
		announceOptionalOff: 'Необязательные способы использования отключены.',
		announceSaved: '{message} Сохранено.',
		askAll:
			'продавать или передавать ваши персональные данные, в том числе для таргетированной рекламы',
		askSaleAndShare: 'продавать или передавать ваши персональные данные',
		askSaleAndTargetedAds:
			'продавать ваши персональные данные или использовать их для таргетированной рекламы',
		bannerAllowedRightsOff:
			'Необязательные файлы cookie разрешены. {rights} остаются отключёнными. Изменить это можно в разделе «Ваши настройки конфиденциальности».',
		bannerAllowedRightsOffGpc:
			'Необязательные файлы cookie разрешены. {rights} остаются отключёнными из-за сигнала Global Privacy Control вашего браузера. Изменить это можно в разделе «Ваши настройки конфиденциальности».',
		bannerRejected:
			'Необязательные файлы cookie отклонены. Изменить это можно в разделе «Ваши настройки конфиденциальности».',
		barDescription:
			'Мы используем файлы cookie, чтобы сделать сайт удобнее и анализировать посещаемость.',
		businessFallback: 'этот сайт',
		choiceRecorded: 'Выбор записан.',
		choicesSaved:
			'Выбор сохранён. Изменить его можно в разделе «Ваши настройки конфиденциальности».',
		choose: 'Выбрать',
		chooseWhatToAllow: 'Выбрать, что разрешить',
		close: 'Закрыть',
		confirm: 'Подтвердить',
		confirmDescriptionOptIn:
			'{business} сможет {rights}. Вы можете изменить это в любое время.',
		confirmDescriptionOptOut:
			'{business} сможет {rights}. Вы можете снова отказаться в любое время.',
		confirmKeepOptedOut: 'Оставить отказ',
		confirmOptBackIn: 'Подтвердите, что хотите снова дать согласие.',
		confirmTitleOptIn: 'Разрешить: {rights}?',
		confirmTitleOptOut: 'Снова разрешить: {rights}?',
		copyFailed:
			'Не удалось скопировать. Выделите и скопируйте номер обращения:',
		copyFailedAnnouncement:
			'Не удалось скопировать. Полный номер обращения показан в подтверждении.',
		copyReference: 'Скопировать номер обращения',
		dialogIntro: 'Ваш выбор применяется сразу.',
		dialogTitle: 'Ваши настройки конфиденциальности',
		done: 'Готово',
		dontAllow: 'Не разрешать',
		euDialogIntro:
			'Выберите, какие необязательные файлы cookie может использовать {business}. Необязательные файлы cookie остаются отключёнными, пока вы их не включите.',
		euDialogTitle: 'Настройки конфиденциальности',
		gpcNote:
			'Ваш браузер отправил сигнал Global Privacy Control, поэтому {business} {rights} {scope}. Кнопка «Разрешить» недоступна, пока сигнал включён.',
		justNow: 'только что',
		needsGuardian: 'Требуется родитель или опекун',
		nestedSheetNote:
			'Изменения применяются после сохранения в разделе «Настройки конфиденциальности».',
		notAvailableHere: 'Недоступно в вашем регионе.',
		noticeBarDescription:
			'Мы используем файлы cookie для работы этого сайта, оценки посещаемости и персонализации рекламы. Вы можете отказаться в любое время.',
		noticeBarDescriptionGpc:
			'Мы используем файлы cookie для работы этого сайта и оценки посещаемости. Ваш сигнал Global Privacy Control учитывается.',
		noticeGpcHonored:
			'Сигнал Global Privacy Control вашего браузера учитывается.',
		noticeRightsAction: 'Не продавать и не передавать мои данные',
		nudge: 'Сначала выберите одну из двух кнопок.',
		offBecauseOptedOut: 'Отключено, так как вы отказались.',
		optInBarDescription:
			'{business} спрашивает разрешение, прежде чем использовать необязательные файлы cookie или {rights}.',
		optInDescription:
			'С вашего разрешения {business} будет использовать необязательные файлы cookie для функций сайта и аналитики, а также {rights}. Ничего не включается, пока вы этого не разрешите.',
		optInTitle: 'Ваши настройки конфиденциальности',
		optOutOption: 'Отказаться',
		panelExpanded: 'Показаны дополнительные параметры.',
		policyColumn: 'Политика конфиденциальности',
		preferencesClose: 'Закрыть настройки',
		preferencesOnCount: 'Включено: {count}',
		preferencesSheetIntro: 'Изменения применяются сразу.',
		preferencesSummary: 'Функции сайта и аналитика',
		preferencesTitle: 'Настройки',
		privacyLinks: 'Ссылки о конфиденциальности',
		purposeColumn: 'Цель',
		receiptAllowed: 'Разрешено: {rights}',
		receiptDetails: 'Подробности',
		receiptFromGpc: 'по сигналу Global Privacy Control вашего браузера',
		receiptLive: 'Учитывается сигнал Global Privacy Control этого браузера',
		receiptLiveDetail: 'Считывается из вашего браузера при каждом посещении.',
		receiptOptedOut: 'Отказ: {rights}',
		receiptRecorded: 'Записано: {date}',
		receiptReference: 'Номер обращения',
		receiptSavedAccount: 'Сохранено в вашей учётной записи · {date}',
		receiptSavedBrowser: 'Сохранено для этого браузера · {date}',
		receiptScopeAccount:
			'Действует в этом браузере и в вашей учётной записи {business}.',
		receiptScopeAccountUnnamed:
			'Действует в этом браузере и в вашей учётной записи.',
		receiptScopeBrowser:
			'Действует в этом браузере. Войдите, чтобы применить выбор и к своей учётной записи.',
		receiptViaGpc: 'Сигнал Global Privacy Control',
		referenceCopied: 'Номер обращения скопирован.',
		refuseAll:
			'не будет продавать или передавать ваши персональные данные и не будет использовать их для таргетированной рекламы',
		refuseSaleAndShare:
			'не будет продавать или передавать ваши персональные данные',
		refuseSaleAndTargetedAds:
			'не будет продавать ваши персональные данные или использовать их для таргетированной рекламы',
		rejectAll: 'Отклонить все',
		requestHonored: 'Запрос выполнен',
		rightsAllowed: '{rights}: разрешено.',
		rightsNotAllowed: '{rights}: не разрешено.',
		rightsOptedOut: 'Отказ оформлен: {rights}.',
		saleAllowed: '{business} может {rights}.',
		saleGroupOptIn: 'Разрешить: {rights}',
		saleGroupSaleAndTargetedAds:
			'Отказаться от продажи моих персональных данных и от таргетированной рекламы',
		saleOffByDefault:
			'По умолчанию отключено. {business} {rights}, пока вы этого не разрешите.',
		saleRefused: '{business} {rights} {scope}.',
		saveChoices: 'Сохранить выбор',
		saveInSettings: 'Сохраните выбор в разделе «Настройки конфиденциальности»',
		savedAutomatically: 'Сохраняется автоматически',
		savedCue: 'Сохранено',
		scopeAccount: 'в этом браузере и для вашей учётной записи {business}',
		scopeAccountUnnamed: 'в этом браузере и для вашей учётной записи',
		scopeBrowser: 'в этом браузере',
		shortAll: 'продавать или передавать ваши данные для рекламы',
		shortSaleAndShare: 'продавать или передавать ваши данные',
		shortSaleAndTargetedAds:
			'продавать ваши данные или использовать их для рекламы',
		staleView:
			'С момента открытия окна выбор изменился. Проверьте настройки и сохраните их снова.',
		stateOff: 'Отключено',
		stateOn: 'Включено',
		switchColumn: 'Включено',
		switchedOff: '{name}: отключено.',
		switchedOn: '{name}: включено.',
		titleAll: 'Продажа, передача и таргетированная реклама',
		titleSaleAndShare: 'Продажа и передача',
		titleSaleAndTargetedAds: 'Продажа и таргетированная реклама',
		vendorColumn: 'Поставщик',
		vendorPolicy: 'Политика конфиденциальности {vendor}',
		vendorsClose: 'Закрыть список поставщиков: {category}',
		vendorsFor: 'для категории «{category}»',
		vendorsHide: 'Скрыть поставщиков ({count})',
		vendorsHideOne: 'Скрыть 1 поставщика',
		vendorsOnCount: 'Включено: {count}',
		vendorsTable: 'Поставщики: {category}',
		vendorsView: 'Показать поставщиков ({count})',
		vendorsViewOne: 'Показать 1 поставщика',
		yourChoices: 'Ваш выбор',
		yourRights: 'Ваши права',
	},
	rights: {
		californiaPrivacyChoices: 'Ваши настройки конфиденциальности в Калифорнии',
		optOut: 'Не продавать и не передавать мои данные',
		preferences: 'Управление настройками',
		privacyChoices: 'Ваши настройки конфиденциальности',
	},
};

export default translations;
