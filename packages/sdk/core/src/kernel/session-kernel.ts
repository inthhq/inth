/**
 * The contract-2 kernel (impl/sdk.md §3.2): the `ConsentKernel` shape over
 * a consent session, so framework adapters keep working. Its snapshot
 * carries the session's policy, view and gates; the contract-1 fields are
 * derived from them (`session-snapshot.model.ts`).
 *
 * Its static graph holds none of the rule evaluator. Like
 * `createConsentKernel`, construction has no side effects: the session,
 * which reads storage and listens to other tabs, is created by
 * `commands.init()`.
 */
import type { Control } from '@inth/policies/envelope';
import type { OperationKey, Purpose } from '@inth/policies/types';
import {
	isPurpose,
	OPTIONAL_PURPOSES,
	syntheticKey,
} from '@inth/policies/vocabulary';

import type {
	ConsentSnapshot,
	ConsentState,
	HydrationRecords,
	InitResult,
	KernelActiveUI,
	KernelConfig,
	KernelEvent,
	KernelOverrides,
	KernelPrivacySignals,
	KernelTranslations,
	KernelVendorsState,
	OptInResult,
	OptionalConsentCategory,
	OptOutRecord,
	OptOutResult,
	RecordIssue,
	ResolvedVendor,
	SaveResult,
	SaveUISource,
	SiteAge,
	TranslationsResponse,
	VendorChoice,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { readCookieValueFromHeader } from '../libs/cookie/read-cookie-value-from-header';
import { resolveCookieDomain } from '../libs/cookie/resolve-cookie-domain';
import type { ExperimentAssignment } from '../libs/experiment';
import type { HasCondition } from '../libs/has';
import { extractConsentNamesFromCondition } from '../libs/has';
import { warnInDevelopment } from '../libs/is-production';
import { PENDING_TAP_KEY } from '../libs/page-globals';
import { sharedPropertyForConfig } from '../libs/property.model';
import { hasGlobalPrivacyControlSignal as readGpc } from '../libs/read-global-privacy-control';
import { runFSM } from '../libs/run-fsm';
import {
	C15T_STORAGE_KEY,
	OUTBOX_V2_KEY,
	RECORD_V4_KEY,
	resolveRecordKey,
	STORAGE_KEY,
	STORAGE_KEY_V2,
	TEST_OUTBOX_V2_KEY,
	TEST_RECORD_V4_KEY,
} from '../libs/storage-keys';
import {
	mergeStoredVendorChoice,
	removeStoredVendorChoice,
	writeStoredVendorChoice,
} from '../libs/stored-vendor-choice.store';
import { listedVendors } from '../libs/vendor-listing';
import {
	mergeDeclaredVendors,
	sameDeclaredVendors,
	serviceDeclaredIdsOf,
	withoutSourceVendors,
} from '../libs/vendors';
import { pendingBootSnapshot } from '../runtime/pending-snapshot';
import {
	canonicalChoicePurposes,
	sameChoicePurposes,
} from '../session/choice-purposes.model';
import { isSessionIABPolicy } from '../session/client-location.model';
import { registerContractTwoHas } from '../session/contract-two-has';
import {
	experimentLayoutConflict,
	experimentLayoutFor,
	seedSessionExperiment,
	validateSessionExperiment,
} from '../session/experiment';
import type { ExperimentLayoutPolicyCheck } from '../session/experiment';
import { normalizeSessionExternalPermissions } from '../session/external';
import { attachCodeVendors, gateHas, ID_PATTERN } from '../session/gate-has';
import type { V3OptOutRecord, V3Records } from '../session/legacy-import.model';
import {
	hasLegacyNames,
	legacyReaders,
	preloadLegacyReaders,
} from '../session/legacy-read/legacy-readers';
import { serverInitAnswers } from '../session/server-init';
import type {
	ChoiceCommitObserver,
	CommittedChoiceActs,
	ConsentSession,
	ConsentSessionOptions,
	PressOptions,
	PressResult,
	SaveOptions,
	SessionCodeVendor,
	SessionCodeVendorsTransaction,
	SessionView,
} from '../session/session';
import { registerSessionKernel } from '../session/session-kernel-bridge';
import { sessionRuntimeLoader } from '../session/session-runtime-loader';
import { registerContractTwoTap } from '../surface-actions/contract-two-tap';
import { contractTwoTapApplies } from '../surface-actions/contract-two-tap-applies';
import {
	clearPendingSessionTap,
	planSessionTap,
	readPendingSessionTap,
	storePendingSessionTap,
} from '../surface-actions/instant-commit';
import { createFSM } from '../vendor/xstate-fsm';
import { createDispatcher, createListenerSet } from './create-dispatcher';
import { createEventBus } from './create-event-bus';
import type { SharedInternalKernel } from './kernel-internals.model';
import {
	firstPaintBootSnapshot,
	nextSessionSnapshot,
	sessionSnapshotChanged,
	sessionTapsOf,
} from './session-snapshot.model';

export interface SessionKernelConfig extends KernelConfig {
	/** The session's options (`contract: 2` is implied). */
	session: Omit<ConsentSessionOptions, 'contract'>;
}

/** @internal */
export interface SessionKernelSeams {
	createSession?: (options: ConsentSessionOptions) => ConsentSession;
}

const isValidAgeRange = function isValidAgeRange(range: {
	atLeast?: number;
	below?: number;
}): boolean {
	const { atLeast, below } = range;
	if (atLeast === undefined && below === undefined) {
		return false;
	}
	const isWhole = (v: number): boolean =>
		Number.isInteger(v) && v >= 0 && v <= 150;
	if (atLeast !== undefined && !isWhole(atLeast)) {
		return false;
	}
	if (below !== undefined && (!isWhole(below) || below < 1)) {
		return false;
	}
	return atLeast === undefined || below === undefined || atLeast < below;
};

const privacySignalsOf = function privacySignalsOf(
	detected: boolean,
	override: boolean | undefined
): KernelPrivacySignals {
	return Object.freeze({
		gpc: Object.freeze({ active: override ?? detected, detected, override }),
	});
};

const sourceOf = function sourceOf(
	ui: SaveUISource | undefined
): NonNullable<PressOptions['source']> {
	return ui === 'banner' || ui === 'dialog' || ui === 'widget'
		? ui
		: 'custom-ui';
};

const sortedCategories = (
	categories: readonly AllConsentNames[]
): AllConsentNames[] | null =>
	categories.length > 0 ? [...new Set(categories)].sort() : null;

const sameCategories = (
	left: readonly AllConsentNames[] | null,
	right: readonly AllConsentNames[] | null
): boolean =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.length === right.length &&
		left.every((category, index) => category === right[index]));

const STOCK_TRANSLATIONS_KEY = Symbol.for('inth.stockTranslations');

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeLanguageKey = (language: string): string =>
	language.trim().toLowerCase().split('-')[0] ?? language.trim().toLowerCase();

const mergeTranslationObjects = (
	base: Record<string, unknown>,
	override: Record<string, unknown>
): Record<string, unknown> => {
	const merged: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(override)) {
		if (value === undefined) {
			continue;
		}
		const current = merged[key];
		merged[key] =
			isPlainObject(current) && isPlainObject(value)
				? mergeTranslationObjects(current, value)
				: value;
	}
	return merged;
};

const sameTranslationValue = (left: unknown, right: unknown): boolean => {
	if (left === right) {
		return true;
	}
	if (isPlainObject(left) && isPlainObject(right)) {
		const leftKeys = Object.keys(left);
		if (leftKeys.length !== Object.keys(right).length) {
			return false;
		}
		return leftKeys.every(
			(key) =>
				Object.hasOwn(right, key) && sameTranslationValue(left[key], right[key])
		);
	}
	return false;
};

const freezeTranslationTree = (value: Record<string, unknown>): void => {
	for (const entry of Object.values(value)) {
		if (isPlainObject(entry)) {
			freezeTranslationTree(entry);
		}
	}
	Object.freeze(value);
};

const migrateLegacyFrameKey = (
	source: Record<string, unknown>
): Record<string, unknown> => {
	if (!isPlainObject(source.frame)) {
		return source;
	}
	const { frame, ...rest } = source;
	rest.consentGate = isPlainObject(rest.consentGate)
		? { ...frame, ...rest.consentGate }
		: { ...frame };
	return rest;
};

type WordingLike = {
	readonly language?: string;
	readonly slots?: unknown;
} | null;

/**
 * Policy wording slot → `@inth/sdk-translations` target paths.
 *
 * Mirrors `STOCK_ENGLISH`, `STOCK_PANEL_ENGLISH`, and `STOCK_PURPOSES` in
 * `@inth/policies`. Only slots whose language matches the active language
 * are folded into `snapshot.translations`.
 */
const WORDING_SLOT_TARGETS: ReadonlyMap<
	string,
	readonly (readonly string[])[]
> = new Map([
	['announce.expanded', [['privacyChoices', 'panelExpanded']]],
	['confirm.opt-back-in.description', [['optOut', 'optInDescription']]],
	[
		'control.accept-all',
		[
			['common', 'acceptAll'],
			['privacyChoices', 'acceptAll'],
		],
	],
	['control.acknowledge', [['common', 'acknowledge']]],
	['control.cancel', [['privacyChoices', 'confirmKeepOptedOut']]],
	[
		'control.close',
		[
			['common', 'close'],
			['privacyChoices', 'close'],
		],
	],
	['control.purpose:experience', [['consentTypes', 'experience', 'title']]],
	[
		'control.purpose:experience.description',
		[['consentTypes', 'experience', 'description']],
	],
	[
		'control.purpose:functionality',
		[['consentTypes', 'functionality', 'title']],
	],
	[
		'control.purpose:functionality.description',
		[['consentTypes', 'functionality', 'description']],
	],
	['control.purpose:marketing', [['consentTypes', 'marketing', 'title']]],
	[
		'control.purpose:marketing.description',
		[['consentTypes', 'marketing', 'description']],
	],
	['control.purpose:analytics', [['consentTypes', 'analytics', 'title']]],
	[
		'control.purpose:analytics.description',
		[['consentTypes', 'analytics', 'description']],
	],
	['control.purpose:necessary', [['consentTypes', 'necessary', 'title']]],
	[
		'control.purpose:necessary.description',
		[['consentTypes', 'necessary', 'description']],
	],
	[
		'control.reject-all',
		[
			['common', 'rejectAll'],
			['privacyChoices', 'rejectAll'],
		],
	],
	[
		'control.save',
		[
			['common', 'save'],
			['privacyChoices', 'saveChoices'],
		],
	],
	['control.settings-link', [['common', 'customize']]],
	['dialog.close', [['privacyChoices', 'close']]],
	['dialog.done', [['privacyChoices', 'done']]],
	['dialog.intro', [['consentManagerDialog', 'description']]],
	['dialog.saved-cue', [['privacyChoices', 'savedCue']]],
	['dialog.sheet-note', [['privacyChoices', 'saveInSettings']]],
	[
		'dialog.title',
		[
			['consentManagerDialog', 'title'],
			['privacyChoices', 'euDialogTitle'],
		],
	],
	['firstLayer.body', [['cookieBanner', 'description']]],
	[
		'firstLayer.title',
		[
			['cookieBanner', 'title'],
			['privacyChoices', 'optInTitle'],
		],
	],
	['link.cookie-policy', [['legalLinks', 'cookiePolicy']]],
	['link.privacy-choices', [['rights', 'privacyChoices']]],
	['link.privacy-policy', [['legalLinks', 'privacyPolicy']]],
	['necessary.description', [['consentTypes', 'necessary', 'description']]],
	['necessary.title', [['consentTypes', 'necessary', 'title']]],
	['note.signal-active', [['optOut', 'lockedByGpc']]],
	['right.option.allow', [['privacyChoices', 'allow']]],
	['right.option.protect', [['privacyChoices', 'optOutOption']]],
	['status.always-on', [['privacyChoices', 'alwaysOn']]],
	['trigger.label', [['trigger', 'label']]],
	['vendors.close', [['privacyChoices', 'vendorsClose']]],
	['vendors.column.policy', [['privacyChoices', 'policyColumn']]],
	['vendors.column.purpose', [['privacyChoices', 'purposeColumn']]],
	['vendors.column.switch', [['privacyChoices', 'switchColumn']]],
	['vendors.column.vendor', [['privacyChoices', 'vendorColumn']]],
	['vendors.for', [['privacyChoices', 'vendorsFor']]],
	['vendors.hide', [['privacyChoices', 'vendorsHide']]],
	['vendors.hide-one', [['privacyChoices', 'vendorsHideOne']]],
	['vendors.on-count', [['privacyChoices', 'vendorsOnCount']]],
	['vendors.policy', [['privacyChoices', 'vendorPolicy']]],
	['vendors.sheet-intro', [['privacyChoices', 'nestedSheetNote']]],
	['vendors.table', [['privacyChoices', 'vendorsTable']]],
	['vendors.view', [['privacyChoices', 'vendorsView']]],
	['vendors.view-one', [['privacyChoices', 'vendorsViewOne']]],
]);

const setNestedTranslation = (
	out: Record<string, unknown>,
	path: readonly string[],
	value: string
): void => {
	let cursor = out;
	for (let i = 0; i < path.length - 1; i += 1) {
		const segment = path[i] as string;
		const existing = cursor[segment];
		if (isPlainObject(existing)) {
			cursor = existing;
		} else {
			const next: Record<string, unknown> = {};
			cursor[segment] = next;
			cursor = next;
		}
	}
	const leaf = path.at(-1);
	if (leaf !== undefined) {
		cursor[leaf] = value;
	}
};

/**
 * Fold server policy wording slots into a partial `Translations` object for
 * `activeLanguage`. Tuple rows `[slot, text, locked, slotLang]` are included
 * only when `slotLang` matches `activeLanguage` (so English fallback rows on a
 * non-English request never overwrite local or stock copy for that language).
 */
// oxlint-disable-next-line complexity -- Handles tuple-form wire slots and plain-record fixtures in one pass.
const wordingToTranslations = (
	wording: WordingLike,
	activeLanguage: string
): Record<string, unknown> | undefined => {
	const slots = wording?.slots;
	if (!slots) {
		return undefined;
	}
	const targetLang = normalizeLanguageKey(activeLanguage);
	const out: Record<string, unknown> = {};
	let matched = false;
	const applySlot = (key: string, text: string) => {
		const paths = WORDING_SLOT_TARGETS.get(key);
		if (!paths) {
			return;
		}
		for (const path of paths) {
			setNestedTranslation(out, path, text);
		}
		matched = true;
	};
	if (Array.isArray(slots)) {
		const fallbackMatches =
			typeof wording?.language === 'string' &&
			normalizeLanguageKey(wording.language) === targetLang;
		for (const entry of slots) {
			if (
				!Array.isArray(entry) ||
				typeof entry[0] !== 'string' ||
				typeof entry[1] !== 'string'
			) {
				continue;
			}
			const slotLang = typeof entry[3] === 'string' ? entry[3] : undefined;
			const langMatches =
				slotLang === undefined
					? fallbackMatches
					: normalizeLanguageKey(slotLang) === targetLang;
			if (langMatches) {
				applySlot(entry[0], entry[1]);
			}
		}
		return matched ? out : undefined;
	}
	if (
		isPlainObject(slots) &&
		typeof wording?.language === 'string' &&
		normalizeLanguageKey(wording.language) === targetLang
	) {
		for (const [key, entry] of Object.entries(slots)) {
			if (typeof entry === 'string') {
				applySlot(key, entry);
			} else if (
				isPlainObject(entry) &&
				typeof (entry as { text?: unknown }).text === 'string'
			) {
				applySlot(key, (entry as { text: string }).text);
			}
		}
		return matched ? out : undefined;
	}
	return undefined;
};

