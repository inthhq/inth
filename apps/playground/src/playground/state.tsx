import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useState,
} from 'react';
import type { ReactNode } from 'react';

import { designById } from '../designs/registry';
import type { DesignDefinition, DesignId } from '../designs/registry';
import { DEFAULT_LAYOUT, layoutParams } from '../layout';
import type { Layout } from '../layout';
import type { LanguageCode } from '../model/languages';
import type { AgeChoice, Delivery } from '../scenarios';
import type { ColorScheme } from '../settings';
import { PLACES, TOOL_SETS } from '../showcase/options';
import type { ShowcasePlace, ToolSet } from '../showcase/options';

export type Viewport = 'desktop' | 'tablet' | 'phone';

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

export interface PlaygroundContextValue {
	state: PlaygroundState;
	place: ShowcasePlace;
	tools: ToolSet;
	design: DesignDefinition;
	keys: string[];
	frameUrl: string;
	detailsUrl: string;
	summaryLabel: string;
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
	const [state, setState] = useState<PlaygroundState>(INITIAL_STATE);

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

	const detailsUrl = useMemo(() => {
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
			scheme: state.scheme,
			vendors: keys.join(','),
		});
		return `/details?${search.toString()}`;
	}, [state, place, keys]);

	const summaryLabel = `${place.territory} · ${design.id} · ${state.language.toUpperCase()}${state.iab ? ' · IAB' : ''}`;

	const value = useMemo<PlaygroundContextValue>(
		() => ({
			design,
			detailsUrl,
			frameUrl,
			keys,
			place,
			set,
			setLayout,
			setUi,
			state,
			summaryLabel,
			toggleScheme,
			tools,
			triggerPolicyUpdate,
		}),
		[
			design,
			detailsUrl,
			frameUrl,
			keys,
			place,
			set,
			setLayout,
			setUi,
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
