import type { StorageConfig } from './cookie';

/** Default consent storage key. */
export const STORAGE_KEY_V2 = 'inth';

/** Default key for the contract-2 record (impl/sdk.md §3.8), cookie and localStorage. */
export const RECORD_V4_KEY = STORAGE_KEY_V2;

/** {@link RECORD_V4_KEY} for a signed test session, which reads no other record. */
export const TEST_RECORD_V4_KEY = 'inth-test-v4';

/** Shared outbox v2 storage key. */
export const OUTBOX_V2_KEY = 'inth-outbox-v2';

/** {@link OUTBOX_V2_KEY} for a signed test session. */
export const TEST_OUTBOX_V2_KEY = 'inth-test-outbox-v2';

/** The consent key before 1.8, read as a fallback under every other key. */
export const STORAGE_KEY = 'privacy-consent-storage';

/** c15t's consent storage key, read as a fallback under the default key. */
export const C15T_STORAGE_KEY = 'c15t';

/** Failed v3 consent saves waiting for a backend replay. */
export const PENDING_SAVES_STORAGE_KEY = 'inth-pending-consent-saves:v1';

/** Queued durable opt-out acts (record and lift) waiting for a backend replay. */
export const PENDING_OPT_OUTS_STORAGE_KEY = 'inth-pending-opt-outs:v1';

/**
 * c15t's {@link PENDING_SAVES_STORAGE_KEY}. The browser outbox store moves
 * what it holds into that key and replays it against this page's backend,
 * since a queued save does not record its own. A clear removes it.
 */
export const C15T_PENDING_SAVES_STORAGE_KEY =
	'c15t-v3-pending-consent-saves:v1';

/**
 * Subject ids the backend refused as another tenant's, each with the id this
 * browser moved to, so every tab moves to the same one. Cleared with the
 * queued saves.
 */
export const SUBJECT_REASSIGNMENTS_STORAGE_KEY =
	'inth-subject-reassignments:v1';

/**
 * c15t's {@link SUBJECT_REASSIGNMENTS_STORAGE_KEY}, moved into that key like
 * {@link C15T_PENDING_SAVES_STORAGE_KEY}. A clear removes it.
 */
export const C15T_SUBJECT_REASSIGNMENTS_STORAGE_KEY =
	'c15t-v3-subject-reassignments:v1';

/**
 * The banner-experiment arm this browser was shown, as `{ id, variant }`.
 * Written only once the banner has rendered that arm.
 */
export const EXPERIMENT_STORAGE_KEY = 'inth-experiment-v1';

/**
 * c15t's {@link EXPERIMENT_STORAGE_KEY}, read only while that key holds no
 * arm. The runtime moves an arm it reads here to that key.
 */
export const C15T_EXPERIMENT_STORAGE_KEY = 'c15t-experiment-v1';

/**
 * The consent journey id a `journey: 'tab'` runtime keeps in
 * `sessionStorage` while a prompt is due. Removed once a choice is recorded.
 */
export const JOURNEY_STORAGE_KEY = 'inth-journey-v1';

/**
 * c15t's {@link JOURNEY_STORAGE_KEY}, read only while that key holds no
 * id. The runtime moves an id it reads here to that key.
 */
export const C15T_JOURNEY_STORAGE_KEY = 'c15t-journey-v1';

/**
 * One-shot `sessionStorage` marker set before a revocation reload caused by
 * an opt-out so the next document opens the opt-out confirmation view once.
 */
export const OPT_OUT_CONFIRMATION_STORAGE_KEY = 'inth-opt-out-confirmation-v1';

/**
 * The keys one consent storage key derives. Notice dismissals, vendor
 * denials and the clear epoch get their own keys derived from the consent
 * key so a custom `storageKey` moves them all together.
 */
export interface StorageKeyFamily {
	consent: string;
	notice: string;
	/** Identity cookie bound to the notice acknowledgement. */
	noticeSubject: string;
	/** localStorage marker for dropped notice cookie writes. */
	noticeCookieMiss: string;
	/** Durable opt-out record (separate from the v3 consent envelope). */
	optOut: string;
	/**
	 * The categories an opt-out withholds, bound to its time and method.
	 * Kept out of the opt-out record because SDKs before it reject any
	 * field they do not know and would drop the whole opt-out.
	 */
	optOutCategories: string;
	vendors: string;
	/** Time of the last clear. Survives the clear it records. */
	epoch: string;
	/**
	 * localStorage only: the consent cookie as it stood when a consent write
	 * reached localStorage but not the cookie.
	 */
	cookieMiss: string;
	/**
	 * Where v3 alphas stored standing GPC directives. Nothing writes or
	 * reads it now; `clear()` removes it.
	 */
	privacy: string;
}

/** The storage keys one configuration resolves to. */
export interface ResolvedStorageKeys extends StorageKeyFamily {
	/**
	 * Families another or an earlier store wrote, in the order they are
	 * read: c15t's under the default key, then the pre-1.8 consent key. The
	 * consent record, the notice dismissal and the vendor denials each fall
	 * back to them only while the configured family holds no valid one.
	 * Nothing writes them. `clear()` removes them with the configured
	 * family, and the configured family's clear epoch voids decisions in
	 * any written back later. A legacy family's own `epoch`, which the
	 * runtime that writes it keeps, voids that family's records alone.
	 */
	legacy: StorageKeyFamily[];
}