const findTranslationOverride = (
	overrides: KernelConfig['translationOverrides'],
	language: string
): Record<string, unknown> | undefined => {
	if (!overrides) {
		return undefined;
	}
	if (
		Object.hasOwn(overrides, language) &&
		isPlainObject(overrides[language])
	) {
		return migrateLegacyFrameKey(
			overrides[language] as Record<string, unknown>
		);
	}
	const lower = language.trim().toLowerCase();
	if (Object.hasOwn(overrides, lower) && isPlainObject(overrides[lower])) {
		return migrateLegacyFrameKey(overrides[lower] as Record<string, unknown>);
	}
	const base = normalizeLanguageKey(language);
	if (Object.hasOwn(overrides, base) && isPlainObject(overrides[base])) {
		return migrateLegacyFrameKey(overrides[base] as Record<string, unknown>);
	}
	return undefined;
};

const findRegisteredStockTranslations = (
	language: string
): Record<string, unknown> | undefined => {
	const registry = (
		globalThis as Record<symbol, Map<string, unknown> | undefined>
	)[STOCK_TRANSLATIONS_KEY];
	if (!(registry instanceof Map)) {
		return undefined;
	}
	const lower = language.trim().toLowerCase();
	const base = normalizeLanguageKey(language);
	const found =
		registry.get(language) ?? registry.get(lower) ?? registry.get(base);
	return isPlainObject(found) ? found : undefined;
};

const hasOwnKeys = (value: Record<string, unknown>): boolean =>
	Object.keys(value).length > 0;

const resolveActiveLanguage = (
	wording: WordingLike,
	overrideLanguage: string | undefined,
	i18nLocale: string | undefined
): string => wording?.language ?? overrideLanguage ?? i18nLocale ?? 'en';

const extractPrefetchCopy = (
	initialTranslations: KernelTranslations | undefined,
	language: string
): Record<string, unknown> | undefined => {
	if (
		!initialTranslations ||
		normalizeLanguageKey(initialTranslations.language) !==
			normalizeLanguageKey(language) ||
		!isPlainObject(initialTranslations.translations)
	) {
		return undefined;
	}
	const raw = initialTranslations.translations as unknown as Record<
		string,
		unknown
	>;
	return hasOwnKeys(raw) ? migrateLegacyFrameKey(raw) : undefined;
};

const combineServerCopy = (
	wordingCopy: Record<string, unknown> | undefined,
	prefetchCopy: Record<string, unknown> | undefined
): Record<string, unknown> | undefined => {
	if (prefetchCopy && wordingCopy) {
		return mergeTranslationObjects(prefetchCopy, wordingCopy);
	}
	return wordingCopy ?? prefetchCopy;
};

const firstPaintWordingOf = (
	config: SessionKernelConfig,
	externalPermissions: Readonly<ConsentState> | undefined
): WordingLike =>
	(externalPermissions === undefined
		? (config.initialFirstPaint?.surface?.view?.wording ??
			(
				config.initialFirstPaint?.init?.view as
					| { wording?: unknown }
					| undefined
			)?.wording ??
			null)
		: null) as WordingLike;

const currentWordingOf = (
	session: ConsentSession | null,
	config: SessionKernelConfig,
	externalPermissions: Readonly<ConsentState> | undefined
): WordingLike => {
	if (session?.view?.wording) {
		return session.view.wording as WordingLike;
	}
	const usingFirstPaint =
		externalPermissions === undefined &&
		config.initialFirstPaint !== undefined &&
		(session === null || session.status === 'pending');
	return (
		usingFirstPaint
			? (config.initialFirstPaint?.surface?.view?.wording ??
				(
					config.initialFirstPaint?.init?.view as
						| { wording?: unknown }
						| undefined
				)?.wording ??
				null)
			: null
	) as WordingLike;
};

const createSessionTranslationTracker = (
	config: SessionKernelConfig,
	initialWording: WordingLike
) => {
	const { initialTranslations, translationOverrides } = config;
	const i18nLocale = config.i18nLocale ?? initialTranslations?.language;
	const resolve = (input: {
		current: KernelTranslations | null;
		overrideLanguage: string | undefined;
		usePrefetchInitial: boolean;
		wording: WordingLike;
	}): KernelTranslations | null => {
		const { current, overrideLanguage, usePrefetchInitial, wording } = input;
		const language = resolveActiveLanguage(
			wording,
			overrideLanguage,
			i18nLocale
		);
		const appOverride = findTranslationOverride(translationOverrides, language);
		const serverCopy = combineServerCopy(
			wordingToTranslations(wording, language),
			usePrefetchInitial
				? extractPrefetchCopy(initialTranslations, language)
				: undefined
		);
		const stockCopy = findRegisteredStockTranslations(language);
		const hasCopy =
			appOverride !== undefined ||
			serverCopy !== undefined ||
			stockCopy !== undefined ||
			normalizeLanguageKey(language) === 'en';
		if (!hasCopy) {
			// Setting a language with no copy keeps the current copy (and identity).
			return current;
		}
		let combined: Record<string, unknown> = stockCopy ? { ...stockCopy } : {};
		if (serverCopy) {
			combined = mergeTranslationObjects(combined, serverCopy);
		}
		if (appOverride) {
			combined = mergeTranslationObjects(combined, appOverride);
		}
		if (
			current !== null &&
			current.language === language &&
			sameTranslationValue(current.translations, combined)
		) {
			return current;
		}
		freezeTranslationTree(combined);
		return Object.freeze({
			language,
			translations: combined as unknown as TranslationsResponse,
		});
	};

	let lastWording: WordingLike = initialWording;
	let lastLanguage: string | undefined = resolveActiveLanguage(
		initialWording,
		config.initialOverrides?.language,
		i18nLocale
	);
	let lastStock = findRegisteredStockTranslations(lastLanguage);
	let currentTranslations: KernelTranslations | null = resolve({
		current: null,
		overrideLanguage: config.initialOverrides?.language,
		usePrefetchInitial: true,
		wording: initialWording,
	});

	return {
		initial: currentTranslations,
		patch(
			currentPatch: NonNullable<Parameters<typeof nextSessionSnapshot>[2]>,
			currentWording: WordingLike,
			nextOverrideLanguage: string | undefined,
			hasLiveSession: boolean
		): NonNullable<Parameters<typeof nextSessionSnapshot>[2]> {
			const nextLanguage = resolveActiveLanguage(
				currentWording,
				nextOverrideLanguage,
				i18nLocale
			);
			const nextStock = findRegisteredStockTranslations(nextLanguage);
			if (currentPatch.translations !== undefined) {
				currentTranslations = currentPatch.translations;
				lastWording = currentWording;
				lastLanguage = nextLanguage;
				lastStock = nextStock;
				return currentPatch;
			}
			if (
				currentWording === lastWording &&
				nextLanguage === lastLanguage &&
				nextStock === lastStock
			) {
				return currentPatch;
			}
			lastWording = currentWording;
			lastLanguage = nextLanguage;
			lastStock = nextStock;
			const nextTranslations = resolve({
				current: currentTranslations,
				overrideLanguage: nextOverrideLanguage,
				usePrefetchInitial: !hasLiveSession,
				wording: currentWording,
			});
			if (nextTranslations === currentTranslations) {
				return currentPatch;
			}
			currentTranslations = nextTranslations;
			return { ...currentPatch, translations: nextTranslations };
		},
	};
};

/** The records a contract-2 kernel hydrates may also hold a v3 opt-out record (§3.8). */
type SessionHydrationRecords = HydrationRecords & {
	optOut?: V3OptOutRecord | null;
};

/** Internal kernel returned by {@link createSessionKernel}. @internal */
export interface SessionInternalKernel extends SharedInternalKernel {
	getSession: () => ConsentSession | null;
}

const sameCodeServiceTarget = (
	left: HasCondition<Purpose> | undefined,
	right: HasCondition<Purpose> | undefined
): boolean => {
	if (left === right) {
		return true;
	}
	if (typeof left === 'object' && typeof right === 'object') {
		return JSON.stringify(left) === JSON.stringify(right);
	}
	return false;
};

const sameCodeServiceMap = (
	left: Readonly<Record<string, HasCondition<Purpose>>> | null,
	right: Readonly<Record<string, HasCondition<Purpose>>> | null
): boolean => {
	if (left === right) {
		return true;
	}
	if (left === null || right === null) {
		return false;
	}
	const leftKeys = Object.keys(left);
	const rightKeys = Object.keys(right);
	if (leftKeys.length !== rightKeys.length) {
		return false;
	}
	return leftKeys.every((key) => sameCodeServiceTarget(left[key], right[key]));
};

/** Whether the page starts with a Global Privacy Control signal, from the browser or the server's first paint. */
const initialGpc = (config: SessionKernelConfig): boolean =>
	config.initialPrivacySignals?.gpc === true ||
	config.initialFirstPaint?.gpc === true;

const toDisposed = {
	context: { session: null },
	target: 'disposed',
} as const;

/**
 * The boot of one kernel. `init()` creates the session (`created`) and
 * starts it; `starting` owns that one start, which ends `ready` or
 * `failed`. Concurrent `init()` calls while `starting` share that run; a
 * later `init()` after `ready` or `failed` starts the session again.
 * `disposed` is final and holds no session.
 */
const bootMachine = createFSM<
	{ session: ConsentSession | null },
	| { type: 'create'; session: ConsentSession }
	| { type: 'start' }
	| { type: 'settled'; failed: boolean }
	| { type: 'dispose' },
	Record<
		'created' | 'disposed' | 'failed' | 'noSession' | 'ready' | 'starting',
		unknown
	>
>({
	context: { session: null },
	initial: 'noSession',
	states: {
		created: { on: { dispose: toDisposed, start: { target: 'starting' } } },
		disposed: {},
		failed: { on: { dispose: toDisposed, start: { target: 'starting' } } },
		noSession: {
			on: {
				create: ({ event }) => ({
					context: { session: event.session },
					target: 'created',
				}),
				dispose: toDisposed,
			},
		},
		ready: { on: { dispose: toDisposed, start: { target: 'starting' } } },
		starting: {
			on: {
				dispose: toDisposed,
				settled: ({ event }) => ({
					target: event.failed ? 'failed' : 'ready',
				}),
			},
		},
	},
});

const initialSurfaceShownAtOf = (
	initial: KernelConfig['initialSurfaceShownAt']
): ConsentSnapshot['surfaceShownAt'] =>
	Object.freeze({
		banner: initial?.banner ?? null,
		dialog: initial?.dialog ?? null,
	});

const effectiveSessionStatus = (
	session: ConsentSession | null,
	deferred: boolean
): ConsentSession['status'] | undefined => {
	if (session !== null) {
		return session.status;
	}
	return deferred ? 'ready' : undefined;
};

const resolveShownSurface = (
	previous: ConsentSnapshot,
	next: ConsentSnapshot,
	bannerShown: boolean,
	sessionStatus: ConsentSession['status'] | undefined
): 'banner' | 'dialog' | null => {
	if (
		!bannerShown &&
		next.activeUI === 'banner' &&
		(previous.activeUI !== 'banner' || sessionStatus === 'ready')
	) {
		return 'banner';
	}
	if (previous.activeUI !== 'dialog' && next.activeUI === 'dialog') {
		return 'dialog';
	}
	return null;
};

const stampSurfaceShownAt = (
	next: ConsentSnapshot,
	surface: 'banner' | 'dialog' | null,
	shownAt: number | null
): ConsentSnapshot => {
	if (
		surface === null ||
		shownAt === null ||
		next.surfaceShownAt[surface] !== null
	) {
		return next;
	}
	return Object.freeze({
		...next,
		surfaceShownAt: Object.freeze({
			...next.surfaceShownAt,
			[surface]: shownAt,
		}),
	});
};

const OPTIONAL_PURPOSE_SET: ReadonlySet<string> = new Set(OPTIONAL_PURPOSES);

const isOptionalCategory = (value: string): value is OptionalConsentCategory =>
	OPTIONAL_PURPOSE_SET.has(value);

interface ChoiceAttribution {
	readonly experiment: ConsentSnapshot['experiment'];
	readonly surfaceShownAt: ConsentSnapshot['surfaceShownAt'];
}

interface ChoiceCapture {
	readonly bannerChoice: boolean;
	snapshot: ConsentSnapshot | null;
}

const choiceRecordedEventOf = (
	snapshot: ConsentSnapshot,
	committed: CommittedChoiceActs,
	attribution: ChoiceAttribution
): Extract<KernelEvent, { type: 'choice:recorded' }> => {
	const uiSource: SaveUISource =
		committed.source === 'custom-ui' || committed.source === 'agent-tool'
			? 'none'
			: committed.source;
	let consentAction: 'all' | 'necessary' | 'custom' = 'custom';
	if (committed.controlKind === 'accept-all') {
		consentAction = 'all';
	} else if (
		committed.controlKind === 'reject-all' ||
		committed.controlKind === 'close' ||
		committed.controlKind === 'continue'
	) {
		consentAction = 'necessary';
	}
	const event: Extract<KernelEvent, { type: 'choice:recorded' }> = {
		actionAt: committed.actionAt,
		confirmed: Object.freeze([...committed.confirmed]),
		consentAction,
		snapshot,
		type: 'choice:recorded',
		uiSource,
	};
	// Software made the choice, or prepared it for the person's press.
	const actor = committed.acts[0]?.actor;
	if (actor?.type === 'agent') {
		event.actor = 'agent';
	} else if (actor?.preparedBy === 'agent') {
		event.preparedBy = 'agent';
	}
	if (attribution.experiment && attribution.surfaceShownAt.banner !== null) {
		event.experiment = attribution.experiment;
	}
	if (uiSource === 'banner' || uiSource === 'dialog') {
		const shownAt = attribution.surfaceShownAt[uiSource];
		if (shownAt !== null && committed.actionAt >= shownAt) {
			event.timeToDecisionMs = committed.actionAt - shownAt;
		}
	}
	return event;
};

/** How one start ended: `null` when `start()` resolved, else what it threw. */
type StartOutcome = { error: unknown } | null;

const parseTerritory = (
	territory: string | null | undefined
): { country: string | null; region: string | null } => {
	if (!territory || territory.startsWith('*')) {
		return { country: null, region: null };
	}
	const upper = territory.toUpperCase();
	const dash = upper.indexOf('-');
	if (dash === -1) {
		return { country: upper, region: null };
	}
	return {
		country: upper.slice(0, dash),
		region: upper.slice(dash + 1) || null,
	};
};

const overrideTerritoryOf = (
	overrides: KernelOverrides | undefined,
	fallbackTerritory?: string | null
): string | undefined => {
	const region = overrides?.region?.toUpperCase();
	const country = overrides?.country?.toUpperCase();
	if (!region) {
		return country || undefined;
	}
	if (region.includes('-')) {
		return region;
	}
	const prefix = country ?? parseTerritory(fallbackTerritory).country;
	return prefix ? `${prefix}-${region}` : undefined;
};

// The default hosted transport belongs to the session. Apply overrides
// queued before the session was created, including during deferred boot.
const applyInitialTerritoryOverride = (
	session: ConsentSession,
	overrides: KernelOverrides,
	fallbackTerritory: string | null | undefined
): void => {
	const territory = overrideTerritoryOf(overrides, fallbackTerritory);
	if (territory !== undefined) {
		session.setTerritory?.(territory);
	}
};

