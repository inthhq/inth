/**
 * The consent prompt's layout, as a site sets it: the container (Card,
 * Banner or Drawer) and where it sits, its edge style, whether it offers
 * a Close control, and whether it blocks the page until the visitor chooses.
 * Container, edge style, close and block go into the project's `presentation`
 * config, which the engine compiles into the policy.
 */
import type { Container, EdgeStyle } from '@inth/policy-packs/types';

export type ContainerType = Container['type'];

export interface Layout {
	type: ContainerType;
	/** Card position, Banner edge or Drawer side */
	position: string;
	edgeStyle: EdgeStyle;
	block: boolean;
	close: boolean;
}

export const CONTAINER_TYPES: readonly (readonly [ContainerType, string])[] = [
	['card', 'Card'],
	['banner', 'Bar'],
	['pill', 'Pill'],
	['drawer', 'Drawer'],
];

/** Each container's positions, the first one its default */
export const POSITIONS: Readonly<
	Record<ContainerType, readonly (readonly [string, string])[]>
> = {
	banner: [
		['bottom', 'Bottom'],
		['top', 'Top'],
	],
	card: [
		['start', 'Bottom start'],
		['end', 'Bottom end'],
		['center', 'Centre'],
	],
	drawer: [
		['end', 'End'],
		['start', 'Start'],
		['bottom', 'Bottom'],
		['top', 'Top'],
	],
	pill: [
		['bottom', 'Bottom'],
		['top', 'Top'],
	],
};

export const EDGE_STYLES: readonly (readonly [EdgeStyle, string])[] = [
	['inset', 'Inset'],
	['flush', 'Flush'],
];

/** The engine's own default: a Card in the `start` corner, not blocking */
export const DEFAULT_LAYOUT: Layout = {
	block: false,
	close: false,
	edgeStyle: 'inset',
	position: 'start',
	type: 'card',
};

const positionsOf = (type: ContainerType) => POSITIONS[type];

/** Keeps `position` when the new container has it, else takes its first */
export const withType = (layout: Layout, type: ContainerType): Layout => ({
	...layout,
	position: positionsOf(type).some(([id]) => id === layout.position)
		? layout.position
		: (positionsOf(type)[0]?.[0] ?? 'start'),
	type,
});

export const toContainer = function toContainer(layout: Layout): Container {
	switch (layout.type) {
		case 'banner':
			return {
				edge: layout.position === 'top' ? 'top' : 'bottom',
				type: 'banner',
			};
		case 'pill':
			return {
				edge: layout.position === 'top' ? 'top' : 'bottom',
				type: 'pill',
			};
		case 'drawer':
			return {
				side: layout.position as 'top' | 'bottom' | 'start' | 'end',
				type: 'drawer',
			};
		default:
			return {
				position: layout.position as 'start' | 'end' | 'center',
				type: 'card',
			};
	}
};

/** A centred Card, which always asks to block the page */
export const centred = (layout: Layout): boolean =>
	layout.type === 'card' && layout.position === 'center';

/** Cards and Pills are always inset (never flush to viewport edges). */
export const alwaysInset = (layout: Layout): boolean =>
	layout.type === 'card' || layout.type === 'pill';

/** A centred Card always blocks; the SDK says so in the console otherwise */
export const blocksPage = (layout: Layout): boolean =>
	layout.block || centred(layout);

/** Reads `layout`, `at`, `edge`, `block` and `close` from a query or hash */
export const readLayout = function readLayout(params: URLSearchParams): Layout {
	const raw = params.get('layout');
	// Accept 'bar' as a friendly alias for 'banner'
	const normalised = raw === 'bar' ? 'banner' : raw;
	const type =
		CONTAINER_TYPES.find(([id]) => id === normalised)?.[0] ??
		DEFAULT_LAYOUT.type;
	const at = params.get('at');
	const position = positionsOf(type).some(([id]) => id === at)
		? (at ?? '')
		: (positionsOf(type)[0]?.[0] ?? 'start');
	return {
		block: params.get('block') === '1',
		close: params.get('close') === '1',
		edgeStyle: params.get('edge') === 'flush' ? 'flush' : 'inset',
		position,
		type,
	};
};

export const layoutParams = (layout: Layout): Record<string, string> => ({
	at: layout.position,
	block: layout.block ? '1' : '0',
	close: layout.close ? '1' : '0',
	edge: layout.edgeStyle,
	layout: layout.type,
});

export const presentationOf = (layout: Layout) => ({
	block: blocksPage(layout) || undefined,
	close: layout.close || undefined,
	container: toContainer(layout),
	edgeStyle: layout.edgeStyle,
});
