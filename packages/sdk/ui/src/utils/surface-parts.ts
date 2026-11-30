/**
 * Shared UI surface constants, test-id builders, focus-blocking helpers,
 * equal-weight action appearance, and session legal-link resolution shared
 * across the browser client and every framework package.
 *
 * @packageDocumentation
 */

import type { ConsentPresentation, LegalLinks } from '@inth/sdk-core';

import { resolveActionAppearance } from '../theme';
import type { ConsentActionKey, Theme } from '../theme';
import { CONTROL_ATTRIBUTE } from './envelope-binding';
import type { SurfaceHost } from './envelope-controller';
import { SESSION_CLASSES } from './envelope-styles';
import type { SurfaceActions, SurfaceText } from './envelope-surface';
import { resolveLegalLinkEntries } from './legal-links';
import type { LegalLinkEntry } from './legal-links';
import type { SurfaceSlot } from './surface-slots';

/** Surface names accepted by {@link rightsRowTestIds}. */
export type RightsRowSurface = 'consent-banner' | 'consent-dialog';

/** Test ids of a rights row and its two-step lift confirmation. */
export interface RightsRowTestIds {
	readonly allow: string;
	readonly confirm: string;
	readonly confirmAllow: string;
	readonly confirmCancel: string;
	readonly protect: string;
	readonly row: string;
}

/** Build the test ids for a rights row on `surface`. */
export const rightsRowTestIds = function rightsRowTestIds(
	surface: RightsRowSurface,
	right: string
): RightsRowTestIds {
	return {
		allow: `${surface}-right-option-${right}-allow`,
		confirm: `${surface}-confirm`,
		confirmAllow: `${surface}-confirm-allow`,
		confirmCancel: `${surface}-confirm-cancel`,
		protect: `${surface}-right-option-${right}-protect`,
		row: `${surface}-rights-row-${right}`,
	};
};

/** The opener key for a category's vendor trigger, where focus returns. */
export const vendorOpenerKey = (category: string): string =>
	`vendors:${category}`;

/** Prefix for phone vendor sheet identifiers. */
export const VENDOR_SHEET_PREFIX = 'vendors:';

/**
 * Whether a click on a row's text should toggle its switch: not on a link or
 * interactive control, nor while the visitor selected text.
 */
export const isToggleClick = function isToggleClick(
	event: Event,
	row?: Element | null
): boolean {
	const target = event.target as Element | null;
	if (target?.closest('a, button, input')) {
		return false;
	}
	const container = row ?? (event.currentTarget as Element | null);
	const root = container?.getRootNode?.();
	let selection: Selection | null | undefined;
	if (
		root &&
		'getSelection' in root &&
		typeof (root as ShadowRoot & { getSelection?: () => Selection | null })
			.getSelection === 'function'
	) {
		selection = (
			root as ShadowRoot & { getSelection: () => Selection | null }
		).getSelection();
	} else {
		selection = container?.ownerDocument?.getSelection?.();
	}
	return !selection || selection.isCollapsed;
};

/** How long a closing prompt animates out. */
export const EXIT_MS = 160;
/** How long a closing nested sheet animates out. */
export const SHEET_EXIT_MS = 160;
/** How long the dialog's "Saved" cue stays visible. */
export const CUE_MS = 1700;
/** Frames to wait for a returning banner before restoring focus to it. */
export const BANNER_RETURN_FRAMES = 4;
/** Longest wait for an opening prompt panel before revealing. */
export const OPEN_WAIT_MS = 200;
/** Longest time a pending choice holds the prompt before clearing. */
export const CHOICE_LIMIT_MS = 4000;

/** Default legal-link keys rendered on a consent card. */
export const CARD_LINKS = ['privacyPolicy', 'cookiePolicy'] as const;

/** Fallback focus targets when a surface closes and its opener is gone. */
export const RETURN_TARGETS: readonly string[] = Object.freeze([
	'[data-testid="privacy-choices-link"]:not([hidden])',
	'[data-testid="consent-dialog-trigger"]',
	'[data-testid="consent-dialog-link"]',
	`[${CONTROL_ATTRIBUTE}="links:settings"]`,
]);

/** Inert {@link SurfaceHost} for surfaces that close settings internally. */
export const NO_SURFACE_HOST: SurfaceHost = Object.freeze({
	closeSettings: () => undefined,
	openSettings: () => undefined,
});

/** The `data-action` the banner's pre-hydration script replays per button action. */
export const EARLY_TAP_ACTIONS: Readonly<Partial<Record<string, string>>> =
	Object.freeze({
		'accept-consent': 'accept',
		'dismiss-notice': 'dismiss',
		'open-consent-dialog': 'customize',
		'reject-consent': 'reject',
	});

