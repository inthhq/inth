/**
 * Unordered sets in packs and project config, sorted by full canonical
 * element before compile hashes or emits them (§2 `Hash`), so authoring
 * order never changes an artifact or policy digest. Semantic order
 * (wording, clause positions that explain reports) is kept.
 */

import type {
	Catalogue,
	CatalogueEntry,
	PurposeDefaults,
	RegisteredCodeConfig,
	TerritoryTable,
} from '../artifact';
import { canonicalize } from '../digest';
import type {
	AdapterConfig,
	Appearance,
	Attestation,
	Clause,
	PolicySettings,
	Facts,
	Operation,
	Palette,
	PresentationEntry,
	ProjectConfig,
	Right,
	Row,
	Service,
	Tighten,
	When,
	WordingEntry,
	WordingMap,
} from '../types';
import { compareStrings, uniqueSorted } from './order';
import { canonicalIabTcfOptions } from './tcf-options';

/** A sorted, de-duplicated copy of a set, ordered by canonical element. */
export const canonicalOrder = function canonicalOrder<T>(
	items: readonly T[]
): T[] {
	const byKey = new Map<string, T>();
	for (const item of items) {
		byKey.set(canonicalize(item), item);
	}
	return [...byKey.entries()]
		.sort(([a], [b]) => compareStrings(a, b))
		.map(([, item]) => item);
};

const optionalSet = <T extends string>(
	items: readonly T[] | undefined
): T[] | undefined => (items === undefined ? undefined : uniqueSorted(items));

const clause = function clause(c: Clause): Clause {
	if ('in' in c) {
		return { ...c, in: uniqueSorted(c.in as readonly string[]) } as Clause;
	}
	if ('intersects' in c) {
		return { ...c, intersects: uniqueSorted(c.intersects) };
	}
	return c;
};

export const canonicalWhen = (when: When): When => when.map(clause);

export const canonicalFacts = function canonicalFacts(
	facts: Facts | undefined
): Facts | undefined {
	if (facts?.dataCategories === undefined) {
		return facts;
	}
	return { ...facts, dataCategories: uniqueSorted(facts.dataCategories) };
};

export const canonicalSettings = function canonicalSettings(
	settings: PolicySettings
): PolicySettings {
	const out: PolicySettings = { ...settings };
	if (settings.languagesOffer !== undefined) {
		out.languagesOffer = uniqueSorted(settings.languagesOffer);
	}
	if (settings.recordFieldsForbidden !== undefined) {
		out.recordFieldsForbidden = uniqueSorted(settings.recordFieldsForbidden);
	}
	if (settings.gpc !== undefined) {
		out.gpc = canonicalOrder(settings.gpc);
	}
	return out;
};

/** A row's own sets: sources, clause value lists, categories, activities. */
export const canonicalRow = function canonicalRow<T extends Row>(row: T): T {
	const out = {
		...row,
		sources: uniqueSorted(row.sources),
	} as unknown as Record<string, unknown>;
	if ('when' in row) {
		out.when = canonicalWhen(row.when as When);
	}
	if ('dataCategories' in row && Array.isArray(row.dataCategories)) {
		out.dataCategories = uniqueSorted(row.dataCategories as string[]);
	}
	if ('activities' in row && Array.isArray(row.activities)) {
		const right = row as unknown as Right;
		out.activities = uniqueSorted(right.activities);
		out.placement = uniqueSorted(right.placement);
	}
	if ('value' in row) {
		out.value = canonicalSettings(row.value as PolicySettings);
	}
	return out as T;
};

const canonicalOperation = (op: Operation): Operation => ({
	...op,
	alsoServes: optionalSet(op.alsoServes),
	facts: canonicalFacts(op.facts),
});

export const canonicalService = (service: Service): Service => ({
	...service,
	alsoServes: optionalSet(service.alsoServes),
	facts: canonicalFacts(service.facts),
	operations:
		service.operations === undefined
			? undefined
			: [...service.operations]
					.map(canonicalOperation)
					.sort((a, b) => compareStrings(a.id, b.id)),
});

