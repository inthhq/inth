/**
 * Fits the stock consent UI to the sandbox's pages through the SDK's own
 * customer hook, `InthProvider`'s `components` slots, without changing the
 * SDK. Merges cleanly with any selected design's own `components` slots.
 */
import type { InthProviderProps } from '@inth/react';
import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';

import type { Layout } from './layout';

type Components = NonNullable<
	NonNullable<InthProviderProps['options']>['components']
>;

type SlotProps = NonNullable<NonNullable<Components['banner']>['root']>;

const mergeSlot = (
	base?: SlotProps,
	extra?: SlotProps
): SlotProps | undefined => {
	if (!base) {
		return extra;
	}
	if (!extra) {
		return base;
	}
	return {
		...base,
		...extra,
		className:
			[base.className, extra.className].filter(Boolean).join(' ') || undefined,
		style:
			base.style || extra.style ? { ...base.style, ...extra.style } : undefined,
	};
};

/**
 * Where the SDK's pinned required-links bar ends, in px from the top of
 * the viewport (0 when there is none, or when it sits at the bottom), so
 * the page and a top prompt can start below it at any width.
 */
export const usePinnedLinksBottom = function usePinnedLinksBottom(): {
	bottom: number;
	height: number;
} {
	const [bottom, setBottom] = useState(0);
	const [height, setHeight] = useState(0);
	useEffect(() => {
		let observed: Element | null = null;
		const measure = () => {
			const rect = observed?.getBoundingClientRect();
			setBottom(rect && rect.top < window.innerHeight / 2 ? rect.bottom : 0);
			setHeight(rect?.height ?? 0);
		};
		const resize = new ResizeObserver(measure);
		const moves = new MutationObserver(measure);
		const find = () => {
			const bar = document.querySelector(
				'[data-testid="consent-persistent-links"]'
			);
			if (bar !== observed) {
				if (observed) {
					resize.unobserve(observed);
				}
				observed = bar;
				moves.disconnect();
				if (bar) {
					resize.observe(bar);
					moves.observe(bar, { attributes: true });
				}
				measure();
			}
		};
		find();
		const mutations = new MutationObserver(find);
		mutations.observe(document.body, { childList: true, subtree: true });
		window.addEventListener('resize', measure);
		return () => {
			mutations.disconnect();
			moves.disconnect();
			resize.disconnect();
			window.removeEventListener('resize', measure);
		};
	}, []);
	return { bottom, height };
};

export const useSdkComponents = function useSdkComponents(
	layout: Layout,
	linksBottom: number,
	designComponents?: Components
): Components {
	const atTop =
		(layout.type === 'banner' ||
			layout.type === 'pill' ||
			layout.type === 'drawer') &&
		layout.position === 'top';
	const side =
		layout.type === 'drawer' &&
		(layout.position === 'start' || layout.position === 'end');
	return useMemo(() => {
		const fitBanner: NonNullable<Components['banner']> = {
			footer: { className: 'sandbox-sdk-footer' },
		};
		if (atTop && linksBottom > 0) {
			fitBanner.root = {
				style: {
					maxHeight: `calc(100dvh - ${linksBottom}px)`,
					overflowY: 'auto',
					top: linksBottom,
				},
			};
		} else if (side && linksBottom > 0) {
			fitBanner.root = {
				className: 'sandbox-sdk-side-drawer',
				style: {
					'--sandbox-links-bottom': `${linksBottom}px`,
				} as CSSProperties,
			};
		}

		if (!designComponents) {
			return { banner: fitBanner };
		}

		const designBanner = designComponents.banner;
		return {
			...designComponents,
			banner: {
				...designBanner,
				footer: mergeSlot(
					fitBanner.footer as SlotProps | undefined,
					designBanner?.footer as SlotProps | undefined
				),
				root: mergeSlot(
					fitBanner.root as SlotProps | undefined,
					designBanner?.root as SlotProps | undefined
				),
			},
		};
	}, [atTop, side, linksBottom, designComponents]);
};
