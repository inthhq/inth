'use client';

/**
 * Contract 2 takes every word a stock component shows from the policy
 * pack's wording (impl/sdk.md §5): host text props and the SDK's own copy
 * never replace it. These helpers keep that rule in one place for the stock
 * components, which also render contract 1, so they import nothing from
 * the session's renderers.
 */

import type { LegalLinks } from '@inth/sdk/engine';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';
import { createElement, Fragment, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';

import type { SessionSurface } from './session-surface-context';

/** Replaced by the app's bundler. */
declare const process: { env: { NODE_ENV?: string } };

const warned = new Set<string>();

/**
 * Reports, once per component and prop, host text passed to a stock
 * component under a contract-2 session: a warning in development, ignored
 * either way. The project's `wording` is where a site changes the pack's
 * words.
 */
export const ignoreHostText = function ignoreHostText(
	component: string,
	props: Readonly<Record<string, unknown>>
): void {
	if (process.env.NODE_ENV === 'production') {
		return;
	}
	for (const [prop, value] of Object.entries(props)) {
		const key = `${component}:${prop}`;
		if (value === undefined || value === null || warned.has(key)) {
			continue;
		}
		warned.add(key);
		console.warn(
			`[inth] ${component}'s \`${prop}\` is ignored under a contract-2 session: every word comes from the policy pack. Change it with the project's wording instead.`
		);
	}
};

/** The pack slot each legal link the stock UI shows reads its label from. */
const LEGAL_LINK_SLOTS: Partial<Record<keyof LegalLinks, SurfaceSlot>> = {
	cookiePolicy: 'link.cookie-policy',
	privacyPolicy: 'link.privacy-policy',
};

/**
 * The legal links `keys` names, labelled from the pack. Each opens the URL
 * the session's `/init` gives (`legalLinks`), else the host's. A link the
 * pack has no slot for, or with no URL, does not show, and a host `label`
 * is ignored.
 */
export const sessionLegalLinkEntries = function sessionLegalLinkEntries(
	surface: SessionSurface,
	links: LegalLinks | undefined,
	keys: readonly (keyof LegalLinks)[] | null | undefined
): LegalLinkEntry[] {
	if (!keys) {
		return [];
	}
	const urls: Readonly<Record<string, string>> =
		surface.session.view?.legalLinks ?? {};
	const shown = keys.filter((key) => LEGAL_LINK_SLOTS[key] !== undefined);
	const unlabelled = Object.fromEntries(
		shown.map((key) => [
			key,
			{
				...links?.[key],
				href: urls[key] ?? links?.[key]?.href,
				label: undefined,
			},
		])
	) as LegalLinks;
	const labels = Object.fromEntries(
		shown.map((key) => [
			key,
			surface.text.ui(LEGAL_LINK_SLOTS[key] as SurfaceSlot),
		])
	);
	return resolveLegalLinkEntries(unlabelled, shown, labels);
};

/**
 * What a stock link renders under contract 2: the pack's `label`, after
 * `before` (an icon) when there is one. With `asChild`, the host's element keeps its
 * markup and its text becomes the pack's; other host `children` are
 * ignored, with one development warning.
 */
export const packChildren = function packChildren(
	component: string,
	children: ReactNode,
	asChild: boolean | undefined,
	label: ReactNode,
	before?: ReactNode
): ReactNode {
	if (asChild && isValidElement<{ children?: ReactNode }>(children)) {
		const child = children as ReactElement<{ children?: ReactNode }>;
		return createElement(
			child.type,
			{ ...child.props, key: child.key },
			before,
			label
		);
	}
	ignoreHostText(component, { children });
	return before ? createElement(Fragment, null, before, label) : label;
};
