'use client';

/**
 * The consent dialog ("Your Privacy Choices"): one column whose body is the
 * only scroller, the statutory rights on its first view, the receipt, and
 * Preferences; in the EU, the cookie categories and a staged Save. On
 * phone, Preferences and EU vendor lists open as nested sheets, at most
 * two layers; desktop uses accordions only.
 */

import { MAIN_LAYER } from '@inth/sdk/engine';
import type { AllConsentNames } from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { announcementText } from '@inth/sdk/surface-state';
import {
	attachBackdropGuard,
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import {
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';

import { usePhoneLayout } from '~/components/parts/use-phone-layout';
import { useSurfaceSession } from '~/components/parts/use-surface-session';
import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import {
	LegalLinkNewTabCue,
	useLegalLinksConfig,
	useOpensInNewTab,
} from '~/components/shared/primitives/legal-links/inline-legal-links';
import type { InlineLegalLinksProps } from '~/components/shared/primitives/legal-links/inline-legal-links';
import { CloseIcon } from '~/components/shared/ui/close-icon';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { sessionLegalLinkEntries } from '~/context/session-text';
import { LocalThemeContext } from '~/context/theme-context';
import { useModel, useSnapshot } from '~/hooks';
import {
	matchesSessionModels,
	toSessionSource,
} from '~/hooks/session-model-match.model';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useReducedMotion } from '~/hooks/use-reduced-motion';
import { useTheme } from '~/hooks/use-theme';
import {
	SessionCategoryGroup,
	SessionRightsRows,
} from '~/session/privacy-choices-parts';
import type { ReactSlotProps } from '~/types/react-slots.model';
import { useKernel } from '~/use-kernel';
import { useUIConfig } from '~/use-ui-config';
import { inertProps } from '~/utils/inert-props';
import { getSlotProps, mergeSlotProps } from '~/utils/merge-slot-props';

import { SurfaceStyles, useSurfaceSheetsReady } from '../shared/surface-styles';
import { DIALOG_SHEETS } from './dialog-sheets';

/** A `components` part, with the `noStyle` a `theme.slots` entry adds. */
type SlotWithNoStyle = (ReactSlotProps & { noStyle?: boolean }) | undefined;

/** The "Saved" cue stays this long, on a timer, not an animation (MOT-03). */
const CUE_MS = 1700;
/** A closing sheet animates out this long, inert (NEST-03). */
const SHEET_EXIT_MS = 160;
const VENDOR_SHEET_PREFIX = 'vendors:';

/** Props for the dialog body the lazy `ConsentDialog` renders. */
export interface ConsentDialogBodyProps {
	noStyle?: boolean;
	disableAnimation?: boolean;
	/**
	 * Control the open state. `true` asks the consent manager to show the
	 * dialog, so the banner leaves and sheets, Escape and the receipt work
	 * as for any open dialog; Close and Escape then close it through the
	 * consent manager, and `open` must turn `false` and back to `true` to
	 * ask again. `false` hides it whatever the consent manager shows, and
	 * turning it `false` while the dialog shows closes it through the
	 * consent manager, as Close does.
	 * Omitted, it follows `activeUI === 'dialog'`.
	 */
	open?: boolean;
	models?: string[];
	uiSource?: string;
	/**
	 * Which legal link the footer may show: the Cookie Policy for the EU,
	 * the Privacy Policy for the US. `undefined` shows it, `null` hides it,
	 * and a list shows it only when its key is in the list.
	 */
	legalLinks?: InlineLegalLinksProps['links'];
	/**
	 * Ref owned by a parent that survives normal dialog closure (`LazyConsentDialog`)
	 * so deferred focus restoration completes after `ConsentDialogBody` unmounts,
	 * while still cancelling if that owner unmounts.
	 * @internal
	 */
	focusCleanupRef?: { current: (() => void) | null };
}

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const Check = () => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2.5"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M20 6 9 17l-5-5" />
	</svg>
);

