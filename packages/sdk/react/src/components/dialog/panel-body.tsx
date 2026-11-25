'use client';

/**
 * The consent dialog ("Your Privacy Choices"): one column whose body is the
 * only scroller, the statutory rights on its first view, the receipt, and
 * Preferences; in the EU, the cookie categories and a staged Save. On
 * phone, Preferences and EU vendor lists open as nested sheets, at most
 * two layers; desktop uses accordions only.
 */

import {
	commitDialogChoice,
	MAIN_LAYER,
	resolveSaleRight,
} from '@inth/sdk/engine';
import type { AllConsentNames, BannerCommitAction } from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import {
	announcementText,
	defaultTranslationConfig,
	resolveCategoryTitle,
	resolveConsentPresentation,
	resolvePreferencesRowCopy,
	resolvePrivacyChoicesDialogCopy,
	resolvePrivacyChoicesRegime,
	resolveVendorTableCopy,
} from '@inth/sdk/surface-state';
import {
	attachBackdropGuard,
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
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

import { useTranslations } from '~/component-hooks/use-translations';
import {
	AdvertisingRow,
	CategoryGroup,
} from '~/components/parts/category-group';
import { takeReceiptFocus } from '~/components/parts/receipt-focus.model';
import { RightsReceipt } from '~/components/parts/rights-receipt';
import { SaleRightsRow } from '~/components/parts/sale-rights-row';
import { usePhoneLayout } from '~/components/parts/use-phone-layout';
import { useSurfaceSession } from '~/components/parts/use-surface-session';
import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import {
	useLegalLinksConfig,
	useLegalLinkTranslations,
} from '~/components/shared/primitives/legal-links/inline-legal-links';
import type { InlineLegalLinksProps } from '~/components/shared/primitives/legal-links/inline-legal-links';
import { toSaveUISource } from '~/context/consent-tracking-context';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { sessionLegalLinkEntries } from '~/context/session-text';
import { LocalThemeContext } from '~/context/theme-context';
import {
	ConsentDraftProvider,
	useConsentDraftSlice,
	useConsentDraftStore,
} from '~/draft';
import {
	useHasConsentUI,
	useModel,
	usePolicyRule,
	useSnapshot,
	useTranslations as useKernelTranslations,
} from '~/hooks';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useReducedMotion } from '~/hooks/use-reduced-motion';
import { useResolvedPresentation } from '~/hooks/use-resolved-presentation';
import { useTextDirection } from '~/hooks/use-text-direction';
import { useTheme } from '~/hooks/use-theme';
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
/** The opener key of the Preferences row. */
const PREFERENCES_OPENER = 'preferences';
const PREFERENCES_SHEET = 'preferences';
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
}

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const CloseIcon = () => (
	<svg
		width="16"
		height="16"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M18 6 6 18M6 6l12 12" />
	</svg>
);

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