/** The scroll and focus options a surface or provider can set. */
export interface FocusBlockingOptions {
	readonly scrollLock?: boolean;
	readonly trapFocus?: boolean;
}

/** Combine `scrollLock` and `trapFocus` into one blocking boolean. */
export const fromFocusOptions = function fromFocusOptions(
	options: FocusBlockingOptions
): boolean | undefined {
	return options.scrollLock === false || options.trapFocus === false
		? false
		: (options.scrollLock ?? options.trapFocus);
};

/**
 * Resolve surface blocking from `scrollLock` / `trapFocus` props and provider
 * defaults. An explicit `presentation.prompt.blockUntilChoice` or
 * `presentation.preferences.blocking` wins and returns `undefined` so the
 * presentation controls blocking directly.
 */
export const resolveFocusBlocking = function resolveFocusBlocking(
	surface: 'prompt' | 'preferences',
	presentation: ConsentPresentation | undefined,
	local: FocusBlockingOptions,
	provider: FocusBlockingOptions
): boolean | undefined {
	const explicit =
		surface === 'prompt'
			? presentation?.prompt?.blockUntilChoice
			: presentation?.preferences?.blocking;
	if (explicit !== undefined) {
		return undefined;
	}
	return fromFocusOptions(local) ?? fromFocusOptions(provider);
};

/** The policy wording slot each legal link reads its label from. */
export const LEGAL_LINK_SLOTS: Readonly<
	Partial<Record<keyof LegalLinks, SurfaceSlot>>
> = Object.freeze({
	cookiePolicy: 'link.cookie-policy',
	privacyPolicy: 'link.privacy-policy',
});

/**
 * Resolve the legal links `keys` names under a policies session: labelled from
 * the policy wording (`link.*`) at the session's URLs, falling back to host
 * URLs. Host-supplied labels are ignored.
 */
export const sessionLegalLinkEntries = function sessionLegalLinkEntries(
	links: LegalLinks | undefined,
	keys: readonly (keyof LegalLinks)[] | null | undefined,
	text: Pick<SurfaceText, 'ui'>,
	sessionUrls: Readonly<Record<string, string>> = {}
): LegalLinkEntry[] {
	if (!keys) {
		return [];
	}
	const shown = keys.filter((key) => LEGAL_LINK_SLOTS[key] !== undefined);
	const unlabelled = Object.fromEntries(
		shown.map((key) => [
			key,
			{
				...links?.[key],
				href: sessionUrls[key] ?? links?.[key]?.href,
				label: undefined,
			},
		])
	) as LegalLinks;
	const labels = Object.fromEntries(
		shown.map((key) => [key, text.ui(LEGAL_LINK_SLOTS[key] as SurfaceSlot)])
	);
	return resolveLegalLinkEntries(unlabelled, shown, labels);
};

/** Shared styling and group class for a `weight: 'equal'` action group. */
export interface EqualWeight {
	/** The class that sizes a group holding equal actions alike. */
	readonly groupClass: (group: readonly string[]) => string | undefined;
	/** The variant and mode every equal action renders with. */
	readonly shared: (action: string) =>
		| {
				readonly mode: ReturnType<typeof resolveActionAppearance>['mode'];
				readonly variant: 'primary' | 'neutral';
		  }
		| undefined;
}

/** Resolve the lead action's appearance for every action of a `weight: 'equal'` group. */
export const equalWeight = function equalWeight(
	actions: Pick<SurfaceActions, 'equal' | 'primaryActions'> | null | undefined,
	theme: Theme | undefined
): EqualWeight {
	const equal: readonly string[] = actions?.equal ?? [];
	// Prefer a non-accept action as lead so `emphasis: 'accept'` never elevates
	// an equal-weight group even if an envelope lists `accept` first.
	const lead = equal.find((action) => action !== 'accept') ?? equal[0];
	if (lead === undefined) {
		return { groupClass: () => undefined, shared: () => undefined };
	}
	const appearance = resolveActionAppearance(
		theme,
		lead as ConsentActionKey,
		actions?.primaryActions.includes(lead as never) ?? false
	);
	const look = {
		mode: appearance.mode,
		variant:
			appearance.variant === 'primary'
				? ('primary' as const)
				: ('neutral' as const),
	};
	return {
		groupClass: (group) =>
			group.some((action) => equal.includes(action))
				? SESSION_CLASSES.equalWeight
				: undefined,
		shared: (action) => (equal.includes(action) ? look : undefined),
	};
};
