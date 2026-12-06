/**
 * Normalized inline wording for schema-3 manifests.
 *
 * A manifest declares its slot IDs, locked flags, and placeholder lists once,
 * stores the default template set's texts per offered language, and stores any
 * per-region template set overrides (such as California) as sparse deltas over
 * the default set. Both servers and offline sessions expand any
 * `(templateSet, language)` pair into a full `V3Wording` in memory with zero
 * network requests.
 */

import type { V3Wording } from './init.model';
import type {
	V3ManifestWordingOverrideSet,
	V3ManifestWordingOverrideValue,
	V3ManifestWordingValue,
	V3WordingRef,
} from './manifest.model';

/**
 * Truncates a lowercased BCP 47 language tag from the right per RFC 4647
 * lookup (section 3.4), dropping any trailing single-character subtag left
 * behind after truncation.
 */
export const lookupWordingLanguageCandidates = (range: string): string[] => {
	const subtags = range.split('-').filter((part) => part.length > 0);
	const candidates: string[] = [];
	while (subtags.length > 0) {
		candidates.push(subtags.join('-'));
		subtags.pop();
		while (
			subtags.length > 0 &&
			(subtags[subtags.length - 1]?.length ?? 0) === 1
		) {
			subtags.pop();
		}
	}
	return candidates;
};

/**
 * Picks the offered language for `requested`: case-insensitive RFC 4647
 * right-truncation lookup (`zh-Hans-CN` -> `zh-Hans` -> `zh`, `fr-CA` -> `fr`),
 * falling back to `ref.default`.
 */
export const resolveManifestWordingLanguage =
	function resolveManifestWordingLanguage(
		ref: Pick<V3WordingRef, 'default' | 'offer'>,
		requested: string | undefined
	): string {
		const trimmed = requested?.trim();
		if (!trimmed) {
			return ref.default;
		}
		const byLower = new Map<string, string>();
		for (const tag of ref.offer) {
			const lower = tag.toLowerCase();
			if (!byLower.has(lower)) {
				byLower.set(lower, tag);
			}
		}
		for (const candidate of lookupWordingLanguageCandidates(
			trimmed.toLowerCase()
		)) {
			const match = byLower.get(candidate);
			if (match !== undefined) {
				return match;
			}
		}
		return ref.default;
	};

const sameStringList = (
	left: readonly string[] | undefined,
	right: readonly string[] | undefined
): boolean => {
	const a = left ?? [];
	const b = right ?? [];
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i += 1) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
};

const compareCodeUnits = (left: string, right: string): number => {
	if (left === right) {
		return 0;
	}
	return left < right ? -1 : 1;
};

const diffPlaceholders = (
	expectedMap: Readonly<Record<string, readonly string[]>>,
	actualMap: Readonly<Record<string, readonly string[]>>
): Record<string, string[]> => {
	const diffs: Record<string, string[]> = {};
	const keys = new Set([
		...Object.keys(expectedMap),
		...Object.keys(actualMap),
	]);
	for (const slotId of [...keys].sort(compareCodeUnits)) {
		const expected = expectedMap[slotId];
		const actual = actualMap[slotId];
		if (!sameStringList(expected, actual)) {
			diffs[slotId] = actual ? [...actual] : [];
		}
	}
	return diffs;
};

const buildDefaultLanguageValues = (
	wording: V3Wording,
	slots: readonly string[],
	lang: string
): V3ManifestWordingValue[] => {
	const bySlot = new Map(wording.slots.map((row) => [row[0], row]));
	const values: V3ManifestWordingValue[] = [];
	for (const slotId of slots) {
		const row = bySlot.get(slotId);
		if (row === undefined) {
			values.push(null);
			continue;
		}
		const [, text, , sourceLang] = row;
		values.push(sourceLang === lang ? text : [text, sourceLang]);
	}
	return values;
};

