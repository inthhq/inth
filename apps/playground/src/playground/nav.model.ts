import {
	Code2,
	Eye,
	FileCode2,
	Globe,
	Languages,
	LayoutGrid,
	Palette,
	ShieldCheck,
	SlidersHorizontal,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { DESIGNS } from '../designs/registry';
import { PLAYGROUND_LANGUAGES } from '../model/languages';
import { PLACES } from '../showcase/options';

export type AreaKey = 'studio' | 'policy' | 'developer';

export type PlaygroundRoutePath =
	| '/'
	| '/designs'
	| '/matrix'
	| '/compare'
	| '/iab'
	| '/languages'
	| '/surfaces'
	| '/inspector'
	| '/code';

export interface NavPage {
	to: PlaygroundRoutePath;
	area: AreaKey;
	label: string;
	description: string;
	icon: LucideIcon;
	badge?: number | string;
	fullHeight?: boolean;
}

export interface NavArea {
	key: AreaKey;
	label: string;
	icon: LucideIcon;
	defaultTo: PlaygroundRoutePath;
	items: readonly NavPage[];
}

export const NAV_AREAS: readonly NavArea[] = [
	{
		defaultTo: '/',
		icon: Eye,
		items: [
			{
				area: 'studio',
				description:
					'Interactive site preview with live policy packs, designs, layout controls and gate status.',
				fullHeight: true,
				icon: Eye,
				label: 'Live preview',
				to: '/',
			},
			{
				area: 'studio',
				badge: DESIGNS.length,
				description:
					'Every banner styling layer and theme preset running live beside copyable source code.',
				icon: Palette,
				label: 'Designs & code',
				to: '/designs',
			},
			{
				area: 'studio',
				description:
					'Compare any two dimensions across isolated frames: designs, places, states, containers, languages and viewports.',
				icon: LayoutGrid,
				label: 'Skew matrix',
				to: '/matrix',
			},
		],
		key: 'studio',
		label: 'Studio',
	},
	{
		defaultTo: '/compare',
		icon: ShieldCheck,
		items: [
			{
				area: 'policy',
				badge: PLACES.length,
				description:
					'Engine-computed side-by-side comparison across all jurisdictions for your active tools, age and GPC.',
				icon: Globe,
				label: 'Compare places',
				to: '/compare',
			},
			{
				area: 'policy',
				badge: '2.4',
				description:
					'Live IAB TCF 2.4 banner, preferences dialog, stacks and vendor list under <IABProvider>.',
				icon: ShieldCheck,
				label: 'IAB TCF 2.4',
				to: '/iab',
			},
			{
				area: 'policy',
				badge: PLAYGROUND_LANGUAGES.length,
				description:
					'Side-by-side wording and layout verification across LTR, CJK and RTL scripts (Arabic & Hebrew).',
				icon: Languages,
				label: 'Languages & RTL',
				to: '/languages',
			},
			{
				area: 'policy',
				description:
					'Inspect <ConsentGate>, <OptOutConfirmation>, <PrivacyChoicesLink>, <ConsentWidget> and triggers.',
				icon: SlidersHorizontal,
				label: 'SDK surfaces',
				to: '/surfaces',
			},
		],
		key: 'policy',
		label: 'Policy & Surfaces',
	},
	{
		defaultTo: '/inspector',
		icon: Code2,
		items: [
			{
				area: 'developer',
				description:
					'Compiled rules, matched and failing exception clauses, facts, envelope controls, live effects and raw JSON.',
				fullHeight: true,
				icon: Code2,
				label: 'Policy inspector',
				to: '/inspector',
			},
			{
				area: 'developer',
				description:
					'Configure delivery mode, design, layout, IAB and language and copy production-ready React code.',
				icon: FileCode2,
				label: 'Code generator',
				to: '/code',
			},
		],
		key: 'developer',
		label: 'Developer',
	},
];

export const ALL_NAV_PAGES: readonly NavPage[] = NAV_AREAS.flatMap(
	(area) => area.items
);

const normalizePath = (pathname: string): string =>
	pathname.length > 1 && pathname.endsWith('/')
		? pathname.slice(0, -1)
		: pathname;

export const pageForPathname = (pathname: string): NavPage => {
	const clean = normalizePath(pathname);
	const found = ALL_NAV_PAGES.find((p) => p.to === clean);
	if (found) {
		return found;
	}
	const [fallback] = ALL_NAV_PAGES;
	if (!fallback) {
		throw new Error('NAV_AREAS must declare at least one page');
	}
	return fallback;
};

export const areaForPathname = (pathname: string): NavArea => {
	const page = pageForPathname(pathname);
	const found = NAV_AREAS.find((a) => a.key === page.area);
	if (found) {
		return found;
	}
	const [fallback] = NAV_AREAS;
	if (!fallback) {
		throw new Error('NAV_AREAS must declare at least one area');
	}
	return fallback;
};