const familyOf = function familyOf(consent: string): StorageKeyFamily {
	return {
		consent,
		cookieMiss: `${consent}-cookie-miss`,
		epoch: `${consent}-epoch`,
		notice: `${consent}-notice`,
		noticeCookieMiss: `${consent}-notice-cookie-miss`,
		noticeSubject: `${consent}-notice-subject`,
		optOut: `${consent}-opt-out`,
		optOutCategories: `${consent}-opt-out-categories`,
		privacy: `${consent}-privacy`,
		vendors: `${consent}-vendors`,
	};
};

/**
 * The storage keys `config` resolves to. Every reader, writer, watcher,
 * clearer and inline script takes its names from here.
 *
 * @returns The configured family and the legacy families read after it.
 */
export const resolveStorageKeys = function resolveStorageKeys(
	config?: StorageConfig
): ResolvedStorageKeys {
	const consent = config?.storageKey || STORAGE_KEY_V2;
	const legacy = [
		...(consent === STORAGE_KEY_V2 ? [C15T_STORAGE_KEY] : []),
		...(consent === STORAGE_KEY ? [] : [STORAGE_KEY]),
	];
	return { ...familyOf(consent), legacy: legacy.map(familyOf) };
};

/**
 * The configured family, then the legacy ones: the order every reader
 * tries them in.
 *
 * @returns Every family `keys` reads.
 */
export const storageKeyFamilies = function storageKeyFamilies(
	keys: ResolvedStorageKeys
): StorageKeyFamily[] {
	const { legacy, ...configured } = keys;
	return [configured, ...legacy];
};

/**
 * Every name a v3 consent record or vendor choice is stored under, in
 * every family: what a contract-2 session imports while it holds no
 * record v4 (impl/sdk.md §3.8).
 *
 * @returns The consent and vendor names, configured family first.
 */
export const v3RecordNames = function v3RecordNames(
	config?: StorageConfig
): string[] {
	return storageKeyFamilies(resolveStorageKeys(config)).flatMap((family) => [
		family.consent,
		family.vendors,
	]);
};

/**
 * The contract-2 record key `config` resolves to (cookie and localStorage):
 * `config.storageKey` when set, else {@link RECORD_V4_KEY} (`'inth'`), or
 * {@link TEST_RECORD_V4_KEY} for a signed test session.
 */
export const resolveRecordKey = function resolveRecordKey(
	config?: StorageConfig,
	test = false
): string {
	return test ? TEST_RECORD_V4_KEY : config?.storageKey || RECORD_V4_KEY;
};

/**
 * Names whose presence alone shows that a choice, or a notice dismissal,
 * is stored, configured family first. For the checks that run before any
 * record is decoded, which test them with {@link STORED_NAMES_CHECK}.
 *
 * @returns The consent record names and the notice dismissal names.
 */
export const storedChoiceNames = function storedChoiceNames(
	config?: StorageConfig
): { choice: string[]; notice: string[] } {
	const families = storageKeyFamilies(resolveStorageKeys(config));
	return {
		choice: families.map((family) => family.consent),
		notice: families.map((family) => family.notice),
	};
};