/**
 * A layer's own `role="status"` region (SR-01). It shows only messages
 * the layer made, and none while it closes (SR-02).
 */
const useLayerStatus = function useLayerStatus(
	ref: RefObject<HTMLElement | null>,
	text: string
): void {
	const region = useRef<LiveRegion | null>(null);
	useBrowserLayoutEffect(() => {
		if (!ref.current) {
			return;
		}
		const controller = attachLiveRegion(ref.current);
		region.current = controller;
		return () => {
			controller();
			region.current = null;
		};
	}, [ref]);
	useBrowserLayoutEffect(() => {
		region.current?.render(text);
	}, [text]);
};

/** The "Saved" cue beside Done, replayed on every change (SR-07, MOT-03). */
const useSavedCue = function useSavedCue(): [number, () => void] {
	const [shown, setShown] = useState(0);
	const count = useRef(0);
	useEffect(() => {
		if (shown === 0) {
			return;
		}
		const timer = setTimeout(() => setShown(0), CUE_MS);
		return () => clearTimeout(timer);
	}, [shown]);
	return [
		shown,
		useCallback(() => {
			count.current += 1;
			setShown(count.current);
		}, []),
	];
};

interface DoneProps {
	cue: number;
	label: string;
	cueLabel: string;
	noStyle?: boolean;
	testId: 'consent-dialog-done' | 'consent-dialog-sheet-done';
	onClick: () => void;
}

/**
 * Done, which closes and commits nothing (LAW-04). Its label never changes
 * (SR-07): on desktop the cue sits beside it, absolutely placed so Done
 * never moves (MOT-04); on phone a check slides in before the label. The
 * cue's slot is always there, so Done keeps its node and focus (FOC-06).
 */
const DoneButton = ({
	cue,
	label,
	cueLabel,
	noStyle,
	testId,
	onClick,
}: DoneProps) => (
	<>
		<span
			className={cx(noStyle, styles.cueSlot)}
			aria-hidden="true"
		>
			{cue > 0 ? (
				<span
					key={cue}
					className={cx(noStyle, styles.savedCue)}
					data-testid="consent-dialog-saved-cue"
				>
					<Check />
					{cueLabel}
				</span>
			) : null}
		</span>
		<ConsentButton
			action="custom-consent"
			performDefaultAction={false}
			isPrimary
			slotKey="dialog.doneButton"
			baseClassName={noStyle ? undefined : styles.done}
			data-cue={cue > 0 ? 'true' : undefined}
			data-testid={testId}
			onClick={onClick}
		>
			<span
				className={cx(noStyle, styles.doneCheck)}
				aria-hidden="true"
			>
				<Check />
			</span>
			{label}
		</ConsentButton>
	</>
);

interface LayerProps {
	layerRef: RefObject<HTMLElement | null>;
	titleRef: RefObject<HTMLHeadingElement | null>;
	bodyRef?: RefObject<HTMLDivElement | null>;
	idPrefix: string;
	title: string;
	intro: ReactNode;
	closeLabel: string;
	onClose: () => void;
	footer: ReactNode;
	status: string;
	nested: boolean;
	top: boolean;
	closing?: boolean;
	depth: number;
	eu: boolean;
	sheetId?: string;
	noStyle?: boolean;
	children: ReactNode;
}

/**
 * One card: the main dialog or a phone sheet. Only the top layer is modal;
 * a covered parent is inert, dims and steps back (NEST-03).
 */
