import { useLocation } from '@tanstack/react-router';
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from 'react';
import type { ReactNode } from 'react';

import { DESIGN_IDS, designById } from '../designs/registry';
import type { DesignDefinition, DesignId } from '../designs/registry';
import { DEFAULT_LAYOUT, layoutParams, readLayout } from '../layout';
import type { Layout } from '../layout';
import { LANGUAGE_CODES } from '../model/languages';
import type { LanguageCode } from '../model/languages';
import { AGE_CHOICES, DELIVERIES } from '../scenarios';
import type { AgeChoice, Delivery } from '../scenarios';
import type { ColorScheme } from '../settings';
import { PLACES, TOOL_SETS } from '../showcase/options';
import type { ShowcasePlace, ToolSet } from '../showcase/options';
import { withSchemeParam } from './scheme-iframe';

export type Viewport = 'desktop' | 'tablet' | 'phone';

const VIEWPORTS: readonly Viewport[] = ['desktop', 'tablet', 'phone'];

export interface PlaygroundState {
	place: string;
	tools: string;
	extraKeys: readonly string[];
	gpc: boolean;
	iab: boolean;
	language: LanguageCode;
	age: AgeChoice;
	delivery: Delivery;
	design: DesignId;
	scheme: ColorScheme;
	viewport: Viewport;
	showCode: boolean;
	showControls: boolean;
	layout: Layout;
	keepVisitor: boolean;
	run: number;
}

const INITIAL_STATE: PlaygroundState = {
	age: 'unknown',
	delivery: 'hosted',
	design: 'stock',
	extraKeys: [],
	gpc: false,
	iab: false,
	keepVisitor: false,
	language: 'en',
	layout: DEFAULT_LAYOUT,
	place: 'uk',
	run: 1,
	scheme: 'light',
	showCode: false,
	showControls: true,
	tools: 'marketing',
	viewport: 'desktop',
};

const findPlaceId = (raw: string | null): string => {
	if (!raw) {
		return INITIAL_STATE.place;
	}
	const lower = raw.toLowerCase();
	const matched = PLACES.find(
		(p) => p.id.toLowerCase() === lower || p.territory.toLowerCase() === lower
	);
	return matched?.id ?? INITIAL_STATE.place;
};

const pickOption = <T extends string>(
	raw: string | null,
	valid: readonly T[],
	fallback: T
): T => (raw && valid.includes(raw as T) ? (raw as T) : fallback);

const readInitialState = (): PlaygroundState => {
	if (typeof window === 'undefined') {
		return INITIAL_STATE;
	}
	const params = new URLSearchParams(window.location.search);
	const toolsRaw = params.get('tools');
	const ageRaw = params.get('age');
	const deliveryRaw = params.get('delivery');
	const layout = readLayout(params);

	return {
		...INITIAL_STATE,
		age: AGE_CHOICES.some((a) => a.id === ageRaw)
			? (ageRaw as AgeChoice)
			: INITIAL_STATE.age,
		delivery: DELIVERIES.some((d) => d.id === deliveryRaw)
			? (deliveryRaw as Delivery)
			: INITIAL_STATE.delivery,
		design: pickOption(params.get('design'), DESIGN_IDS, INITIAL_STATE.design),
		gpc: params.get('gpc') === '1',
		iab: params.get('iab') === '1',
		language: pickOption(
			params.get('lang'),
			LANGUAGE_CODES,
			INITIAL_STATE.language
		),
		layout,
		place: findPlaceId(params.get('place')),
		scheme: params.get('scheme') === 'dark' ? 'dark' : 'light',
		showCode: params.get('code') === '1',
		showControls: params.get('controls') !== '0',
		tools: TOOL_SETS.some((t) => t.id === toolsRaw)
			? (toolsRaw as string)
			: INITIAL_STATE.tools,
		viewport: pickOption(
			params.get('viewport'),
			VIEWPORTS,
			INITIAL_STATE.viewport
		),
	};
};

const isLayoutModified = (layout: Layout): boolean =>
	layout.type !== DEFAULT_LAYOUT.type ||
	layout.position !== DEFAULT_LAYOUT.position ||
	layout.edgeStyle !== DEFAULT_LAYOUT.edgeStyle ||
	layout.block !== DEFAULT_LAYOUT.block ||
	layout.close !== DEFAULT_LAYOUT.close;

