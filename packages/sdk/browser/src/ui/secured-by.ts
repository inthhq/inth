/**
 * "Consent by" for the brand tag the script-tag banners draw, in each bundled
 * language.
 *
 * `inth.js` paints before any translation bundle loads, the session banner
 * loads none, and `/v1/consent/init` has no slot for the tag. So these
 * banners carry only `common.securedBy` from each language. A test keeps this
 * table equal to the translation files.
 *
 * @packageDocumentation
 * @internal
 */

/** `common.securedBy` by language, without English, the fallback. @internal */
export const SECURED_BY: Readonly<Record<string, string>> = {
	ar: 'الموافقة عبر',
	bg: 'Съгласие чрез',
	bn: 'সম্মতি ব্যবস্থাপনায়:',
	cs: 'Souhlas zajišťuje',
	cy: 'Cydsyniad gan',
	da: 'Samtykke fra',
	de: 'Einwilligung durch',
	el: 'Συγκατάθεση από',
	es: 'Consentimiento por',
	et: 'Nõusolekut haldab',
	fi: 'Suostumuksen tarjoaa',
	fr: 'Consentement par',
	ga: 'Toiliú ó',
	gu: 'સંમતિ સંચાલન:',
	he: 'הסכמה באמצעות',
	hi: 'सहमति प्रबंधन:',
	hr: 'Privolama upravlja',
	ht: 'Konsantman pa',
	hu: 'Hozzájárulás-kezelés:',
	id: 'Persetujuan oleh',
	is: 'Samþykki frá',
	it: 'Consenso gestito da',
	ja: '同意管理:',
	kn: 'ಸಮ್ಮತಿ ನಿರ್ವಹಣೆ:',
	ko: '동의 관리:',
	lb: 'Zoustëmmung duerch',
	lt: 'Sutikimus valdo',
	lv: 'Piekrišanu pārvalda',
	ml: 'സമ്മത സേവനം:',
	mr: 'संमती प्रदाता:',
	ms: 'Persetujuan oleh',
	mt: 'Kunsens minn',
	nb: 'Samtykke via',
	nl: 'Toestemming via',
	nn: 'Samtykke via',
	pa: 'ਸਹਿਮਤੀ ਪ੍ਰਦਾਤਾ:',
	pl: 'Zgody obsługuje',
	pt: 'Consentimento por',
	rm: 'Consentiment da',
	ro: 'Consimțământ prin',
	ru: 'Согласие с помощью',
	sk: 'Súhlas spravuje',
	sl: 'Soglasje upravlja',
	sv: 'Samtycke via',
	ta: 'ஒப்புதல் வழங்குநர்:',
	te: 'సమ్మతి ప్రదాత:',
	th: 'จัดการความยินยอมโดย',
	tr: 'Rıza sağlayıcısı:',
	ur: 'رضامندی بذریعہ',
	vi: 'Quản lý sự đồng ý bởi',
	yi: 'הסכּמה דורך',
	zh: '同意管理：',
};

/**
 * "Consent by" in `lang`: the exact tag, then its primary subtag, or
 * `undefined` when only English applies.
 *
 * @internal
 */
export const securedByFor = (lang: string): string | undefined => {
	const lower = lang.toLowerCase();
	const key = [lower, lower.split('-')[0] ?? ''].find((tag) =>
		Object.hasOwn(SECURED_BY, tag)
	);
	return key ? SECURED_BY[key] : undefined;
};
