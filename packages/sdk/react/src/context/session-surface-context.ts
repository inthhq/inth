'use client';

import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { FirstPaintPrivacyChoicesLink } from '@inth/sdk/session';
import type { Theme } from '@inth/sdk/ui/theme';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceRowView,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	PanelClose,
	PanelNoticeAction,
	PanelVendorSheet,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	CarrierId,
	SurfaceAction,
} from '@inth/sdk/ui/utils/envelope-surface';
import { createContext, useContext } from 'react';
import type {
	ButtonHTMLAttributes,
	ComponentType,
	ElementType,
	ForwardRefExoticComponent,
	ReactNode,
	RefAttributes,
} from 'react';

import type { BoxProps } from '~/components/shared/primitives/box';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';

/** The contract-2 session members the stock components use. */
export interface ReactConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/** One look for a `weight: 'equal'` group (§4.6). */
export interface EqualWeight {
	/** The class that sizes a group holding equal actions alike. */
	groupClass: (group: readonly string[]) => string | undefined;
	/** The variant and mode every equal action renders with. */
	shared: (
		action: string
	) => Pick<ConsentButtonProps, 'mode' | 'variant'> | undefined;
}

export interface SessionRightLinkProps extends Omit<
	ButtonHTMLAttributes<HTMLButtonElement>,
	'children' | 'type'
> {
	control: string;
	controlRight?: string;
	right?: string;
	/** The surface's links group it sits in; else the nearest `uiSource` decides. */
	layer?: 'first' | 'settings';
	children?: ReactNode;
	asChild?: boolean;
	noStyle?: boolean;
}

/** A settings row, drawn with the accordion's own trigger row and switch. */
export interface SessionRowProps {
	row: SurfaceRowView;
	noStyle: boolean | undefined;
	Trigger: ElementType;
	Switch: ElementType;
}

/** The Privacy Choices category group, drawn from the envelope's rows (`envelopePanel`). */
export interface SessionCategoryGroupProps {
	/** The surface whose test ids and look the group takes. */
	surface: 'consent-banner' | 'consent-dialog';
	/** Prefix for element ids inside the group. */
	idPrefix: string;
	/** Records under this source; settings record `dialog`. */
	source?: SurfaceSource;
	noStyle?: boolean;
	/**
	 * Show the note core's refusal of a stale view leaves (`staleNote`)
	 * above the group.
	 */
	stale?: boolean;
	/**
	 * `settings` (default): the always-on row, purpose rows with their
	 * vendor tables, then objection rows. `first-layer`: the banner's own
	 * objection switches.
	 */
	rows?: 'settings' | 'first-layer';
	/** How each category shows its vendors, as `CategoryGroup` takes it. */
	vendors?: 'accordion' | 'sheet' | 'inline' | 'none';
	/** Show only this category (its `PanelCategory.key`), as a vendor sheet does. */
	only?: string;
	/** Opens a category's vendor sheet, for `vendors: 'sheet'`. */
	onOpenVendors?: (category: string, opener: string) => void;
	slotKey?: ConsentComponentSlotKey;
	vendorTableSlotKey?: ConsentComponentSlotKey;
}

/** The Privacy Choices rights rows, one per right the envelope links to. */
export interface SessionRightsRowsProps {
	surface: 'consent-banner' | 'consent-dialog';
	idPrefix: string;
	/** Records under this source; settings record `dialog`. */
	source?: SurfaceSource;
	noStyle?: boolean;
	slotKey?: ConsentComponentSlotKey;
	/** Called once a press recorded, for the dialog's "Saved" cue. */
	onRecorded?: () => void;
}

/** A Privacy Choices footer button bound to the envelope control its action presses. */
export interface SessionActionButtonProps {
	action: SurfaceAction;
	/** The footer the action comes from: the banner's first layer or settings. */
	layer: 'first' | 'settings';
	isPrimary: boolean;
	look?: Pick<ConsentButtonProps, 'mode' | 'variant'>;
	onClick: () => void;
	/** Loads what the action opens on intent (hover, focus), as contract 1's Customize does. */
	onWarm?: () => void;
	/** Whether a tap before hydration replays. Default: the first layer's actions. */
	earlyTap?: boolean;
	/** Shows but cannot be pressed: the dialog's Save with nothing to save. */
	disabled?: boolean;
	slotKey?: ConsentButtonProps['slotKey'];
	baseClassName?: string;
	'data-testid'?: string;
	'aria-expanded'?: boolean;
	'aria-controls'?: string;
}

