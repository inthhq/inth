/**
 * One sandbox project: the vendor list a scenario declares, compiled with
 * the sandbox packs by the real engine (`@inth/policy-packs`), resolved per
 * place, and turned into the schema-3 wire bodies (`/init`, the manifest
 * and its `/wording`) the SDK reads. The mock backend and the page both run this
 * module, so the outcome panel shows exactly what the backend serves.
 */
import type { Artifact } from '@inth/policy-packs/artifact';
import { ageCells, compile } from '@inth/policy-packs/compile';
import type { CompileResult } from '@inth/policy-packs/compile';
import { lookupCoverage, resolve } from '@inth/policy-packs/resolve';
import { STOCK_UI_SLOTS, stockTemplateSet } from '@inth/policy-packs/templates';
import type {
	Container,
	EdgeStyle,
	Purpose,
	ResolvedPolicy,
	Service,
} from '@inth/policy-packs/types';
import { buildTemplateSet, templateSetHash } from '@inth/policy-packs/wording';
import type { WordingTemplateSet } from '@inth/policy-packs/wording';
import {
	encodeAgeParam,
	V3_DEFAULT_CONTAINER,
	V3_FALLBACK_TERRITORY,
} from '@inth/sdk-schema/v3';
import type {
	V3Adapter,
	V3AgeInput,
	V3InitOutput,
	V3Manifest,
	V3Policy,
	V3Wording,
} from '@inth/sdk-schema/v3';

import { CATALOGUE, serviceInfo } from './catalogue';
import type { ServiceId } from './catalogue';
import {
	LANGUAGE_CODES,
	languageByCode,
	PLAYGROUND_LANGUAGES,
} from './languages';
import type { LanguageCode } from './languages';
import {
	AGE_BOUNDS,
	allPacks,
	PURPOSE_DEFAULTS,
	release,
	TERRITORIES,
} from './packs';
import type { PackOptions } from './packs';

export interface SelectedService {
	id: ServiceId;
	/** Catalogue operations turned on beyond the base one. */
	operations: readonly string[];
}

export interface ProjectConfig {
	services: readonly SelectedService[];
	packs: PackOptions;
	/** Enable IAB TCF 2.4 adapter (`iab-tcf` v1, cmpId 160). */
	iab?: boolean;
	/** The site's prompt layout for every place; absent = the engine default */
	presentation?: {
		container: Container;
		edgeStyle: EdgeStyle;
		block?: boolean;
		close?: boolean;
	};
}

/** `service` or `service/operation`, as the page's vendor toggles name them. */
export const selectionKeys = (services: readonly SelectedService[]): string[] =>
	services.flatMap((s) => [s.id, ...s.operations.map((op) => `${s.id}/${op}`)]);

export const servicesFromKeys = (
	keys: readonly string[]
): SelectedService[] => {
	const out = new Map<ServiceId, string[]>();
	for (const key of keys) {
		const [id, op] = key.split('/') as [string, string | undefined];
		const info = serviceInfo(id);
		if (!info) {
			continue;
		}
		const ops = out.get(id as ServiceId) ?? [];
		if (op && info.operations.some((o) => o.id === op)) {
			ops.push(op);
		}
		out.set(id as ServiceId, ops);
	}
	return [...out].map(([id, operations]) => ({ id, operations }));
};

/** The project's declared services: catalogue-backed, facts from the catalogue only. */
export const projectServices = (config: ProjectConfig): Service[] =>
	config.services.map((selected) => {
		const info = serviceInfo(selected.id);
		if (!info) {
			throw new Error(`Unknown service ${selected.id}`);
		}
		return {
			catalogue: selected.id,
			id: selected.id,
			operations: selected.operations.map((op) => ({
				id: op,
				purpose:
					info.operations.find((o) => o.id === op)?.purpose ??
					info.entry.purpose,
			})),
			purpose: info.entry.purpose,
			vendor: info.vendor.id,
		};
	});