const createRefreshTracker = () => {
	const inFlight = new Map<number, Promise<void>>();
	let seq = 0;
	return {
		hasPending: () => inFlight.size > 0,
		pending: () => Promise.all(inFlight.values()),
		track(run: Promise<void> | undefined): void {
			if (!run) {
				return;
			}
			seq += 1;
			const id = seq;
			inFlight.set(
				id,
				(async () => {
					try {
						await run;
					} catch {
						// Errors surface through session diagnostics/status and the next init().
					} finally {
						inFlight.delete(id);
					}
				})()
			);
		},
	};
};

const EMPTY_REFUSED: readonly string[] = Object.freeze([]);
const EMPTY_CODE_VENDORS: readonly SessionCodeVendor[] = Object.freeze([]);
const DEFAULT_VENDORS: KernelVendorsState = Object.freeze({
	declared: Object.freeze([]),
	listVersion: null,
});

const copyCondition = (
	condition: HasCondition<AllConsentNames>
): HasCondition<AllConsentNames> =>
	typeof condition === 'string'
		? condition
		: (JSON.parse(JSON.stringify(condition)) as HasCondition<AllConsentNames>);

const copyDeclaredVendor = function copyDeclaredVendor(
	vendor: ResolvedVendor
): ResolvedVendor {
	const copy: ResolvedVendor = {
		...vendor,
		category: copyCondition(vendor.category),
	};
	if (vendor.ownerCategory !== undefined) {
		copy.ownerCategory = copyCondition(vendor.ownerCategory);
	}
	if (vendor.ownerDetails !== undefined) {
		copy.ownerDetails = { ...vendor.ownerDetails };
	}
	if (vendor.shadowed !== undefined) {
		copy.shadowed = copyDeclaredVendor(vendor.shadowed);
	}
	return Object.freeze(copy);
};

const freezeVendorsState = function freezeVendorsState(
	declared: readonly ResolvedVendor[],
	listVersion: string | null
): KernelVendorsState | null {
	if (declared.length === 0 && listVersion === null) {
		return null;
	}
	return Object.freeze({
		declared: Object.freeze([...declared]),
		listVersion,
	});
};

const deriveCodeServiceMaps = function deriveCodeServiceMaps(
	declared: readonly ResolvedVendor[],
	scriptServiceIds: ReadonlySet<string>,
	explicitCodeServices: Readonly<Record<string, HasCondition<Purpose>>> | null
): {
	codeServices: Readonly<Record<string, HasCondition<Purpose>>> | null;
	codeVendors: Readonly<Record<string, HasCondition<Purpose>>> | null;
} {
	const nextServices: Record<string, HasCondition<Purpose>> = {};
	const nextVendors: Record<string, HasCondition<Purpose>> = {};
	for (const entry of declared) {
		nextServices[entry.id] = entry.category;
		if (!(entry.source === 'script' && scriptServiceIds.has(entry.id))) {
			nextVendors[entry.id] = entry.category;
		}
	}
	if (explicitCodeServices) {
		for (const [key, target] of Object.entries(explicitCodeServices)) {
			nextServices[key] = target;
			Reflect.deleteProperty(nextVendors, key);
		}
	}
	const frozenServices =
		Object.keys(nextServices).length > 0 ? Object.freeze(nextServices) : null;
	const frozenVendors =
		Object.keys(nextVendors).length > 0 ? Object.freeze(nextVendors) : null;
	if (frozenServices !== null && frozenVendors !== null) {
		attachCodeVendors(frozenServices, frozenVendors);
	}
	return { codeServices: frozenServices, codeVendors: frozenVendors };
};

const initialVendorsOf = (
	initial: KernelConfig['initialVendors']
): KernelVendorsState | null =>
	initial
		? freezeVendorsState(
				initial.declared.map(copyDeclaredVendor),
				initial.listVersion ?? null
			)
		: null;

const vendorsStateChanged = (
	left: KernelVendorsState | null,
	right: KernelVendorsState | null
): boolean => {
	if ((left === null) !== (right === null)) {
		return true;
	}
	if (left === null || right === null) {
		return false;
	}
	return (
		left.listVersion !== right.listVersion ||
		!sameDeclaredVendors(left.declared, right.declared)
	);
};

const mergeSessionVendors = function mergeSessionVendors(
	current: KernelVendorsState | null,
	currentScriptServiceIds: ReadonlySet<string>,
	patch: Partial<KernelVendorsState> | undefined,
	options: { replaceSource?: 'config' | 'manifest' | 'script' } | undefined
): {
	nextVendorsState: KernelVendorsState | null;
	nextScriptServiceIds: ReadonlySet<string>;
} {
	const baseline = current ?? DEFAULT_VENDORS;
	const incomingDeclared = patch?.declared;
	const base =
		options?.replaceSource === undefined || incomingDeclared === undefined
			? baseline.declared
			: withoutSourceVendors(baseline.declared, options.replaceSource);
	const merged =
		incomingDeclared === undefined
			? baseline.declared
			: mergeDeclaredVendors(base, incomingDeclared.map(copyDeclaredVendor));
	const declared =
		merged !== baseline.declared &&
		sameDeclaredVendors(merged, baseline.declared)
			? baseline.declared
			: merged;
	const listVersion =
		patch?.listVersion === undefined ? baseline.listVersion : patch.listVersion;
	const nextVendorsState = freezeVendorsState(declared, listVersion);
	const nextScriptServiceIds =
		options?.replaceSource === 'script'
			? (serviceDeclaredIdsOf(incomingDeclared ?? []) ?? new Set<string>())
			: new Set(
					[...currentScriptServiceIds].filter(
						(id) =>
							!(incomingDeclared ?? []).some(
								(entry) => entry.id === id && entry.source !== 'script'
							)
					)
				);
	return { nextScriptServiceIds, nextVendorsState };
};

const firstPaintPolicyCheckOf = (
	paint: SessionKernelConfig['initialFirstPaint']
): ExperimentLayoutPolicyCheck | undefined =>
	(paint?.surface?.view?.policy ??
		(paint?.init?.view as { policy?: unknown } | undefined)?.policy) as
		| ExperimentLayoutPolicyCheck
		| undefined;

const resolveSeededExperiment = function resolveSeededExperiment(
	config: SessionKernelConfig
): {
	excluded: boolean;
	experiment: Readonly<ExperimentAssignment> | null;
	pending: boolean;
} {
	const { experiment } = config.session;
	if (experiment === undefined) {
		return { excluded: false, experiment: null, pending: false };
	}
	validateSessionExperiment(experiment);
	if (config.initialFirstPaint?.experiment === null) {
		return { excluded: true, experiment: null, pending: false };
	}
	const raw = seedSessionExperiment(
		experiment,
		config.session.initialExperiment ?? config.initialExperiment
	);
	if (raw === null) {
		return { excluded: false, experiment: null, pending: true };
	}
	const layout = experimentLayoutFor(experiment, raw);
	if (layout !== undefined) {
		const firstPaintPolicyData = firstPaintPolicyCheckOf(
			config.initialFirstPaint
		);
		const fpExperiment = config.initialFirstPaint?.experiment;
		const ssrVerified =
			fpExperiment !== undefined &&
			fpExperiment !== null &&
			fpExperiment.id === raw.id &&
			fpExperiment.arm === raw.arm;
		if (firstPaintPolicyData === undefined && !ssrVerified) {
			return {
				excluded: false,
				experiment: null,
				pending: config.initialFirstPaint !== undefined,
			};
		}
		if (
			firstPaintPolicyData !== undefined &&
			experimentLayoutConflict(
				layout,
				firstPaintPolicyData,
				config.initialFirstPaint?.firstLayer ?? 'none'
			) !== null
		) {
			return { excluded: true, experiment: null, pending: false };
		}
	}
	return { excluded: false, experiment: raw, pending: false };
};

const initialSessionExperimentOf = (
	config: SessionKernelConfig,
	seeded: {
		excluded: boolean;
		experiment: Readonly<ExperimentAssignment> | null;
	}
): Readonly<ExperimentAssignment> | null | undefined => {
	if (seeded.excluded) {
		return null;
	}
	if (config.session.initialExperiment !== undefined) {
		return config.session.initialExperiment;
	}
	if (config.initialExperiment !== undefined) {
		return config.initialExperiment;
	}
	return config.initialFirstPaint === undefined ? undefined : seeded.experiment;
};

const awaitingPolicyForLayout = (
	config: SessionKernelConfig,
	externalPermissions: Readonly<ConsentState> | undefined,
	seeded: { excluded: boolean },
	created: ConsentSession
): boolean =>
	config.session.experiment !== undefined &&
	externalPermissions === undefined &&
	!seeded.excluded &&
	created.experiment === null &&
	created.status !== 'ready';
/**
 * The server render's `/init` answer, for the session's first `/init`, and
 * its envelope, whose hash the session reuses for the same envelope.
 */
const serverInitOptionOf = function serverInitOptionOf(
	config: SessionKernelConfig
): Pick<ConsentSessionOptions, 'serverEnvelope' | 'serverInit'> {
	const option: Pick<ConsentSessionOptions, 'serverEnvelope' | 'serverInit'> =
		{};
	const serverInit =
		config.session.serverInit ?? config.initialFirstPaint?.init;
	if (serverInit !== undefined) {
		option.serverInit = serverInit;
	}
	const serverEnvelope =
		config.session.serverEnvelope ??
		config.initialFirstPaint?.surface?.envelope;
	if (serverEnvelope !== undefined) {
		option.serverEnvelope = serverEnvelope;
	}
	return option;
};

const hasStoredOutbox = function hasStoredOutbox(storage: Storage): boolean {
	if (storage.getItem(OUTBOX_V2_KEY) !== null) {
		return true;
	}
	const tabPrefix = `${OUTBOX_V2_KEY}:`;
	const pendingPrefix = `${OUTBOX_V2_KEY}-pending:`;
	for (let index = 0; index < storage.length; index += 1) {
		const key = storage.key(index);
		if (
			key !== null &&
			(key.startsWith(tabPrefix) || key.startsWith(pendingPrefix))
		) {
			return true;
		}
	}
	return false;
};

const hasCleanFirstPaintStorage = function hasCleanFirstPaintStorage(
	config: SessionKernelConfig
): boolean {
	const paint = config.initialFirstPaint;
	if (!paint?.init) {
		return false;
	}
	try {
		if (
			typeof window === 'undefined' ||
			hasStoredOutbox(window.localStorage) ||
			window.localStorage.getItem(PENDING_TAP_KEY) !== null
		) {
			return false;
		}
		if (paint.firstLayer === 'choice') {
			const recordKey = resolveRecordKey(config.session.storageConfig);
			return (
				window.localStorage.getItem(recordKey) === null &&
				readCookieValueFromHeader(document.cookie, recordKey) === undefined &&
				!hasLegacyNames(config.session.storageConfig)
			);
		}
		return false;
	} catch {
		return false;
	}
};

const isInthStorageKey = function isInthStorageKey(
	key: string | null,
	storageConfig: ConsentSessionOptions['storageConfig']
): boolean {
	if (key === null) {
		return true;
	}
	if (
		key === RECORD_V4_KEY ||
		key === TEST_RECORD_V4_KEY ||
		key === PENDING_TAP_KEY ||
		key === OUTBOX_V2_KEY ||
		key === TEST_OUTBOX_V2_KEY ||
		key === STORAGE_KEY_V2 ||
		key === STORAGE_KEY ||
		key === C15T_STORAGE_KEY ||
		key.startsWith(`${OUTBOX_V2_KEY}:`) ||
		key.startsWith(`${OUTBOX_V2_KEY}-pending:`) ||
		key.startsWith(`${TEST_OUTBOX_V2_KEY}:`) ||
		key.startsWith(`${TEST_OUTBOX_V2_KEY}-pending:`)
	) {
		return true;
	}
	const configuredKey = storageConfig?.storageKey;
	return configuredKey !== undefined && key === configuredKey;
};

const firstPaintTerritoryOf = (
	firstPaint: SessionKernelConfig['initialFirstPaint']
): string | null | undefined =>
	(
		firstPaint?.init?.view as
			| { resolution?: { place?: { territory?: string | null } } }
			| undefined
	)?.resolution?.place?.territory;

const territoryDiffersFromFirstPaint = (
	overrides: Readonly<KernelOverrides> | undefined,
	firstPaint: SessionKernelConfig['initialFirstPaint']
): boolean => {
	if (
		overrides === undefined ||
		(overrides.country === undefined && overrides.region === undefined)
	) {
		return false;
	}
	const paintTerritory = firstPaintTerritoryOf(firstPaint);
	const requested = overrideTerritoryOf(overrides, paintTerritory);
	return requested !== undefined && requested !== paintTerritory;
};

const applyServerInitOption = (
	sessionConfig: ConsentSessionOptions,
	serverInitOption: Pick<
		ConsentSessionOptions,
		'serverEnvelope' | 'serverInit'
	>,
	overrides: Readonly<KernelOverrides>,
	firstPaint: SessionKernelConfig['initialFirstPaint']
): void => {
	if (territoryDiffersFromFirstPaint(overrides, firstPaint)) {
		// The session options may already carry the server's answer and envelope.
		sessionConfig.serverInit = undefined;
		sessionConfig.serverEnvelope = undefined;
		return;
	}
	if (serverInitOption.serverInit !== undefined) {
		sessionConfig.serverInit = serverInitOption.serverInit;
	}
	if (serverInitOption.serverEnvelope !== undefined) {
		sessionConfig.serverEnvelope = serverInitOption.serverEnvelope;
	}
};

const mergeKernelOverrides = (
	current: Readonly<KernelOverrides>,
	patch: KernelOverrides
): Readonly<KernelOverrides> | null => {
	const merged: Record<string, unknown> = { ...current };
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined) {
			Reflect.deleteProperty(merged, key);
		} else {
			merged[key] = value;
		}
	}
	const currentKeys = Object.keys(current);
	const mergedKeys = Object.keys(merged);
	if (
		currentKeys.length === mergedKeys.length &&
		currentKeys.every(
			(key) => current[key as keyof KernelOverrides] === merged[key]
		)
	) {
		return null;
	}
	return Object.freeze(merged as KernelOverrides);
};

const fallbackTerritoryOf = (
	session: ConsentSession | null,
	firstPaint: SessionKernelConfig['initialFirstPaint']
): string | null | undefined =>
	session?.view?.resolution.place.territory ??
	firstPaintTerritoryOf(firstPaint);

const hasCustomOverrides = (
	initial: KernelOverrides | undefined,
	current: Readonly<KernelOverrides>,
	firstPaint: SessionKernelConfig['initialFirstPaint']
): boolean =>
	initial?.gpc !== undefined ||
	current.gpc !== undefined ||
	territoryDiffersFromFirstPaint(initial, firstPaint) ||
	territoryDiffersFromFirstPaint(current, firstPaint);

const hasCustomSessionInputs = (
	config: SessionKernelConfig,
	state: {
		externalPermissions: Readonly<ConsentState> | undefined;
		overrides: Readonly<KernelOverrides>;
		pendingAge: SiteAge | undefined;
		pendingIdentityToken: string | null | undefined;
	}
): boolean =>
	config.session.deferOnCleanFirstPaint !== true ||
	state.externalPermissions !== undefined ||
	config.session.experiment !== undefined ||
	config.initialFirstPaint?.experiment !== undefined ||
	config.initialUser !== undefined ||
	config.session.identityToken !== undefined ||
	state.pendingIdentityToken !== undefined ||
	config.session.policy !== undefined ||
	config.session.storage !== undefined ||
	config.session.cookie !== undefined ||
	config.session.age !== undefined ||
	state.pendingAge !== undefined ||
	hasCustomOverrides(
		config.initialOverrides,
		state.overrides,
		config.initialFirstPaint
	);