// oxlint-disable-next-line complexity -- One card's attributes, main or sheet, read together.
const Layer = ({
	layerRef,
	titleRef,
	bodyRef,
	idPrefix,
	title,
	intro,
	closeLabel,
	onClose,
	footer,
	status,
	nested,
	top,
	closing = false,
	depth,
	eu,
	sheetId,
	noStyle,
	children,
}: LayerProps) => {
	const { components } = useUIConfig();
	const statusRef = useRef<HTMLDivElement>(null);
	useLayerStatus(statusRef, top && !closing ? status : '');
	const titleId = `${idPrefix}-title`;
	const cardProps = mergeSlotProps(
		nested
			? getSlotProps(components, 'dialog.sheet')
			: getSlotProps(components, 'dialog.card'),
		{ baseClassName: styles.card, noStyle }
	);
	return (
		<section
			ref={layerRef}
			{...cardProps}
			// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Layers stack inside one backdrop and the top-layer trap; a native <dialog> brings its own top layer and Escape handling.
			role="dialog"
			aria-modal={top && !closing ? true : undefined}
			aria-labelledby={titleId}
			data-regime={eu ? 'eu' : 'us'}
			data-nested={nested ? 'true' : undefined}
			data-nested-open={depth > 0 ? '' : undefined}
			data-state={closing ? 'closed' : 'open'}
			data-sheet={sheetId}
			style={
				{
					...cardProps.style,
					'--consent-dialog-depth': depth,
				} as CSSProperties
			}
			// Only the top layer is exposed; a covered or closing one is not
			// reachable by keyboard or assistive technology (NEST-03).
			{...inertProps(!top || closing)}
			data-testid={nested ? 'consent-dialog-sheet' : 'consent-dialog-card'}
		>
			<header
				{...mergeSlotProps(getSlotProps(components, 'dialog.header'), {
					baseClassName: styles.header,
					noStyle,
				})}
				data-testid={nested ? undefined : 'consent-dialog-header'}
			>
				<div>
					<h2
						ref={titleRef}
						{...mergeSlotProps(getSlotProps(components, 'dialog.title'), {
							baseClassName: styles.title,
							noStyle,
						})}
						id={titleId}
						tabIndex={-1}
						data-testid={nested ? undefined : 'consent-dialog-title'}
					>
						{title}
					</h2>
					{intro ? (
						<p
							{...mergeSlotProps(
								getSlotProps(components, 'description.dialog'),
								{
									baseClassName: styles.intro,
									noStyle,
								}
							)}
							data-testid={nested ? undefined : 'consent-dialog-intro'}
						>
							{intro}
						</p>
					) : null}
				</div>
				<button
					type="button"
					className={cx(noStyle, styles.close)}
					aria-label={closeLabel}
					data-testid={
						nested ? 'consent-dialog-sheet-close' : 'consent-dialog-close'
					}
					onClick={onClose}
				>
					<CloseIcon />
				</button>
			</header>
			<div
				ref={bodyRef}
				{...mergeSlotProps(getSlotProps(components, 'dialog.content'), {
					baseClassName: [expandStyles.scroll, styles.body],
					noStyle,
				})}
				data-testid={nested ? undefined : 'consent-dialog-content'}
			>
				{children}
			</div>
			<footer
				{...mergeSlotProps(getSlotProps(components, 'dialog.footer'), {
					baseClassName: styles.footer,
					noStyle,
				})}
				data-testid={nested ? undefined : 'consent-dialog-footer'}
			>
				{footer}
			</footer>
			<div
				ref={statusRef}
				className={cx(noStyle, styles.visuallyHidden)}
				data-testid={nested ? undefined : 'consent-dialog-status'}
			/>
		</section>
	);
};

/** The stock test id of each settings action in the dialog's footer. */
const SESSION_ACTION_TEST_IDS: Partial<Record<SurfaceAction, string>> = {
	accept: 'consent-dialog-accept-all',
	reject: 'consent-dialog-reject-all',
	save: 'consent-dialog-save-button',
};

/**
 * Contract 2: the settings footer from the envelope (Reject, Accept, Save
 * as it orders them), each bound to the control it presses; a
 * `weight: 'equal'` group shares one look (§4.6).
 */