export const compileProject = function compileProject(
	config: ProjectConfig
): CompileResult {
	const services = projectServices(config);
	const vendors = [
		...new Map(
			config.services.map((s) => {
				const info = serviceInfo(s.id);
				return [info?.vendor.id, info?.vendor];
			})
		).values(),
	].filter((v) => v !== undefined);
	const compileConfig: Parameters<typeof compile>[0]['config'] = {
		attestations: [],
		presentation: config.presentation
			? [{ ...config.presentation, where: ['world'] }]
			: [],
		release: { channel: 'stable' },
		schema: 2,
		services,
		// The product's one default tighten row (impl/defaults.md §1), plus
		// per-vendor switches: a project choice, not a legal one.
		tighten: [
			{
				duties: {
					recordFieldsForbidden: ['ipAddress', 'userAgent'],
					vendors: 'choice',
				},
				where: ['world'],
			},
		],
		vendors,
	};
	if (config.iab) {
		compileConfig.adapters = [
			{
				kind: 'iab-tcf',
				options: {
					cmpId: 160,
					publisherCountryCode: 'GB',
				},
				version: '1',
				where: ['world'],
			},
		];
	}
	return compile({
		catalogue: CATALOGUE,
		config: compileConfig,
		packs: allPacks(config.packs),
		purposeDefaults: PURPOSE_DEFAULTS,
		release: release(config.packs),
		territories: TERRITORIES,
	});
};

export const artifactFor = function artifactFor(
	config: ProjectConfig
): Artifact {
	const result = compileProject(config);
	if (!result.ok) {
		throw new Error(
			`The sandbox project does not compile: ${JSON.stringify(result.errors)}`
		);
	}
	return result.artifact;
};

const PURPOSE_LABELS: Record<Purpose, string> = {
	experience: 'Experience',
	functionality: 'Functionality',
	marketing: 'Marketing',
	measurement: 'Measurement',
	necessary: 'Strictly necessary',
};

const ACTIVITY_LABELS: Record<string, string> = {
	'device-access': 'device storage and access',
	processing: 'collection',
	profiling: 'profiling',
	sale: 'sale of data',
	'sensitive-use': 'sensitive data use',
	share: 'sharing for ads',
	'targeted-ads': 'targeted ads',
};

const operationLabel = (key: string): string => {
	const [id, op] = key.split('/') as [string, string | undefined];
	const info = serviceInfo(id);
	if (!info) {
		return key;
	}
	if (!op) {
		return info.label;
	}
	return `${info.label}: ${info.operations.find((o) => o.id === op)?.label ?? op}`;
};

/** What each purpose's tools do, as the first layer says it. */
const PURPOSE_PROSE: Record<Purpose, string> = {
	experience: 'to personalise your visit',
	functionality: 'for features such as videos and forms',
	marketing: 'for advertising',
	measurement: 'to see how visitors use the site',
	necessary: 'to run the site',
};

/** A service's name inside a sentence, where its catalogue label reads badly. */
const PROSE_NAMES: Partial<Record<string, string>> = {
	'site-stats': 'our own statistics, hosted on our servers,',
};

/** Services whose purpose sentence would mislead get one of their own. */
const OWN_SENTENCES: Partial<Record<string, string>> = {
	'symptom-checker':
		'Our symptom checker comes from a health provider, which receives the symptoms you type.',
};