const isCategoryOnlyFirstPaint = (
	paint: NonNullable<SessionKernelConfig['initialFirstPaint']>
): boolean => {
	const initPolicy = (
		paint.init?.view as
			| {
					policy?: {
						adapters?: readonly { kind: string }[];
					};
			  }
			| undefined
	)?.policy;
	const surfacePolicy = (
		paint.surface?.view as
			| {
					policy?: {
						adapters?: readonly { kind: string }[];
					};
			  }
			| undefined
	)?.policy;
	return (
		paint.operations.length > 0 &&
		paint.operations.every((key) => key.startsWith('purpose:')) &&
		!isSessionIABPolicy(initPolicy) &&
		!isSessionIABPolicy(surfacePolicy)
	);
};

const choicePurposesMatchFirstPaint = (
	paint: NonNullable<SessionKernelConfig['initialFirstPaint']>,
	choicePurposes: readonly Purpose[]
): boolean => {
	if (paint.choicePurposes !== undefined) {
		return sameChoicePurposes(paint.choicePurposes, choicePurposes);
	}
	// When the server did not know the site's category scope (e.g. SvelteKit /
	// TanStack Start without `firstPaintInput.consentCategories`), the server
	// rendered all 5 standard purposes. Stay deferred only if the client also
	// uses all 5 purposes (or the policy is not category-only).
	return !isCategoryOnlyFirstPaint(paint) || choicePurposes.length === 5;
};

const canDeferSessionOnFirstPaint = function canDeferSessionOnFirstPaint(
	config: SessionKernelConfig,
	seams: SessionKernelSeams,
	state: {
		choicePurposes: readonly Purpose[];
		elapsedMs: number | undefined;
		externalPermissions: Readonly<ConsentState> | undefined;
		gpcActive: boolean;
		overrides: Readonly<KernelOverrides>;
		pendingAge: SiteAge | undefined;
		pendingIdentityToken: string | null | undefined;
	}
): boolean {
	const paint = config.initialFirstPaint;
	if (
		typeof document === 'undefined' ||
		seams.createSession !== undefined ||
		!paint?.init ||
		paint.gpc === true ||
		state.gpcActive ||
		!choicePurposesMatchFirstPaint(paint, state.choicePurposes) ||
		isSessionIABPolicy(
			(
				paint.init.view as {
					policy?: { adapters?: readonly { kind: string }[] };
				}
			)?.policy
		) ||
		hasCustomSessionInputs(config, state)
	) {
		return false;
	}
	const lang =
		state.overrides.language ??
		config.initialOverrides?.language ??
		config.session.language ??
		config.i18nLocale ??
		paint.init.query.lang;
	return (
		(config.session.readGpc?.() ?? readGpc()) === false &&
		serverInitAnswers(
			paint.init,
			{ ...paint.init.query, lang },
			state.elapsedMs
		) &&
		hasCleanFirstPaintStorage(config)
	);
};