const canonicalTighten = (t: Tighten): Tighten => ({
	...t,
	disableExceptions: optionalSet(t.disableExceptions),
	settings:
		t.settings === undefined ? undefined : canonicalSettings(t.settings),
	where: uniqueSorted(t.where),
});

const canonicalAttestation = (a: Attestation): Attestation =>
	a.kind === 'facts' ? { ...a, facts: canonicalFacts(a.facts) } : a;

const canonicalPalette = (palette: Palette): Palette => ({
	border: palette.border,
	button: palette.button,
	surface: palette.surface,
	text: palette.text,
	textMuted: palette.textMuted,
});

/** Normalizes an appearance object, dropping absent fields and turning an empty object into `undefined`. */
export const canonicalAppearance = (
	appearance: Appearance | undefined
): Appearance | undefined => {
	if (appearance === undefined) {
		return undefined;
	}
	const out: Appearance = {};
	if (appearance.light !== undefined) {
		out.light = canonicalPalette(appearance.light);
	}
	if (appearance.dark !== undefined) {
		out.dark = canonicalPalette(appearance.dark);
	}
	if (appearance.radius !== undefined) {
		out.radius = appearance.radius;
	}
	if (appearance.buttonRadius !== undefined) {
		out.buttonRadius = appearance.buttonRadius;
	}
	if (appearance.buttonStyle !== undefined) {
		out.buttonStyle = appearance.buttonStyle;
	}
	if (appearance.emphasis !== undefined) {
		out.emphasis = appearance.emphasis;
	}
	if (appearance.footer !== undefined) {
		out.footer = appearance.footer;
	}
	if (appearance.footerIcon !== undefined) {
		out.footerIcon = appearance.footerIcon;
	}
	return Object.keys(out).length > 0 ? out : undefined;
};

const canonicalPresentation = (p: PresentationEntry): PresentationEntry => {
	const { appearance, block, close, preselected, ...rest } = p;
	const out: PresentationEntry = {
		...rest,
		where: optionalSet(p.where),
	};
	const cleanAppearance = canonicalAppearance(appearance);
	if (cleanAppearance !== undefined) {
		out.appearance = cleanAppearance;
	}
	if (close === true) {
		out.close = true;
	}
	if (block === true) {
		out.block = true;
	}
	if (preselected !== undefined && preselected.length > 0) {
		out.preselected = uniqueSorted(preselected);
	}
	return out;
};

const canonicalAdapter = (a: AdapterConfig): AdapterConfig => {
	const { disabled, options, where, ...rest } = a;
	const out: AdapterConfig = { ...rest };
	if (disabled === true) {
		out.disabled = true;
	}
	if (where !== undefined) {
		out.where = uniqueSorted(where);
	}
	if (options !== undefined && Object.keys(options).length > 0) {
		out.options =
			a.kind === 'iab-tcf' ? canonicalIabTcfOptions(options) : options;
	}
	return out;
};

/** Drops empty language maps so `{ en: {} }` and `{}` canonicalize identically. */
export const canonicalWordingMap = (wording: WordingMap): WordingMap => {
	const out: Record<string, Record<string, string>> = {};
	for (const lang of Object.keys(wording).sort(compareStrings)) {
		if (!Object.hasOwn(wording, lang)) {
			continue;
		}
		const slots = wording[lang];
		if (slots === undefined) {
			continue;
		}
		const clean: Record<string, string> = {};
		for (const slot of Object.keys(slots).sort(compareStrings)) {
			if (Object.hasOwn(slots, slot)) {
				const text = slots[slot];
				if (text !== undefined) {
					clean[slot] = text;
				}
			}
		}
		if (Object.keys(clean).length > 0) {
			out[lang] = clean;
		}
	}
	return out;
};

const canonicalWordingEntry = (entry: WordingEntry): WordingEntry => {
	const out: WordingEntry = {
		wording: canonicalWordingMap(entry.wording),
	};
	const where = optionalSet(entry.where);
	if (where !== undefined) {
		out.where = where;
	}
	return out;
};