const listOf = (names: string[]): string =>
	names.length < 2
		? (names[0] ?? '')
		: `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The first-layer body: which tools run, grouped by what they are for. */
const disclosure = function disclosure(config: ProjectConfig): string {
	const byPurpose = new Map<Purpose, string[]>();
	for (const s of config.services) {
		if (OWN_SENTENCES[s.id]) {
			continue;
		}
		const info = serviceInfo(s.id);
		const purpose = info?.entry.purpose ?? 'functionality';
		const name = PROSE_NAMES[s.id] ?? info?.label ?? s.id;
		byPurpose.set(purpose, [...(byPurpose.get(purpose) ?? []), name]);
	}
	const own = config.services.flatMap((s) => OWN_SENTENCES[s.id] ?? []);
	if (byPurpose.size === 0 && own.length === 0) {
		return 'This site uses no optional tools.';
	}
	const order: Purpose[] = [
		'measurement',
		'marketing',
		'functionality',
		'experience',
		'necessary',
	];
	const sentences = order
		.filter((q) => byPurpose.has(q))
		.map(
			(q) => `We use ${listOf(byPurpose.get(q) ?? [])} ${PURPOSE_PROSE[q]}.`
		);
	return [
		...sentences,
		...own,
		'You can change your choices at any time.',
	].join(' ');
};

/**
 * The stock UI's chrome text (buttons, statuses, confirmations, cues) and
 * purpose descriptions across all playground languages, read from
 * `@inth/policy-packs/templates` so every language (including RTL Arabic &
 * Hebrew) gets authentic translated SDK copy.
 */
const STOCK_CHROME = (() => {
	const set = stockTemplateSet({
		languages: [...LANGUAGE_CODES],
		policy: {
			constraints: (Object.keys(PURPOSE_LABELS) as Purpose[]).map(
				(purpose) => ({
					grantBy: 'person',
					operation: 'sandbox/any',
					purpose,
					requirement: 'consent',
				})
			),
			duties: {},
			operations: [],
			rights: [],
			terms: {},
		} as unknown as Parameters<typeof stockTemplateSet>[0]['policy'],
	});
	const named = new Set<string>(STOCK_UI_SLOTS);
	const baseByLang: Record<string, Record<string, string>> = {};
	const lockedByLang: Record<string, Record<string, string>> = {};
	for (const lang of LANGUAGE_CODES) {
		const base: Record<string, string> = {};
		const locked: Record<string, string> = {};
		for (const [slot, text, isLocked] of set.languages[lang] ?? []) {
			if (named.has(slot) || slot.startsWith('control.purpose:')) {
				(isLocked ? locked : base)[slot] = text;
			}
		}
		baseByLang[lang] = base;
		lockedByLang[lang] = locked;
	}
	return { baseByLang, lockedByLang };
})();

const localizedDisclosure = (
	config: ProjectConfig,
	lang: LanguageCode
): string => {
	if (lang === 'en') {
		return disclosure(config);
	}
	const info = languageByCode(lang);
	if (config.services.length === 0) {
		return info.noOptionalTools;
	}
	const names = config.services
		.map((s) => serviceInfo(s.id)?.label ?? s.id)
		.join(', ');
	return `${info.bodyPrefix} (${names}). ${info.bodySuffix}`;
};

/**
 * The template set the backend compiles for this project (api.md §3.5):
 * Inth base text in all playground languages, locked statutory text, and
 * one label per control the envelope can carry.
 */
export const templateSetFor = function templateSetFor(
	config: ProjectConfig
): WordingTemplateSet {
	const services = projectServices(config);
	const keys = services.flatMap((s) => [
		{ key: s.id, purposes: [s.purpose] },
		...(s.operations ?? []).map((o) => ({
			key: `${s.id}/${o.id}`,
			purposes: [o.purpose],
		})),
	]);
	const purposes = Object.keys(PURPOSE_LABELS) as Purpose[];

	const sharedOpLabels: Record<string, string> = {};
	for (const { key, purposes: own } of keys) {
		const label = operationLabel(key);
		sharedOpLabels[`control.object:${key}`] = label;
		for (const q of [...own, ...purposes]) {
			sharedOpLabels[`control.op:${key}@${q}`] = label;
			sharedOpLabels[`control.step:guardian:${key}@${q}`] =
				`Parent or guardian agrees: ${label}`;
			sharedOpLabels[`control.step:self:${key}@${q}`] = `I agree: ${label}`;
		}
	}
	const separate = [
		...keys.map(({ key, purposes: own }) => ({
			key,
			label: operationLabel(key),
			purposes: [...own, ...purposes],
		})),
		...purposes.map((q) => ({
			key: `purpose:${q}`,
			label: PURPOSE_LABELS[q],
			purposes: [q],
		})),
	];
	for (const { key, label, purposes: qs } of separate) {
		for (const q of qs) {
			for (const activity of Object.keys(ACTIVITY_LABELS)) {
				const text = `${label}: ${ACTIVITY_LABELS[activity]}`;
				sharedOpLabels[`control.sep:${key}#${q}#${activity}`] = text;
				sharedOpLabels[`control.sep:${key}#${q}#${activity}@guardian`] =
					`Parent or guardian agrees: ${text}`;
				sharedOpLabels[`control.sep:${key}#${q}#${activity}@self`] =
					`I agree: ${text}`;
			}
		}
	}

	const baseByLang: Record<string, Record<string, string>> = {};
	const lockedByLang: Record<string, Record<string, string>> = {};
	const allSlotKeys = new Set<string>();

	for (const langInfo of PLAYGROUND_LANGUAGES) {
		const lang = langInfo.code;
		const chromeBase = STOCK_CHROME.baseByLang[lang] ?? {};
		const chromeLocked = STOCK_CHROME.lockedByLang[lang] ?? {};
		const base: Record<string, string> = {
			...sharedOpLabels,
			...chromeBase,
			'firstLayer.body': localizedDisclosure(config, lang),
			'firstLayer.title': langInfo.title,
		};
		if (lang === 'en') {
			base['control.accept-all'] = 'Accept all';
			base['control.acknowledge'] = 'OK';
			base['control.close'] = 'Close';
			base['control.reject-all'] = 'Reject all';
			base['control.settings-link'] = 'Customize';
			base['settingsLink.label'] = 'Privacy settings';
			for (const q of purposes) {
				base[`control.purpose:${q}`] = PURPOSE_LABELS[q];
			}
		}
		const locked: Record<string, string> = {
			...chromeLocked,
		};
		if (lang === 'en') {
			locked['control.signal-status'] = 'Opt-Out Request Honored';
			locked['noticeAtCollection.title'] = 'Notice at Collection';
		}
		baseByLang[lang] = base;
		lockedByLang[lang] = locked;
		for (const key of Object.keys(base)) {
			allSlotKeys.add(key);
		}
		for (const key of Object.keys(locked)) {
			allSlotKeys.add(key);
		}
	}

	const order = (slot: string) => {
		if (slot.startsWith('firstLayer.')) {
			return 0;
		}
		return slot.startsWith('control.') ? 1 : 2;
	};
	const compareStrings = (a: string, b: string): number => {
		if (a < b) {
			return -1;
		}
		return a > b ? 1 : 0;
	};
	const slots = [...allSlotKeys].sort(
		(a, b) => order(a) - order(b) || compareStrings(a, b)
	);
	return buildTemplateSet({
		base: baseByLang,
		languageDefault: 'en',
		languages: [...LANGUAGE_CODES],
		locked: lockedByLang,
		slots,
	});
};

