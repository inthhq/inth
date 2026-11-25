'use client';

import {
	actionAppearanceFromTheme,
	resolveConsentPresentation,
} from '@inth/sdk/engine';
import type {
	ConsentPresentation,
	PresentationAction,
	ResolvedConsentPresentation,
} from '@inth/sdk/engine';
import { useCallback, useContext, useEffect, useMemo } from 'react';

import { useSessionSurface } from '../context/session-surface-context';
import { GlobalThemeContext } from '../context/theme-context';
import { useConsentSaveAction } from '../draft-context';
import {
	useActiveUI,
	useDismissNotice,
	usePolicyRule,
	useResolvedPresentation,
	useSetActiveUI,
} from '../hooks';
import { useTheme } from '../hooks/use-theme';

/** Replaced by the app's bundler; see the diagnostics effect below. */
declare const process: { env: { NODE_ENV?: string } };

export type HeadlessConsentSurface = 'banner' | 'dialog';
export type HeadlessConsentSurfaceAction = PresentationAction;
export type HeadlessConsentWriteAction = 'accept' | 'reject' | 'save';
export type HeadlessConsentBannerAction = PresentationAction;
export type HeadlessConsentDialogAction = PresentationAction;

export interface HeadlessConsentSurfaceState<
	Action extends string = PresentationAction,
> extends Omit<
	ResolvedConsentPresentation,
	'allowedActions' | 'orderedActions' | 'actionGroups' | 'primaryActions'
> {
	allowedActions: Action[];
	orderedActions: Action[];
	actionGroups: Action[][];
	primaryActions: Action[];
	isVisible: boolean;
}
export type HeadlessConsentBannerState = HeadlessConsentSurfaceState;
export type HeadlessConsentDialogState = HeadlessConsentSurfaceState;

/** No footer: the banner is not open. */
const NO_ACTIONS: {
	actionGroups: PresentationAction[][];
	orderedActions: PresentationAction[];
	primaryActions: PresentationAction[];
} = { actionGroups: [], orderedActions: [], primaryActions: [] };

/** Resolve required controls with optional component-level presentation. */
export const useHeadlessConsentUI = function useHeadlessConsentUI(
	overrides?: ConsentPresentation
) {
	const activeUI = useActiveUI();
	const policy = usePolicyRule();
	const configuredPresentation = useResolvedPresentation();
	const globalTheme = useContext(GlobalThemeContext);
	const presentation = useMemo(
		() => ({
			preferences: {
				scrollLock: globalTheme.scrollLock,
				trapFocus: globalTheme.trapFocus,
				...configuredPresentation?.preferences,
			},
			prompt: {
				scrollLock: globalTheme.scrollLock,
				trapFocus: globalTheme.trapFocus,
				...configuredPresentation?.prompt,
			},
		}),
		[configuredPresentation, globalTheme.scrollLock, globalTheme.trapFocus]
	);
	const { theme } = useTheme();
	const appearance = useMemo(() => actionAppearanceFromTheme(theme), [theme]);
	const saveConsents = useConsentSaveAction();
	const dismissNotice = useDismissNotice();
	const setActiveUI = useSetActiveUI();
	// Contract 2: the envelope decides the actions and container (§4.2).
	const session = useSessionSurface();
	const banner = useMemo(
		() => ({
			...resolveConsentPresentation({
				actionAppearance: appearance,
				override: {
					...session?.layout,
					...(session ? { blocking: session.blocking } : undefined),
					...Object.fromEntries(
						Object.entries(overrides?.prompt ?? {}).filter(
							([, value]) => value !== undefined
						)
					),
				},
				policy,
				presentation,
				surface: 'prompt',
			}),
			...(session ? (session.first ?? NO_ACTIONS) : undefined),
			isVisible: session
				? session.banner !== null && activeUI !== 'dialog'
				: activeUI === 'banner',
		}),
		[policy, presentation, overrides?.prompt, activeUI, appearance, session]
	);
	const dialog = useMemo(
		() => ({
			...resolveConsentPresentation({
				actionAppearance: appearance,
				override: overrides?.preferences,
				policy,
				presentation,
				surface: 'preferences',
			}),
			...session?.settings,
			isVisible: activeUI === 'dialog',
		}),
		[
			policy,
			presentation,
			overrides?.preferences,
			activeUI,
			appearance,
			session,
		]
	);
	useEffect(() => {
		// `globalThis.process` would hide this from the bundler's replacement
		// and print the diagnostics in production.
		if (process.env.NODE_ENV === 'production') {
			return;
		}
		for (const diagnostic of [...banner.diagnostics, ...dialog.diagnostics]) {
			console.warn(
				`inth presentation: ${diagnostic.message}`,
				diagnostic.actions
			);
		}
	}, [banner.diagnostics, dialog.diagnostics]);
	const openBanner = useCallback(() => setActiveUI('banner'), [setActiveUI]);
	const openDialog = useCallback(() => setActiveUI('dialog'), [setActiveUI]);
	const closeUI = useCallback(() => setActiveUI('none'), [setActiveUI]);
	const performAction = useCallback(
		(action: PresentationAction) => {
			if (session) {
				// A headless banner or dialog records `custom-ui` (§10.10).
				const actions =
					activeUI === 'dialog'
						? session.actions
						: (session.banner?.actions ?? session.actions);
				return actions.as('custom-ui').act(action, session.host);
			}
			switch (action) {
				case 'accept':
					return saveConsents('all');
				case 'reject':
					return saveConsents('none');
				case 'save':
					return saveConsents();
				case 'dismiss':
					return dismissNotice();
				case 'customize':
					return setActiveUI('dialog');
				default:
					return undefined;
			}
		},
		[saveConsents, dismissNotice, setActiveUI, session, activeUI]
	);
	return {
		activeUI,
		banner,
		closeUI,
		dialog,
		openBanner,
		openDialog,
		performAction,
		performBannerAction: performAction,
		performDialogAction: performAction,
		saveCustomPreferences: saveConsents,
	};
};