const diffOverrideSlots = (
	baseWording: V3Wording | undefined,
	overrideWording: V3Wording,
	lang: string,
	slotSet: ReadonlySet<string>,
	lockedSet: ReadonlySet<string>
): Record<string, V3ManifestWordingOverrideValue> => {
	const baseBySlot = new Map(
		(baseWording?.slots ?? []).map((row) => [row[0], row])
	);
	const overrideSlotIds = new Set<string>();
	const slotDiffs: Record<string, V3ManifestWordingOverrideValue> = {};
	for (const [slotId, text, isLocked, sourceLang] of overrideWording.slots) {
		overrideSlotIds.add(slotId);
		const baseRow = baseBySlot.get(slotId);
		if (
			baseRow !== undefined &&
			baseRow[1] === text &&
			baseRow[2] === isLocked &&
			baseRow[3] === sourceLang
		) {
			continue;
		}
		const baseLocked = slotSet.has(slotId) ? lockedSet.has(slotId) : undefined;
		slotDiffs[slotId] =
			baseLocked === isLocked && sourceLang === lang
				? text
				: [text, isLocked, sourceLang];
	}
	for (const slotId of baseBySlot.keys()) {
		if (!overrideSlotIds.has(slotId)) {
			slotDiffs[slotId] = null;
		}
	}
	return slotDiffs;
};

const buildOverrideSet = (
	defaultSet: Readonly<Record<string, V3Wording>>,
	setWording: Readonly<Record<string, V3Wording>>,
	offer: readonly string[],
	slotSet: ReadonlySet<string>,
	lockedSet: ReadonlySet<string>
): V3ManifestWordingOverrideSet => {
	const languages: Record<
		string,
		Record<string, V3ManifestWordingOverrideValue>
	> = {};
	const languagePlaceholders: Record<string, Record<string, string[]>> = {};

	for (const lang of offer) {
		const overrideWording = setWording[lang];
		if (overrideWording === undefined) {
			continue;
		}
		const baseLangWording = defaultSet[lang];
		const slotDiffs = diffOverrideSlots(
			baseLangWording,
			overrideWording,
			lang,
			slotSet,
			lockedSet
		);
		if (Object.keys(slotDiffs).length > 0) {
			languages[lang] = slotDiffs;
		}
		const pDiffs = diffPlaceholders(
			baseLangWording?.placeholders ?? {},
			overrideWording.placeholders
		);
		if (Object.keys(pDiffs).length > 0) {
			languagePlaceholders[lang] = pDiffs;
		}
	}

	const entry: V3ManifestWordingOverrideSet = { languages };
	if (Object.keys(languagePlaceholders).length > 0) {
		entry.languagePlaceholders = languagePlaceholders;
	}
	return entry;
};

const collectDefaultSlotTable = (
	baseWording: V3Wording,
	defaultSet: Readonly<Record<string, V3Wording>>,
	offer: readonly string[]
): {
	slots: string[];
	slotSet: Set<string>;
	lockedSet: Set<string>;
} => {
	const slots: string[] = [];
	const slotSet = new Set<string>();
	const lockedSet = new Set<string>();
	for (const [slotId, , isLocked] of baseWording.slots) {
		if (!slotSet.has(slotId)) {
			slotSet.add(slotId);
			slots.push(slotId);
			if (isLocked) {
				lockedSet.add(slotId);
			}
		}
	}
	const extraSlots = new Map<string, boolean>();
	for (const lang of offer) {
		const wording = defaultSet[lang];
		if (wording === undefined) {
			continue;
		}
		for (const [slotId, , isLocked] of wording.slots) {
			if (!slotSet.has(slotId) && !extraSlots.has(slotId)) {
				extraSlots.set(slotId, isLocked);
			}
		}
	}
	for (const slotId of [...extraSlots.keys()].sort(compareCodeUnits)) {
		slotSet.add(slotId);
		slots.push(slotId);
		if (extraSlots.get(slotId)) {
			lockedSet.add(slotId);
		}
	}
	return { lockedSet, slotSet, slots };
};

export interface NormalizeManifestWordingInput {
	readonly default: string;
	readonly defaultTemplateSet: string;
	readonly offer?: readonly string[];
	readonly wordings: Readonly<
		Record<string, Readonly<Record<string, V3Wording>>>
	>;
}

/**
 * Compacts compiled per-template-set, per-language `V3Wording` maps into the
 * normalized inline `manifest.wording` wire shape.
 */