export interface Resolved {
	policy: ResolvedPolicy;
	/** The packs coverage named for the place, fallback included. */
	packs: readonly string[];
	templateSet: WordingTemplateSet;
}

/** Normalises `'unknown'` to `null` for the engine's fallback resolution. */
export const normalizePlace = (place: string | null): string | null =>
	place === null || place === '' || place === 'unknown' ? null : place;

export const resolveFor = function resolveFor(
	artifact: Artifact,
	config: ProjectConfig,
	place: string | null,
	age: V3AgeInput,
	at: string
): Resolved {
	const resolvedPlace = normalizePlace(place);
	const templateSet = templateSetFor(config);
	const policy = resolve(artifact, {
		age,
		at,
		explain: true,
		place: resolvedPlace,
		templateSet,
	});
	const packs = lookupCoverage(artifact, resolvedPlace, at).packs.filter(
		(id) => {
			const p = artifact.packs[id];
			return (
				p !== undefined &&
				p.effective.from <= at &&
				(p.effective.until === undefined || at < p.effective.until)
			);
		}
	);
	return { packs, policy, templateSet };
};

const wireAdapters = (adapters: ResolvedPolicy['adapters']): V3Adapter[] =>
	(adapters ?? []).map((a) => {
		const entry: V3Adapter = { kind: a.kind, version: a.version };
		if (a.options) {
			entry.options = { ...a.options };
		}
		return entry;
	});

