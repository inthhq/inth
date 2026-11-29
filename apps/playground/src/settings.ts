/**
 * The page's settings, kept in the URL so a reload (and a screenshot
 * script) lands on the same setup: scenario, place, vendor list, GPC,
 * visitor age, delivery mode, UK pack release, prompt layout, design,
 * color scheme, preview state and isolation flag.
 */
import { DESIGN_IDS } from './designs/registry';
import type { DesignId, PreviewState } from './designs/registry';
import { layoutParams, presentationOf, readLayout } from './layout';
import type { Layout } from './layout';
import { serviceInfo } from './model/catalogue';
import { LANGUAGE_CODES } from './model/languages';
import type { LanguageCode } from './model/languages';
import type { ProjectConfig } from './model/project';
import { selectionKeys, servicesFromKeys } from './model/project';
import {
	AGE_CHOICES,
	DEFAULT_SCENARIO,
	DELIVERIES,
	scenarioById,
} from './scenarios';
import type { AgeChoice, Delivery, Scenario } from './scenarios';

export type ColorScheme = 'light' | 'dark';

const PREVIEW_STATES: readonly PreviewState[] = [
	'first',
	'choices',
	'accepted',
	'rejected',
	'reopened',
];

export interface SandboxSettings {
	scenario: Scenario;
	place: string;
	/** `service` or `service/operation`. */
	keys: readonly string[];
	gpc: boolean;
	age: AgeChoice;
	delivery: Delivery;
	ukNoticeFloor: boolean;
	/** The prompt's container, edge style, close and blocking */
	layout: Layout;
	/** Visual design / theme applied to the consent UI. */
	design: DesignId;
	/** Light or dark mode for the preview page and consent UI. */
	scheme: ColorScheme;
	/** Enable IAB TCF 2.4 mode (`<IABProvider>` + folding `<IABConsentBanner>`). */
	iab: boolean;
	/** Wording language (including RTL Arabic & Hebrew). */
	language: LanguageCode;
	/** Target UI state driven automatically on load (for gallery / matrix). */
	previewState: PreviewState;
	/** Pure in-memory isolated offline session (zero storage/cookie sharing). */
	isolated: boolean;
	/** Compact page chrome for Matrix thumbnail cells. */
	compact: boolean;
}

const resolveScenario = (params: URLSearchParams): Scenario => {
	const pathname =
		typeof window === 'undefined' ? '' : window.location.pathname;
	const requested = scenarioById(params.get('scenario'));
	const allowHidden =
		pathname === '/frame' ||
		pathname === '/details' ||
		params.get('frame') === '1' ||
		params.get('view') === 'details';
	const scenario =
		requested && (!requested.hidden || allowHidden)
			? requested
			: scenarioById(DEFAULT_SCENARIO);
	if (!scenario) {
		throw new Error('No default scenario');
	}
	return scenario;
};

const resolveDelivery = (isolated: boolean, raw: string | null): Delivery => {
	if (isolated) {
		return 'offline';
	}
	if (DELIVERIES.some((d) => d.id === raw)) {
		return raw as Delivery;
	}
	return 'hosted';
};

const resolveKeys = (
	params: URLSearchParams,
	scenario: Scenario
): readonly string[] => {
	const vendors = params.get('vendors');
	if (vendors === null) {
		return scenario.presets[0]?.keys ?? [];
	}
	// Any catalogue key, so the showcase's link keeps its whole tool set
	return vendors
		.split(',')
		.filter((key) => serviceInfo(key.split('/')[0] ?? '') !== undefined);
};

export const readSettings = function readSettings(
	search: string
): SandboxSettings {
	const params = new URLSearchParams(search);
	const scenario = resolveScenario(params);
	const requestedPlace = params.get('place');
	const place =
		scenario.places.find((p) => p.territory === requestedPlace)?.territory ??
		(requestedPlace === 'unknown' ? 'unknown' : undefined) ??
		scenario.places[0]?.territory ??
		'GB';
	const gpc = params.get('gpc');
	const age = params.get('age');
	const designRaw = params.get('design');
	const stateRaw = params.get('state');
	const langRaw = params.get('lang');
	const isolated = params.get('isolated') === '1';
	return {
		age: AGE_CHOICES.some((a) => a.id === age) ? (age as AgeChoice) : 'unknown',
		compact: params.get('compact') === '1',
		delivery: resolveDelivery(isolated, params.get('delivery')),
		design: DESIGN_IDS.includes(designRaw as DesignId)
			? (designRaw as DesignId)
			: 'stock',
		gpc: gpc === null ? scenario.gpc : gpc === '1',
		iab: params.get('iab') === '1',
		isolated,
		keys: selectionKeys(servicesFromKeys(resolveKeys(params, scenario))),
		language: LANGUAGE_CODES.includes(langRaw as LanguageCode)
			? (langRaw as LanguageCode)
			: 'en',
		layout: readLayout(params),
		place,
		previewState: PREVIEW_STATES.includes(stateRaw as PreviewState)
			? (stateRaw as PreviewState)
			: 'first',
		scenario,
		scheme: params.get('scheme') === 'dark' ? 'dark' : 'light',
		ukNoticeFloor: params.get('floor') !== '0',
	};
};

export const settingsSearch = function settingsSearch(
	settings: SandboxSettings
): string {
	const params = new URLSearchParams({
		age: settings.age,
		delivery: settings.delivery,
		design: settings.design,
		floor: settings.ukNoticeFloor ? '1' : '0',
		gpc: settings.gpc ? '1' : '0',
		iab: settings.iab ? '1' : '0',
		lang: settings.language,
		...layoutParams(settings.layout),
		place: settings.place,
		scenario: settings.scenario.id,
		scheme: settings.scheme,
		vendors: settings.keys.join(','),
	});
	if (settings.previewState !== 'first') {
		params.set('state', settings.previewState);
	}
	if (settings.isolated) {
		params.set('isolated', '1');
	}
	if (settings.compact) {
		params.set('compact', '1');
	}
	// Keep the developer view when its own controls navigate.
	if (new URLSearchParams(window.location.search).get('view') === 'details') {
		params.set('view', 'details');
	}
	return `?${params.toString()}`;
};

export const projectConfig = (settings: SandboxSettings): ProjectConfig => ({
	iab: settings.iab,
	packs: { ukNoticeFloor: settings.ukNoticeFloor },
	presentation: presentationOf(settings.layout),
	services: servicesFromKeys(settings.keys),
});

/** What the page posts to the mock backend before the session starts. */
export interface ConfigureRequest {
	place: string;
	keys: readonly string[];
	iab: boolean;
	ukNoticeFloor: boolean;
	presentation: NonNullable<ProjectConfig['presentation']>;
	/** Forget the visitor's state on the backend too. */
	newVisitor: boolean;
}