const SessionDialogActions = ({
	surface,
	noStyle,
	uiSource,
}: {
	surface: SessionSurface;
	noStyle?: boolean;
	uiSource?: string;
}) => {
	const { theme } = useTheme();
	const footer = surface.settings;
	if (!footer) {
		return null;
	}
	const { ActionButton } = surface.parts;
	const weight = surface.parts.equalWeight(footer, theme);
	const actions = surface.actions.as(toSessionSource(uiSource, 'dialog'));
	return (
		<div className={cx(noStyle, styles.footerActions)}>
			{footer.actionGroups.map((group) => {
				const buttons = group
					.filter((action) => SESSION_ACTION_TEST_IDS[action] !== undefined)
					.map((action) => (
						<ActionButton
							key={action}
							action={action}
							layer="settings"
							isPrimary={action === 'save'}
							look={
								weight.shared(action) ??
								(action === 'save'
									? undefined
									: { mode: 'stroke', variant: 'neutral' })
							}
							slotKey={action === 'save' ? 'dialog.saveButton' : undefined}
							// Enabled whenever pressing Save would record at least one act.
							disabled={action === 'save' ? !surface.canSave : undefined}
							data-testid={SESSION_ACTION_TEST_IDS[action]}
							onClick={() => actions.act(action, surface.host)}
						/>
					));
				const groupClass = weight.groupClass(group);
				return groupClass && buttons.length > 1 ? (
					<div
						key={group.join('-')}
						className={cx(noStyle, styles.footerActions, groupClass)}
					>
						{buttons}
					</div>
				) : (
					buttons
				);
			})}
		</div>
	);
};

/** Where focus goes when the dialog's opener is gone (FOC-03). */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

/** How many frames to wait for a returning banner, which may still be loading. */
const BANNER_RETURN_FRAMES = 60;

/** Focus the banner card once it renders again. */
const focusReturningBanner = function focusReturningBanner(): () => void {
	let frame = 0;
	let frames = 0;
	const attempt = () => {
		frame = 0;
		const card = document.querySelector<HTMLElement>(
			'[data-testid="consent-banner-card"]'
		);
		if (card) {
			card.focus({ preventScroll: true });
			return;
		}
		frames += 1;
		if (frames < BANNER_RETURN_FRAMES) {
			frame = requestAnimationFrame(attempt);
		}
	};
	frame = requestAnimationFrame(attempt);
	return () => {
		if (frame !== 0) {
			cancelAnimationFrame(frame);
			frame = 0;
		}
	};
};

/**
 * Focus a return target once it renders again. The floating trigger hides
 * while the dialog is open and comes back in the same commit that closes
 * it, after the dialog has already handed focus back (FOC-03). Stops if
 * anything else takes focus first.
 */
const focusReturnTargetOnceRendered =
	function focusReturnTargetOnceRendered(): () => void {
		let frame = 0;
		let frames = 0;
		const attempt = () => {
			frame = 0;
			const active = document.activeElement;
			if (active && active !== document.body) {
				return;
			}
			if (restoreFocus({ fallbacks: RETURN_TARGETS })) {
				return;
			}
			frames += 1;
			if (frames < BANNER_RETURN_FRAMES) {
				frame = requestAnimationFrame(attempt);
			}
		};
		frame = requestAnimationFrame(attempt);
		return () => {
			if (frame !== 0) {
				cancelAnimationFrame(frame);
				frame = 0;
			}
		};
	};

/** The sheet showing, kept while it animates out. */
interface ShownSheet {
	id: string;
	closing: boolean;
}