export const normalizeManifestWording = function normalizeManifestWording(
	input: NormalizeManifestWordingInput
): V3WordingRef {
	const defaultSet = input.wordings[input.defaultTemplateSet];
	if (defaultSet === undefined) {
		throw new RangeError(
			`Missing default wording template set ${input.defaultTemplateSet}`
		);
	}
	const offer = input.offer
		? [...input.offer]
		: Object.keys(defaultSet).sort(compareCodeUnits);
	const [firstOffered] = offer;
	const baseWording =
		defaultSet[input.default] ??
		(firstOffered === undefined ? undefined : defaultSet[firstOffered]);
	if (baseWording === undefined) {
		throw new RangeError(
			`Default wording template set ${input.defaultTemplateSet} has no languages`
		);
	}

	const { lockedSet, slotSet, slots } = collectDefaultSlotTable(
		baseWording,
		defaultSet,
		offer
	);
	const locked = slots.filter((slotId) => lockedSet.has(slotId));

	const sharedPlaceholders: Record<string, string[]> = {};
	for (const slotId of Object.keys(baseWording.placeholders).sort(
		compareCodeUnits
	)) {
		const vars = baseWording.placeholders[slotId];
		if (vars !== undefined && vars.length > 0) {
			sharedPlaceholders[slotId] = [...vars];
		}
	}

	const languages: Record<string, V3ManifestWordingValue[]> = {};
	const languagePlaceholders: Record<string, Record<string, string[]>> = {};
	for (const lang of offer) {
		const wording = defaultSet[lang];
		if (wording === undefined) {
			continue;
		}
		languages[lang] = buildDefaultLanguageValues(wording, slots, lang);
		const pDiffs = diffPlaceholders(sharedPlaceholders, wording.placeholders);
		if (Object.keys(pDiffs).length > 0) {
			languagePlaceholders[lang] = pDiffs;
		}
	}

	const overrides: Record<string, V3ManifestWordingOverrideSet> = {};
	for (const setHash of Object.keys(input.wordings)
		.filter((hash) => hash !== input.defaultTemplateSet)
		.sort(compareCodeUnits)) {
		const setWording = input.wordings[setHash];
		if (setWording !== undefined) {
			overrides[setHash] = buildOverrideSet(
				defaultSet,
				setWording,
				offer,
				slotSet,
				lockedSet
			);
		}
	}

	const ref: V3WordingRef = {
		default: input.default,
		languages,
		offer,
		slots,
		templateSet: input.defaultTemplateSet,
	};
	if (locked.length > 0) {
		ref.locked = locked;
	}
	if (Object.keys(sharedPlaceholders).length > 0) {
		ref.placeholders = sharedPlaceholders;
	}
	if (Object.keys(languagePlaceholders).length > 0) {
		ref.languagePlaceholders = languagePlaceholders;
	}
	if (Object.keys(overrides).length > 0) {
		ref.overrides = overrides;
	}
	return ref;
};

const ownProperty = <Value>(
	record: Readonly<Record<string, Value>> | undefined,
	key: string
): Value | undefined =>
	record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;

const resolveOverrideSet = (
	ref: V3WordingRef,
	templateSet: string
): {
	found: boolean;
	overrideSet: V3ManifestWordingOverrideSet | undefined;
} => {
	if (templateSet === ref.templateSet) {
		return { found: true, overrideSet: undefined };
	}
	const overrideSet = ownProperty(ref.overrides, templateSet);
	return { found: overrideSet !== undefined, overrideSet };
};

const resolveInlineLanguage = (
	languages: Readonly<Record<string, readonly V3ManifestWordingValue[]>>,
	overrideLanguages:
		| Readonly<
				Record<string, Readonly<Record<string, V3ManifestWordingOverrideValue>>>
		  >
		| undefined,
	ref: V3WordingRef,
	requestedLang: string | undefined
): string | undefined => {
	const hasLang = (tag: string): boolean =>
		Object.hasOwn(languages, tag) ||
		(overrideLanguages !== undefined && Object.hasOwn(overrideLanguages, tag));
	const lang = resolveManifestWordingLanguage(ref, requestedLang);
	if (hasLang(lang)) {
		return lang;
	}
	return hasLang(ref.default) ? ref.default : undefined;
};