const Chevron = ({ direction }: { direction: 'down' | 'end' }) => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d={direction === 'down' ? 'm6 9 6 6 6-6' : 'm9 6 6 6-6 6'} />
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
}: {
	surface: SessionSurface;
	noStyle?: boolean;
}) => {
	const { theme } = useTheme();
	const footer = surface.settings;
	if (!footer) {
		return null;
	}
	const { ActionButton } = surface.parts;
	const weight = surface.parts.equalWeight(footer, theme);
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
							// Enabled only once the draft changes a choice (EU-03).
							disabled={action === 'save' ? !surface.dirty : undefined}
							data-testid={SESSION_ACTION_TEST_IDS[action]}
							onClick={() => surface.actions.act(action, surface.host)}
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
const focusReturningBanner = function focusReturningBanner(): void {
	let frames = 0;
	const attempt = () => {
		const card = document.querySelector<HTMLElement>(
			'[data-testid="consent-banner-card"]'
		);
		if (card) {
			card.focus({ preventScroll: true });
			return;
		}
		frames += 1;
		if (frames < BANNER_RETURN_FRAMES) {
			requestAnimationFrame(attempt);
		}
	};
	requestAnimationFrame(attempt);
};

/**
 * Focus a return target once it renders again. The floating trigger hides
 * while the dialog is open and comes back in the same commit that closes
 * it, after the dialog has already handed focus back (FOC-03). Stops if
 * anything else takes focus first.
 */
const focusReturnTargetOnceRendered =
	function focusReturnTargetOnceRendered(): void {
		let frames = 0;
		const attempt = () => {
			const active = document.activeElement;
			if (active && active !== document.body) {
				return;
			}
			if (restoreFocus({ fallbacks: RETURN_TARGETS })) {
				return;
			}
			frames += 1;
			if (frames < BANNER_RETURN_FRAMES) {
				requestAnimationFrame(attempt);
			}
		};
		requestAnimationFrame(attempt);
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
}: ConsentDialogBodyProps) => {
	const kernel = useKernel();
	const snapshot = useSnapshot();
	const hasConsentUI = useHasConsentUI();
	const model = useModel();
	const translations = useTranslations();
	const { components } = useUIConfig();
	const presentation = useResolvedPresentation();
	const policy = usePolicyRule();
	const kernelTranslations = useKernelTranslations();
	const textDirection = useTextDirection(
		kernelTranslations?.language ?? defaultTranslationConfig.defaultLanguage
	);
	const { session, state } = useSurfaceSession();
	// Contract 2: the envelope controller decides what shows (impl/sdk.md §4.2).
	const envelope = useSessionSurface();
	const bindRef = envelope?.bindRef;
	const surfaceRef = useMemo(() => bindRef?.('surface'), [bindRef]);
	const sessionController = envelope?.controller;
	const confirmOpen = Boolean(envelope?.confirm);
	const draft = useConsentDraftStore();
	const hasChanges = useConsentDraftSlice(
		draft,
		(draftState) => draftState.hasEffectiveChanges
	);
	const phone = usePhoneLayout();
	const reducedMotion = useReducedMotion() || disableAnimation === true;
	const sheetsReady = useSurfaceSheetsReady(DIALOG_SHEETS, noStyle);
	const legalLinks = useLegalLinksConfig();
	const legalTranslations = useLegalLinkTranslations();
	const [cue, showCue] = useSavedCue();
	const [preferencesOpen, setPreferencesOpen] = useState(false);
	const id = useId().replace(/:/gu, '');
	const prefix = `inth-pcd-${id}`;

	const backdropRef = useRef<HTMLDivElement>(null);
	const composedBackdropRef = useComposedRefs(backdropRef, surfaceRef);
	const mainRef = useRef<HTMLElement>(null);
	const mainTitleRef = useRef<HTMLHeadingElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);
	const sheetRef = useRef<HTMLElement>(null);
	const sheetTitleRef = useRef<HTMLHeadingElement>(null);
	const sheetBodyRef = useRef<HTMLDivElement>(null);
	const preferencesTriggerRef = useRef<HTMLButtonElement>(null);
	const preferencesPanelRef = useRef<HTMLDivElement>(null);
	const opener = useRef<Element | null>(null);

	// The model and the US markers decide the body, never the prompt: an EU
	// opt-in policy that shows no banner still gets the EU dialog.
	// Under a session, settings that save staged choices read as the EU's;
	// rights alone, applied one by one, as the US's.
	const eu = envelope
		? envelope.settings?.orderedActions.includes('save') === true
		: resolvePrivacyChoicesRegime(snapshot.policyRule) === 'eu';
	const activeUI = snapshot.activeUI ?? 'none';
	// A contract-2 kernel resolves no contract-1 rule: its session decides.
	const modelAllowed =
		envelope !== null || !models || model === null || models.includes(model);
	const manages = envelope !== null || hasConsentUI;
	// A controlled `open` goes through the consent manager, so the session,
	// sheets and Escape follow this dialog and the banner hands over to it.
	// It asks once each time it turns true; Close and Escape then close the
	// dialog as usual.
	const openRequested = useRef(false);
	// Whether the consent manager's dialog is this one's: asked for by a
	// controlled `open`, or shown. It is held from the request, not from the
	// first paint, so `open` turning false while the deferred styles still
	// load closes the dialog too, and the banner comes back.
	const claimed = useRef(false);
	useBrowserLayoutEffect(() => {
		if (openProp !== true) {
			openRequested.current = false;
			return;
		}
		if (openRequested.current || !manages || !modelAllowed) {
			return;
		}
		openRequested.current = true;
		claimed.current = true;
		if (kernel.getSnapshot().activeUI !== 'dialog') {
			showConsentSurface(kernel, 'dialog');
		}
	}, [openProp, manages, modelAllowed, kernel]);
	const open =
		openProp !== false &&
		activeUI === 'dialog' &&
		manages &&
		modelAllowed &&
		sheetsReady;
	// A controlled `open` turning false closes the dialog it asked for or
	// showed through the consent manager, as Close does, so an unanswered
	// banner comes back and no sheet stays pushed under a hidden dialog. A
	// dialog the consent manager opened while `open` was already false
	// stays its own.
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
			focusReturningBanner();
		}
	}, [open, openProp, activeUI, kernel]);
	// Phone sheets take the prompt's resolved phone edge style, which the
	// policy and a Card's own rule (always inset) have already settled.
	const container = useMemo(
		() =>
			resolveConsentPresentation({
				policy,
				presentation,
				surface: 'prompt',
			}).container,
		[policy, presentation]
	);
	// Contract 2: the envelope's layout, from the project config.
	const edgeStyle =
		(envelope
			? envelope.layout?.phone.edgeStyle
			: container?.phone.edgeStyle) ?? 'inset';
	const saveSource = toSaveUISource(uiSource ?? 'dialog');
	const copy = resolvePrivacyChoicesDialogCopy(translations, { eu });
	const sale = resolveSaleRight(snapshot);
	const gpcLocked = sale.available && sale.lock === 'gpc-active';
	// The categories on under Preferences, outside the sale right's.
	const preferencesCount = useConsentDraftSlice(
		draft,
		(draftState) =>
			draftState.displayedCategories.filter(
				(name) =>
					name !== 'necessary' &&
					name !== sale.category &&
					draftState.values[name]
			).length
	);

	// The sheet on top, kept for its exit while it animates out (NEST-03).
	const topSheet = state.sheets[state.sheets.length - 1] ?? null;
	const [shownSheet, setShownSheet] = useState<ShownSheet | null>(null);
	// Nothing is left to animate under reduced motion, on desktop or in a
	// closed dialog, so a sheet leaves at once there (NEST-06).
	const exitsAtOnce = reducedMotion || !phone || !open;
	if (topSheet && (shownSheet?.id !== topSheet.id || shownSheet.closing)) {
		// A sheet reopened while it animates out shows again at once, and
		// its exit timer goes with the closing state (NEST-03).
		setShownSheet({ closing: false, id: topSheet.id });
	} else if (!topSheet && shownSheet && (exitsAtOnce || !shownSheet.closing)) {
		setShownSheet(exitsAtOnce ? null : { ...shownSheet, closing: true });
	}
	const exitingSheet = shownSheet?.closing ? shownSheet : null;
	useEffect(() => {
		if (!exitingSheet) {
			return;
		}
		// Clears only the exit it was set for, never a sheet shown since.
		const timer = setTimeout(
			() =>
				setShownSheet((current) => (current === exitingSheet ? null : current)),
			SHEET_EXIT_MS
		);
		return () => clearTimeout(timer);
	}, [exitingSheet]);

	// Keep the draft in step with the dialog: unsaved EU edits are dropped
	// whenever it closes (EU-02).
	useEffect(() => session.attachDraft(draft), [session, draft]);

	// Desktop never nests, and a viewport change drops open sheets
	// (NEST-01, NEST-06).
	useEffect(() => {
		if (!phone && state.sheets.length > 0) {
			session.popSheet();
		}
	}, [phone, state.sheets.length, session]);

	// Open: the page is inert, focus moves to the title and is trapped in
	// the top layer, and returns to the opener on close (FOC-01..03).
	useBrowserLayoutEffect(() => {
		const backdrop = backdropRef.current;
		const main = mainRef.current;
		if (!(open && backdrop && main)) {
			return;
		}
		// The focused control itself, not the host of the shadow root it is
		// in, so focus can go back to a button inside a web component.
		opener.current = deepActiveElement(document);
		const release = attachPageBlock(backdrop);
		// Back from an opt-out (after its revocation reload, or from a
		// one-click opt-out link), the dialog opens on the receipt that
		// confirms it.
		const receipt = takeReceiptFocus(kernel)
			? main.querySelector<HTMLElement>(
					'[data-testid="consent-dialog-receipt"][data-open="true"]'
				)
			: null;
		const untrap = attachTopLayerTrap(main, {
			initialFocus: receipt ?? mainTitleRef.current,
			returnFocus: () => {
				const target = opener.current;
				opener.current = null;
				// Closing without a decision brings the banner back; focus
				// moves to it once it renders (BNR-05, FOC-03).
				const bannerReturns = kernel.getSnapshot().activeUI === 'banner';
				if (bannerReturns) {
					focusReturningBanner();
				}
				// The page is released by now, so an opener that cannot take
				// focus is skipped: one that unmounted while the dialog was
				// open, such as the floating trigger, or one the page hides.
				const returned = restoreFocus({
					fallbacks: RETURN_TARGETS,
					opener: target,
					root: main,
				});
				if (!(returned || bannerReturns)) {
					focusReturnTargetOnceRendered();
				}
				return returned;
			},
		});
		return () => {
			// Release the page first: focus can't return to an inert opener.
			release();
			untrap();
		};
	}, [open, kernel]);

	// A sheet is the top layer while it shows: it holds focus, and closing
	// it returns focus to the row that opened it (NEST-04).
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

	// Escape: the top sheet, then an open confirmation, then the dialog
	// (FOC-04). Attached with the focus trap, so an Escape pressed as soon
	// as focus lands in the dialog is not lost before passive effects run.
	useBrowserLayoutEffect(() => {
		if (!open) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			// Contract 2: with no sheet on top, the rights row's open
			// confirmation closes first, as contract 1's does (FOC-04). The
			// lift stays unconfirmed.
			if (
				confirmOpen &&
				sessionController &&
				session.getState().sheets.length === 0
			) {
				sessionController.cancelLift();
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

	// A tap on the dimmed parent closes only the sheet, and the tap's click
	// never lands on what is under it (NEST-04, NEST-05).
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

	// Scroll-edge fades on each body (LAY-08).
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

	// Opening Preferences reveals as much of it as fits without scrolling
	// its row out (LAY-05).
	useEffect(() => {
		if (!(open && preferencesOpen)) {
			return;
		}
		const { token } = session.getState();
		return scheduleReveal(
			() => {
				const trigger = preferencesTriggerRef.current;
				const panel = preferencesPanelRef.current;
				if (trigger && panel) {
					revealDisclosure(trigger, panel, { body: bodyRef.current });
				}
			},
			{ isCurrent: () => session.isCurrent(token) }
		);
	}, [open, preferencesOpen, session]);

	// A closed dialog starts over: Preferences folded.
	if (!open && preferencesOpen) {
		setPreferencesOpen(false);
	}

	const close = () => showConsentSurface(kernel, 'none');
	const popSheet = () => {
		session.popSheet();
	};
	const pushSheet = (sheet: string, openerKey: string) => {
		session.pushSheet(sheet, openerKey);
	};
	const commit = (action: BannerCommitAction) => {
		commitDialogChoice(kernel, action, { draft, uiSource: saveSource });
	};

	if (!open) {
		return null;
	}

	const legalKey = eu ? 'cookiePolicy' : 'privacyPolicy';
	const legalKeys: NonNullable<InlineLegalLinksProps['links']> =
		allowedLegalLinks === undefined
			? [legalKey]
			: (allowedLegalLinks?.filter((key) => key === legalKey) ?? []);
	// Contract 2: the link's label is the pack's (`link.*`).
	const [legal] = envelope
		? sessionLegalLinkEntries(envelope, legalLinks, legalKeys)
		: resolveLegalLinkEntries(legalLinks, legalKeys, legalTranslations);
	// Contract 2: contract 1's rights rows first (Opt out / Allow, the
	// two-step lift as their confirmation), then its category group with
	// the vendor tables, from the envelope (§4.2). With both, each section
	// takes the pack's heading.
	const sections =
		envelope !== null &&
		envelope.rightEntries.length > 0 &&
		envelope.rowViews.length > 0;
	const sectionHeading = (slot: 'rights' | 'choices') =>
		sections ? (
			<h3
				className={cx(noStyle, styles.rightTitle)}
				data-testid={`consent-dialog-heading-${slot}`}
			>
				{envelope.slots[`dialog.heading.${slot}`]}
			</h3>
		) : null;
	const sessionBody = envelope ? (
		<>
			{sectionHeading('rights')}
			<envelope.parts.RightsRows
				surface="consent-dialog"
				idPrefix={`${prefix}-main`}
				slotKey="dialog.rightsRow"
				noStyle={noStyle}
				onRecorded={showCue}
			/>
			{sectionHeading('choices')}
			<envelope.parts.CategoryGroup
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
	) : null;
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
		</a>
	) : (
		<span />
	);

	const saleCategory = sale.category;
	const usExclude: AllConsentNames[] = saleCategory ? [saleCategory] : [];
	const advertising = sale.available ? (
		<AdvertisingRow
			on={sale.selected === 'allow'}
			idPrefix={prefix}
			noStyle={noStyle}
			testId="consent-dialog-advertising-row"
		/>
	) : null;
	const usCategories = (idPrefix: string) => (
		<CategoryGroup
			idPrefix={idPrefix}
			testIdPrefix="consent-dialog"
			exclude={usExclude}
			apply="immediate"
			uiSource={saveSource}
			vendors="accordion"
			footer={advertising}
			noStyle={noStyle}
			onApplied={showCue}
			slotKey="dialog.categoryGroup"
			vendorTableSlotKey="dialog.vendorTable"
		/>
	);

	const preferencesCopy = resolvePreferencesRowCopy(
		translations,
		preferencesCount
	);
	const preferencesPanelId = `${prefix}-preferences`;
	const preferencesRow = (
		<>
			<button
				ref={preferencesTriggerRef}
				type="button"
				{...mergeSlotProps(getSlotProps(components, 'dialog.preferencesRow'), {
					baseClassName: styles.navRow,
					noStyle,
				})}
				aria-expanded={phone ? undefined : preferencesOpen}
				aria-controls={phone ? undefined : preferencesPanelId}
				aria-haspopup={phone ? 'dialog' : undefined}
				data-opener={PREFERENCES_OPENER}
				data-testid="consent-dialog-preferences-row"
				onClick={() => {
					if (phone) {
						pushSheet(PREFERENCES_SHEET, PREFERENCES_OPENER);
					} else {
						setPreferencesOpen((value) => !value);
					}
				}}
			>
				<span className={cx(noStyle, styles.navRowLabel)}>
					{preferencesCopy.title}
					<span className={cx(noStyle, styles.navRowMeta)}>
						{preferencesCopy.summary} · {preferencesCopy.onCount}
					</span>
				</span>
				<span
					className={cx(noStyle, styles.chevron)}
					data-direction={phone ? 'end' : 'down'}
				>
					<Chevron direction={phone ? 'end' : 'down'} />
				</span>
			</button>
			{phone ? null : (
				<div
					ref={preferencesPanelRef}
					className={cx(noStyle, styles.disclosure)}
					id={preferencesPanelId}
					data-open={preferencesOpen}
					{...inertProps(!preferencesOpen)}
					data-testid="consent-dialog-preferences-panel"
				>
					<div className={cx(noStyle, styles.disclosureInner)}>
						<div className={cx(noStyle, styles.preferencesPanel)}>
							{usCategories(`${prefix}-main`)}
						</div>
					</div>
				</div>
			)}
		</>
	);

	const usBody = (
		<>
			<SaleRightsRow
				idPrefix={`${prefix}-main`}
				testIdPrefix="consent-dialog"
				uiSource={saveSource}
				slotKey="dialog.rightsRow"
				noStyle={noStyle}
				onRecorded={showCue}
			/>
			<RightsReceipt
				idPrefix={`${prefix}-main`}
				slotKey="dialog.receipt"
				noStyle={noStyle}
			/>
			{preferencesRow}
		</>
	);
	const euBody = (
		<CategoryGroup
			idPrefix={`${prefix}-main`}
			testIdPrefix="consent-dialog"
			vendors={phone ? 'sheet' : 'accordion'}
			onOpenVendors={(category, openerKey) =>
				pushSheet(`${VENDOR_SHEET_PREFIX}${category}`, openerKey)
			}
			noStyle={noStyle}
			slotKey="dialog.categoryGroup"
			vendorTableSlotKey="dialog.vendorTable"
		/>
	);

	const euActions = (
		<div className={cx(noStyle, styles.footerActions)}>
			<ConsentButton
				action="custom-consent"
				performDefaultAction={false}
				consentAction="reject"
				variant="neutral"
				mode="stroke"
				data-action="reject"
				data-testid="consent-dialog-reject-all"
				onClick={() => commit('refuse')}
			>
				{copy.rejectAll}
			</ConsentButton>
			<ConsentButton
				action="custom-consent"
				performDefaultAction={false}
				consentAction="accept"
				variant="neutral"
				mode="stroke"
				data-action="accept"
				data-testid="consent-dialog-accept-all"
				onClick={() => commit('allow')}
			>
				{copy.acceptAll}
			</ConsentButton>
			<ConsentButton
				action="custom-consent"
				performDefaultAction={false}
				consentAction="save"
				isPrimary
				slotKey="dialog.saveButton"
				// Enabled only once what would run differs from the record (EU-03).
				{...{ disabled: !hasChanges }}
				data-action="save"
				data-testid="consent-dialog-save-button"
				onClick={() => commit('save')}
			>
				{copy.save}
			</ConsentButton>
		</div>
	);
	const usActions = (
		<div className={cx(noStyle, styles.footerActions)}>
			<DoneButton
				cue={shownSheet ? 0 : cue}
				label={envelope ? envelope.slots['dialog.done'] : copy.done}
				cueLabel={envelope ? envelope.slots['dialog.saved-cue'] : copy.savedCue}
				noStyle={noStyle}
				testId="consent-dialog-done"
				onClick={close}
			/>
		</div>
	);

	// The phone sheet on top: Preferences in the US, a category's vendors
	// in the EU. Its ids carry their own prefix (SR-05).
	let sheet: ReactNode = null;
	if (shownSheet) {
		const sheetPrefix = `${prefix}-sheet`;
		const { closing } = shownSheet;
		const vendorCategory = shownSheet.id.startsWith(VENDOR_SHEET_PREFIX)
			? (shownSheet.id.slice(VENDOR_SHEET_PREFIX.length) as AllConsentNames)
			: null;
		const sheetFooter = (
			<>
				<span className={cx(noStyle, styles.footerNote)}>{copy.sheetNote}</span>
				<div className={cx(noStyle, styles.footerActions)}>
					<DoneButton
						cue={eu ? 0 : cue}
						label={copy.done}
						cueLabel={copy.savedCue}
						noStyle={noStyle}
						testId="consent-dialog-sheet-done"
						onClick={popSheet}
					/>
				</div>
			</>
		);
		const status =
			state.announcement && state.announcement.layer === shownSheet.id
				? announcementText(state.announcement)
				: '';
		if (vendorCategory && envelope) {
			// Contract 2: the same sheet, worded from the pack, over the
			// envelope's rows for that category.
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
					<envelope.parts.CategoryGroup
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
		} else if (vendorCategory) {
			const categoryTitle = resolveCategoryTitle(translations, vendorCategory);
			const vendorCopy = resolveVendorTableCopy(translations, {
				category: categoryTitle,
				count: 0,
				onCount: 0,
				open: true,
			});
			sheet = (
				<Layer
					layerRef={sheetRef}
					titleRef={sheetTitleRef}
					bodyRef={sheetBodyRef}
					idPrefix={sheetPrefix}
					title={vendorCopy.table}
					intro={copy.vendorSheetIntro}
					closeLabel={vendorCopy.close}
					onClose={popSheet}
					footer={sheetFooter}
					status={status}
					nested
					top
					closing={closing}
					depth={0}
					eu={eu}
					sheetId={shownSheet.id}
					noStyle={noStyle}
				>
					<CategoryGroup
						idPrefix={sheetPrefix}
						testIdPrefix="consent-dialog"
						only={vendorCategory}
						vendors="inline"
						noStyle={noStyle}
						slotKey="dialog.categoryGroup"
						vendorTableSlotKey="dialog.vendorTable"
					/>
				</Layer>
			);
		} else {
			sheet = (
				<Layer
					layerRef={sheetRef}
					titleRef={sheetTitleRef}
					bodyRef={sheetBodyRef}
					idPrefix={sheetPrefix}
					title={copy.preferencesTitle}
					intro={copy.preferencesIntro}
					closeLabel={copy.preferencesClose}
					onClose={popSheet}
					footer={sheetFooter}
					status={status}
					nested
					top
					closing={closing}
					depth={0}
					eu={eu}
					sheetId={shownSheet.id}
					noStyle={noStyle}
				>
					{usCategories(sheetPrefix)}
				</Layer>
			);
		}
	}

	// Contract 2: the envelope's settings footer; Done alone when it saves nothing.
	let footerActions: ReactNode = eu ? euActions : usActions;
	if (envelope && eu) {
		footerActions = (
			<SessionDialogActions
				surface={envelope}
				noStyle={noStyle}
			/>
		);
	}
	const mainStatus =
		state.announcement?.layer === MAIN_LAYER && state.sheets.length === 0
			? announcementText(state.announcement)
			: '';
	// The GPC note replaces the intro, never both (LAY-04). Contract 2: the
	// dialog's title, intro and close are the pack's (`dialog.*`).
	const rightLocked =
		envelope?.rightEntries.some(
			({ control }) =>
				control.disabled === true && envelope.text.noteOf(control) !== null
		) === true;
	const { closeLabel, intro, title } = envelope
		? {
				closeLabel: envelope.slots['dialog.close'],
				// A locked right's note replaces the intro, as the GPC note does.
				intro: !eu && rightLocked ? null : envelope.slots['dialog.intro'],
				title: envelope.slots['dialog.title'],
			}
		: {
				closeLabel: copy.close,
				intro: !eu && gpcLocked ? null : copy.intro,
				title: copy.title,
			};

	// The root is the backdrop and the dialog's surface. `dialog.root` and
	// the `consentDialog` theme slot (`dialog.container`) both style it, and
	// either one's `noStyle` drops the stock backdrop.
	// `dialog.overlay`, which styled the backdrop element of earlier
	// releases, styles it too.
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
				dir={envelope ? envelope.text.dir : textDirection}
				// Contract 2: the surface is in the session's language (§5.4).
				lang={envelope?.text.language}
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
					{sessionBody ?? (eu ? euBody : usBody)}
				</Layer>
				{sheet}
			</div>
		</>
	);
};

/**
 * The Privacy Choices dialog with its own preference draft, so the EU's
 * switches stay staged until Save (EU-02) and the US's apply one by one.
 *
 * @internal
 */
export const ConsentDialogBody = (props: ConsentDialogBodyProps) => {
	const { noStyle, disableAnimation } = props;
	// The stock buttons read `noStyle` from here.
	const theme = useMemo(
		() => ({ disableAnimation, noStyle }),
		[disableAnimation, noStyle]
	);
	return (
		<LocalThemeContext.Provider value={theme}>
			<ConsentDraftProvider>
				<DialogContent {...props} />
			</ConsentDraftProvider>
		</LocalThemeContext.Provider>
	);
};