const RECORD_V4_COOKIE_RE = /^v(?:=|%3D)4(?:&|%26)/u;
const RECORD_V4_COOKIE_DECISION_RE = /(?:&|%26)t(?:=|%3D)\w/u;
const RECORD_V4_COOKIE_SUBJECT_TAIL_RE = /(?:&|%26)s(?:=|%3D).*$/u;
const RECORD_V4_JSON_START_RE = /^\s*\{/u;
const RECORD_V4_JSON_VERSION_RE = /"v"\s*:\s*4(?=[,}\s])/u;
const RECORD_V4_JSON_DECISION_RE = /"decisions"\s*:\s*\{\s*"/u;

/** Whether a raw cookie value is a compact v4 record (`v=4&…`, optionally URI-encoded). @internal */
export const isRecordV4CookieValue = (value: string): boolean =>
	RECORD_V4_COOKIE_RE.test(value.trim());

/** Whether a raw localStorage value is a v4 record JSON document (`"v":4`). @internal */
export const isRecordV4JsonValue = (value: string): boolean =>
	RECORD_V4_JSON_START_RE.test(value) && RECORD_V4_JSON_VERSION_RE.test(value);

/**
 * Whether a stored value shows a choice. Legacy cookies and localStorage
 * entries always do when non-empty; a v4 record is also stored for a visitor
 * who only got a notice or sent a privacy signal, so it counts only once it
 * lists a decision. {@link STORED_NAMES_CHECK} runs the same test.
 *
 * @internal
 */
export const storedValueShowsChoice = function storedValueShowsChoice(
	value: string,
	from: 'cookie' | 'localStorage'
): boolean {
	if (from === 'cookie') {
		if (value === '') {
			return false;
		}
		return isRecordV4CookieValue(value)
			? RECORD_V4_COOKIE_DECISION_RE.test(
					value.replace(RECORD_V4_COOKIE_SUBJECT_TAIL_RE, '')
				)
			: true;
	}
	return isRecordV4JsonValue(value)
		? RECORD_V4_JSON_DECISION_RE.test(value)
		: true;
};

const V4_REQUIRED_FIELDS: readonly string[] = [
	'v',
	'r',
	'p',
	'g',
	'o',
	'x',
	't',
];
const V4_OPTIONAL_FIELDS: readonly string[] = ['e', 's'];

const isAllowedV4Field = (name: string): boolean =>
	V4_REQUIRED_FIELDS.includes(name) || V4_OPTIONAL_FIELDS.includes(name);

/**
 * The subject ID from a compact v4 consent cookie (`v=4&…&s=<id>`), or
 * `undefined` when absent or not a structurally valid v4 cookie. Zero-dependency
 * so server and persistence hydration never pull in `@inth/policies`.
 *
 * @internal
 */
export const v4CookieSubjectOf = function v4CookieSubjectOf(
	raw: string | null | undefined
): string | undefined {
	if (raw === null || raw === undefined || raw === '') {
		return undefined;
	}
	const encoder = new TextEncoder();
	if (encoder.encode(raw).length > 3072) {
		return undefined;
	}
	let value = raw.trim();
	if (!value.startsWith('v=') && value.includes('%')) {
		try {
			value = decodeURIComponent(value);
		} catch {
			return undefined;
		}
	}
	if (!value.startsWith('v=4&') || encoder.encode(value).length > 1024) {
		return undefined;
	}
	const fields = new Map<string, string>();
	for (const part of value.split('&')) {
		const index = part.indexOf('=');
		const name = part.slice(0, index);
		if (index < 1 || fields.has(name) || !isAllowedV4Field(name)) {
			return undefined;
		}
		fields.set(name, part.slice(index + 1));
	}
	if (
		fields.get('v') !== '4' ||
		!V4_REQUIRED_FIELDS.every((name) => fields.has(name))
	) {
		return undefined;
	}
	const encodedSubject = fields.get('s');
	if (!encodedSubject) {
		return undefined;
	}
	try {
		return decodeURIComponent(encodedSubject) || undefined;
	} catch {
		return undefined;
	}
};

/**
 * ES5 source of a function expression that takes a list of names and
 * returns whether any holds a non-empty cookie or a localStorage entry
 * showing a stored choice (`storedValueShowsChoice`). Inline scripts embed
 * it to tell whether a choice is stored before the runtime loads;
 * `hasStoredConsentRecord` runs the same test in bundled code. Blocked
 * cookies or storage read as nothing stored there.
 */
export const STORED_NAMES_CHECK =
	'function(n){try{if(document.cookie.split("; ").some(function(c){return n.some(function(k){if(c.indexOf(k+"=")!==0)return false;var v=c.slice(k.length+1);return v.length>0&&(!/^v(=|%3D)4(&|%26)/.test(v)||/(&|%26)t(=|%3D)\\w/.test(v.replace(/(&|%26)s(=|%3D).*$/,"")))})}))return true}catch(e){}try{return n.some(function(k){var v=localStorage.getItem(k);return v!==null&&v!==""&&(!(/^\\s*\\{/.test(v)&&/"v"\\s*:\\s*4(?=[,}\\s])/.test(v))||/"decisions"\\s*:\\s*\\{\\s*"/.test(v))})}catch(e){return false}}';

/**
 * ES5 source of a function expression that returns whether the outbox
 * holds an act the record may not hold yet: a shared document
 * ({@link OUTBOX_V2_KEY}), a per-tab document (`${OUTBOX_V2_KEY}:<tab>`,
 * without Web Locks) or a tab's pending key (`${OUTBOX_V2_KEY}-pending:<tab>`)
 * that lists at least one act, or the same under {@link TEST_OUTBOX_V2_KEY}.
 *
 * A page that unloads after the engine queued a choice but before it wrote
 * the record leaves the choice only there. The static banner's reveal
 * script steps aside when this returns true, so the engine loads at once
 * and applies the act. The outbox key never follows `storageKey`.
 *
 * Only the static banner uses it. A match the engine then drops (another
 * property's act, or one a clear dropped) costs only the fast static
 * paint: the engine renders its own banner. A document a clear left with
 * no acts does not match.
 */
export const UNSETTLED_OUTBOX_CHECK = `function(){try{var s=localStorage,b=${JSON.stringify([OUTBOX_V2_KEY, TEST_OUTBOX_V2_KEY])},i,j,k,v;for(i=0;i<s.length;i++){k=s.key(i);if(k===null)continue;for(j=0;j<b.length;j++){if(k===b[j]||k.indexOf(b[j]+":")===0||k.indexOf(b[j]+"-pending:")===0){v=s.getItem(k);if(v&&/"acts"\\s*:\\s*\\[\\s*\\{/.test(v))return true}}}}catch(e){}return false}`;
