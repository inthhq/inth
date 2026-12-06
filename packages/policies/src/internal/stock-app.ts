/**
 * The stock wording apps show in place of web's (`appTemplateSet`): the
 * slots whose web English names a browser, a website or cookies. Every
 * other slot reads the same on web and in apps.
 *
 * `from` names the `nativeConsentLabels` key in `@inth/sdk-translations`
 * (`native-app-labels.ts`) whose English is this exact text: the copy the
 * iOS and Android SDKs already show. `scripts/generate-stock-translations.ts`
 * copies that key's other languages into `stock-app-translations.ts`, only
 * while the English still matches. A slot without `from` lists its own
 * `translations`: web's sentence in that language, with "this browser"
 * swapped for "this device" as the app copy says it.
 */

import type { StockText } from './stock-english';

export interface AppStockText extends StockText {
	/** Every other language, for a slot with no `from`. */
	readonly translations?: Readonly<Record<string, string>>;
}

// oxlint-disable-next-line sort-keys -- Template order is semantic (§10.4).
export const STOCK_APP_ENGLISH = {
	'firstLayer.body': {
		from: 'introduction',
		text: 'We use data to improve your experience, measure how the app is used and show relevant advertising.',
	},
	'note.signal-active': {
		from: 'restrictedByGpc',
		text: 'Off because your device sends a Global Privacy Control signal.',
	},
	'dialog.intro': {
		from: 'preferencesDescription',
		text: 'Choose which kinds of data use you allow. Changes apply on this device as soon as you save.',
	},
	'necessary.description': {
		from: 'necessaryDescription',
		text: 'Required for the app to work.',
	},
	'confirm.opt-back-in.description': {
		text: 'Confirming ends your opt-out on this device.',
		translations: {
			ar: 'يؤدي التأكيد إلى إنهاء إلغاء الاشتراك على هذا الجهاز.',
			bg: 'Потвърждаването прекратява отказа ви на това устройство.',
			bn: 'নিশ্চিত করলে এই ডিভাইসে আপনার অপ্ট-আউট শেষ হবে।',
			cs: 'Potvrzením ukončíte své odhlášení v tomto zařízení.',
			cy: "Mae cadarnhau yn dod â'ch optio allan i ben ar y ddyfais hon.",
			da: 'Bekræftelse afslutter din framelding på denne enhed.',
			de: 'Mit der Bestätigung endet dein Widerspruch auf diesem Gerät.',
			el: 'Η επιβεβαίωση τερματίζει την εξαίρεσή σας σε αυτή τη συσκευή.',
			es: 'Confirmar finaliza tu exclusión en este dispositivo.',
			et: 'Kinnitamine lõpetab sinu loobumise selles seadmes.',
			fi: 'Vahvistaminen päättää kieltäytymisesi tässä laitteessa.',
			fr: 'Confirmer met fin à votre opposition sur cet appareil.',
			ga: 'Cuireann deimhniú deireadh le do dhiúltú ar an ngléas seo.',
			gu: 'પુષ્ટિ કરવાથી આ ઉપકરણ પર તમારું ઑપ્ટ-આઉટ સમાપ્ત થાય છે.',
			he: 'האישור מסיים את הביטול שלך במכשיר הזה.',
			hi: 'पुष्टि करने से इस डिवाइस पर आपका ऑप्ट-आउट समाप्त हो जाता है।',
			hr: 'Potvrda završava vaše isključenje na ovom uređaju.',
			ht: 'Konfime mete fen nan refi ou sou aparèy sa a.',
			hu: 'A megerősítés megszünteti a letiltást ezen az eszközön.',
			id: 'Mengonfirmasi mengakhiri penolakan Anda di perangkat ini.',
			is: 'Staðfesting lýkur afskráningu þinni í þessu tæki.',
			it: 'La conferma termina la tua esclusione su questo dispositivo.',
			ja: '確認すると、このデバイスでのオプトアウトが終了します。',
			kn: 'ದೃಢೀಕರಿಸುವುದರಿಂದ ಈ ಸಾಧನದಲ್ಲಿ ನಿಮ್ಮ ಆಪ್ಟ್-ಔಟ್ ಕೊನೆಗೊಳ್ಳುತ್ತದೆ.',
			ko: '확인하면 이 기기에서의 옵트아웃이 종료됩니다.',
			lb: 'Mat der Bestätegung endegt ären Widdersproch op dësem Apparat.',
			lt: 'Patvirtinimas užbaigia jūsų atsisakymą šiame įrenginyje.',
			lv: 'Apstiprināšana izbeidz jūsu atteikšanos šajā ierīcē.',
			ml: 'സ്ഥിരീകരിക്കുന്നത് ഈ ഉപകരണത്തിലെ നിങ്ങളുടെ ഒപ്റ്റ്-ഔട്ട് അവസാനിപ്പിക്കുന്നു.',
			mr: 'पुष्टी केल्याने या डिव्हाइसवरील तुमचे ऑप्ट-आउट समाप्त होते.',
			ms: 'Mengesahkan menamatkan pilihan keluar anda pada peranti ini.',
			mt: 'Il-konferma ttemm l-esklużjoni tiegħek fuq dan it-tagħmir.',
			nb: 'Bekreftelse avslutter avmeldingen din på denne enheten.',
			nl: 'Bevestigen beëindigt je afmelding op dit apparaat.',
			nn: 'Stadfesting avsluttar avmeldinga di på denne eininga.',
			pa: 'ਪੁਸ਼ਟੀ ਕਰਨ ਨਾਲ ਇਸ ਡੀਵਾਈਸ ’ਤੇ ਤੁਹਾਡਾ ਆਪਟ-ਆਊਟ ਖ਼ਤਮ ਹੋ ਜਾਂਦਾ ਹੈ।',
			pl: 'Potwierdzenie kończy Twoją rezygnację na tym urządzeniu.',
			pt: 'Confirmar encerra sua exclusão neste dispositivo.',
			rm: 'Cun confermar finescha tia deannunzia sin quest apparat.',
			ro: 'Confirmarea încheie renunțarea ta pe acest dispozitiv.',
			ru: 'Подтверждение отменит ваш отказ на этом устройстве.',
			sk: 'Potvrdením ukončíte svoje odhlásenie v tomto zariadení.',
			sl: 'Potrditev konča vašo izključitev v tej napravi.',
			sv: 'Bekräftelse avslutar din avanmälan på den här enheten.',
			ta: 'உறுதிப்படுத்துவது இந்தச் சாதனத்தில் உங்கள் விலகலை முடிவுக்குக் கொண்டுவரும்.',
			te: 'నిర్ధారించడం ఈ పరికరంలో మీ ఆప్ట్-అవుట్‌ను ముగిస్తుంది.',
			th: 'การยืนยันจะสิ้นสุดการเลือกไม่รับของคุณในอุปกรณ์นี้',
			tr: 'Onaylamak bu cihazdaki devre dışı bırakma tercihinizi sonlandırır.',
			ur: 'تصدیق کرنے سے اس ڈیوائس پر آپ کا آپٹ آؤٹ ختم ہو جاتا ہے۔',
			vi: 'Xác nhận sẽ kết thúc lựa chọn từ chối của bạn trên thiết bị này.',
			yi: 'באַשטעטיקן ענדיקט דײַן אָפּזאָג אויף דעם מכשיר.',
			zh: '确认后将结束您在此设备上的退出状态。',
		},
	},
	'control.purpose:analytics.description': {
		from: 'analyticsDescription',
		text: 'Help us understand how the app is used.',
	},
	'control.purpose:experience.description': {
		from: 'experienceDescription',
		text: 'Adapt the app to how you use it.',
	},
	'control.purpose:functionality.description': {
		from: 'functionalityDescription',
		text: 'Remember your settings and choices.',
	},
	'control.purpose:marketing.description': {
		from: 'marketingDescription',
		text: 'Show advertising relevant to you.',
	},
	'control.purpose:necessary.description': {
		from: 'necessaryDescription',
		text: 'Required for the app to work.',
	},
} as const satisfies Readonly<Record<string, AppStockText>>;