/**
 * Create a contract-2 kernel. Pure: no I/O until `commands.init()`.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure keeps the kernel's state private, as `createKernel` does.
export const createSessionKernel = function createSessionKernel(
	config: SessionKernelConfig,
	seams: SessionKernelSeams = {}
): SessionInternalKernel {
	registerContractTwoHas(gateHas);
	registerContractTwoTap(contractTwoTapApplies);
	const seededExperiment = resolveSeededExperiment(config);
	const createSession = (options: ConsentSessionOptions): ConsentSession => {
		const factory =
			seams.createSession ?? sessionRuntimeLoader.module?.createConsentSession;
		if (!factory) {
			throw new Error('Inth: policies session runtime is not loaded yet.');
		}
		return factory(options);
	};
	const dispatcher = createDispatcher();
	const listeners = createListenerSet<ConsentSnapshot>();
	const eventBus = createEventBus(dispatcher);
	const explicitCodeServices = config.session.codeServices ?? null;
	let configuredCategories: readonly AllConsentNames[] =
		config.consentCategories ?? [];
	const staticInferredCategories: readonly AllConsentNames[] =
		config.inferredConsentCategories ?? [];
	const undeclaredCategoryWarnings = new Set<string>();
	const pendingRuntimeCategories = new Set<AllConsentNames>();
	let scriptServiceIds: ReadonlySet<string> = new Set();
	let vendorsState: KernelVendorsState | null = initialVendorsOf(
		config.initialVendors
	);
	const declaredVendorCategories = (): AllConsentNames[] => {
		const out: AllConsentNames[] = [];
		for (const entry of vendorsState?.declared ?? []) {
			if (entry.source === 'script') {
				continue;
			}
			out.push(...extractConsentNamesFromCondition(entry.category));
		}
		for (const condition of Object.values(explicitCodeServices ?? {})) {
			out.push(...extractConsentNamesFromCondition(condition));
		}
		return out;
	};
	const baseChoicePurposes = (): readonly Purpose[] =>
		canonicalChoicePurposes([
			...configuredCategories,
			...staticInferredCategories,
			...declaredVendorCategories(),
		]);
	const initialCodeMaps = deriveCodeServiceMaps(
		vendorsState?.declared ?? [],
		scriptServiceIds,
		explicitCodeServices
	);
	let { codeServices, codeVendors } = initialCodeMaps;
	const bootClockMs = config.session.clock?.nowMs();
	const currentNowMs = (): number =>
		config.session.clock?.nowMs() ?? Date.now();
	// Vendors the visitor switched off on this device (migrated from `<key>-vendors`
	// or toggled via code-declared vendor switches). The session imports those
	// the policy holds an operation for; the rest stay on this device overlay.
	let committedRefusedServices: readonly string[] | null = null;
	let committedRefusedServicesConfirmedAt = 0;
	let nextCodeVendorTxId = 0;
	let lastClearedTxId = 0;
	let lastClearedAt = 0;
	const lastCommittedTxByVendor = new Map<string, number>();
	interface PendingCodeVendorTx {
		readonly actionAt?: number;
		readonly decisions: ReadonlyMap<string, boolean>;
	}
	const pendingCodeVendorTxs = new Map<number, PendingCodeVendorTx>();
	let refusedServices: readonly string[] | null = null;
	let refusedServicesConfirmedAt = 0;
	let cachedVendorChoice: Readonly<VendorChoice> | null = null;
	const codeVendorListeners = new Set<() => void>();
	const notifyCodeVendorListeners = (): void => {
		for (const listener of [...codeVendorListeners]) {
			listener();
		}
	};
	const sameStringList = (
		left: readonly string[] | null,
		right: readonly string[] | null
	): boolean =>
		left === right ||
		(left !== null &&
			right !== null &&
			left.length === right.length &&
			left.every((item, index) => item === right[index]));
	const syncVendorChoice = (): void => {
		if (!refusedServices || refusedServices.length === 0) {
			cachedVendorChoice = null;
			return;
		}
		if (
			cachedVendorChoice?.confirmedAt === refusedServicesConfirmedAt &&
			cachedVendorChoice.denied === refusedServices
		) {
			return;
		}
		cachedVendorChoice = Object.freeze({
			confirmedAt: refusedServicesConfirmedAt,
			denied: refusedServices,
			version: 1,
		});
	};
	const recomputeEffectiveRefused = (): void => {
		const combined = committedRefusedServices
			? new Set(committedRefusedServices)
			: new Set<string>();
		let nextConfirmedAt = committedRefusedServicesConfirmedAt;
		for (const [txId, tx] of pendingCodeVendorTxs) {
			let addedRefusal = false;
			for (const [id, allowed] of tx.decisions) {
				const lastCommitted = Math.max(
					lastCommittedTxByVendor.get(id) ?? 0,
					lastClearedTxId
				);
				if (txId < lastCommitted) {
					continue;
				}
				if (!allowed) {
					combined.add(id);
					addedRefusal = true;
				}
			}
			if (addedRefusal) {
				nextConfirmedAt = tx.actionAt ?? (nextConfirmedAt || currentNowMs());
			}
		}
		const nextRefused =
			combined.size > 0 ? Object.freeze([...combined].sort()) : null;
		if (!sameStringList(refusedServices, nextRefused)) {
			refusedServices = nextRefused;
		}
		refusedServicesConfirmedAt = refusedServices === null ? 0 : nextConfirmedAt;
		syncVendorChoice();
	};
	const persistRefusedServices = (): void => {
		const cookie = config.session.cookie === undefined;
		const localStorage = config.session.storage === undefined;
		if (!cookie && !localStorage) {
			return;
		}
		if (committedRefusedServices && committedRefusedServices.length > 0) {
			writeStoredVendorChoice(
				{
					confirmedAt: committedRefusedServicesConfirmedAt,
					denied: committedRefusedServices,
				},
				config.session.storageConfig,
				{ cookie, localStorage }
			);
		} else {
			removeStoredVendorChoice(config.session.storageConfig, {
				cookie,
				localStorage,
			});
		}
	};

	let privacySignals = privacySignalsOf(
		initialGpc(config),
		config.initialOverrides?.gpc
	);
	let externalPermissions: Readonly<ConsentState> | undefined =
		config.initialExternalPermissions === undefined
			? undefined
			: normalizeSessionExternalPermissions(config.initialExternalPermissions);
	const serverInitOption = serverInitOptionOf(config);
	const hasPolicyBackend = Boolean(
		config.session.backendURL ||
		config.session.transport ||
		config.session.policy
	);
	let view: SessionView | null = null;
	let activeUI: KernelActiveUI | undefined;
	let unsubscribeSession: (() => void) | null = null;
	/** An age set before `init()` created the session. */
	let pendingAge: SiteAge | undefined;
	/** v3 records hydrated before `init()` created the session, which imports them (§3.8). */
	const pendingV3: V3Records = {};
	/** A recorded subject id hydrated or set before `init()` created the session. */
	let pendingSubjectId: string | undefined;
	/**
	 * Identity token queued before `init()` created the session: `undefined`
	 * keeps `config.session.identityToken`, `null` stays on device scope, and a
	 * non-empty string starts the session signed in.
	 */
	let pendingIdentityToken: string | null | undefined =
		config.initialUser === undefined
			? undefined
			: config.initialUser.identityToken || null;
	let commandsUnconfigured = false;
	let deferredFirstPaint = false;
	let stopDeferredWatch: (() => void) | null = null;
	let wakingSession: Promise<ConsentSession | null> | null = null;
	let pendingDeferredTap: {
		action: 'accept' | 'reject';
		at: number;
		choicePurposes?: readonly AllConsentNames[];
		policy: string;
	} | null = null;
	let now = config.now ?? Date.now();
	const translationTracker = createSessionTranslationTracker(
		config,
		firstPaintWordingOf(config, externalPermissions)
	);
	const revocationListeners = new Set<
		(flushing: Promise<void> | null) => void
	>();

	const sessionRefresh = createRefreshTracker();

	/** The start every `init()` since it began waits for. */
	let startRun: Promise<StartOutcome> = Promise.resolve(null);
	const lifecycle = runFSM(bootMachine, {
		starting: ({ context: { session: current } }, scope) => {
			if (!current) {
				return;
			}
			startRun = (async (): Promise<StartOutcome> => {
				let outcome: StartOutcome = null;
				try {
					while (scope.active && sessionRefresh.hasPending()) {
						// oxlint-disable-next-line no-await-in-loop -- A setter can start another refresh while we wait.
						await sessionRefresh.pending();
					}
					if (!scope.active) {
						return outcome;
					}
					await current.start();
					// The first policy can prompt a language or age change. Check
					// again in the same turn that reports startup success.
					while (scope.active && sessionRefresh.hasPending()) {
						// oxlint-disable-next-line no-await-in-loop -- A setter can start another refresh while we wait.
						await sessionRefresh.pending();
					}
				} catch (error) {
					outcome = { error };
				}
				// Disposed meanwhile: a disposed kernel commits and announces nothing.
				if (!scope.active) {
					return outcome;
				}
				const failed = outcome !== null || current.status === 'failed';
				lifecycle.send({ failed, type: 'settled' });
				now = Date.now();
				// oxlint-disable-next-line no-use-before-define -- A start settles after construction.
				commit(
					// oxlint-disable-next-line no-use-before-define -- Snapshot is initialized before start runs.
					snapshot.experimentPending
						? { experiment: current.experiment, experimentPending: false }
						: undefined
				);
				if (failed) {
					eventBus.emit({
						command: 'init',
						error: outcome?.error ?? new Error('Consent init failed'),
						type: 'command:error',
					});
				} else {
					// oxlint-disable-next-line no-use-before-define -- A start settles after construction.
					eventBus.emit({ snapshot, type: 'init:applied' });
				}
				return outcome;
			})();
		},
	});
	/** The session, from `init()` until `dispose()`. */
	const live = (): ConsentSession | null =>
		lifecycle.getSnapshot().context.session;

	const input = () => ({
		activeUI,
		codeServices,
		externalPermissions,
		firstPaint: config.initialFirstPaint,
		hasPolicyBackend,
		now,
		privacySignals,
		refusedServices,
		session: live(),
		vendorChoice: cachedVendorChoice,
		vendors: vendorsState,
		view,
	});
	const boot = pendingBootSnapshot({
		consentCategories: [
			...(config.consentCategories ?? []),
			...(config.inferredConsentCategories ?? []),
		],
		gpc: privacySignals.gpc.detected,
		overrides: config.initialOverrides,
	});
	const initialSurfaceShownAt = initialSurfaceShownAtOf(
		config.initialSurfaceShownAt
	);
	let snapshot: ConsentSnapshot = Object.freeze({
		...nextSessionSnapshot(boot, input(), {
			experiment: seededExperiment.experiment,
			experimentPending: seededExperiment.pending,
			surfaceShownAt: initialSurfaceShownAt,
			translations: translationTracker.initial,
			user: config.initialUser ? { ...config.initialUser } : null,
		}),
		revision: 0,
	});
	const serverSnapshot = snapshot;
	let bannerShown = initialSurfaceShownAt.banner !== null;
	const commitCaptures: ChoiceCapture[] = [];
	let nextDeferredChoiceSink:
		| Extract<KernelEvent, { type: 'choice:recorded' }>[]
		| null = null;
	const warnUndeclaredRuntimeCategories = (
		categories: Iterable<AllConsentNames>
	): void => {
		if (snapshot.policy === null || snapshot.policy === undefined) {
			for (const category of categories) {
				pendingRuntimeCategories.add(category);
			}
			return;
		}
		const isCategoryOnly =
			snapshot.policy.operations.every((op) => op.key.startsWith('purpose:')) &&
			!snapshot.policy.adapters?.some((adapter) => adapter.kind === 'iab-tcf');
		if (!isCategoryOnly) {
			return;
		}
		const activePurposes = canonicalChoicePurposes(
			config.session.choicePurposes ?? baseChoicePurposes(),
			live()?.view?.scriptRegistry ?? snapshot.scriptRegistry
		);
		for (const category of categories) {
			if (
				category !== 'necessary' &&
				isPurpose(category) &&
				!activePurposes.includes(category) &&
				!undeclaredCategoryWarnings.has(category)
			) {
				undeclaredCategoryWarnings.add(category);
				warnInDevelopment(
					`[inth] "${category}" is used at runtime but not declared in consentCategories or scripts; add it to consentCategories so visitors can grant consent.`
				);
			}
		}
	};
	const flushPendingRuntimeCategoryWarnings = (): void => {
		if (
			pendingRuntimeCategories.size === 0 ||
			snapshot.policy === null ||
			snapshot.policy === undefined
		) {
			return;
		}
		const queued = [...pendingRuntimeCategories];
		pendingRuntimeCategories.clear();
		warnUndeclaredRuntimeCategories(queued);
	};
	const currentWallMs = (): number =>
		config.session.clock?.wallMs() ?? Date.now();
	const commit = function commit(
		patch: Parameters<typeof nextSessionSnapshot>[2] = {}
	): void {
		// Without its session a disposed kernel's snapshot would fall back to
		// the first paint. Subscribers keep the last one they heard.
		if (
			lifecycle.matches('disposed') ||
			(pendingDeferredTap !== null && wakingSession !== null)
		) {
			return;
		}
		const session = live();
		const previous = snapshot;
		const nextOverrideLanguage =
			patch.overrides === undefined
				? snapshot.overrides.language
				: patch.overrides.language;
		const rawNext = nextSessionSnapshot(
			snapshot,
			input(),
			translationTracker.patch(
				patch,
				currentWordingOf(session, config, externalPermissions),
				nextOverrideLanguage,
				session !== null
			)
		);
		const next =
			deferredFirstPaint &&
			session?.status !== 'ready' &&
			config.initialFirstPaint
				? Object.freeze({
						...firstPaintBootSnapshot(rawNext, config.initialFirstPaint),
						activeUI: rawNext.activeUI,
						refusedServices: rawNext.refusedServices,
						revision: rawNext.revision,
						vendorChoice: rawNext.vendorChoice,
						vendors: rawNext.vendors,
					})
				: rawNext;
		const shownSurface = resolveShownSurface(
			previous,
			next,
			bannerShown,
			effectiveSessionStatus(session, deferredFirstPaint)
		);
		const shownAt = shownSurface === null ? null : currentWallMs();
		const adopted = stampSurfaceShownAt(next, shownSurface, shownAt);
		const changed = sessionSnapshotChanged(snapshot, adopted);
		const captureCommitted = commitCaptures.pop();
		if (captureCommitted !== undefined) {
			captureCommitted.snapshot = changed ? adopted : snapshot;
		}
		if (changed) {
			if (shownSurface === 'banner') {
				bannerShown = true;
			}
			snapshot = adopted;
			flushPendingRuntimeCategoryWarnings();
			dispatcher.deliver(listeners, snapshot);
			if (previous.effectivePermissions !== adopted.effectivePermissions) {
				eventBus.emit({
					previous: previous.effectivePermissions,
					snapshot: adopted,
					type: 'permissions:changed',
				});
			}
			if (shownSurface !== null && shownAt !== null) {
				const shownEvent: Extract<
					Parameters<typeof eventBus.emit>[0],
					{ type: 'surface:shown' }
				> = {
					shownAt,
					snapshot: adopted,
					surface: shownSurface,
					type: 'surface:shown',
				};
				if (adopted.experiment && adopted.surfaceShownAt.banner !== null) {
					shownEvent.experiment = adopted.experiment;
				}
				eventBus.emit(shownEvent);
			}
		}
	};

	/** Gates read the signal again before the flag is published, so both change in one snapshot. */
	const observeSignals = function observeSignals(): void {
		const session = live();
		if (session) {
			session.observeSignals();
		} else {
			commit();
		}
	};

	const purposeSwitches = (current: ConsentSession | null = live()) =>
		(current?.envelope?.controls ?? []).filter(
			(c) =>
				c.kind === 'purpose-switch' &&
				c.purposes?.length === 1 &&
				c.disabled !== true
		);

	const hasOperation = (
		current: Pick<ConsentSession, 'has'>,
		op: OperationKey
	): boolean => {
		const slash = op.indexOf('/');
		if (slash !== -1) {
			return current.has({
				operation: op.slice(slash + 1),
				service: op.slice(0, slash),
			});
		}
		return current.has({ service: op });
	};

	/** Resolve a vendor key against offered enabled switches by operation key or vendor id. */
	const resolveVendorControls = (
		current: ConsentSession,
		vendorKey: string
	):
		| { ok: true; controls: Control[]; operation: OperationKey }
		| { ok: false; code: RecordIssue['code']; message: string } => {
		const enabled = (current.envelope?.controls ?? []).filter(
			(c) =>
				(c.kind === 'operation-switch' || c.kind === 'objection-switch') &&
				c.disabled !== true &&
				c.operation !== undefined
		);
		const seen = new Set<string>();
		const matched: Control[] = [];
		for (const control of enabled) {
			if (
				(control.operation === vendorKey || control.vendor === vendorKey) &&
				!seen.has(control.id)
			) {
				seen.add(control.id);
				matched.push(control);
			}
		}
		if (matched.length === 0) {
			return {
				code: 'out-of-scope',
				message: `Cannot save decision for vendor "${vendorKey}": the active policy has no individual control for it.`,
				ok: false,
			};
		}
		const operations = [
			...new Set(
				matched
					.map((c) => c.operation)
					.filter((op): op is OperationKey => op !== undefined)
			),
		];
		const [onlyOperation] = operations;
		if (!onlyOperation || operations.length > 1) {
			return {
				code: 'invalid-value',
				message: `Cannot save decision for vendor "${vendorKey}": ambiguous across multiple controls (${operations.join(', ')}).`,
				ok: false,
			};
		}
		return { controls: matched, ok: true, operation: onlyOperation };
	};

	/** Stages purpose values on the envelope's purpose switches. */
	const stage = function stage(values: Partial<ConsentState>): void {
		const switches = purposeSwitches();
		for (const [purpose, value] of Object.entries(values)) {
			if (!isPurpose(purpose) || typeof value !== 'boolean') {
				continue;
			}
			const control = switches.find((c) => c.purposes?.[0] === purpose);
			if (control) {
				live()?.set(control.id, value);
			}
		}
	};

	/** Whether the active envelope has any policy switch (enabled or disabled) for `vendorKey`. */
	const hasPolicyVendorControl = (
		current: ConsentSession,
		vendorKey: string
	): boolean =>
		(current.envelope?.controls ?? []).some(
			(c) =>
				(c.kind === 'operation-switch' || c.kind === 'objection-switch') &&
				c.operation !== undefined &&
				(c.operation === vendorKey || c.vendor === vendorKey)
		);

	/** Whether `vendorKey` is already governed by the active policy (switch, gate, or operation). */
	const isPolicyOwnedVendor = (
		current: ConsentSession,
		vendorKey: string
	): boolean =>
		hasPolicyVendorControl(current, vendorKey) ||
		current.gates.has(vendorKey) ||
		current.policy?.operations.some(
			(op) =>
				op.key === vendorKey ||
				op.service === vendorKey ||
				op.key.startsWith(`${vendorKey}/`)
		) === true;

	/** Matches `serviceGate()` so the overlay never offers a switch `has({ service })` always denies. */
	const isToggleableCodeVendorId = (vendorKey: string): boolean =>
		ID_PATTERN.test(vendorKey);

	/** Whether `vendorKey` is a toggleable code-declared vendor outside policy controls and IAB TCF. */
	const isToggleableCodeVendor = (
		current: ConsentSession,
		vendorKey: string
	): boolean => {
		if (
			!current.policy ||
			!current.envelope ||
			!isToggleableCodeVendorId(vendorKey) ||
			isSessionIABPolicy(current) ||
			isPolicyOwnedVendor(current, vendorKey)
		) {
			return false;
		}
		const declared = vendorsState?.declared.find(
			(entry) => entry.id === vendorKey
		);
		if (declared !== undefined) {
			return declared.disabled !== true;
		}
		const target = codeServices?.[vendorKey];
		if (target !== undefined) {
			return extractConsentNamesFromCondition(target).some(
				(purpose) => purpose !== 'necessary'
			);
		}
		return false;
	};

	const computeNextRefused = (
		base: readonly string[] | null,
		decisions: ReadonlyMap<string, boolean>
	): readonly string[] | null => {
		const next = base ? new Set(base) : new Set<string>();
		for (const [id, allowed] of decisions) {
			if (allowed) {
				next.delete(id);
			} else {
				next.add(id);
			}
		}
		return next.size > 0 ? Object.freeze([...next].sort()) : null;
	};

	const prepareCodeVendorSave = (
		decisions: ReadonlyMap<string, boolean>,
		options?: { readonly actionAt?: number }
	): SessionCodeVendorsTransaction => {
		const previouslyOpenRefusals: string[] = [];
		for (const [id, allowed] of decisions) {
			if (!allowed && gateHas(snapshot, { service: id })) {
				previouslyOpenRefusals.push(id);
			}
		}
		nextCodeVendorTxId += 1;
		const txId = nextCodeVendorTxId;
		const tx: PendingCodeVendorTx = {
			actionAt: options?.actionAt,
			decisions: new Map(decisions),
		};
		pendingCodeVendorTxs.set(txId, tx);
		recomputeEffectiveRefused();
		return {
			commit() {
				if (!pendingCodeVendorTxs.delete(txId)) {
					return;
				}
				const applied = new Map<string, boolean>();
				for (const [id, allowed] of tx.decisions) {
					const lastTx = Math.max(
						lastCommittedTxByVendor.get(id) ?? 0,
						lastClearedTxId
					);
					if (txId < lastTx) {
						continue;
					}
					applied.set(id, allowed);
					lastCommittedTxByVendor.set(id, txId);
				}
				if (applied.size > 0) {
					const nowMs = currentNowMs();
					const confirmedAt = tx.actionAt ?? nowMs;
					const cookie = config.session.cookie === undefined;
					const localStorage = config.session.storage === undefined;
					if (cookie || localStorage) {
						const nextDenied = mergeStoredVendorChoice(
							{
								confirmedAt,
								decisions: applied,
								fallbackConfirmedAt: committedRefusedServicesConfirmedAt,
								fallbackDenied: committedRefusedServices,
								minConfirmedAt: lastClearedAt,
								now: Math.max(confirmedAt, nowMs),
							},
							config.session.storageConfig,
							{ cookie, localStorage }
						);
						committedRefusedServices =
							nextDenied.length > 0 ? Object.freeze([...nextDenied]) : null;
					} else {
						committedRefusedServices = computeNextRefused(
							committedRefusedServices,
							applied
						);
					}
					committedRefusedServicesConfirmedAt =
						committedRefusedServices === null ? 0 : confirmedAt;
				}
				recomputeEffectiveRefused();
				commit();
				notifyCodeVendorListeners();
				if (
					!lifecycle.matches('disposed') &&
					previouslyOpenRefusals.some(
						(id) => !gateHas(snapshot, { service: id })
					)
				) {
					for (const listener of [...revocationListeners]) {
						listener(null);
					}
				}
			},
			rollback() {
				if (!pendingCodeVendorTxs.delete(txId)) {
					return;
				}
				recomputeEffectiveRefused();
				commit();
				notifyCodeVendorListeners();
			},
		};
	};

	const clearRefusedServicesNow = (): void => {
		nextCodeVendorTxId += 1;
		lastClearedTxId = nextCodeVendorTxId;
		lastClearedAt = currentNowMs();
		const prevRefused = refusedServices;
		const hadCommitted =
			committedRefusedServices !== null ||
			committedRefusedServicesConfirmedAt !== 0;
		committedRefusedServices = null;
		committedRefusedServicesConfirmedAt = 0;
		recomputeEffectiveRefused();
		persistRefusedServices();
		if (hadCommitted || !sameStringList(prevRefused, refusedServices)) {
			commit();
			notifyCodeVendorListeners();
		}
	};

	const prepareCodeVendorClear = (): SessionCodeVendorsTransaction => ({
		commit() {
			clearRefusedServicesNow();
		},
		rollback() {
			// Clear only takes effect on commit.
		},
	});

	type PlannedSave =
		| {
				ok: true;
				codeVendorDecisions: Map<string, boolean>;
				draft: Map<string, boolean>;
				overlappingObjectOff: Control[];
				expectedPurposes: Map<Purpose, boolean>;
				expectedVendors: Map<
					string,
					{ operation: OperationKey; value: boolean }
				>;
				deniedOperations: Set<OperationKey>;
		  }
		| { ok: false; error: Error; issues: RecordIssue[] };

	/**
	 * Validate and translate purpose and vendor decisions into a save plan
	 * before anything is staged. Fails atomically with issues naming every key
	 * that cannot take effect.
	 */
	// oxlint-disable-next-line complexity, max-lines-per-function -- Validates purposes, vendors, conflicts and objection ordering atomically.
	const planSaveDraft = function planSaveDraft(
		current: ConsentSession,
		values: Partial<ConsentState> | undefined,
		vendors: Readonly<Record<string, boolean>> | undefined
	): PlannedSave {
		const issues: RecordIssue[] = [];
		const messages: string[] = [];
		const codeVendorDecisions = new Map<string, boolean>();
		const draft = new Map<string, boolean>();
		const expectedPurposes = new Map<Purpose, boolean>();
		const expectedVendors = new Map<
			string,
			{ operation: OperationKey; value: boolean }
		>();
		const deniedOperations = new Set<OperationKey>();
		const refusedPurposes = new Set<Purpose>();
		const grantedPurposes = new Set<Purpose>();
		const { policy } = current;

		if (values) {
			const switches = purposeSwitches(current);
			for (const [key, value] of Object.entries(values)) {
				if (key === 'vendors' || value === undefined) {
					continue;
				}
				if (typeof value !== 'boolean') {
					issues.push({ code: 'invalid-boolean', path: key });
					messages.push(`Invalid boolean for purpose "${key}".`);
					continue;
				}
				if (!isPurpose(key)) {
					issues.push({ code: 'unknown-key', path: key });
					messages.push(`Unknown purpose "${key}".`);
					continue;
				}
				if (key === 'necessary') {
					if (value && current.has('necessary')) {
						expectedPurposes.set('necessary', true);
						continue;
					}
					issues.push({ code: 'out-of-scope', path: 'necessary' });
					messages.push('Cannot turn off strictly necessary purpose.');
					continue;
				}
				const control = switches.find((c) => c.purposes?.[0] === key);
				if (!control) {
					issues.push({ code: 'out-of-scope', path: key });
					messages.push(
						`Cannot save decision for purpose "${key}": the active policy has no enabled switch for it.`
					);
					continue;
				}
				draft.set(control.id, value);
				expectedPurposes.set(key, value);
				if (value) {
					grantedPurposes.add(key);
				} else {
					refusedPurposes.add(key);
				}
			}
		}

		const vendorControlTargets = new Map<
			string,
			{ control: Control; value: boolean; vendorKey: string }
		>();
		const objectionOffControls: Control[] = [];
		const expandingVendorOps: OperationKey[] = [];

		if (vendors) {
			for (const [vendorKey, value] of Object.entries(vendors)) {
				if (value === undefined) {
					continue;
				}
				if (typeof value !== 'boolean') {
					issues.push({
						code: 'invalid-boolean',
						path: `vendors.${vendorKey}`,
					});
					messages.push(`Invalid boolean for vendor "${vendorKey}".`);
					continue;
				}
				const resolved = resolveVendorControls(current, vendorKey);
				if (!resolved.ok) {
					if (
						resolved.code === 'out-of-scope' &&
						isToggleableCodeVendor(current, vendorKey)
					) {
						codeVendorDecisions.set(vendorKey, value);
						continue;
					}
					issues.push({ code: resolved.code, path: `vendors.${vendorKey}` });
					messages.push(resolved.message);
					continue;
				}
				let blockedByPurpose = false;
				if (value) {
					for (const control of resolved.controls) {
						const { operation } = control;
						if (control.kind !== 'operation-switch' || !operation) {
							continue;
						}
						const covered = [...refusedPurposes].some((p) => {
							const covers = sessionRuntimeLoader.module?.restrictionCovers;
							return policy && covers
								? covers(policy, syntheticKey(p), operation)
								: control.purposes?.includes(p) === true;
						});
						if (covered) {
							blockedByPurpose = true;
							break;
						}
					}
				}
				if (blockedByPurpose) {
					issues.push({ code: 'invalid-value', path: `vendors.${vendorKey}` });
					messages.push(
						`Cannot grant vendor "${vendorKey}" while its purpose is refused in the same save.`
					);
					continue;
				}
				let conflict = false;
				for (const control of resolved.controls) {
					const existing = vendorControlTargets.get(control.id);
					if (existing && existing.value !== value) {
						conflict = true;
						break;
					}
				}
				if (conflict) {
					issues.push({ code: 'invalid-value', path: `vendors.${vendorKey}` });
					messages.push(`Conflicting decisions for vendor "${vendorKey}".`);
					continue;
				}
				expectedVendors.set(vendorKey, {
					operation: resolved.operation,
					value,
				});
				if (!value) {
					deniedOperations.add(resolved.operation);
				}
				for (const control of resolved.controls) {
					vendorControlTargets.set(control.id, { control, value, vendorKey });
					draft.set(control.id, value);
					if (control.kind === 'objection-switch' && !value) {
						objectionOffControls.push(control);
					}
					if (
						control.kind === 'operation-switch' &&
						value &&
						control.operation
					) {
						expandingVendorOps.push(control.operation);
					}
				}
			}
		}

		if (issues.length > 0) {
			return {
				error: new Error(messages.join(' ')),
				issues,
				ok: false,
			};
		}

		// Order an objection before an overlapping grant of the same purpose so
		// the grant sees the objection in `observed.pending` / revision instead
		// of failing locally with `revision-conflict`. Keep non-overlapping work
		// in one request.
		const overlappingObjectOff: Control[] = [];
		if (policy && objectionOffControls.length > 0) {
			const expandingTargets: OperationKey[] = [
				...[...grantedPurposes].map((p) => syntheticKey(p)),
				...expandingVendorOps,
			];
			for (const control of objectionOffControls) {
				const { operation } = control;
				if (
					operation === undefined ||
					control.value === false ||
					expandingTargets.length === 0
				) {
					continue;
				}
				const covers = sessionRuntimeLoader.module?.restrictionCovers;
				const overlaps =
					covers !== undefined &&
					expandingTargets.some((target) => covers(policy, operation, target));
				if (overlaps) {
					overlappingObjectOff.push(control);
					draft.delete(control.id);
				}
			}
		}

		return {
			codeVendorDecisions,
			deniedOperations,
			draft,
			expectedPurposes,
			expectedVendors,
			ok: true,
			overlappingObjectOff,
		};
	};

	/**
	 * "Accept all" and "Reject all" each forgot the stored vendor list on the
	 * older path, so a refusal kept from it ends with either.
	 */
	const forgettingRefusedServices = async function forgettingRefusedServices(
		pressed: Promise<PressResult>
	): Promise<PressResult> {
		const result = await pressed;
		if (result.ok) {
			clearRefusedServicesNow();
		}
		return result;
	};

	/**
	 * `save('all' | 'none')`: the first layer's accept-all or reject-all
	 * while it shows, else every enabled purpose and operation switch on or
	 * off using its own draft (never the session's shared draft). Fails when
	 * there are no switches at all.
	 */
	const saveAll = function saveAll(
		current: ConsentSession,
		value: boolean,
		options: PressOptions
	): Promise<PressResult> {
		const kind = value ? 'accept-all' : 'reject-all';
		const control = current.envelope?.controls.find(
			(c) => c.kind === kind && c.disabled !== true
		);
		if (control) {
			return current.press(control.id, options);
		}
		const switches = purposeSwitches(current);
		const opSwitches = (current.envelope?.controls ?? []).filter(
			(c) => c.kind === 'operation-switch' && c.disabled !== true
		);
		if (switches.length === 0 && opSwitches.length === 0) {
			return Promise.resolve({ ok: false, reason: 'not-in-envelope' });
		}
		const draft = new Map<string, boolean>();
		for (const c of switches) {
			draft.set(c.id, value);
		}
		for (const c of opSwitches) {
			draft.set(c.id, value);
		}
		if (!current.canSave({ draft }) && committedRefusedServices !== null) {
			clearRefusedServicesNow();
			return Promise.resolve({ acts: [], ok: true });
		}
		return forgettingRefusedServices(
			current.save({
				...options,
				controlKind: kind,
				draft,
				renewUnchanged: true,
			})
		);
	};

	let notifySessionCreated: ((created: ConsentSession) => void) | null = null;
	const ensureSession = function ensureSession(): ConsentSession {
		const existing = live();
		if (existing) {
			return existing;
		}
		if (config.initialPrivacySignals?.gpc === undefined && readGpc()) {
			privacySignals = privacySignalsOf(true, privacySignals.gpc.override);
		}
		const sessionConfig: ConsentSessionOptions = {
			...config.session,
			age: pendingAge ?? config.session.age,
			choicePurposes: config.session.choicePurposes ?? baseChoicePurposes(),
			codeServices: codeServices ?? undefined,
			contract: 2,
			cookieDomain:
				config.session.cookieDomain ??
				(resolveCookieDomain(config.session.storageConfig) || undefined),
			identityToken:
				pendingIdentityToken === undefined
					? config.session.identityToken
					: pendingIdentityToken,
			initialExperiment: initialSessionExperimentOf(config, seededExperiment),
			language:
				snapshot.overrides.language ??
				config.session.language ??
				config.i18nLocale,
			onChoiceStart: (
				controlKind,
				source
			): ChoiceCommitObserver | undefined => {
				const deferredSink = nextDeferredChoiceSink;
				nextDeferredChoiceSink = null;
				if (lifecycle.matches('disposed')) {
					return undefined;
				}
				const attribution: ChoiceAttribution = {
					experiment: snapshot.experiment
						? Object.freeze({ ...snapshot.experiment })
						: null,
					surfaceShownAt: snapshot.surfaceShownAt,
				};
				const capture: ChoiceCapture = {
					bannerChoice:
						source === 'banner' &&
						(controlKind === 'accept-all' || controlKind === 'reject-all'),
					snapshot: null,
				};
				return {
					onCommitted: (committed) => {
						if (
							lifecycle.matches('disposed') ||
							committed.confirmed.length === 0
						) {
							return;
						}
						const event = choiceRecordedEventOf(
							capture.snapshot ?? snapshot,
							committed,
							attribution
						);
						if (deferredSink !== null) {
							deferredSink.push(event);
							return;
						}
						eventBus.emit(event);
					},
					onDidNotify: () => {
						const idx = commitCaptures.lastIndexOf(capture);
						if (idx !== -1) {
							commitCaptures.splice(idx, 1);
						}
					},
					onWillNotify: (allEffective) => {
						if (lifecycle.matches('disposed')) {
							return;
						}
						if (
							allEffective &&
							(controlKind === 'accept-all' || controlKind === 'reject-all') &&
							refusedServices !== null
						) {
							refusedServices = null;
						}
						commitCaptures.push(capture);
					},
				};
			},
			onDiagnostic: (code, detail) => {
				config.session.onDiagnostic?.(code, detail);
				if (lifecycle.matches('disposed')) {
					return;
				}
				if (code === 'act-rejected') {
					if (commandsUnconfigured) {
						return;
					}
					const reason =
						typeof (detail as { code?: unknown } | undefined)?.code === 'string'
							? (detail as { code: string }).code
							: 'rejected';
					eventBus.emit({
						command: 'save',
						error: new Error(`Consent command rejected: ${reason}`),
						type: 'command:error',
					});
				} else if (code === 'act-undelivered') {
					const reason =
						typeof (detail as { reason?: unknown } | undefined)?.reason ===
						'string'
							? (detail as { reason: string }).reason
							: 'undelivered';
					eventBus.emit({
						command: 'save',
						error: new Error(`Consent command undelivered: ${reason}`),
						type: 'command:error',
					});
				} else if (code === 'revocation-not-durable') {
					eventBus.emit({
						command: 'save',
						error: new Error(
							'Consent revocation could not be stored locally or delivered to the server.'
						),
						type: 'command:error',
					});
				} else if (
					code === 'policies-not-configured' &&
					(detail as { route?: unknown } | undefined)?.route === 'commands'
				) {
					commandsUnconfigured = true;
					const message =
						typeof (detail as { message?: unknown } | undefined)?.message ===
						'string'
							? (detail as { message: string }).message
							: 'policies-not-configured';
					eventBus.emit({
						command: 'save',
						error: new Error(message),
						type: 'command:error',
					});
				}
			},
			onRevocation: (flushing) => {
				config.session.onRevocation?.(flushing);
				if (lifecycle.matches('disposed')) {
					return;
				}
				commit();
				for (const listener of revocationListeners) {
					listener(flushing);
				}
			},
			readGpc: config.session.readGpc ?? (() => privacySignals.gpc.active),
			sharedProperty:
				config.session.sharedProperty ??
				sharedPropertyForConfig(config.session.storageConfig),
			subjectId: pendingSubjectId ?? config.session.subjectId,
			v3: { ...config.session.v3, ...pendingV3 },
		};
		applyServerInitOption(
			sessionConfig,
			serverInitOption,
			snapshot.overrides,
			config.initialFirstPaint
		);
		if (externalPermissions !== undefined) {
			sessionConfig.externalPermissions = externalPermissions;
		}
		const created = createSession(sessionConfig);
		applyInitialTerritoryOverride(
			created,
			snapshot.overrides,
			firstPaintTerritoryOf(config.initialFirstPaint)
		);
		// The banner presses the session directly, so "Accept all" and "Reject
		// all" are seen here and not only in `save('all' | 'none')`.
		const { clear, press } = created;
		created.press = (id, options) => {
			const kind = created.envelope?.controls.find((c) => c.id === id)?.kind;
			const pressed = press(id, options);
			return kind === 'accept-all' || kind === 'reject-all'
				? forgettingRefusedServices(pressed)
				: pressed;
		};
		created.clear = async () => {
			clearRefusedServicesNow();
			await clear();
		};
		let cachedSurfaceVendors: readonly SessionCodeVendor[] = EMPTY_CODE_VENDORS;
		let cachedSurfaceFrom: {
			envelope: ConsentSession['envelope'];
			gates: ConsentSession['gates'];
			iab: boolean;
			policy: ConsentSession['policy'];
			refused: readonly string[] | null;
			vendors: KernelVendorsState | null;
		} | null = null;
		created.codeVendors = {
			get declared() {
				const { envelope, gates, policy } = created;
				const iab = isSessionIABPolicy(created);
				if (
					cachedSurfaceFrom &&
					cachedSurfaceFrom.envelope === envelope &&
					cachedSurfaceFrom.gates === gates &&
					cachedSurfaceFrom.iab === iab &&
					cachedSurfaceFrom.policy === policy &&
					cachedSurfaceFrom.vendors === vendorsState &&
					cachedSurfaceFrom.refused === refusedServices
				) {
					return cachedSurfaceVendors;
				}
				if (
					!policy ||
					!envelope ||
					iab ||
					!vendorsState ||
					vendorsState.declared.length === 0
				) {
					cachedSurfaceVendors = EMPTY_CODE_VENDORS;
				} else {
					const denied = refusedServices ? new Set(refusedServices) : null;
					const listed = listedVendors(vendorsState.declared, denied).filter(
						(vendor) =>
							isToggleableCodeVendorId(vendor.id) &&
							!isPolicyOwnedVendor(created, vendor.id)
					);
					cachedSurfaceVendors =
						listed.length === 0
							? EMPTY_CODE_VENDORS
							: Object.freeze(
									listed.map((vendor) =>
										Object.freeze({
											categories: Object.freeze(
												extractConsentNamesFromCondition(vendor.category)
											),
											description: vendor.description,
											disabled: vendor.disabled,
											id: vendor.id,
											name: vendor.name,
											presentable: vendor.presentable,
											privacyPolicyUrl: vendor.privacyPolicyUrl,
											source: vendor.source,
										})
									)
								);
				}
				cachedSurfaceFrom = {
					envelope,
					gates,
					iab,
					policy,
					refused: refusedServices,
					vendors: vendorsState,
				};
				return cachedSurfaceVendors;
			},
			prepareClear: prepareCodeVendorClear,
			prepareSave: prepareCodeVendorSave,
			get refused() {
				return refusedServices ?? EMPTY_REFUSED;
			},
			subscribe(listener) {
				codeVendorListeners.add(listener);
				return () => {
					codeVendorListeners.delete(listener);
				};
			},
		};
		lifecycle.send({ session: created, type: 'create' });
		let lastSessionExperiment = created.experiment;
		unsubscribeSession = created.subscribe((next) => {
			// An open dialog survives the first layer arriving after `/init`, a
			// notice being delivered behind it, and the session recording a
			// first-paint tap the banner took before the dialog opened. A choice
			// answered from the dialog still closes it.
			const keepsDialog =
				activeUI === 'dialog' &&
				(view === null ||
					pendingDeferredTap !== null ||
					(view.firstLayer === 'choice' &&
						next.firstLayer === 'none' &&
						commitCaptures.at(-1)?.bannerChoice) ||
					(view.firstLayer === 'notice' && next.firstLayer === 'none'));
			if (next.firstLayer !== view?.firstLayer && !keepsDialog) {
				activeUI = undefined;
			}
			view = next;
			now = Date.now();
			if (pendingDeferredTap !== null) {
				return;
			}
			const currentExperiment = created.experiment;
			const policySettled = next.policy !== null || next.status !== 'pending';
			if (
				currentExperiment === lastSessionExperiment &&
				(!snapshot.experimentPending || !policySettled)
			) {
				commit();
			} else {
				lastSessionExperiment = currentExperiment;
				commit({
					experiment: currentExperiment,
					experimentPending: snapshot.experimentPending && !policySettled,
				});
			}
		});
		if (pendingDeferredTap === null) {
			commit({
				experiment: created.experiment,
				experimentPending: awaitingPolicyForLayout(
					config,
					externalPermissions,
					seededExperiment,
					created
				),
			});
		}
		notifySessionCreated?.(created);
		return created;
	};

	const disposedResult = (): InitResult => ({
		error: new Error('The kernel was disposed'),
		ok: false,
	});

	const replayPendingDeferredTap = async function replayPendingDeferredTap(
		current: ConsentSession,
		outcome: { error: unknown } | null
	): Promise<void> {
		const inMemoryTap = pendingDeferredTap;
		const tap =
			inMemoryTap ??
			(config.session.storage === undefined
				? (readPendingSessionTap() ?? null)
				: null);
		if (tap === null) {
			return;
		}
		if (outcome !== null || current.status !== 'ready') {
			return;
		}
		try {
			const effectivePurposes = canonicalChoicePurposes(
				config.session.choicePurposes ?? baseChoicePurposes(),
				current.view?.scriptRegistry
			);
			if (
				current.policy?.hash === tap.policy &&
				current.envelope?.firstLayer === 'choice' &&
				(tap.choicePurposes === undefined ||
					sameChoicePurposes(tap.choicePurposes, effectivePurposes))
			) {
				try {
					await saveAll(current, tap.action === 'accept', {
						actionAt: tap.at,
						source: 'banner',
					});
				} catch {
					// `commit()` reconciles with the session's live state.
				}
			} else if (inMemoryTap !== null) {
				activeUI = undefined;
			}
			clearPendingSessionTap();
		} finally {
			pendingDeferredTap = null;
		}
	};

	const startLiveSession =
		async function startLiveSession(): Promise<InitResult> {
			if (lifecycle.matches('disposed')) {
				return disposedResult();
			}
			try {
				const runtimeModule =
					seams.createSession === undefined
						? (sessionRuntimeLoader.module ??
							(await sessionRuntimeLoader.load()))
						: sessionRuntimeLoader.module;
				if (lifecycle.matches('disposed')) {
					return disposedResult();
				}
				if (
					!live() &&
					legacyReaders.module === undefined &&
					runtimeModule?.readsSharedCookieSubject({
						...config.session,
						contract: 2,
					})
				) {
					// The session reads its subject from the shared domain's cookie as
					// it is created, through the legacy readers.
					await preloadLegacyReaders();
					if (lifecycle.matches('disposed')) {
						return disposedResult();
					}
				}
			} catch (error) {
				const err = error instanceof Error ? error : new Error(String(error));
				eventBus.emit({ command: 'init', error: err, type: 'command:error' });
				return { error: err, ok: false };
			}
			const current = ensureSession();
			// Joins a start in flight, or starts the session again after ready or failed.
			lifecycle.send({ type: 'start' });
			const outcome = await startRun;
			if (lifecycle.matches('disposed')) {
				return disposedResult();
			}
			deferredFirstPaint = false;
			stopDeferredWatch?.();
			stopDeferredWatch = null;
			await replayPendingDeferredTap(current, outcome);
			if (lifecycle.matches('disposed')) {
				return disposedResult();
			}
			now = Date.now();
			commit();
			if (outcome !== null) {
				return { error: outcome.error, ok: false };
			}
			return current.status === 'failed'
				? { error: new Error('Consent init failed'), ok: false }
				: { ok: true };
		};

	const wakeSession = function wakeSession(): Promise<ConsentSession | null> {
		if (wakingSession !== null) {
			return wakingSession;
		}
		const existing = live();
		if (existing && !deferredFirstPaint) {
			return Promise.resolve(existing);
		}
		if (lifecycle.matches('disposed')) {
			return Promise.resolve(null);
		}
		wakingSession = (async () => {
			try {
				await startLiveSession();
				return live();
			} finally {
				wakingSession = null;
			}
		})();
		return wakingSession;
	};

	const commitDeferredTap = function commitDeferredTap(
		action: 'accept' | 'reject',
		actionAt?: number
	): boolean {
		if (
			!deferredFirstPaint ||
			live() !== null ||
			pendingDeferredTap !== null ||
			lifecycle.matches('disposed')
		) {
			return false;
		}
		const taps = config.initialFirstPaint
			? sessionTapsOf(config.initialFirstPaint)
			: undefined;
		if (
			taps?.choicePurposes !== undefined &&
			!sameChoicePurposes(
				taps.choicePurposes,
				canonicalChoicePurposes(
					config.session.choicePurposes ?? baseChoicePurposes(),
					snapshot.scriptRegistry
				)
			)
		) {
			return false;
		}
		const nowMs = currentNowMs();
		const at = actionAt ?? nowMs;
		const planned = planSessionTap(snapshot, taps, action, at, nowMs);
		if (!(planned && taps)) {
			return false;
		}
		const previous = snapshot;
		storePendingSessionTap({
			action,
			at,
			choicePurposes: taps.choicePurposes,
			policy: taps.policy,
		});
		pendingDeferredTap = {
			action,
			at,
			choicePurposes: taps.choicePurposes,
			policy: taps.policy,
		};
		// The footer can hydrate before the banner replays its earlier tap.
		// Preserve that later navigation while the live session loads.
		const applied =
			actionAt !== undefined && activeUI === 'dialog'
				? Object.freeze({ ...planned, activeUI })
				: planned;
		({ activeUI } = applied);
		now = nowMs;
		snapshot = applied;
		dispatcher.deliver(listeners, snapshot);
		if (previous.effectivePermissions !== applied.effectivePermissions) {
			eventBus.emit({
				previous: previous.effectivePermissions,
				snapshot: applied,
				type: 'permissions:changed',
			});
		}
		void wakeSession();
		return true;
	};

	const readyLive = (): ConsentSession | null =>
		wakingSession === null && !deferredFirstPaint ? live() : null;

	const resolveActiveSession = (): Promise<ConsentSession | null> => {
		if (wakingSession !== null) {
			return wakeSession();
		}
		const existing = live();
		if (existing !== null && !deferredFirstPaint) {
			return Promise.resolve(existing);
		}
		return deferredFirstPaint ? wakeSession() : Promise.resolve(null);
	};

	let warnedFirstPaintChoicePurposes = false;
	const warnOnFirstPaintCategoryMismatch = (
		paint: NonNullable<SessionKernelConfig['initialFirstPaint']>,
		browserChoicePurposes: readonly Purpose[]
	): void => {
		if (
			warnedFirstPaintChoicePurposes ||
			typeof document === 'undefined' ||
			externalPermissions !== undefined ||
			!isCategoryOnlyFirstPaint(paint) ||
			choicePurposesMatchFirstPaint(paint, browserChoicePurposes)
		) {
			return;
		}
		warnedFirstPaintChoicePurposes = true;
		const serverScope =
			paint.choicePurposes === undefined
				? 'unset (full 5-category policy scope)'
				: JSON.stringify(paint.choicePurposes);
		warnInDevelopment(
			`[inth] Server first paint resolved consent categories ${serverScope}, but the browser provider resolved ${JSON.stringify(browserChoicePurposes)}. Declare consentCategories, scripts, vendors, and networkBlocker in your shared config (or pass them to the server resolver) so SSR does not flash or hide the consent banner.`
		);
	};

	const init = function init(): Promise<InitResult> {
		if (lifecycle.matches('disposed')) {
			return Promise.resolve(disposedResult());
		}
		if (externalPermissions !== undefined && !hasPolicyBackend) {
			commit();
			eventBus.emit({ snapshot, type: 'init:applied' });
			return Promise.resolve({ ok: true });
		}
		if (
			!seams.createSession &&
			!config.session.backendURL &&
			!config.session.transport &&
			!config.session.policy
		) {
			const error = new Error(
				'Inth: `projectUrl` is required for a policies session.'
			);
			eventBus.emit({ command: 'init', error, type: 'command:error' });
			return Promise.resolve({ error, ok: false });
		}
		if (config.initialFirstPaint) {
			const resolvedChoicePurposes = canonicalChoicePurposes(
				config.session.choicePurposes ?? baseChoicePurposes(),
				config.initialFirstPaint.scriptRegistry
			);
			warnOnFirstPaintCategoryMismatch(
				config.initialFirstPaint,
				resolvedChoicePurposes
			);
			if (
				!live() &&
				!deferredFirstPaint &&
				canDeferSessionOnFirstPaint(config, seams, {
					choicePurposes: resolvedChoicePurposes,
					elapsedMs:
						config.session.clock !== undefined && bootClockMs !== undefined
							? Math.max(0, config.session.clock.nowMs() - bootClockMs)
							: undefined,
					externalPermissions,
					gpcActive: privacySignals.gpc.active,
					overrides: snapshot.overrides,
					pendingAge,
					pendingIdentityToken,
				})
			) {
				deferredFirstPaint = true;
				commit();
				eventBus.emit({ snapshot, type: 'init:applied' });
				if (
					typeof window !== 'undefined' &&
					config.session.storageEvents !== null
				) {
					const onStorage = (event: StorageEvent): void => {
						if (
							deferredFirstPaint &&
							!live() &&
							isInthStorageKey(event.key, config.session.storageConfig)
						) {
							void wakeSession();
						}
					};
					window.addEventListener('storage', onStorage);
					stopDeferredWatch = () => {
						window.removeEventListener('storage', onStorage);
					};
				}
				return Promise.resolve({ ok: true });
			}
		}
		return startLiveSession();
	};

	/** Signs `session` in from a setter, which has no caller to reject to. */
	const identifyQuietly = async function identifyQuietly(
		session: ConsentSession,
		token: string
	): Promise<void> {
		try {
			await session.identify(token);
		} catch {
			// `commands.identify()` is the call that reports a failed sign-in.
		}
	};

	const flushQuietly = async function flushQuietly(): Promise<void> {
		try {
			await live()?.flush();
		} catch {
			// The session retries a failed batch with backoff.
		}
	};

	/** The envelope's right links, with the rights each still offers or holds. */
	const rightLinks = () =>
		live()?.envelope?.controls.filter((c) => c.kind === 'right-link') ?? [];

	/**
	 * `optOut()` under contract 2: exercise every right a right link offers
	 * and the person has not exercised yet. The session's restrictions are
	 * the record; the returned one names no rights, as a local record does
	 * before the backend answers.
	 */
	const optOutAll = async function optOutAll(context: {
		uiSource?: SaveUISource;
		actionAt?: number;
	}): Promise<OptOutResult> {
		if (externalPermissions !== undefined) {
			throw new Error(
				'Consent is owned by an external CMP. Save through that provider.'
			);
		}
		const session = readyLive() ?? (await resolveActiveSession());
		const links = rightLinks();
		if (!session || links.length === 0) {
			return { ok: false, reason: 'not-available' };
		}
		const options: PressOptions = {
			actionAt: context.actionAt,
			source: sourceOf(context.uiSource ?? snapshot.activeUI),
		};
		let changed = false;
		for (const link of links) {
			for (const right of link.rights ?? []) {
				if (link.exercised?.includes(right) || link.disabled === true) {
					continue;
				}
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(link.id, { ...options, right });
				changed ||= result.ok && result.acts.length > 0;
			}
		}
		commit();
		const activeRights = live()?.state.rights ?? [];
		const hasPerson = activeRights.some((r) => r.scope === 'known-person');
		const hasDevice = activeRights.some((r) => r.scope === 'device');
		let heldBy: OptOutRecord['heldBy'] = 'device';
		if (hasPerson && hasDevice) {
			heldBy = 'both';
		} else if (hasPerson) {
			heldBy = 'person';
		}
		const optOut: OptOutRecord = {
			heldBy,
			method: 'button',
			recordedAt: context.actionAt ?? Date.now(),
			rights: [],
		};
		return { changed, ok: true, optOut };
	};

	/**
	 * `optIn()` under contract 2: lift every exercised right. The caller has
	 * shown the opt-in confirmation (the two-step lift's second step), so a
	 * lift that asks for confirmation is confirmed here.
	 */
	const optInAll = async function optInAll(context: {
		uiSource?: SaveUISource;
		actionAt?: number;
	}): Promise<OptInResult> {
		if (externalPermissions !== undefined) {
			throw new Error(
				'Consent is owned by an external CMP. Save through that provider.'
			);
		}
		const session = readyLive() ?? (await resolveActiveSession());
		const held = rightLinks().filter((c) => (c.exercised?.length ?? 0) > 0);
		if (!session || held.length === 0) {
			return { ok: false, reason: 'not-opted-out' };
		}
		// The session's rule, one right at a time: a right a live signal
		// holds is not lifted, and `optIn()` lifts all or none.
		if (
			held.some((c) =>
				(c.exercised ?? []).some(
					(right) => session?.liftRefusal(right) === 'signal-active'
				)
			)
		) {
			return { ok: false, reason: 'gpc-active' };
		}
		const options: PressOptions = {
			actionAt: context.actionAt,
			source: sourceOf(context.uiSource ?? snapshot.activeUI),
		};
		for (const link of held) {
			for (const right of link.exercised ?? []) {
				for (let attempt = 0; attempt < 2; attempt += 1) {
					const current = rightLinks().find((c) => c.id === link.id);
					if (!current?.exercised?.includes(right)) {
						break;
					}
					// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
					const result = await session.press(link.id, {
						...options,
						lift: true,
						right,
					});
					if (!result.ok) {
						break;
					}
					if (result.confirmationRequired) {
						// oxlint-disable-next-line no-await-in-loop -- Step 2 follows step 1.
						const confirmed = await session.confirm(
							result.confirmationRequired.requestId,
							options
						);
						if (!confirmed.ok) {
							break;
						}
					}
				}
			}
		}
		commit();
		return rightLinks().some((c) => (c.exercised?.length ?? 0) > 0)
			? { ok: false, reason: 'held-by-account' }
			: { ok: true, optOut: null };
	};

	const localRefusalReason = (result: PressResult): string | null => {
		if (!result.ok) {
			return result.reason ?? 'unknown';
		}
		for (const act of result.acts) {
			if (act.effective === false || act.localReason !== undefined) {
				return act.localReason ?? 'rejected';
			}
		}
		return null;
	};

	/**
	 * The keys of a planned save that didn't take effect, read from the
	 * session after the save or from a preview of it (`outcome`, read with
	 * `session`'s policy and switches).
	 */
	const unmetSaveIssues = (
		session: ConsentSession | null,
		planned: Extract<PlannedSave, { ok: true }>,
		outcome: Pick<ConsentSession, 'gates' | 'has' | 'state'> | null = session
	): RecordIssue[] => {
		if (!session || !outcome) {
			return [];
		}
		const current = outcome;
		const issues: RecordIssue[] = [];
		const { policy } = session;
		const controls = session.envelope?.controls ?? [];
		for (const [vendorKey, { operation, value }] of planned.expectedVendors) {
			if (hasOperation(current, operation) !== value) {
				issues.push({ code: 'invalid-value', path: `vendors.${vendorKey}` });
			}
		}
		for (const [purpose, value] of planned.expectedPurposes) {
			if (purpose === 'necessary') {
				if (current.has('necessary') !== value) {
					issues.push({ code: 'invalid-value', path: 'necessary' });
				}
				continue;
			}
			const parentId = syntheticKey(purpose);
			const nestedOps = controls.filter(
				(c) =>
					c.kind === 'operation-switch' &&
					c.parent === parentId &&
					c.disabled !== true &&
					c.operation !== undefined
			);
			if (!value) {
				const openNested = nestedOps.some(
					(c) => c.operation !== undefined && hasOperation(current, c.operation)
				);
				if (current.has(purpose) || openNested) {
					issues.push({ code: 'invalid-value', path: purpose });
				}
				continue;
			}
			if (nestedOps.length > 0) {
				const missed = nestedOps.some((c) => {
					const op = c.operation;
					if (op === undefined || planned.deniedOperations.has(op)) {
						return false;
					}
					if (policy) {
						const resolved = policy.operations.find((o) => o.key === op);
						const checkMigratedDenial =
							sessionRuntimeLoader.module?.migratedDenial;
						if (
							resolved &&
							checkMigratedDenial?.(
								current.state,
								resolved,
								policy.constraints.filter((x) => x.operation === op)
							)
						) {
							return false;
						}
					}
					if (hasOperation(current, op)) {
						return false;
					}
					const reasons = current.gates.get(op)?.reasons;
					return !(
						reasons !== undefined &&
						reasons.length > 0 &&
						reasons.every((r) => r.kind === 'objected')
					);
				});
				if (missed) {
					issues.push({ code: 'invalid-value', path: purpose });
				}
			} else if (!current.has(purpose)) {
				issues.push({ code: 'invalid-value', path: purpose });
			}
		}
		return issues;
	};

	const currentSubjectId = (): string | undefined => live()?.subjectId;

	const failSave = (
		reason: string,
		issues?: RecordIssue[],
		quiet = false
	): SaveResult => {
		commit();
		const error = new Error(`Consent save rejected: ${reason}`);
		if (!quiet) {
			eventBus.emit({ command: 'save', error, type: 'command:error' });
		}
		return issues && issues.length > 0
			? { error, issues, ok: false, subjectId: currentSubjectId() }
			: { error, ok: false, subjectId: currentSubjectId() };
	};

	const pressResult = function pressResult(
		result: PressResult,
		issues?: RecordIssue[]
	): SaveResult {
		const refused = localRefusalReason(result);
		if (refused !== null) {
			return failSave(refused, issues);
		}
		commit();
		return { ok: true, subjectId: currentSubjectId() };
	};

	const saveHoldingChoices = (
		session: ConsentSession,
		saveOptions: SaveOptions,
		heldChoices: Extract<KernelEvent, { type: 'choice:recorded' }>[]
	): Promise<PressResult> => {
		nextDeferredChoiceSink = heldChoices;
		try {
			return session.save(saveOptions);
		} finally {
			if (nextDeferredChoiceSink === heldChoices) {
				nextDeferredChoiceSink = null;
			}
		}
	};

	const emitHeldChoices = (
		heldChoices: readonly Extract<KernelEvent, { type: 'choice:recorded' }>[]
	): void => {
		if (lifecycle.matches('disposed')) {
			return;
		}
		for (const event of heldChoices) {
			eventBus.emit(event);
		}
	};

	/** The options of the session save that records a planned save's draft. */
	const plannedSaveOptions = function plannedSaveOptions(
		planned: Extract<PlannedSave, { ok: true }>,
		options: PressOptions,
		includeUntouched: boolean
	): SaveOptions {
		const explicitCategories = [...planned.expectedPurposes.keys()].filter(
			isOptionalCategory
		);
		const vendorOnly = explicitCategories.length === 0;
		return {
			...options,
			choiceCategories: explicitCategories,
			draft: planned.draft,
			includeUntouched: includeUntouched && !vendorOnly,
			renewUnchanged: !vendorOnly,
		};
	};

	const applyPlannedSave = async function applyPlannedSave(
		session: ConsentSession,
		planned: Extract<PlannedSave, { ok: true }>,
		options: PressOptions,
		includeUntouched = true,
		quiet = false
	): Promise<SaveResult> {
		const preparedCodeVendors =
			planned.codeVendorDecisions.size > 0
				? prepareCodeVendorSave(planned.codeVendorDecisions, {
						actionAt: options.actionAt,
					})
				: null;
		let settledCodeVendors = false;
		try {
			for (const control of planned.overlappingObjectOff) {
				// oxlint-disable-next-line no-await-in-loop -- Objections land before overlapping grants.
				const step = await session.press(control.id, {
					...options,
					value: false,
				});
				const refused = localRefusalReason(step);
				if (refused !== null) {
					preparedCodeVendors?.rollback();
					settledCodeVendors = true;
					return failSave(refused, unmetSaveIssues(session, planned), quiet);
				}
			}
			if (planned.overlappingObjectOff.length > 0) {
				await flushQuietly();
			}
			const heldChoices: Extract<KernelEvent, { type: 'choice:recorded' }>[] =
				[];
			if (planned.draft.size > 0) {
				const main = await saveHoldingChoices(
					session,
					plannedSaveOptions(planned, options, includeUntouched),
					heldChoices
				);
				const refused = localRefusalReason(main);
				if (refused !== null) {
					preparedCodeVendors?.rollback();
					settledCodeVendors = true;
					return failSave(refused, unmetSaveIssues(session, planned), quiet);
				}
			}
			if (preparedCodeVendors) {
				preparedCodeVendors.commit();
				settledCodeVendors = true;
			} else {
				commit();
			}
			const unmet = unmetSaveIssues(session, planned);
			if (unmet.length > 0) {
				return failSave(
					unmet.map((issue) => issue.path).join(', '),
					unmet,
					quiet
				);
			}
			emitHeldChoices(heldChoices);
			return { ok: true, subjectId: currentSubjectId() };
		} finally {
			if (!settledCodeVendors) {
				preparedCodeVendors?.rollback();
			}
		}
	};

	const kernel: SessionInternalKernel = {
		clearIdentity() {
			pendingIdentityToken = null;
			const session = live();
			session?.clearIdentity();
			if (snapshot.user) {
				commit({ user: null });
			} else if (session) {
				commit();
			}
		},
		commands: {
			canSave(saveInput, context = {}) {
				const session = readyLive();
				if (externalPermissions !== undefined || !session) {
					return false;
				}
				const vendors =
					saveInput.vendors || context.vendors
						? { ...saveInput.vendors, ...context.vendors }
						: undefined;
				const planned = planSaveDraft(session, saveInput, vendors);
				// An objection `save` records before the rest isn't previewed.
				if (!planned.ok || planned.overlappingObjectOff.length > 0) {
					return false;
				}
				if (planned.draft.size === 0) {
					return unmetSaveIssues(session, planned).length === 0;
				}
				const preview = session.previewSave(
					plannedSaveOptions(
						planned,
						{
							actionAt: context.actionAt,
							source: sourceOf(context.uiSource ?? snapshot.activeUI),
						},
						context.includeUntouched !== false
					)
				);
				return (
					preview.ok &&
					localRefusalReason(preview) === null &&
					unmetSaveIssues(session, planned, preview).length === 0
				);
			},
			async dismissNotice(context = {}) {
				const session = readyLive() ?? (await resolveActiveSession());
				if (!session || snapshot.firstLayer !== 'notice') {
					return { ok: false, reason: 'not-required' };
				}
				const result = await session.acknowledge({
					actionAt: context.actionAt,
					source: 'banner',
				});
				commit();
				return result.ok
					? {
							dismissal: {
								dismissedAt: context.actionAt ?? Date.now(),
								fingerprint: view?.policy ?? '',
								version: 1,
							},
							ok: true,
						}
					: { ok: false, reason: 'not-required' };
			},
			async identify(user) {
				if (externalPermissions !== undefined) {
					return;
				}
				commit({ user: { ...user } });
				const session = readyLive() ?? (await resolveActiveSession());
				if (session) {
					if (user.identityToken) {
						await session.identify(user.identityToken);
					} else {
						session.clearIdentity();
					}
					commit();
				} else if (lifecycle.matches('noSession')) {
					pendingIdentityToken = user.identityToken || null;
				}
			},
			init,
			optIn: (context = {}) => optInAll(context),
			optOut: (context = {}) => optOutAll(context),
			async save(saveInput, context = {}) {
				if (externalPermissions !== undefined) {
					throw new Error(
						'Consent is owned by an external CMP. Save through that provider.'
					);
				}
				if (pendingDeferredTap !== null && wakingSession === null) {
					pendingDeferredTap = null;
					if (config.session.storage === undefined) {
						clearPendingSessionTap();
					}
				}
				const session = readyLive() ?? (await resolveActiveSession());
				if (!session) {
					const error = new Error('Consent save rejected: policy-pending');
					eventBus.emit({ command: 'save', error, type: 'command:error' });
					return { error, ok: false };
				}
				const options: PressOptions = {
					actionAt: context.actionAt,
					source: sourceOf(context.uiSource ?? snapshot.activeUI),
				};
				if (saveInput === 'all' || saveInput === 'none') {
					return pressResult(
						await saveAll(session, saveInput === 'all', options)
					);
				}
				const vendors =
					saveInput?.vendors || context.vendors
						? { ...saveInput?.vendors, ...context.vendors }
						: undefined;
				if (saveInput || vendors) {
					const planned = planSaveDraft(session, saveInput, vendors);
					if (!planned.ok) {
						eventBus.emit({
							command: 'save',
							error: planned.error,
							type: 'command:error',
						});
						return {
							error: planned.error,
							issues: planned.issues,
							ok: false,
							subjectId: session.subjectId,
						};
					}
					return applyPlannedSave(
						session,
						planned,
						options,
						context.includeUntouched !== false,
						context.reportRefusal === false
					);
				}
				return pressResult(await session.save(options));
			},
		},
		dispose() {
			const session = live();
			deferredFirstPaint = false;
			stopDeferredWatch?.();
			stopDeferredWatch = null;
			lifecycle.send({ type: 'dispose' });
			revocationListeners.clear();
			codeVendorListeners.clear();
			pendingCodeVendorTxs.clear();
			lastCommittedTxByVendor.clear();
			unsubscribeSession?.();
			unsubscribeSession = null;
			session?.dispose();
		},
		events: {
			emit: (event) => eventBus.emit(event),
			on: (type, listener) => eventBus.on(type, listener),
		},
		getRecordsGeneration: () => 0,
		getServerSnapshot: () => serverSnapshot,
		getSession: live,
		getSnapshot: () => snapshot,
		hydrate(records: SessionHydrationRecords) {
			// The session imports v3 records once, when it is created; later reads also see the v3 projection it writes.
			if (!lifecycle.matches('noSession')) {
				return { changed: false, ok: true };
			}
			if (records.choice !== undefined) {
				pendingV3.envelope = records.choice;
			}
			if (records.vendorChoice !== undefined) {
				pendingV3.vendors = records.vendorChoice;
				const denied = records.vendorChoice?.denied ?? [];
				committedRefusedServices =
					denied.length > 0 ? Object.freeze([...denied]) : null;
				committedRefusedServicesConfirmedAt =
					denied.length > 0 ? (records.vendorChoice?.confirmedAt ?? 0) : 0;
				recomputeEffectiveRefused();
			}
			if (records.optOut !== undefined) {
				pendingV3.optOut = records.optOut;
			}
			const id = records.subject?.subjectId;
			if (records.subject !== undefined && id !== undefined) {
				pendingSubjectId = id;
			}
			return { changed: false, ok: true };
		},
		onSessionRevocation(listener) {
			revocationListeners.add(listener);
			return () => {
				revocationListeners.delete(listener);
			};
		},
		refresh(at = Date.now()) {
			now = at;
			observeSignals();
			return snapshot;
		},
		replaySaves() {
			void flushQuietly();
		},
		set: {
			activeUI(ui) {
				if (externalPermissions !== undefined) {
					if (ui === 'dialog') {
						eventBus.emit({ type: 'preferences:requested' });
					}
					return;
				}
				activeUI = ui ?? undefined;
				commit();
				if (ui === 'dialog' && deferredFirstPaint && !live()) {
					void wakeSession();
				}
			},
			age(age) {
				if (age !== 'unknown' && !isValidAgeRange(age)) {
					throw new RangeError('Age must be whole years with a bound');
				}
				pendingAge = age;
				if (deferredFirstPaint && !live()) {
					void wakeSession();
				} else {
					sessionRefresh.track(live()?.setAge(age));
				}
			},
			consentCategories(categories) {
				const registry =
					live()?.view?.scriptRegistry ?? snapshot.scriptRegistry;
				const prevChoicePurposes = canonicalChoicePurposes(
					config.session.choicePurposes ?? baseChoicePurposes(),
					registry
				);
				configuredCategories = categories ?? [];
				const next = sortedCategories([
					...configuredCategories,
					...staticInferredCategories,
				]);
				const nextBasePurposes =
					config.session.choicePurposes ?? baseChoicePurposes();
				const nextChoicePurposes = canonicalChoicePurposes(
					nextBasePurposes,
					registry
				);
				live()?.setChoicePurposes?.(nextBasePurposes);
				if (
					deferredFirstPaint &&
					!live() &&
					!sameChoicePurposes(prevChoicePurposes, nextChoicePurposes)
				) {
					void wakeSession();
				}
				if (!sameCategories(snapshot.consentCategories, next)) {
					commit({ consentCategories: next });
				}
			},
			draft(values) {
				stage(values);
			},
			experiment(assignment) {
				commit({
					experiment: assignment ? { ...assignment } : null,
					experimentPending: false,
				});
			},
			externalPermissions(permissions) {
				if (config.initialExternalPermissions === undefined) {
					throw new Error(
						'Configure external consent authority before updating its permissions.'
					);
				}
				externalPermissions = normalizeSessionExternalPermissions(permissions);
				const session = live();
				if (session) {
					session.setExternalPermissions(permissions);
				} else {
					commit();
				}
			},
			iab() {
				// TCF is owned by `@inth/sdk/iab`'s session store, not the kernel.
			},
			language(code) {
				commit({
					overrides: { ...snapshot.overrides, language: code },
				});
				if (deferredFirstPaint && !live()) {
					void wakeSession();
				} else {
					sessionRefresh.track(live()?.setLanguage(code));
				}
			},
			overrides(overrides) {
				const nextOverrides = mergeKernelOverrides(
					snapshot.overrides,
					overrides
				);
				if (nextOverrides === null) {
					return;
				}
				const territoryChanged =
					nextOverrides.country !== snapshot.overrides.country ||
					nextOverrides.region !== snapshot.overrides.region;
				const languageChanged =
					nextOverrides.language !== snapshot.overrides.language;
				const gpcChanged = nextOverrides.gpc !== privacySignals.gpc.override;
				if (gpcChanged) {
					privacySignals = privacySignalsOf(
						privacySignals.gpc.detected,
						nextOverrides.gpc
					);
					observeSignals();
				}
				if (territoryChanged) {
					live()?.setTerritory?.(
						overrideTerritoryOf(
							nextOverrides,
							fallbackTerritoryOf(live(), config.initialFirstPaint)
						)
					);
				}
				commit({ overrides: nextOverrides });
				const shouldWake =
					deferredFirstPaint &&
					!live() &&
					(territoryChanged || languageChanged || gpcChanged);
				if (shouldWake) {
					void wakeSession();
					return;
				}
				if (languageChanged) {
					sessionRefresh.track(
						live()?.setLanguage(
							nextOverrides.language ??
								config.session.language ??
								config.i18nLocale
						)
					);
				}
			},
			privacySignals(signals) {
				privacySignals = privacySignalsOf(
					signals.gpc === true,
					privacySignals.gpc.override
				);
				observeSignals();
				if (signals.gpc === true && deferredFirstPaint && !live()) {
					void wakeSession();
				}
			},
			registerConsentCategories(categories) {
				if (categories.length === 0) {
					return;
				}
				warnUndeclaredRuntimeCategories(categories);
			},
			subjectId(id) {
				// The session owns the subject id once it is created.
				if (lifecycle.matches('noSession')) {
					pendingSubjectId = id ?? undefined;
				}
			},
			user(user) {
				const token = user?.identityToken || null;
				const session = live();
				if (lifecycle.matches('noSession')) {
					pendingIdentityToken = token;
				} else if (token === null) {
					// As `commands.identify()`: a user without a token signs the session out.
					session?.clearIdentity();
				} else if (session && token !== snapshot.user?.identityToken) {
					void identifyQuietly(session, token);
				}
				if (user !== snapshot.user) {
					commit({ user: user ? { ...user } : null });
				}
			},
			vendors(patch, options) {
				const { nextScriptServiceIds, nextVendorsState } = mergeSessionVendors(
					vendorsState,
					scriptServiceIds,
					patch,
					options
				);
				const nextMaps = deriveCodeServiceMaps(
					nextVendorsState?.declared ?? [],
					nextScriptServiceIds,
					explicitCodeServices
				);
				const mapsChanged =
					!sameCodeServiceMap(codeServices, nextMaps.codeServices) ||
					!sameCodeServiceMap(codeVendors, nextMaps.codeVendors);
				if (
					!vendorsStateChanged(vendorsState, nextVendorsState) &&
					!mapsChanged
				) {
					return;
				}
				const registry =
					live()?.view?.scriptRegistry ?? snapshot.scriptRegistry;
				const prevChoicePurposes = canonicalChoicePurposes(
					config.session.choicePurposes ?? baseChoicePurposes(),
					registry
				);
				vendorsState = nextVendorsState;
				scriptServiceIds = nextScriptServiceIds;
				({ codeServices, codeVendors } = nextMaps);
				const nextBasePurposes =
					config.session.choicePurposes ?? baseChoicePurposes();
				const nextChoicePurposes = canonicalChoicePurposes(
					nextBasePurposes,
					registry
				);
				live()?.setCodeServices?.(codeServices);
				live()?.setChoicePurposes?.(nextBasePurposes);
				if (
					deferredFirstPaint &&
					!live() &&
					!sameChoicePurposes(prevChoicePurposes, nextChoicePurposes)
				) {
					void wakeSession();
				}
				commit();
				notifyCodeVendorListeners();
			},
		},
		subscribe: (listener) => listeners.add(listener),
		syncUserConsent: () => false,
	};

	notifySessionCreated = registerSessionKernel(
		kernel,
		live,
		wakeSession,
		commitDeferredTap
	);
	return kernel;
};