/** The prompt's container, edges, blocking and preselection, as schema 3 carries them in the policy. */
const wirePresentation = (policy: ResolvedPolicy): V3Policy['presentation'] => {
	const presentation: V3Policy['presentation'] = {
		block: policy.block,
		close: policy.close,
		container: policy.container ?? V3_DEFAULT_CONTAINER,
		edgeStyle: policy.edgeStyle,
		preselected: [...policy.preselected],
	};
	if (policy.appearance !== undefined) {
		presentation.appearance = policy.appearance;
	}
	return presentation;
};

/** Resolved policy → wire `policy` (api.md §3.1). */
export const wirePolicy = (policy: ResolvedPolicy): V3Policy => ({
	adapters: wireAdapters(policy.adapters),
	constraints: policy.constraints.map((c) => ({
		...c,
		sources: [...c.sources],
	})),
	coverage: { ...policy.coverage, territory: policy.coverage.territory },
	duties: policy.duties as V3Policy['duties'],
	hash: policy.hash,
	notices: policy.notices.map((n) => ({ ...n, operations: [...n.operations] })),
	operations: policy.operations.map((o) => ({
		alsoServes: o.purposes.slice(1),
		id: o.key,
		purpose: o.purposes[0] ?? 'functionality',
		requires: [...(o.requires ?? [])],
		service: o.service,
		synthetic: o.synthetic,
		vendor: o.vendor,
	})),
	presentation: wirePresentation(policy),
	rights: policy.rights.map((r) => ({
		activities: [...r.activities],
		agentPermissionMayBeRequired: r.agentPermissionMayBeRequired,
		alternativeGroup: r.alternativeGroup,
		icon: r.icon,
		id: r.id,
		pack: r.pack,
		placement: [...r.placement],
		scope: r.scope,
		targets: r.targets.map((t) => ({ ...t })),
		titles: { ...r.titles },
		twoStepLift: r.twoStepLift,
	})),
	signals: policy.signals.map((s) => ({ ...s })),
	templateSet: policy.templateSet ?? undefined,
});

const envelopeInputs = (
	artifact: Artifact,
	policy: ResolvedPolicy
): V3InitOutput['envelopeInputs'] => ({
	adapters: wireAdapters(policy.adapters),
	agentOptOutRequiresSignedPermission:
		policy.agentOptOutRequiresSignedPermission,
	legalLinks: {
		privacyPolicy: '#notice-at-collection',
	},
	reaskAfter: policy.reaskAfter ?? undefined,
	services: artifact.config.services.map((s) => {
		const info = serviceInfo(s.id);
		return {
			id: s.id,
			operations: policy.operations
				.filter((o) => o.service === s.id)
				.map((o) => o.key),
			purpose: s.purpose,
			vendor: {
				id: s.vendor,
				legalName: info?.vendor.legalName,
				name: info?.vendor.name ?? s.vendor,
				privacyPolicyUrl: info?.vendor.privacyPolicyUrl,
			},
		};
	}),
});

const wording = (
	set: WordingTemplateSet,
	requestedLang?: string | null
): V3Wording => {
	const lang = languageByCode(requestedLang).code;
	const rows = set.languages[lang] ?? set.languages.en ?? [];
	return {
		default: 'en',
		language: lang,
		offer: [...LANGUAGE_CODES],
		placeholders: {},
		slots: rows.map(
			([slot, text, locked, rowLang]) =>
				[slot, text, locked, rowLang] as [string, string, boolean, string]
		),
		templateSet: templateSetHash(set),
	};
};