const buildStateSearch = (state: PlaygroundState): string => {
	const params = new URLSearchParams();
	if (state.place !== INITIAL_STATE.place) {
		params.set('place', state.place);
	}
	if (state.design !== INITIAL_STATE.design) {
		params.set('design', state.design);
	}
	if (state.tools !== INITIAL_STATE.tools) {
		params.set('tools', state.tools);
	}
	if (state.language !== INITIAL_STATE.language) {
		params.set('lang', state.language);
	}
	if (state.iab) {
		params.set('iab', '1');
	}
	if (state.gpc) {
		params.set('gpc', '1');
	}
	if (state.age !== INITIAL_STATE.age) {
		params.set('age', state.age);
	}
	if (state.delivery !== INITIAL_STATE.delivery) {
		params.set('delivery', state.delivery);
	}
	if (state.viewport !== INITIAL_STATE.viewport) {
		params.set('viewport', state.viewport);
	}
	if (state.scheme !== INITIAL_STATE.scheme) {
		params.set('scheme', state.scheme);
	}
	if (state.showCode) {
		params.set('code', '1');
	}
	if (!state.showControls) {
		params.set('controls', '0');
	}
	if (isLayoutModified(state.layout)) {
		for (const [key, value] of Object.entries(layoutParams(state.layout))) {
			params.set(key, value);
		}
	}
	const query = params.toString();
	return query.length > 0 ? `?${query}` : '';
};

const isConfigModified = (state: PlaygroundState): boolean =>
	state.place !== INITIAL_STATE.place ||
	state.design !== INITIAL_STATE.design ||
	state.tools !== INITIAL_STATE.tools ||
	state.extraKeys.length > 0 ||
	state.language !== INITIAL_STATE.language ||
	state.iab !== INITIAL_STATE.iab ||
	state.gpc !== INITIAL_STATE.gpc ||
	state.age !== INITIAL_STATE.age ||
	state.delivery !== INITIAL_STATE.delivery ||
	state.viewport !== INITIAL_STATE.viewport ||
	isLayoutModified(state.layout);

export interface PlaygroundContextValue {
	state: PlaygroundState;
	place: ShowcasePlace;
	tools: ToolSet;
	design: DesignDefinition;
	keys: string[];
	frameUrl: string;
	detailsBaseUrl: string;
	detailsUrl: string;
	isModified: boolean;
	shareUrl: string;
	summaryLabel: string;
	reset: () => void;
	set: (
		patch: Partial<PlaygroundState>,
		options?: { keepVisitor?: boolean }
	) => void;
	setUi: (patch: Partial<PlaygroundState>) => void;
	setLayout: (patch: Partial<Layout>) => void;
	toggleScheme: () => void;
	triggerPolicyUpdate: () => void;
}

const PlaygroundStateContext = createContext<PlaygroundContextValue | null>(
	null
);

export const buildFrameUrl = (
	params: Record<string, string | undefined>
): string => {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined) {
			search.set(key, value);
		}
	}
	return `/frame?${search.toString()}`;
};

const findOrFirst = <T extends { id: string }>(
	items: readonly T[],
	id: string
): T => {
	const found = items.find((item) => item.id === id) ?? items[0];
	if (!found) {
		throw new Error('Expected at least one option');
	}
	return found;
};

