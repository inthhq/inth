import type { CompleteTranslations } from '../translations.model';

export const translations: CompleteTranslations = {
	common: {
		acceptAll: 'ยอมรับทั้งหมด',
		acknowledge: 'ตกลง',
		close: 'ปิด',
		customize: 'ปรับแต่ง',
		dismiss: 'ซ่อน',
		opensInNewTab: 'เปิดในแท็บใหม่',
		rejectAll: 'ปฏิเสธทั้งหมด',
		save: 'บันทึกการตั้งค่า',
		securedBy: 'จัดการความยินยอมโดย',
	},
	consentGate: {
		actionButton: 'ให้ความยินยอมสำหรับ{category}',
		error: 'ไม่สามารถโหลดเนื้อหานี้ได้',
		loading: 'กำลังโหลดเนื้อหา…',
		policyBlocked: 'เนื้อหานี้ไม่พร้อมใช้งานตามนโยบายความยินยอมของภูมิภาคของคุณ',
		title: 'โปรดให้ความยินยอมสำหรับ{category}เพื่อดูเนื้อหานี้',
	},
	consentManagerDialog: {
		description:
			'ปรับแต่งการตั้งค่าความเป็นส่วนตัวของคุณได้ที่นี่ คุณสามารถเลือกประเภทของคุกกี้และเทคโนโลยีการติดตามที่คุณอนุญาตได้',
		title: 'การตั้งค่าความเป็นส่วนตัว',
		vendors: {
			disabledByCategory: 'เปิดใช้หมวดหมู่นี้เพื่อเลือกผู้ให้บริการ',
			privacyPolicy: 'นโยบายความเป็นส่วนตัว',
			switchLabel: 'อนุญาต {vendor}',
			title: 'ผู้ให้บริการ ({count})',
		},
	},
	consentTypes: {
		analytics: {
			description:
				'คุกกี้เหล่านี้ช่วยให้เราเข้าใจว่าผู้เยี่ยมชมใช้งานเว็บไซต์อย่างไร และช่วยปรับปรุงประสิทธิภาพของเว็บไซต์',
			title: 'การวิเคราะห์',
		},
		experience: {
			description: 'คุกกี้เหล่านี้ช่วยให้เรามอบประสบการณ์การใช้งานที่ดีขึ้นและทดสอบฟีเจอร์ใหม่',
			title: 'ประสบการณ์การใช้งาน',
		},
		functionality: {
			description: 'คุกกี้เหล่านี้ช่วยเพิ่มฟังก์ชันการทำงานและปรับแต่งเว็บไซต์ให้เหมาะกับคุณ',
			title: 'ฟังก์ชันการทำงาน',
		},
		marketing: {
			description: 'คุกกี้เหล่านี้ใช้เพื่อแสดงโฆษณาที่เกี่ยวข้องและติดตามประสิทธิภาพของโฆษณา',
			title: 'การตลาด',
		},
		necessary: {
			description:
				'คุกกี้เหล่านี้จำเป็นต่อการทำงานของเว็บไซต์อย่างถูกต้องและไม่สามารถปิดใช้งานได้',
			title: 'จำเป็นอย่างยิ่ง',
		},
	},
	cookieBanner: {
		description:
			'เว็บไซต์นี้ใช้คุกกี้เพื่อปรับปรุงประสบการณ์การเข้าชมของคุณ วิเคราะห์การเข้าชมเว็บไซต์ และแสดงเนื้อหาที่ปรับให้เหมาะกับคุณ',
		noticeDescription:
			'เราใช้คุกกี้และเทคโนโลยีที่คล้ายกันเพื่อให้เว็บไซต์นี้ทำงานได้ วัดปริมาณการเข้าชม และปรับเนื้อหาและโฆษณาให้เหมาะกับคุณ คุณสามารถเลือกไม่เข้าร่วมหรือจัดการการตั้งค่าของคุณได้ตลอดเวลา',
		noticeTitle: 'ประกาศความเป็นส่วนตัว',
		title: 'เราให้ความสำคัญกับความเป็นส่วนตัวของคุณ',
	},
	iab: {
		app: {
			consentStorage:
				'ตัวเลือกของคุณจะถูกจัดเก็บไว้บนอุปกรณ์นี้ ในพื้นที่จัดเก็บการตั้งค่ามาตรฐานของแอปภายใต้คีย์ IABTCF เป็นเวลาสูงสุด {days} วัน ระยะเวลาการจัดเก็บจะเริ่มนับใหม่เมื่อคุณอัปเดตตัวเลือก',
			description:
				'เราและพันธมิตร {partnerCount} รายของเราจัดเก็บและ/หรือเข้าถึงข้อมูลบนอุปกรณ์ของคุณ และประมวลผลข้อมูลส่วนบุคคล เช่น ตัวระบุที่ไม่ซ้ำกันและข้อมูลการเข้าชม สำหรับแอปนี้ เพื่อ:',
			legitimateInterestExplanation:
				'พันธมิตรบางรายประมวลผลข้อมูลส่วนบุคคล เช่น ตัวระบุที่ไม่ซ้ำกันและข้อมูลการเข้าชม โดยอาศัยประโยชน์โดยชอบด้วยกฎหมายของตนแทนการขอความยินยอม ซึ่งมีผลเฉพาะกับแอปนี้เท่านั้น คุณมีสิทธิ์คัดค้านการประมวลผลนี้สำหรับแต่ละวัตถุประสงค์และพันธมิตรแต่ละราย',
			scopeServiceSpecific:
				'ความยินยอมของคุณมีผลเฉพาะกับแอปนี้เท่านั้น และจะไม่ส่งผลต่อบริการอื่น',
			withdraw:
				'คุณสามารถเปลี่ยนตัวเลือกหรือเพิกถอนความยินยอมได้ตลอดเวลาจากการตั้งค่าความเป็นส่วนตัวในแอปนี้',
		},
		banner: {
			andMore: 'และอีก {count} รายการ...',
			description:
				'เราและพันธมิตร {partnerCount} รายของเราจัดเก็บและ/หรือเข้าถึงข้อมูลบนอุปกรณ์ของคุณ และประมวลผลข้อมูลส่วนบุคคล เช่น ตัวระบุที่ไม่ซ้ำกันและข้อมูลการเข้าชม สำหรับเว็บไซต์นี้ เพื่อ:',
			legitimateInterestNotice:
				'พันธมิตรบางรายอ้างประโยชน์โดยชอบด้วยกฎหมายในการประมวลผลข้อมูลของคุณ คุณมีสิทธิ์คัดค้านการประมวลผลนี้ ปรับแต่งตัวเลือกของคุณ และเพิกถอนความยินยอมได้ตลอดเวลา',
			partnersLink: 'พันธมิตร {count} ราย',
			scopeGroup: 'ตัวเลือกของคุณมีผลกับทุกเว็บไซต์ของเราในกลุ่มนี้',
			scopeServiceSpecific:
				'ความยินยอมของคุณมีผลเฉพาะกับเว็บไซต์นี้เท่านั้น และจะไม่ส่งผลต่อบริการอื่น',
			title: 'การตั้งค่าความเป็นส่วนตัว',
		},
		common: {
			acceptAll: 'ยอมรับทั้งหมด',
			alwaysOn: 'เปิดตลอดเวลา',
			clearSelection: 'ล้าง',
			customPartner: 'พันธมิตรที่กำหนดเองซึ่งไม่ได้ลงทะเบียนกับ IAB',
			customize: 'ปรับแต่ง',
			loadError: 'ไม่สามารถโหลดการตั้งค่าได้',
			loading: 'กำลังโหลด...',
			rejectAll: 'ปฏิเสธทั้งหมด',
			retry: 'ลองอีกครั้ง',
			saveSettings: 'บันทึกการตั้งค่า',
			showingSelectedVendor: 'กำลังแสดงผู้ให้บริการที่เลือก',
		},
		preferenceCenter: {
			description:
				'ปรับแต่งการตั้งค่าความเป็นส่วนตัวของคุณได้ที่นี่ คุณสามารถเลือกประเภทของคุกกี้และเทคโนโลยีการติดตามที่คุณอนุญาตได้',
			features: {
				description:
					'วิธีการประมวลผลเหล่านี้ใช้ได้เพื่อวัตถุประสงค์หนึ่งหรือหลายประการที่คุณได้รับตัวเลือกในประกาศนี้เท่านั้น',
				title: 'คุณลักษณะ',
			},
			footer: {
				consentStorage:
					'การตั้งค่าความยินยอมจะถูกจัดเก็บไว้ในคุกกี้ชื่อ "euconsent-v2" เป็นเวลา {days} วัน ระยะเวลาการจัดเก็บอาจเริ่มนับใหม่เมื่อคุณอัปเดตการตั้งค่า',
			},
			purposeItem: {
				examples: 'ตัวอย่าง',
				legitimateInterest: 'ประโยชน์โดยชอบด้วยกฎหมาย',
				objectButton: 'คัดค้าน',
				objected: 'คัดค้านแล้ว',
				partners: 'พันธมิตร {count} ราย',
				partnersUsingPurpose: 'พันธมิตรที่ใช้วัตถุประสงค์นี้',
				rightToObject: 'คุณมีสิทธิ์คัดค้านการประมวลผลที่อาศัยฐานประโยชน์โดยชอบด้วยกฎหมาย',
				vendorsUseLegitimateInterest:
					'ผู้ให้บริการ {count} รายอ้างประโยชน์โดยชอบด้วยกฎหมาย',
				withYourPermission: 'เมื่อได้รับความยินยอมจากคุณ',
			},
			specialPurposes: {
				title: 'ฟังก์ชันที่จำเป็น (บังคับ)',
				tooltip:
					'สิ่งเหล่านี้จำเป็นต่อการทำงานและความปลอดภัยของเว็บไซต์ ตาม IAB TCF คุณไม่สามารถคัดค้านวัตถุประสงค์พิเศษเหล่านี้ได้',
			},
			tabs: {
				purposes: 'วัตถุประสงค์',
				vendors: 'ผู้ให้บริการ',
			},
			title: 'การตั้งค่าความเป็นส่วนตัว',
			vendorList: {
				adTechProvidersHeading: 'ผู้ให้บริการเทคโนโลยีโฆษณาของ Google',
				adTechProvidersNotice:
					'Google ทำงานร่วมกับผู้ให้บริการเทคโนโลยีโฆษณาเหล่านี้นอกกรอบของ IAB ความยินยอมของคุณจะส่งถึงผู้ให้บริการรายใดก็ต่อเมื่อคุณเปิดใช้ผู้ให้บริการรายนั้น และอนุญาตการจัดเก็บข้อมูลบนอุปกรณ์และการโฆษณาที่ปรับให้เหมาะกับคุณด้วย',
				consentFor: 'ความยินยอมสำหรับ {name}',
				customVendorsHeading: 'พันธมิตรที่กำหนดเอง',
				customVendorsNotice:
					'พันธมิตรเหล่านี้เป็นพันธมิตรที่กำหนดเองซึ่งไม่ได้ลงทะเบียนกับกรอบความโปร่งใสและความยินยอมของ IAB (TCF) โดยจะประมวลผลข้อมูลตามความยินยอมของคุณ และอาจมีแนวปฏิบัติด้านความเป็นส่วนตัวที่แตกต่างจากผู้ให้บริการที่ลงทะเบียนกับ IAB',
				dataCategories: 'หมวดหมู่ข้อมูล',
				dataCategoryFallback: 'หมวดหมู่ข้อมูล {id}',
				features: 'คุณลักษณะ',
				iabVendorsHeading: 'ผู้ให้บริการที่ลงทะเบียนกับ IAB',
				iabVendorsNotice:
					'พันธมิตรเหล่านี้ลงทะเบียนกับกรอบความโปร่งใสและความยินยอมของ IAB (TCF) ซึ่งเป็นมาตรฐานของอุตสาหกรรมสำหรับการจัดการความยินยอม',
				legitimateInterest: 'ประโยชน์โดยชอบฯ',
				maxAge: 'อายุสูงสุด: {days} วัน',
				maxAgeRefreshes: '(ต่ออายุได้)',
				noVendorsFound: 'ไม่พบผู้ให้บริการที่ตรงกับ "{searchTerm}"',
				nonCookieAccess: 'การเข้าถึงที่ไม่ใช่คุกกี้',
				partnerCount: 'พันธมิตร {count} ราย',
				partnerPlural: 'พันธมิตร',
				partnerSingular: 'พันธมิตร',
				privacyPolicy: 'นโยบายความเป็นส่วนตัว',
				purposeFallback: 'วัตถุประสงค์ {id}',
				purposes: 'วัตถุประสงค์',
				requiredNotice: 'จำเป็นต่อการทำงานของเว็บไซต์ ไม่สามารถปิดใช้งานได้',
				retainedDays: 'เก็บรักษา: {days} วัน',
				retention: 'ระยะเวลาเก็บรักษา: {days} วัน',
				search: 'ค้นหาผู้ให้บริการ...',
				showingCount: 'ผู้ให้บริการ {filtered} จาก {total} ราย',
				specialFeatures: 'คุณลักษณะพิเศษ',
				specialPurposes: 'วัตถุประสงค์พิเศษ',
				storageDisclosure: 'การเปิดเผยข้อมูลการจัดเก็บ',
				usesCookies: 'ใช้คุกกี้',
			},
		},
	},
	legalLinks: {
		cookiePolicy: 'นโยบายคุกกี้',
		privacyPolicy: 'นโยบายความเป็นส่วนตัว',
		termsOfService: 'ข้อกำหนดการให้บริการ',
	},
	optOut: {
		action: 'ยกเลิกการยินยอม',
		done: 'เสร็จสิ้น',
		headingAll: 'การขายและแบ่งปันข้อมูลส่วนบุคคลของคุณและโฆษณาแบบกำหนดเป้าหมาย',
		headingSaleAndShare: 'การขายและแบ่งปันข้อมูลส่วนบุคคลของคุณ',
		headingSaleAndTargetedAds: 'การขายข้อมูลส่วนบุคคลของคุณและโฆษณาแบบกำหนดเป้าหมาย',
		lockedByAccount:
			'บัญชีของคุณได้เลือกไม่รับไว้แล้ว และคุณสามารถเปลี่ยนแปลงได้หลังจากลงชื่อเข้าใช้',
		lockedByGpc:
			'สัญญาณ Global Privacy Control ของเบราว์เซอร์เปิดอยู่ ตัวเลือกนี้จึงยังคงปิดอยู่',
		notOptedOut: 'คุณยังไม่ได้เลือกไม่รับในเบราว์เซอร์นี้',
		optInCancel: 'ยังคงไม่เข้าร่วม',
		optInConfirm: 'เข้าร่วมอีกครั้ง',
		optInDescription: 'การยืนยันจะสิ้นสุดการเลือกไม่รับของคุณบนเบราว์เซอร์นี้',
		optInDescriptionWithRights:
			'การยืนยันจะสิ้นสุดการเลือกไม่รับ{rights}ของคุณบนเบราว์เซอร์นี้',
		optInLink: 'เข้าร่วมอีกครั้ง…',
		optInTitle: 'เข้าร่วมอีกครั้งหรือไม่?',
		receiptAccount: 'คุณได้เลือกไม่รับในเบราว์เซอร์นี้และบัญชีของคุณแล้ว',
		receiptAccountWithRights: 'คุณได้เลือกไม่รับ{rights}ในเบราว์เซอร์นี้และบัญชีของคุณแล้ว',
		receiptBrowser: 'คุณได้เลือกไม่รับในเบราว์เซอร์นี้แล้ว',
		receiptBrowserWithRights: 'คุณได้เลือกไม่รับ{rights}ในเบราว์เซอร์นี้แล้ว',
		recordedLabel: 'บันทึกเมื่อ',
		referenceLabel: 'รหัสอ้างอิง',
		rightsAll: 'การขาย การแชร์ และโฆษณาแบบกำหนดเป้าหมาย',
		rightsSaleAndShare: 'การขายและการแชร์',
		rightsSaleAndTargetedAds: 'การขายและโฆษณาแบบกำหนดเป้าหมาย',
		statusRequest: 'ดำเนินการตามคำขอไม่รับแล้ว',
		statusSignal: 'ดำเนินการตามสัญญาณการตั้งค่าไม่รับแล้ว',
	},
	privacyChoices: {
		acceptAll: 'ยอมรับทั้งหมด',
		advertisingFollowsSale: 'การโฆษณาเป็นไปตามตัวเลือกของคุณด้านบน',
		advertisingTitle: 'การโฆษณา',
		allow: 'อนุญาต',
		alwaysOn: 'เปิดตลอดเวลา',
		announceSaved: '{message} บันทึกแล้ว',
		askAll: 'ขายหรือแชร์ข้อมูลส่วนบุคคลของคุณ รวมถึงเพื่อโฆษณาแบบกำหนดเป้าหมาย',
		askSaleAndShare: 'ขายหรือแชร์ข้อมูลส่วนบุคคลของคุณ',
		askSaleAndTargetedAds:
			'ขายข้อมูลส่วนบุคคลของคุณหรือใช้ข้อมูลดังกล่าวเพื่อโฆษณาแบบกำหนดเป้าหมาย',
		bannerAllowedRightsOff:
			'อนุญาตคุกกี้เสริมแล้ว {rights}ยังคงปิดอยู่ คุณเปลี่ยนแปลงได้ใน “ตัวเลือกความเป็นส่วนตัวของคุณ”',
		bannerAllowedRightsOffGpc:
			'อนุญาตคุกกี้เสริมแล้ว {rights}ยังคงปิดอยู่เนื่องจากสัญญาณ Global Privacy Control ของคุณ คุณเปลี่ยนแปลงได้ใน “ตัวเลือกความเป็นส่วนตัวของคุณ”',
		bannerRejected: 'ปฏิเสธคุกกี้เสริมแล้ว คุณเปลี่ยนแปลงได้ใน “ตัวเลือกความเป็นส่วนตัวของคุณ”',
		barDescription: 'เราใช้คุกกี้เพื่อปรับปรุงประสบการณ์ของคุณและวิเคราะห์การเข้าชม',
		businessFallback: 'เว็บไซต์นี้',
		choiceRecorded: 'บันทึกตัวเลือกแล้ว',
		choicesSaved: 'บันทึกตัวเลือกแล้ว คุณเปลี่ยนแปลงได้ใน “ตัวเลือกความเป็นส่วนตัวของคุณ”',
		choose: 'เลือก',
		chooseWhatToAllow: 'เลือกสิ่งที่จะอนุญาต',
		close: 'ปิด',
		confirmDescriptionOptIn: '{business} อาจ{rights} คุณเปลี่ยนแปลงได้ทุกเมื่อ',
		confirmDescriptionOptOut: '{business} อาจ{rights} คุณเลือกไม่รับอีกครั้งได้ทุกเมื่อ',
		confirmKeepOptedOut: 'ยังคงเลือกไม่รับ',
		confirmTitleOptIn: 'อนุญาต{rights}หรือไม่?',
		confirmTitleOptOut: 'อนุญาต{rights}อีกครั้งหรือไม่?',
		copyFailed: 'คัดลอกไม่สำเร็จ โปรดเลือกและคัดลอกรหัสอ้างอิงของคุณ:',
		copyFailedAnnouncement: 'คัดลอกไม่สำเร็จ รหัสอ้างอิงฉบับเต็มแสดงอยู่ในใบยืนยัน',
		copyReference: 'คัดลอกรหัสอ้างอิง',
		dialogIntro: 'ตัวเลือกของคุณมีผลทันที',
		dialogTitle: 'ตัวเลือกความเป็นส่วนตัวของคุณ',
		done: 'เสร็จสิ้น',
		dontAllow: 'ไม่อนุญาต',
		euDialogIntro: 'เลือกคุกกี้เสริมที่ {business} ใช้ได้ คุกกี้เสริมจะปิดอยู่จนกว่าคุณจะเปิดใช้',
		euDialogTitle: 'การตั้งค่าความเป็นส่วนตัว',
		gpcNote:
			'เบราว์เซอร์ของคุณส่งสัญญาณ Global Privacy Control ดังนั้น {business} {rights}{scope} ตัวเลือก “อนุญาต” ใช้ไม่ได้ขณะที่สัญญาณเปิดอยู่',
		justNow: 'เมื่อสักครู่',
		nestedSheetNote: 'การเปลี่ยนแปลงจะมีผลเมื่อคุณบันทึกในการตั้งค่าความเป็นส่วนตัว',
		noticeBarDescription:
			'เราใช้คุกกี้เพื่อให้เว็บไซต์นี้ทำงานได้ วัดปริมาณการเข้าชม และปรับโฆษณาให้เหมาะกับคุณ คุณเลือกไม่รับได้ตลอดเวลา',
		noticeBarDescriptionGpc:
			'เราใช้คุกกี้เพื่อให้เว็บไซต์นี้ทำงานได้และวัดปริมาณการเข้าชม เราปฏิบัติตามสัญญาณ Global Privacy Control ของคุณ',
		noticeGpcHonored:
			'เราปฏิบัติตามสัญญาณ Global Privacy Control ของเบราว์เซอร์ของคุณ',
		noticeRightsAction: 'ไม่ขายหรือแบ่งปันข้อมูลของฉัน',
		nudge: 'โปรดเลือกปุ่มใดปุ่มหนึ่งจากสองปุ่มก่อน',
		optInBarDescription: '{business} จะขออนุญาตก่อนใช้คุกกี้เสริมหรือ{rights}',
		optInDescription:
			'เมื่อได้รับอนุญาตจากคุณ {business} จะใช้คุกกี้เสริมสำหรับฟีเจอร์ของเว็บไซต์และการวิเคราะห์ และ{rights} จะไม่มีการเปิดใช้สิ่งใดเว้นแต่คุณจะอนุญาต',
		optInTitle: 'ตัวเลือกความเป็นส่วนตัวของคุณ',
		optOutOption: 'เลือกไม่รับ',
		panelExpanded: 'แสดงตัวเลือกเพิ่มเติมแล้ว',
		policyColumn: 'นโยบายความเป็นส่วนตัว',
		preferencesClose: 'ปิดการตั้งค่า',
		preferencesOnCount: 'เปิดอยู่ {count} รายการ',
		preferencesSheetIntro: 'การเปลี่ยนแปลงมีผลทันที',
		preferencesSummary: 'ฟีเจอร์ของเว็บไซต์และการวิเคราะห์',
		preferencesTitle: 'การตั้งค่า',
		purposeColumn: 'วัตถุประสงค์',
		receiptAllowed: 'อนุญาต{rights}แล้ว',
		receiptDetails: 'รายละเอียด',
		receiptFromGpc: 'จากสัญญาณ Global Privacy Control ของคุณ',
		receiptLive: 'กำลังปฏิบัติตาม Global Privacy Control จากเบราว์เซอร์นี้',
		receiptLiveDetail: 'อ่านจากเบราว์เซอร์ของคุณทุกครั้งที่เข้าชม',
		receiptOptedOut: 'เลือกไม่รับ{rights}แล้ว',
		receiptRecorded: 'บันทึกเมื่อ {date}',
		receiptReference: 'รหัสอ้างอิง',
		receiptSavedAccount: 'บันทึกไว้ในบัญชีของคุณ · {date}',
		receiptSavedBrowser: 'บันทึกไว้สำหรับเบราว์เซอร์นี้ · {date}',
		receiptScopeAccount: 'มีผลกับเบราว์เซอร์นี้และบัญชี {business} ของคุณ',
		receiptScopeAccountUnnamed: 'มีผลกับเบราว์เซอร์นี้และบัญชีของคุณ',
		receiptScopeBrowser: 'มีผลกับเบราว์เซอร์นี้ ลงชื่อเข้าใช้เพื่อให้มีผลกับบัญชีของคุณด้วย',
		receiptViaGpc: 'สัญญาณ Global Privacy Control',
		referenceCopied: 'คัดลอกรหัสอ้างอิงแล้ว',
		refuseAll:
			'จะไม่ขายหรือแชร์ข้อมูลส่วนบุคคลของคุณ และจะไม่ใช้ข้อมูลดังกล่าวเพื่อโฆษณาแบบกำหนดเป้าหมาย',
		refuseSaleAndShare: 'จะไม่ขายหรือแชร์ข้อมูลส่วนบุคคลของคุณ',
		refuseSaleAndTargetedAds:
			'จะไม่ขายข้อมูลส่วนบุคคลของคุณหรือใช้ข้อมูลดังกล่าวเพื่อโฆษณาแบบกำหนดเป้าหมาย',
		rejectAll: 'ปฏิเสธทั้งหมด',
		rightsAllowed: 'อนุญาต{rights}แล้ว',
		rightsNotAllowed: 'ไม่อนุญาต{rights}',
		rightsOptedOut: 'เลือกไม่รับ{rights}แล้ว',
		saleAllowed: '{business} อาจ{rights}',
		saleGroupOptIn: 'อนุญาต{rights}',
		saleGroupSaleAndTargetedAds:
			'เลือกไม่รับการขายข้อมูลส่วนบุคคลของฉันและโฆษณาแบบกำหนดเป้าหมาย',
		saleOffByDefault: 'ปิดไว้ตามค่าเริ่มต้น {business} {rights}เว้นแต่คุณจะอนุญาต',
		saleRefused: '{business} {rights}{scope}',
		saveChoices: 'บันทึกตัวเลือก',
		saveInSettings: 'บันทึกตัวเลือกของคุณในการตั้งค่าความเป็นส่วนตัว',
		savedAutomatically: 'บันทึกโดยอัตโนมัติ',
		savedCue: 'บันทึกแล้ว',
		scopeAccount: 'ในเบราว์เซอร์นี้หรือสำหรับบัญชี {business} ของคุณ',
		scopeAccountUnnamed: 'ในเบราว์เซอร์นี้หรือสำหรับบัญชีของคุณ',
		scopeBrowser: 'ในเบราว์เซอร์นี้',
		shortAll: 'ขายหรือแชร์ข้อมูลของคุณเพื่อการโฆษณา',
		shortSaleAndShare: 'ขายหรือแชร์ข้อมูลของคุณ',
		shortSaleAndTargetedAds: 'ขายข้อมูลของคุณหรือใช้ข้อมูลเพื่อการโฆษณา',
		stateOff: 'ปิด',
		stateOn: 'เปิด',
		switchColumn: 'เปิด',
		switchedOff: 'ปิด {name} แล้ว',
		switchedOn: 'เปิด {name} แล้ว',
		titleAll: 'การขาย การแชร์ และโฆษณาแบบกำหนดเป้าหมาย',
		titleSaleAndShare: 'การขายและการแชร์',
		titleSaleAndTargetedAds: 'การขายและโฆษณาแบบกำหนดเป้าหมาย',
		vendorColumn: 'ผู้ให้บริการ',
		vendorPolicy: 'นโยบายความเป็นส่วนตัวของ {vendor}',
		vendorsClose: 'ปิดรายชื่อผู้ให้บริการสำหรับ{category}',
		vendorsFor: 'สำหรับ{category}',
		vendorsHide: 'ซ่อนผู้ให้บริการ {count} ราย',
		vendorsHideOne: 'ซ่อนผู้ให้บริการ 1 ราย',
		vendorsOnCount: 'เปิดอยู่ {count} ราย',
		vendorsTable: 'ผู้ให้บริการสำหรับ{category}',
		vendorsView: 'ดูผู้ให้บริการ {count} ราย',
		vendorsViewOne: 'ดูผู้ให้บริการ 1 ราย',
	},
	rights: {
		californiaPrivacyChoices: 'ตัวเลือกความเป็นส่วนตัวในแคลิฟอร์เนียของคุณ',
		optOut: 'ไม่ขายหรือแบ่งปันข้อมูลของฉัน',
		preferences: 'จัดการการตั้งค่า',
		privacyChoices: 'ตัวเลือกความเป็นส่วนตัวของคุณ',
	},
};

export default translations;