const expandSlotsForLanguage = (
	slots: readonly string[],
	baseValues: readonly V3ManifestWordingValue[] | undefined,
	lockedSet: ReadonlySet<string>,
	resolvedLang: string,
	langOverrides:
		| Readonly<Record<string, V3ManifestWordingOverrideValue>>
		| undefined
): V3Wording['slots'] => {
	const seenSlots = new Set<string>();
	const expanded: V3Wording['slots'] = [];

	for (let i = 0; i < slots.length; i += 1) {
		const slotId = slots[i];
		if (slotId === undefined) {
			continue;
		}
		const isLocked = lockedSet.has(slotId);
		const override = ownProperty(langOverrides, slotId);
		if (override !== undefined) {
			seenSlots.add(slotId);
			if (override === null) {
				continue;
			}
			expanded.push(
				typeof override === 'string'
					? [slotId, override, isLocked, resolvedLang]
					: [slotId, override[0], override[1], override[2]]
			);
			continue;
		}
		const baseValue = baseValues?.[i];
		if (baseValue === undefined || baseValue === null) {
			continue;
		}
		seenSlots.add(slotId);
		expanded.push(
			typeof baseValue === 'string'
				? [slotId, baseValue, isLocked, resolvedLang]
				: [slotId, baseValue[0], isLocked, baseValue[1]]
		);
	}

	if (langOverrides !== undefined) {
		for (const slotId of Object.keys(langOverrides)) {
			if (seenSlots.has(slotId)) {
				continue;
			}
			const override = ownProperty(langOverrides, slotId);
			if (override === undefined || override === null) {
				continue;
			}
			expanded.push(
				typeof override === 'string'
					? [slotId, override, lockedSet.has(slotId), resolvedLang]
					: [slotId, override[0], override[1], override[2]]
			);
		}
	}

	return expanded;
};

const expandPlaceholdersForLanguage = (
	ref: V3WordingRef,
	overrideSet: V3ManifestWordingOverrideSet | undefined,
	resolvedLang: string
): Record<string, string[]> => {
	const merged = new Map<string, string[]>();
	const applyOverlay = (
		overlay: Readonly<Record<string, readonly string[]>> | undefined
	) => {
		if (overlay === undefined) {
			return;
		}
		for (const [slotId, vars] of Object.entries(overlay)) {
			if (vars.length === 0) {
				merged.delete(slotId);
			} else {
				merged.set(slotId, [...vars]);
			}
		}
	};

	applyOverlay(ref.placeholders);
	applyOverlay(ownProperty(ref.languagePlaceholders, resolvedLang));
	applyOverlay(overrideSet?.placeholders);
	applyOverlay(ownProperty(overrideSet?.languagePlaceholders, resolvedLang));
	return Object.fromEntries(merged);
};

/**
 * Expands inline normalized wording from a manifest into a `V3Wording` for
 * `(templateSet, requestedLang)`, or returns `null` when the manifest carries
 * no inline wording or does not contain `templateSet`.
 */
export const expandManifestWording = function expandManifestWording(
	ref: V3WordingRef,
	templateSet: string,
	requestedLang: string | undefined
): V3Wording | null {
	if (ref.slots === undefined || ref.languages === undefined) {
		return null;
	}
	const { found, overrideSet } = resolveOverrideSet(ref, templateSet);
	if (!found) {
		return null;
	}
	const resolvedLang = resolveInlineLanguage(
		ref.languages,
		overrideSet?.languages,
		ref,
		requestedLang
	);
	if (resolvedLang === undefined) {
		return null;
	}
	const baseValues = ownProperty(ref.languages, resolvedLang);
	if (baseValues !== undefined && baseValues.length !== ref.slots.length) {
		return null;
	}
	const langOverrides = ownProperty(overrideSet?.languages, resolvedLang);
	if (baseValues === undefined && langOverrides === undefined) {
		return null;
	}

	const lockedSet = new Set(ref.locked);
	return {
		default: ref.default,
		language: resolvedLang,
		offer: [...ref.offer],
		placeholders: expandPlaceholdersForLanguage(ref, overrideSet, resolvedLang),
		slots: expandSlotsForLanguage(
			ref.slots,
			baseValues,
			lockedSet,
			resolvedLang,
			langOverrides
		),
		templateSet,
	};
};
