'use client';

import type {
	ConsentPresentation,
	PresentationAction,
	ResolvedConsentPresentation,
} from '@inth/sdk/engine';
import { useCallback, useMemo } from 'react';

import { useSessionSurface } from '../context/session-surface-context';
import { useConsentSaveAction } from '../draft-context';
import { useActiveUI, useDismissNotice, useSetActiveUI } from '../hooks';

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

const EMPTY_ACTIONS: PresentationAction[] = [];
const EMPTY_GROUPS: PresentationAction[][] = [];
const EMPTY_DIAGNOSTICS: ResolvedConsentPresentation['diagnostics'] = [];
const EMPTY_RIGHTS: ResolvedConsentPresentation['rights'] = [];
const EMPTY_PREF_CONTROLS: ResolvedConsentPresentation['preferenceControls'] =
	[];

/** Resolve required controls from the policies session envelope. */
export const useHeadlessConsentUI = function useHeadlessConsentUI(
	_overrides?: ConsentPresentation
) {
	const activeUI = useActiveUI();
	const saveConsents = useConsentSaveAction();
	const dismissNotice = useDismissNotice();
	const setActiveUI = useSetActiveUI();
	const session = useSessionSurface();

	const banner = useMemo<HeadlessConsentBannerState>(() => {
		const first = session?.first;
		const ordered = first?.orderedActions ?? EMPTY_ACTIONS;
		return {
			actionGroups: first?.actionGroups ?? EMPTY_GROUPS,
			allowedActions: ordered,
			blocking: session?.blocking ?? false,
			buttonWidth: 'fill',
			container: (session?.layout ??
				null) as ResolvedConsentPresentation['container'],
			diagnostics: EMPTY_DIAGNOSTICS,
			direction: 'row',
			equivalentActions: EMPTY_GROUPS,
			isVisible:
				session !== null && session.banner !== null && activeUI !== 'dialog',
			optOutLink: 'do-not-sell',
			orderedActions: ordered,
			preferenceControls: EMPTY_PREF_CONTROLS,
			primaryActions: first?.primaryActions ?? EMPTY_ACTIONS,
			requiredActions: ordered,
			rights: EMPTY_RIGHTS,
			shouldFillActions: false,
			uiProfile: 'balanced',
		};
	}, [session, activeUI]);

	const dialog = useMemo<HeadlessConsentDialogState>(() => {
		const settings = session?.settings;
		const ordered = settings?.orderedActions ?? EMPTY_ACTIONS;
		return {
			actionGroups: settings?.actionGroups ?? EMPTY_GROUPS,
			allowedActions: ordered,
			blocking: false,
			buttonWidth: 'fill',
			container: null,
			diagnostics: EMPTY_DIAGNOSTICS,
			direction: 'row',
			equivalentActions: EMPTY_GROUPS,
			isVisible: activeUI === 'dialog',
			optOutLink: 'do-not-sell',
			orderedActions: ordered,
			preferenceControls: EMPTY_PREF_CONTROLS,
			primaryActions: settings?.primaryActions ?? EMPTY_ACTIONS,
			requiredActions: ordered,
			rights: EMPTY_RIGHTS,
			shouldFillActions: false,
			uiProfile: 'balanced',
		};
	}, [session, activeUI]);

	const openBanner = useCallback(() => setActiveUI('banner'), [setActiveUI]);
	const openDialog = useCallback(() => setActiveUI('dialog'), [setActiveUI]);
	const closeUI = useCallback(() => setActiveUI('none'), [setActiveUI]);
	const performAction = useCallback(
		(action: PresentationAction) => {
			if (session) {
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