/** The config's sets: services, tighten, presentation, adapters, holds, attestations. */
export const canonicalConfig = (config: ProjectConfig): ProjectConfig => ({
	...config,
	adapters:
		config.adapters === undefined
			? undefined
			: canonicalOrder(config.adapters.map(canonicalAdapter)),
	attestations: canonicalOrder(config.attestations.map(canonicalAttestation)),
	holds: config.holds === undefined ? undefined : canonicalOrder(config.holds),
	presentation:
		config.presentation === undefined
			? undefined
			: canonicalOrder(config.presentation.map(canonicalPresentation)),
	services: [...config.services]
		.map(canonicalService)
		.sort((a, b) => compareStrings(a.id, b.id)),
	tighten: canonicalOrder(config.tighten.map(canonicalTighten)),
	vendors:
		config.vendors === undefined
			? undefined
			: [...config.vendors].sort((a, b) => compareStrings(a.id, b.id)),
	wordingOverrides:
		config.wordingOverrides === undefined
			? undefined
			: canonicalOrder(config.wordingOverrides.map(canonicalWordingEntry)),
});

export const canonicalTerritories = (
	table: TerritoryTable
): TerritoryTable => ({
	parents: Object.fromEntries(
		Object.entries(table.parents).map(([t, parents]) => [
			t,
			uniqueSorted(parents),
		])
	),
});

const mapValues = <T, U>(
	record: Readonly<Record<string, T>>,
	f: (value: T) => U
): Record<string, U> =>
	Object.fromEntries(Object.entries(record).map(([k, v]) => [k, f(v)]));

const canonicalEntry = (entry: CatalogueEntry): CatalogueEntry => ({
	...entry,
	alsoServes: optionalSet(entry.alsoServes),
	facts: canonicalFacts(entry.facts),
	frameworks:
		entry.frameworks?.gcm === undefined
			? entry.frameworks
			: {
					...entry.frameworks,
					gcm: mapValues(entry.frameworks.gcm, canonicalOrder),
				},
	operations:
		entry.operations === undefined
			? undefined
			: mapValues(entry.operations, (op) => ({
					...op,
					facts: canonicalFacts(op.facts),
				})),
	options:
		entry.options === undefined
			? undefined
			: mapValues(entry.options, (option) => ({
					...option,
					enforcedBy: optionalSet(option.enforcedBy),
					values: mapValues(
						option.values,
						(facts) => canonicalFacts(facts) ?? {}
					),
				})),
});

/** The catalogue's sets: purposes, fact categories, enforcing helpers, GCM consumers. */
export const canonicalCatalogue = (catalogue: Catalogue): Catalogue => ({
	entries: mapValues(catalogue.entries, canonicalEntry),
});

export const canonicalPurposeDefaults = (
	defaults: PurposeDefaults
): PurposeDefaults =>
	mapValues(
		defaults,
		(facts) => canonicalFacts(facts) ?? {}
	) as PurposeDefaults;

/** A registered code config's sets, as `canonicalConfig` orders the merged one. */
export const canonicalCodeConfig = (
	code: RegisteredCodeConfig
): RegisteredCodeConfig => ({
	...code,
	adapters:
		code.adapters === undefined
			? undefined
			: canonicalOrder(code.adapters.map(canonicalAdapter)),
	presentation:
		code.presentation === undefined
			? undefined
			: canonicalOrder(code.presentation.map(canonicalPresentation)),
	services:
		code.services === undefined
			? undefined
			: [...code.services]
					.map(canonicalService)
					.sort((a, b) => compareStrings(a.id, b.id)),
	tighten:
		code.tighten === undefined
			? undefined
			: canonicalOrder(code.tighten.map(canonicalTighten)),
	vendors:
		code.vendors === undefined
			? undefined
			: [...code.vendors].sort((a, b) => compareStrings(a.id, b.id)),
	wordingOverrides:
		code.wordingOverrides === undefined
			? undefined
			: canonicalOrder(code.wordingOverrides.map(canonicalWordingEntry)),
});