const artifactRef = (artifact: Artifact): V3InitOutput['artifact'] => ({
	config: `config:${artifact.digest.slice(-12)}`,
	digest: artifact.digest,
	engine: artifact.engine,
	registration: null,
	release: artifact.release,
});

/** The project's wording for one language, as `/v1/consent/wording` serves it. */
export const wordingFor = (
	config: ProjectConfig,
	lang?: string | null
): V3Wording => wording(templateSetFor(config), lang);

/** All playground languages keyed by BCP 47 tag, for `offlinePolicyFromManifest`. */
export const wordingMapFor = (
	config: ProjectConfig
): Record<string, V3Wording> => {
	const set = templateSetFor(config);
	return Object.fromEntries(
		LANGUAGE_CODES.map((lang) => [lang, wording(set, lang)])
	);
};

/** A `/init` body for one place, age and language, resolved by the engine. */
export const initBody = function initBody(
	artifact: Artifact,
	config: ProjectConfig,
	place: string | null,
	age: V3AgeInput,
	serverTime: string,
	lang?: string | null
): V3InitOutput {
	const { packs, policy, templateSet } = resolveFor(
		artifact,
		config,
		place,
		age,
		serverTime
	);
	const resolvedPlace = normalizePlace(place);
	return {
		ageBounds: [...AGE_BOUNDS],
		artifact: artifactRef(artifact),
		envelopeInputs: envelopeInputs(artifact, policy),
		policy: wirePolicy(policy),
		resolution: {
			age: {
				input: age === 'unknown' ? 'unknown' : { ...age },
				source: age === 'unknown' ? 'none' : 'site',
			},
			at: serverTime,
			packs: [...packs],
			place: {
				source: resolvedPlace === null ? 'none' : 'cdn',
				territory: resolvedPlace,
			},
			registration: 'none',
		},
		schema: 3,
		serverTime,
		wording: wording(templateSet, lang),
	};
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A schema-3 manifest (api.md §3.4) for the given places: one row per
 * place and release age cell, every policy resolved by the engine.
 */
export const manifestFor = function manifestFor(
	artifact: Artifact,
	config: ProjectConfig,
	places: readonly string[],
	now = Date.now()
): V3Manifest {
	const at = new Date(now).toISOString();
	const policies: Record<string, V3Policy> = {};
	const table: [string, string, string][] = [];
	let first: ResolvedPolicy | null = null;
	for (const place of places) {
		const resolvedPlace = normalizePlace(place);
		const tableTerritory = resolvedPlace ?? V3_FALLBACK_TERRITORY;
		for (const cell of ageCells(AGE_BOUNDS)) {
			const { policy } = resolveFor(artifact, config, resolvedPlace, cell, at);
			first ??= policy;
			policies[policy.hash] = wirePolicy(policy);
			table.push([tableTerritory, encodeAgeParam(cell), policy.hash]);
		}
	}
	if (!first) {
		throw new Error('A manifest needs at least one place');
	}
	return {
		ageBounds: [...AGE_BOUNDS],
		artifact: artifactRef(artifact),
		envelopeInputs: envelopeInputs(artifact, first),
		issuedAt: new Date(now - 60_000).toISOString(),
		policies,
		schema: 3,
		table,
		territories: Object.fromEntries(
			Object.entries(TERRITORIES.parents).map(([territory, parents]) => {
				if (parents[0]) {
					return [territory, { parent: parents[0] }];
				}
				const split = Object.values(TERRITORIES.parents).some((p) =>
					p.includes(territory)
				);
				return [territory, split ? { split: true } : {}];
			})
		),
		validUntil: new Date(now + DAY_MS).toISOString(),
		// The text itself comes from `/v1/consent/wording`.
		wording: (() => {
			const w = wording(templateSetFor(config));
			return {
				default: w.default,
				offer: w.offer,
				templateSet: w.templateSet,
			};
		})(),
	};
};