// oxlint-disable-next-line max-lines-per-function, complexity -- One component owns the dialog's layers, focus and keys so they stay in step.
const DialogContent = ({
	noStyle,
	disableAnimation,
	open: openProp,
	models,
	uiSource,
	legalLinks: allowedLegalLinks,
	focusCleanupRef,
}: ConsentDialogBodyProps) => {
	const kernel = useKernel();
	const snapshot = useSnapshot();
	const model = useModel();
	const { components } = useUIConfig();
	const { session, state } = useSurfaceSession();
	const envelope = useSessionSurface();
	const bindRef = envelope?.bindRef;
	const surfaceRef = useMemo(() => bindRef?.('surface'), [bindRef]);
	const sessionController = envelope?.controller;
	const confirmOpen = Boolean(envelope?.confirm);
	const phone = usePhoneLayout();
	const reducedMotion = useReducedMotion() || disableAnimation === true;
	const sheetsReady = useSurfaceSheetsReady(DIALOG_SHEETS, noStyle);
	const legalLinks = useLegalLinksConfig();
	const opensInNewTab = useOpensInNewTab();
	const [cue, showCue] = useSavedCue();
	const id = useId().replace(/:/gu, '');
	const prefix = `inth-dialog-${id}`;

	const backdropRef = useRef<HTMLDivElement>(null);
	const composedBackdropRef = useComposedRefs(backdropRef, surfaceRef);
	const mainRef = useRef<HTMLElement>(null);
	const mainTitleRef = useRef<HTMLHeadingElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);
	const sheetRef = useRef<HTMLElement>(null);
	const sheetTitleRef = useRef<HTMLHeadingElement>(null);
	const sheetBodyRef = useRef<HTMLDivElement>(null);
	const opener = useRef<Element | null>(null);
	const cancelBannerFocus = useRef<(() => void) | null>(null);
	const cancelReturnFocus = useRef<(() => void) | null>(null);
	const cancelPendingFocus = () => {
		cancelBannerFocus.current?.();
		cancelBannerFocus.current = null;
		cancelReturnFocus.current?.();
		cancelReturnFocus.current = null;
	};
	const syncOwnerFocusCleanup = () => {
		if (focusCleanupRef) {
			focusCleanupRef.current = cancelPendingFocus;
		}
	};
	const scheduleFocusReturningBanner = () => {
		cancelBannerFocus.current?.();
		cancelBannerFocus.current = focusReturningBanner();
		syncOwnerFocusCleanup();
	};
	const scheduleFocusReturnTarget = () => {
		cancelReturnFocus.current?.();
		cancelReturnFocus.current = focusReturnTargetOnceRendered();
		syncOwnerFocusCleanup();
	};

	const eu = envelope?.settings?.orderedActions.includes('save') === true;
	const activeUI = snapshot.activeUI ?? 'none';
	const manages =
		envelope?.envelope !== null &&
		envelope !== null &&
		matchesSessionModels(models, snapshot, model);
	const openRequested = useRef(false);
	const claimed = useRef(false);
	useBrowserLayoutEffect(() => {
		if (openProp !== true) {
			openRequested.current = false;
			return;
		}
		if (openRequested.current || !manages) {
			return;
		}
		openRequested.current = true;
		claimed.current = true;
		if (kernel.getSnapshot().activeUI !== 'dialog') {
			showConsentSurface(kernel, 'dialog');
		}
	}, [openProp, manages, kernel]);
	const open =
		openProp !== false && activeUI === 'dialog' && manages && sheetsReady;
	useBrowserLayoutEffect(() => {
		if (open) {
			claimed.current = true;
		}
		if (kernel.getSnapshot().activeUI !== 'dialog') {
			claimed.current = false;
			return;
		}
		if (openProp !== false || !claimed.current) {
			return;
		}
		claimed.current = false;
		showConsentSurface(kernel, 'none');
		if (kernel.getSnapshot().activeUI === 'banner') {
			scheduleFocusReturningBanner();
		}
	}, [open, openProp, activeUI, kernel]);
	const edgeStyle = envelope?.layout?.phone.edgeStyle ?? 'inset';

	const topSheet = state.sheets[state.sheets.length - 1] ?? null;
	const [shownSheet, setShownSheet] = useState<ShownSheet | null>(null);
	const exitsAtOnce = reducedMotion || !phone || !open;
	if (topSheet && (shownSheet?.id !== topSheet.id || shownSheet.closing)) {
		setShownSheet({ closing: false, id: topSheet.id });
	} else if (!topSheet && shownSheet && (exitsAtOnce || !shownSheet.closing)) {
		setShownSheet(exitsAtOnce ? null : { ...shownSheet, closing: true });
	}
	const exitingSheet = shownSheet?.closing ? shownSheet : null;
	useEffect(() => {
		if (!exitingSheet) {
			return;
		}
		const timer = setTimeout(
			() =>
				setShownSheet((current) => (current === exitingSheet ? null : current)),
			SHEET_EXIT_MS
		);
		return () => clearTimeout(timer);
	}, [exitingSheet]);

	useEffect(() => {
		if (!phone && state.sheets.length > 0) {
			session.popSheet();
		}
	}, [phone, state.sheets.length, session]);

	useBrowserLayoutEffect(() => {
		const backdrop = backdropRef.current;
		const main = mainRef.current;
		if (!(open && backdrop && main)) {
			return;
		}
		cancelBannerFocus.current?.();
		cancelBannerFocus.current = null;
		cancelReturnFocus.current?.();
		cancelReturnFocus.current = null;
		opener.current = deepActiveElement(document);
		const release = attachPageBlock(backdrop);
		const untrap = attachTopLayerTrap(main, {
			initialFocus: mainTitleRef.current,
			returnFocus: () => {
				const target = opener.current;
				opener.current = null;
				const bannerReturns = kernel.getSnapshot().activeUI === 'banner';
				if (bannerReturns) {
					scheduleFocusReturningBanner();
				}
				const returned = restoreFocus({
					fallbacks: RETURN_TARGETS,
					opener: target,
					root: main,
				});
				if (!(returned || bannerReturns)) {
					scheduleFocusReturnTarget();
				}
				return returned;
			},
		});
		return () => {
			release();
			untrap();
		};
	}, [open, kernel]);

	useBrowserLayoutEffect(
		() => () => {
			if (!focusCleanupRef) {
				cancelPendingFocus();
			}
		},
		[focusCleanupRef]
	);

	const sheetOpen = Boolean(shownSheet && !shownSheet.closing);
	useBrowserLayoutEffect(() => {
		const sheet = sheetRef.current;
		if (!(open && sheetOpen && sheet)) {
			return;
		}
		const { sheets } = session.getState();
		const openerKey = sheets[sheets.length - 1]?.opener ?? '';
		return attachTopLayerTrap(sheet, {
			initialFocus: sheetTitleRef.current,
			returnFocus: () =>
				mainRef.current?.querySelector<HTMLElement>(
					`[data-opener="${openerKey}"]`
				) ?? mainTitleRef.current,
		});
	}, [open, sheetOpen, session]);

	useBrowserLayoutEffect(() => {
		if (!open) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			if (
				confirmOpen &&
				sessionController &&
				session.getState().sheets.length === 0
			) {
				sessionController.cancelOptBackIn();
				event.preventDefault();
				return;
			}
			const outcome = session.escape({ blocking: true, focusInside: true });
			if (outcome !== 'ignore') {
				event.preventDefault();
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [open, session, confirmOpen, sessionController]);

	useEffect(() => {
		const backdrop = backdropRef.current;
		if (!(open && backdrop)) {
			return;
		}
		return attachBackdropGuard(backdrop, {
			isBackdrop: (target) =>
				session.getState().sheets.length > 0 &&
				!(sheetRef.current?.contains(target) ?? false),
			onBackdrop: () => {
				session.popSheet();
			},
		});
	}, [open, session]);

	useEffect(() => {
		const body = bodyRef.current;
		if (!(open && body)) {
			return;
		}
		return attachScrollFades(body);
	}, [open]);
	useEffect(() => {
		const body = sheetBodyRef.current;
		if (!(open && shownSheet && body)) {
			return;
		}
		return attachScrollFades(body);
	}, [open, shownSheet]);

	const close = () => showConsentSurface(kernel, 'none');
	const popSheet = () => {
		session.popSheet();
	};
	const pushSheet = (sheet: string, openerKey: string) => {
		session.pushSheet(sheet, openerKey);
	};

	if (!(open && envelope)) {
		return null;
	}

	const legalKey = eu ? 'cookiePolicy' : 'privacyPolicy';
	const legalKeys: NonNullable<InlineLegalLinksProps['links']> =
		allowedLegalLinks === undefined
			? [legalKey]
			: (allowedLegalLinks?.filter((key) => key === legalKey) ?? []);
	const [legal] = sessionLegalLinkEntries(envelope, legalLinks, legalKeys);
	const sections =
		envelope.rightEntries.length > 0 && envelope.rowViews.length > 0;
	const sectionHeading = (slot: 'rights' | 'choices') =>
		sections ? (
			<h3
				className={cx(noStyle, styles.rightTitle)}
				data-testid={`consent-dialog-heading-${slot}`}
			>
				{envelope.slots[`dialog.heading.${slot}`]}
			</h3>
		) : null;
	const SessionRights = envelope.parts.RightsRows ?? SessionRightsRows;
	const SessionCategories =
		envelope.parts.CategoryGroup ?? SessionCategoryGroup;
	const sessionBody = (
		<>
			{sectionHeading('rights')}
			<SessionRights
				surface="consent-dialog"
				idPrefix={`${prefix}-main`}
				slotKey="dialog.rightsRow"
				noStyle={noStyle}
				onRecorded={showCue}
			/>
			{sectionHeading('choices')}
			<SessionCategories
				surface="consent-dialog"
				idPrefix={`${prefix}-main`}
				noStyle={noStyle}
				stale
				vendors={phone ? 'sheet' : 'accordion'}
				onOpenVendors={(category, openerKey) =>
					pushSheet(`${VENDOR_SHEET_PREFIX}${category}`, openerKey)
				}
				slotKey="dialog.categoryGroup"
				vendorTableSlotKey="dialog.vendorTable"
			/>
		</>
	);
	const legalLink = legal ? (
		<a
			className={cx(noStyle, styles.quietLink)}
			href={legal.href}
			target={legal.target}
			rel={legal.rel}
			data-testid={
				eu
					? 'consent-dialog-legal-link-cookiePolicy'
					: 'consent-dialog-legal-link-privacyPolicy'
			}
		>
			{legal.label}
			<LegalLinkNewTabCue
				link={legal}
				opensInNewTab={opensInNewTab}
				className={styles.visuallyHidden}
			/>
		</a>
	) : (
		<span />
	);

	const usActions = (
		<div className={cx(noStyle, styles.footerActions)}>
			<DoneButton
				cue={shownSheet ? 0 : cue}
				label={envelope.slots['dialog.done']}
				cueLabel={envelope.slots['dialog.saved-cue']}
				noStyle={noStyle}
				testId="consent-dialog-done"
				onClick={close}
			/>
		</div>
	);

	let sheet: ReactNode = null;
	if (shownSheet) {
		const sheetPrefix = `${prefix}-sheet`;
		const { closing } = shownSheet;
		const vendorCategory = shownSheet.id.startsWith(VENDOR_SHEET_PREFIX)
			? (shownSheet.id.slice(VENDOR_SHEET_PREFIX.length) as AllConsentNames)
			: null;
		const status =
			state.announcement && state.announcement.layer === shownSheet.id
				? announcementText(state.announcement)
				: '';
		if (vendorCategory) {
			const sheetCopy = envelope.parts.vendorSheet(envelope, vendorCategory);
			sheet = (
				<Layer
					layerRef={sheetRef}
					titleRef={sheetTitleRef}
					bodyRef={sheetBodyRef}
					idPrefix={sheetPrefix}
					title={sheetCopy.title}
					intro={sheetCopy.intro}
					closeLabel={sheetCopy.close}
					onClose={popSheet}
					footer={
						<>
							<span className={cx(noStyle, styles.footerNote)}>
								{sheetCopy.note}
							</span>
							<div className={cx(noStyle, styles.footerActions)}>
								<DoneButton
									cue={0}
									label={envelope.slots['dialog.done']}
									cueLabel={envelope.slots['dialog.saved-cue']}
									noStyle={noStyle}
									testId="consent-dialog-sheet-done"
									onClick={popSheet}
								/>
							</div>
						</>
					}
					status={status}
					nested
					top
					closing={closing}
					depth={0}
					eu={eu}
					sheetId={shownSheet.id}
					noStyle={noStyle}
				>
					<SessionCategories
						surface="consent-dialog"
						idPrefix={sheetPrefix}
						only={vendorCategory}
						vendors="inline"
						noStyle={noStyle}
						slotKey="dialog.categoryGroup"
						vendorTableSlotKey="dialog.vendorTable"
					/>
				</Layer>
			);
		}
	}

	const footerActions: ReactNode = eu ? (
		<SessionDialogActions
			surface={envelope}
			noStyle={noStyle}
			uiSource={uiSource}
		/>
	) : (
		usActions
	);
	const mainStatus =
		state.announcement?.layer === MAIN_LAYER && state.sheets.length === 0
			? announcementText(state.announcement)
			: '';
	const rightLocked = envelope.rightEntries.some(
		({ control }) =>
			control.disabled === true && envelope.text.noteOf(control) !== null
	);
	const closeLabel = envelope.slots['dialog.close'];
	const intro = !eu && rightLocked ? null : envelope.slots['dialog.intro'];
	const title = envelope.slots['dialog.title'];

	const rootSlot = getSlotProps(components, 'dialog.root') as SlotWithNoStyle;
	const containerSlot = getSlotProps(
		components,
		'dialog.container'
	) as SlotWithNoStyle;
	const overlaySlot = getSlotProps(
		components,
		'dialog.overlay'
	) as SlotWithNoStyle;
	const { className: overlayClassName, ...overlayProps } = mergeSlotProps(
		overlaySlot,
		{}
	);
	const { className: containerClassName, ...containerProps } = mergeSlotProps(
		containerSlot,
		{}
	);
	const rootProps = mergeSlotProps(rootSlot, {
		...overlayProps,
		...containerProps,
		baseClassName: styles.backdrop,
		className: [overlayClassName, containerClassName].filter(Boolean).join(' '),
		noStyle:
			noStyle ||
			rootSlot?.noStyle === true ||
			containerSlot?.noStyle === true ||
			overlaySlot?.noStyle === true,
	});

	return (
		<>
			<SurfaceStyles
				sheets={DIALOG_SHEETS}
				noStyle={noStyle}
			/>
			<div
				ref={composedBackdropRef}
				{...rootProps}
				data-edge-style={edgeStyle}
				data-regime={eu ? 'eu' : 'us'}
				data-layout={phone ? 'phone' : 'desktop'}
				data-animation={disableAnimation ? 'off' : undefined}
				data-testid="consent-dialog-root"
				{...{ [SURFACE_ROOT_ATTRIBUTE]: 'dialog' }}
				dir={envelope.text.dir}
				lang={envelope.text.language}
			>
				<Layer
					layerRef={mainRef}
					titleRef={mainTitleRef}
					bodyRef={bodyRef}
					idPrefix={`${prefix}-main`}
					title={title}
					intro={intro}
					closeLabel={closeLabel}
					onClose={close}
					footer={
						<>
							{legalLink}
							{footerActions}
						</>
					}
					status={mainStatus}
					nested={false}
					top={!sheetOpen}
					depth={sheetOpen ? 1 : 0}
					eu={eu}
					noStyle={noStyle}
				>
					{sessionBody}
				</Layer>
				{sheet}
			</div>
		</>
	);
};

/**
 * The Privacy Choices dialog, rendered from the policies session envelope.
 *
 * @internal
 */
export const ConsentDialogBody = (props: ConsentDialogBodyProps) => {
	const { noStyle, disableAnimation } = props;
	const theme = useMemo(
		() => ({ disableAnimation, noStyle }),
		[disableAnimation, noStyle]
	);
	return (
		<LocalThemeContext.Provider value={theme}>
			<DialogContent {...props} />
		</LocalThemeContext.Provider>
	);
};