export const PlaygroundStateProvider = ({
	children,
}: {
	children: ReactNode;
}) => {
	const [state, setState] = useState<PlaygroundState>(readInitialState);
	const pathname = useLocation({ select: (loc) => loc.pathname });

	useEffect(() => {
		document.documentElement.classList.toggle('dark', state.scheme === 'dark');
	}, [state.scheme]);

	const stateSearch = useMemo(() => buildStateSearch(state), [state]);

	useEffect(() => {
		const nextUrl = `${pathname}${stateSearch}`;
		const currentUrl = `${window.location.pathname}${window.location.search}`;
		if (nextUrl !== currentUrl) {
			window.history.replaceState(window.history.state, '', nextUrl);
		}
	}, [pathname, stateSearch]);

	const place = useMemo(() => findOrFirst(PLACES, state.place), [state.place]);
	const tools = useMemo(
		() => findOrFirst(TOOL_SETS, state.tools),
		[state.tools]
	);
	const design = useMemo(() => designById(state.design), [state.design]);
	const keys = useMemo(
		() => [...new Set([...tools.keys, ...state.extraKeys])],
		[tools.keys, state.extraKeys]
	);

	const set = useCallback(
		(
			patch: Partial<PlaygroundState>,
			options: { keepVisitor?: boolean } = {}
		) => {
			setState((current) => ({
				...current,
				extraKeys: options.keepVisitor ? current.extraKeys : [],
				...patch,
				keepVisitor: options.keepVisitor ?? false,
				run: Math.max(Date.now(), current.run + 1),
			}));
		},
		[]
	);

	const reset = useCallback(() => {
		setState((current) => ({
			...INITIAL_STATE,
			run: Math.max(Date.now(), current.run + 1),
			scheme: current.scheme,
			showCode: current.showCode,
			showControls: current.showControls,
		}));
	}, []);

	const setUi = useCallback((patch: Partial<PlaygroundState>) => {
		setState((current) => ({ ...current, ...patch }));
	}, []);

	const setLayout = useCallback((patch: Partial<Layout>) => {
		setState((current) => ({
			...current,
			extraKeys: [],
			keepVisitor: false,
			layout: { ...current.layout, ...patch },
			run: Math.max(Date.now(), current.run + 1),
		}));
	}, []);

	const toggleScheme = useCallback(() => {
		setState((current) => ({
			...current,
			scheme: current.scheme === 'dark' ? 'light' : 'dark',
		}));
	}, []);

	const triggerPolicyUpdate = useCallback(() => {
		setState((current) => {
			const currentTools = findOrFirst(TOOL_SETS, current.tools);
			const currentKeys = [
				...new Set([...currentTools.keys, ...current.extraKeys]),
			];
			const candidates = [
				'hotjar',
				'microsoft-clarity',
				'symptom-checker',
				'meta-pixel',
				'youtube',
			];
			const nextExtra = candidates.find((k) => !currentKeys.includes(k));
			if (!nextExtra) {
				return current;
			}
			return {
				...current,
				extraKeys: [...current.extraKeys, nextExtra],
				keepVisitor: true,
				run: Math.max(Date.now(), current.run + 1),
			};
		});
	}, []);

	const frameUrl = useMemo(
		() =>
			buildFrameUrl({
				age: state.age,
				delivery: state.delivery,
				design: state.design,
				gpc: state.gpc ? '1' : '0',
				iab: state.iab ? '1' : '0',
				lang: state.language,
				...layoutParams(state.layout),
				place: place.territory,
				run: String(state.run),
				scenario: 'showcase',
				scheme: state.scheme,
				vendors: keys.join(','),
			}),
		[state, place.territory, keys]
	);

	const detailsBaseUrl = useMemo(() => {
		const { territory } = place;
		const scenarios: Record<string, string> = {
			CH: 'more-places',
			DE: 'more-places',
			ES: 'more-places',
			JP: 'more-places',
			'US-CA': 'us-ca',
			'US-CT': 'more-places',
			'US-OR': 'more-places',
			'US-VT': 'us-vt',
			'US-WY': 'us-no-law',
			unknown: 'more-places',
		};
		const uk: Record<string, string> = {
			analytics: 'uk-full-analytics',
			'first-party': 'uk-first-party',
			marketing: 'uk-marketing',
		};
		const scenario =
			territory === 'GB' ? uk[state.tools] : scenarios[territory];
		const search = new URLSearchParams({
			age: state.age,
			delivery: state.delivery,
			design: state.design,
			gpc: state.gpc ? '1' : '0',
			iab: state.iab ? '1' : '0',
			lang: state.language,
			...layoutParams(state.layout),
			place: territory,
			scenario: scenario ?? 'uk-marketing',
			vendors: keys.join(','),
		});
		return `/details?${search.toString()}`;
	}, [
		state.age,
		state.delivery,
		state.design,
		state.gpc,
		state.iab,
		state.language,
		state.layout,
		state.tools,
		place,
		keys,
	]);

	const detailsUrl = useMemo(
		() => withSchemeParam(detailsBaseUrl, state.scheme),
		[detailsBaseUrl, state.scheme]
	);

	const isModified = useMemo(() => isConfigModified(state), [state]);

	const shareUrl = useMemo(
		() =>
			typeof window === 'undefined'
				? `${pathname}${stateSearch}`
				: `${window.location.origin}${pathname}${stateSearch}`,
		[pathname, stateSearch]
	);

	const summaryLabel = `${place.territory} · ${design.id} · ${state.language.toUpperCase()}${state.iab ? ' · IAB' : ''}`;

	const value = useMemo<PlaygroundContextValue>(
		() => ({
			design,
			detailsBaseUrl,
			detailsUrl,
			frameUrl,
			isModified,
			keys,
			place,
			reset,
			set,
			setLayout,
			setUi,
			shareUrl,
			state,
			summaryLabel,
			toggleScheme,
			tools,
			triggerPolicyUpdate,
		}),
		[
			design,
			detailsBaseUrl,
			detailsUrl,
			frameUrl,
			isModified,
			keys,
			place,
			reset,
			set,
			setLayout,
			setUi,
			shareUrl,
			state,
			summaryLabel,
			toggleScheme,
			tools,
			triggerPolicyUpdate,
		]
	);

	return (
		<PlaygroundStateContext.Provider value={value}>
			{children}
		</PlaygroundStateContext.Provider>
	);
};

export const usePlaygroundState = (): PlaygroundContextValue => {
	const ctx = useContext(PlaygroundStateContext);
	if (!ctx) {
		throw new Error(
			'usePlaygroundState must be used inside PlaygroundStateProvider'
		);
	}
	return ctx;
};