/**
 * The contract-2 renderers `ConsentSessionProvider` hands the stock
 * components, so a contract-1 page loads none of them.
 */
export interface SessionParts {
	ActionButton: ForwardRefExoticComponent<
		SessionActionButtonProps & RefAttributes<HTMLButtonElement>
	>;
	CategoryGroup?: ComponentType<SessionCategoryGroupProps>;
	RightsRows?: ComponentType<SessionRightsRowsProps>;
	Links: ForwardRefExoticComponent<
		Omit<BoxProps, 'slotKey'> & {
			layer: 'first' | 'settings';
		} & RefAttributes<HTMLDivElement>
	>;
	RightLink: ForwardRefExoticComponent<
		SessionRightLinkProps & RefAttributes<HTMLButtonElement>
	>;
	Row?: ComponentType<SessionRowProps>;
	equalWeight: (
		state: { equal?: readonly string[]; primaryActions: readonly string[] },
		theme: Theme | undefined
	) => EqualWeight;
	/** The banner's Close when the envelope offers one (`panelClose`), or `null`. */
	close: (session: SessionSurface) => PanelClose | null;
	/** A notice's own action on the banner (`panelNoticeAction`), or `null`. */
	noticeAction: (session: SessionSurface) => PanelNoticeAction | null;
	/** The words of a category's vendor sheet on a phone (`panelVendorSheet`). */
	vendorSheet: (session: SessionSurface, category: string) => PanelVendorSheet;
	/** The first layer's pack text, with `lang` and `dir` when it is in another language (§5.4). */
	bannerText: (
		session: SessionSurface,
		which: 'title' | 'body'
	) => { content: string; lang?: string; dir?: 'ltr' | 'rtl' };
}

/** A ref callback that binds or observes one element; make one per element instance. */
export type ElementRef = (element: Element | null) => void;

/**
 * What `ConsentSessionProvider` gives the stock components: the shared
 * controller's state (impl/sdk.md §4.2). Act through the bound action sets
 * it carries: `banner.actions` (source `banner`), `actions` (settings,
 * `dialog`) and `persistent.actions` (`widget`), each with `.as(source)`
 * for another source. Each is bound to the view its state rendered
 * (§3.4 rule 3).
 */
export interface SessionSurface extends SurfaceState {
	readonly session: ReactConsentSession;
	readonly controller: SurfaceController;
	readonly parts: SessionParts;
	/** Opens and closes the stock settings (`activeUI: 'dialog'`). */
	readonly host: SurfaceHost;
	openSettings: () => void;
	/**
	 * Records a tap the early-tap script kept from before hydration (§2.5
	 * rule 2); a Customize tap opens `host`'s settings, the in-place choices
	 * of the Privacy Choices prompt.
	 */
	replayTaps: (view: Window | null, host?: SurfaceHost) => () => void;
	/** A new ref callback binding an element to `control` for the render check. */
	bindRef: (control: string) => ElementRef;
	/**
	 * A new ref callback delivering `carrier`'s notices once the element is
	 * visible; `code` marks text code put in place of the pack's, which
	 * delivers nothing.
	 */
	carrierRef: (carrier: CarrierId, code?: boolean) => ElementRef;
}

export const SessionSurfaceContext = createContext<SessionSurface | null>(null);

/** The session surface, or `null` outside `ConsentSessionProvider` (contract 1). */
export const useSessionSurface = (): SessionSurface | null =>
	useContext(SessionSurfaceContext);

/**
 * Projected `PrivacyChoicesLink` state from a compact server `FirstPaintPayload`
 * whose `surface` was omitted (for example a returning visitor with no
 * first-layer prompt or persistent required links).
 *
 * @internal
 */
export const FirstPaintPrivacyChoicesLinkContext =
	createContext<FirstPaintPrivacyChoicesLink | null>(null);

/** Projected `PrivacyChoicesLink` from server first paint, or `null`. */
export const useFirstPaintPrivacyChoicesLink =
	(): FirstPaintPrivacyChoicesLink | null =>
		useContext(FirstPaintPrivacyChoicesLinkContext);

/**
 * Keeps a press on the right a compact first paint's `PrivacyChoicesLink`
 * names, made before the live session has a surface, until it has one.
 *
 * @internal
 */
export const FirstPaintRightPressContext = createContext<
	((control: string) => void) | null
>(null);
