/**
 * The behaviour every framework's stock UI shares on a contract-2 session
 * (impl/sdk.md §4.2–§4.6): the banner's once-per-page lifecycle, the
 * settings draft and the view it was made in, press routing, rights and
 * their two-step lift, persistent links, labelled rows, deliveries and
 * render-check binding. `getState()` is a pure projection of the session
 * and the controller's own state; timers, visibility and the viewport go
 * through a {@link SurfaceAdapter}. Frameworks wrap it in their own
 * reactivity and render its state, calling the actions each state carries.
 */

import type { KernelBranding } from '@inth/sdk-core';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';

import type { PolicyAppearance } from '../theme/policy-appearance';
import { bindControl, createDomAdapter } from './envelope-binding';
import type { BindingSession, SurfaceAdapter } from './envelope-binding';
import {
	ACCEPT_ALL_CONTROL,
	carrierTargets,
	controlInitiallyChecked,
	createSurfaceText,
	isPhoneWidth,
	NOTICE_SLOTS,
	REJECT_ALL_CONTROL,
	renderedContainerOf,
	resolveSurfaceLayout,
	SAVE_CONTROL,
	surfaceActions,
	surfaceLinks,
	surfaceRows,
} from './envelope-surface';
import type {
	CarrierId,
	SurfaceLayout,
	SurfaceLayoutInput,
	SurfaceAction,
	SurfaceActions,
	SurfaceContainer,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
	SurfaceLinks,
	SurfaceNotice,
	SurfaceRow,
	SurfaceText,
	SurfaceWording,
} from './envelope-surface';
import { SURFACE_PANEL_SLOTS, SURFACE_SLOTS } from './surface-slots';
import type { SurfaceSlot } from './surface-slots';
import { getTextDirection } from './text-direction';

export type SurfaceSource = 'banner' | 'dialog' | 'widget' | 'custom-ui';

/**
 * What the person saw when they acted (§3.4 rule 3). Every state carries
 * one, and the actions on that state are bound to it, so an action is
 * judged against what was on screen, not against whatever the session
 * holds when the handler runs.
 */
export interface SurfaceView {
	readonly envelope: SurfaceEnvelope;
	/**
	 * `session.capture()` when this view was rendered: what core checks an
	 * expansion against (restrictions since, policy, wording, language and
	 * authority).
	 */
	readonly capture: SurfaceCapture | null;
	/** The revision the envelope was built for. */
	readonly revision: string | undefined;
	readonly policy: string | undefined;
	readonly language: string;
	/** The template set the text came from. */
	readonly wording: string | undefined;
	/** Whose choices the view showed (the session's subject). */
	readonly authority: string | null;
	/** The site's container this view renders (§4.3); an act records the one on screen. */
	readonly container: SurfaceContainer;
}

/** What core's `session.capture()` returns; the controller only passes it back. */
export interface SurfaceCapture {
	readonly envelope: SurfaceEnvelope;
}

/** What the controller sends with each press. */
export interface SurfacePressOptions {
	source?: SurfaceSource;
	value?: boolean;
	lift?: boolean;
	right?: string;
	/** What the person saw when they chose (§3.4 rule 3). */
	view?: SurfaceCapture;
	/**
	 * The container on screen when they chose (§4.3, §10.10): the site's
	 * container after the phone and blocking fallbacks, e.g. a bottom
	 * Drawer for an `end` Drawer on a phone.
	 */
	container?: SurfaceContainer;
	/** Epoch ms of a tap made before hydration (§2.5 rule 2). */
	actionAt?: number;
}

export interface SurfaceSaveOptions extends SurfacePressOptions {
	/** The switches the person changed, by control id: the whole save. */
	draft?: ReadonlyMap<string, boolean>;
}

export interface SurfacePressResult {
	ok: boolean;
	reason?: string;
	acts?: readonly { readonly requestId: string }[];
	confirmationRequired?: {
		control: string;
		requestId: string;
		/** When step 2 is no longer accepted, on the session clock. */
		expiresAt: string;
	};
}

/** Formats a wording template; what `session.setWordingFormatter` takes. */
export type SurfaceWordingFormatter = (
	template: string,
	variables: Readonly<Record<string, unknown>>,
	lang: string
) => string;

/** A code-declared vendor exposed alongside the schema-3 envelope. */
export interface SurfaceCodeVendor {
	readonly id: string;
	readonly name?: string;
	readonly description?: string;
	readonly privacyPolicyUrl?: string;
	readonly categories: readonly string[];
	readonly disabled?: boolean;
	readonly presentable: boolean;
	readonly source: 'config' | 'manifest' | 'script';
}

/** Atomic commit/rollback handle for device-local code-vendor refusal saves. */
export interface SurfaceCodeVendorsTransaction {
	readonly commit: () => void;
	readonly rollback: () => void;
}

/** Code-declared vendor overlay attached by the session kernel. */
export interface SurfaceCodeVendorsController {
	readonly declared: readonly SurfaceCodeVendor[];
	readonly refused: readonly string[];
	readonly prepareSave: (
		decisions: ReadonlyMap<string, boolean>,
		options?: { readonly actionAt?: number }
	) => SurfaceCodeVendorsTransaction;
	readonly prepareClear: () => SurfaceCodeVendorsTransaction;
	readonly subscribe: (listener: () => void) => () => void;
}

/** The contract-2 session members the controller uses. */
export interface ControllerSession extends BindingSession {
	readonly envelope: SurfaceEnvelope | null;
	/**
	 * The envelope this page load first owed its first layer on. The banner
	 * opens on it, so a controller created after the session moved on shows
	 * what one created with the session would.
	 */
	readonly firstDueEnvelope?: SurfaceEnvelope | null;
	/** Code-declared vendor overlay attached by the session kernel, if any. */
	readonly codeVendors?: SurfaceCodeVendorsController;
	/** Active policy gates, used to avoid rendering code-vendor switches for policy-owned services. */
	readonly gates?: ReadonlyMap<string, unknown>;
	/** Active resolved policy operations, used to exclude policy-owned services from code-vendor switches. */
	readonly policy?: {
		readonly operations?: readonly {
			readonly key: string;
			/** Null for an operation with no service, such as a synthetic one. */
			readonly service?: string | null;
		}[];
	} | null;
	/**
	 * True while the session waits for the first answer about a visitor it
	 * holds no record of; its envelope then knows no grant of theirs.
	 */
	readonly awaitingFirstState?: boolean;
	readonly view: {
		readonly branding?: KernelBranding;
		readonly wording:
			| (SurfaceWording & { readonly templateSet?: string })
			| null;
		readonly policy: {
			readonly adapters?: readonly { readonly kind: string }[];
			readonly appearance?: PolicyAppearance;
			readonly hash?: string;
			readonly notices: readonly SurfaceNotice[];
			/** The pack's `pageBlocking` duty decides whether the banner may block. */
			readonly duties?: { readonly pageBlocking?: 'forbidden' | 'allowed' };
			readonly rights?: readonly {
				readonly id: string;
				readonly placement: readonly string[];
				/** Core asks for the confirmation itself (§10.7). */
				readonly twoStepLift?: boolean;
			}[];
		};
		readonly legalLinks: Readonly<Record<string, string>>;
		/** The site's services (`/init`), for each vendor's privacy policy link. */
		readonly services?: readonly {
			readonly id?: string;
			readonly operations: readonly string[];
			readonly vendor: { readonly privacyPolicyUrl?: string };
		}[];
	} | null;
	readonly subjectId?: string;
	/** Assigned experiment arm, when the session runs an experiment. */
	readonly experiment?: {
		readonly id: string;
		readonly arm: string;
	} | null;
	/** Theme overrides of the assigned experiment arm, if any. */
	readonly experimentTheme?: Readonly<Record<string, unknown>>;
	/** Opens an external CMP's preferences UI when external authority owns consent. */
	openPreferences?: () => void | Promise<void>;
	/**
	 * The last Close or Continue core accepted on this page load, for the
	 * current policy: a new object for each. One the controller did not
	 * make (a host's own `session.dismiss`) ends the banner as its × does.
	 */
	readonly dismissed?: { readonly policy: string } | null;
	/**
	 * Non-restrictive acts the server refused as `stale-view` on this page
	 * load. When it rises, the controller rebases and reopens a banner it
	 * ended with an answer while a first layer is still due.
	 */
	readonly staleRejections?: number;
	/** What the person sees now, to pass with the choice they make in it. */
	capture: () => SurfaceCapture | null;
	/**
	 * Two-step lifts waiting for `confirm`, inside their window on the
	 * session clock (§10.7). The confirmation shows while core lists its
	 * request; core republishes when a window closes.
	 */
	readonly pendingLifts: readonly {
		readonly requestId: string;
		readonly control: string | null;
		readonly right: string;
		readonly expiresAt: string;
	}[];
	/** A wording slot formatted with the variables acts record (§5.1). */
	slotText: (slot: string) => SurfaceLabel | null;
	/** Formats wording with `format` from now on; settings pass the ICU formatter when they open (§2.5). */
	setWordingFormatter?: (format: SurfaceWordingFormatter) => void;
	// Methods, so core's session fits: the `view` sent is always an envelope it published.
	// oxlint-disable-next-line typescript/method-signature-style
	canSave?(options?: SurfaceSaveOptions): boolean;
	// oxlint-disable-next-line typescript/method-signature-style
	press(
		control: string,
		options?: SurfacePressOptions
	): Promise<SurfacePressResult>;
	// oxlint-disable-next-line typescript/method-signature-style
	save(options?: SurfaceSaveOptions): Promise<SurfacePressResult>;
	// oxlint-disable-next-line typescript/method-signature-style
	acknowledge(options?: {
		source?: SurfaceSource;
		notice?: string;
		/** The view the banner showed, whose notice version is acknowledged. */
		view?: SurfaceCapture;
		container?: SurfaceContainer;
		actionAt?: number;
	}): Promise<SurfacePressResult>;
	// oxlint-disable-next-line typescript/method-signature-style
	dismiss(
		how: 'close' | 'continue',
		options?: {
			source?: SurfaceSource;
			view?: SurfaceCapture;
			container?: SurfaceContainer;
			actionAt?: number;
		}
	): Promise<SurfacePressResult>;
	markDelivered: (target: string) => void;
	subscribe: (listener: () => void) => () => void;
	/** Step 2 of the two-step lift `requestId` names (§10.7). */
	confirm: (
		requestId: string,
		options?: { source?: SurfaceSource }
	) => Promise<SurfacePressResult>;
	/** Drops that lift: a later confirm is refused and the next lift starts at step 1. */
	cancel: (requestId: string) => void;
	/**
	 * Why a lift of `right` would be refused now, in the engine's lock reason
	 * names, or `undefined` (core's `session.liftRefusal`).
	 */
	// oxlint-disable-next-line typescript/method-signature-style
	liftRefusal?(right: string): string | undefined;
}

/** What opens and closes the framework's settings surface. */
export interface SurfaceHost {
	openSettings: () => void;
	closeSettings: () => void;
}

/** A labelled switch row; objection switches follow the purpose rows. */
export interface SurfaceRowView {
	readonly id: string;
	readonly kind: string;
	/** The control's label (`controlLabelSlot`), empty when the pack sent none. */
	readonly title: string;
	readonly lang: string;
	/** A purpose's description (`control.purpose:<q>.description`). */
	readonly description: string | undefined;
	readonly descriptionLang: string | undefined;
	readonly checked: boolean;
	readonly disabled: boolean;
	/** Why the row cannot be pressed (`controlNoteSlot`): guardian step or lock reason. */
	readonly note: string | undefined;
	readonly noteLang: string | undefined;
	readonly children: readonly SurfaceRowView[];
}

/** One entry of a right link: a single right, or one right of an alternative group. */
export interface SurfaceRightEntry {
	readonly control: SurfaceControl;
	readonly right: string;
	readonly label: string;
	readonly exercised: boolean;
	/**
	 * Why "allow again" is refused right now, in the engine's lock reason
	 * names: `signal-active` while the browser sends Global Privacy Control.
	 * `undefined` when the lift would go ahead. A surface shows the control
	 * disabled, with `liftNote` beside it and as its accessible description.
	 */
	readonly liftRefusal?: string | undefined;
	/** The reason in the visitor's words (`note.signal-active`), when refused. */
	readonly liftNote?: string | undefined;
}

/** A carrier's deliveries and the copy it waits for. */
export interface SurfaceCarrier {
	/** Notice versions and objection routes it delivers once visible. */
	readonly targets: readonly string[];
	/**
	 * Slots or locked controls with no pack text, or whose text code
	 * replaced; nothing is delivered while any is listed.
	 */
	readonly missing: readonly string[];
}

/**
 * Actions bound to the view and source of the state that carries them.
 * Wrappers call these instead of passing a view back, so a press can never
 * name another view than the one rendered.
 */
export interface SurfaceBoundActions {
	readonly source: SurfaceSource;
	/** A footer action: the banner's on `banner.actions`, settings' on `actions`. */
	act: (action: SurfaceAction, host: SurfaceHost) => void;
	/**
	 * {@link SurfaceBoundActions.act}, resolving once core has answered:
	 * `true` when the action was recorded (a choice or an acknowledgement
	 * then ends the banner), `false` when core refused it or it failed. A
	 * surface that holds what it shows while a choice is in flight lets go
	 * on `false`.
	 */
	acted: (action: SurfaceAction, host: SurfaceHost) => Promise<boolean>;
	press: (
		control: string,
		options?: { value?: boolean; right?: string }
	) => Promise<SurfacePressResult>;
	/** A right link's title; an alternative group opens settings, which list each right. */
	pressRight: (control: string, host: SurfaceHost, right?: string) => void;
	/** A settings switch: objection and step switches press at once, others stage in the draft. */
	toggle: (control: string, value: boolean) => void;
	/** "Allow again": a two-step right asks for confirmation first. */
	lift: (control: string, right?: string) => void;
	close: () => void;
	/**
	 * {@link close} for a surface that holds its state until core answers:
	 * resolves `true` once the dismissal ended the prompt, `false` when core
	 * refused it or the controller is gone. Never rejects.
	 */
	closed: () => Promise<boolean>;
	continue: () => void;
	/** The same actions, recorded under `source` (a headless part records `custom-ui`). */
	as: (source: SurfaceSource) => SurfaceBoundActions;
}

/** The banner as it was when it opened; delivery does not change it (§4.3). */
export interface SurfaceBanner {
	/**
	 * The policy this banner opened for (its hash). The same banner keeps
	 * it when its view is redrawn after a stale choice; another value is
	 * another banner, which a surface must not take for the one it holds.
	 */
	readonly policy: string | undefined;
	readonly view: SurfaceView;
	/** The footer as it opened. */
	readonly footer: SurfaceActions;
	/** Bound to `view` and source `banner`; objection switches press with the current view. */
	readonly actions: SurfaceBoundActions;
	readonly title: SurfaceLabel | null;
	readonly body: SurfaceLabel | null;
	/**
	 * First-layer objection switches and right links, from the current
	 * envelope: an objection or an exercised right shows at once.
	 */
	readonly objections: readonly SurfaceControl[];
	readonly rights: readonly SurfaceControl[];
	/**
	 * The envelope's Close control, only when the site's presentation asks
	 * for one (`close: true`); by default a notice ends with its
	 * acknowledgement and a choice with its decision buttons. The stock UI
	 * draws it as an icon-only × in the container's top corner (inline-end),
	 * named by the pack's `control.close`, never as a link in the body.
	 * Pressing it is `actions.close()`: `dismiss('close')`, which records
	 * what the pack says closing means. A host that draws its own Close
	 * calls `actions.close()` whether or not this is set.
	 */
	readonly close: SurfaceControl | undefined;
	readonly carriers: Partial<Record<CarrierId, SurfaceCarrier>>;
}

/** A lift waiting for its confirmation (§10.7). */
export interface SurfaceConfirm {
	readonly control: string;
	readonly right: string | undefined;
	readonly requestId: string;
	/** Epoch ms of core's deadline on the session clock, for display; core closes the window. */
	readonly deadline: number;
	/** Times the lift was asked for again while this was open: the surface nudges it. */
	readonly nudges: number;
}

export interface SurfaceState {
	/** Fallback visual appearance from the active policy, when any. */
	readonly appearance: PolicyAppearance | undefined;
	readonly envelope: SurfaceEnvelope | null;
	/** The view this state rendered; `actions` are bound to it. */
	readonly view: SurfaceView | null;
	/** Settings actions: bound to `view`, source `dialog`. */
	readonly actions: SurfaceBoundActions;
	/**
	 * Every word the stock UI shows, from the pack only: `text.ui(slot)`
	 * for a named slot, `text.label(control)` for a control,
	 * `text.descriptionOf` and `text.noteOf` for rows. A missing slot is
	 * listed in `errors` and renders as empty text.
	 */
	readonly text: SurfaceText;
	/** Each named slot's text (`text.ui`), for templates that read a record. */
	readonly slots: Readonly<Record<SurfaceSlot, string>>;
	/** The banner while it is open: from the first time a first layer is due until answered. */
	readonly banner: SurfaceBanner | null;
	/** Whether a mounted banner surface is currently showing an open first layer. */
	readonly bannerOpen: boolean;
	/** The banner's footer, `banner?.footer`. */
	readonly first: SurfaceActions | null;
	/** The banner's `firstLayer.title` and `firstLayer.body` text. */
	readonly title: string | undefined;
	readonly description: string | undefined;
	readonly settings: SurfaceActions | null;
	/**
	 * The envelope's container: the site's choice from its project config.
	 * While the banner is open, `container`, `layout` and `blocking` come
	 * from the view it opened with. For a `data-*` attribute use
	 * `layout.desktop.placement`.
	 */
	readonly container: SurfaceContainer | null;
	/**
	 * The banner's Card, Banner or Drawer on each viewport, as the stock
	 * `ConsentBanner` takes it (`container`): the envelope's container and
	 * edge style through `resolveLayout`. Pick `phone` where
	 * `PHONE_LAYOUT_QUERY` matches, as under contract 1.
	 */
	readonly layout: SurfaceLayout | null;
	/** Whether the banner blocks the page on desktop (`layout.desktop.blocking`). */
	readonly blocking: boolean;
	readonly rows: readonly SurfaceRow[];
	readonly rowViews: readonly SurfaceRowView[];
	/** Code-declared vendors under `necessary` when the envelope has no `purpose:necessary` switch. */
	readonly necessaryCodeVendors?: readonly {
		readonly control: SurfaceControl;
		readonly rowView: SurfaceRowView;
	}[];
	readonly links: SurfaceLinks | null;
	/**
	 * The links required on every page, whatever surface the host mounts
	 * (§4.2): rights placed as persistent links, the notice at collection,
	 * the signal line and the settings link carrying an objectable notice.
	 * `actions` records source `widget`.
	 */
	readonly persistent: {
		readonly rights: readonly SurfaceControl[];
		readonly noticeAtCollection: SurfaceControl | undefined;
		readonly signalStatus: SurfaceControl | undefined;
		readonly settings: SurfaceControl | undefined;
		readonly actions: SurfaceBoundActions;
		/** The region's accessible name (`links.label`), distinct from the settings link's. */
		readonly label: string;
	};
	/** Each right of an alternative group separately, as settings list them. */
	readonly rightEntries: readonly SurfaceRightEntry[];
	/** Footer action labels (`control.<control id>`, Save `control.save`); empty when missing. */
	readonly labels: Partial<Record<SurfaceAction, string>>;
	readonly confirm: SurfaceConfirm | null;
	/** `note.stale-view`, shown after core refused a choice made in a view that has since changed. */
	readonly staleNote: string | undefined;
	/** Whether the draft has a staged edit changing a control, or an unanswered preselected switch. */
	readonly dirty: boolean;
	/** Whether pressing Save would record at least one act (staged edits, preselected switches, or untouched unanswered consent switches). */
	readonly canSave: boolean;
	/**
	 * Each operation's vendor privacy policy, by operation key, where the
	 * session's services give one: the link in a vendor table's row.
	 */
	readonly vendorPolicies: Readonly<Record<string, string>>;
	/** Persistent carriers; the banner's are on `banner.carriers`. */
	readonly carriers: Partial<Record<CarrierId, SurfaceCarrier>>;
	/**
	 * Missing required copy, one line per carrier, locked control or slot
	 * the pack did not send: a development error and a render-check
	 * failure. Each line is logged once with `console.error`.
	 */
	readonly errors: readonly string[];
	readonly noticeHref: string;
	/** `status.exercised`. */
	readonly exercisedText: string;
	/** `control.lift`. */
	readonly liftText: string;
	/** `control.close`. */
	readonly closeText: string;
	/** `confirm.lift`. */
	readonly confirmText: string;
	/** `confirm.lift.yes`. */
	readonly confirmYesText: string;
	/** `control.cancel`. */
	readonly cancelText: string;
}

export interface SurfaceController {
	getState: () => SurfaceState;
	subscribe: (listener: () => void) => () => void;
	/**
	 * A footer action on the banner (`first`) or in settings. Prefer the
	 * bound `state.banner.actions.act` and `state.actions.act`.
	 */
	act: (
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	press: (
		control: string,
		options?: { source?: SurfaceSource; value?: boolean },
		view?: SurfaceView | null
	) => Promise<SurfacePressResult>;
	pressRight: (
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right?: string,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	lift: (
		control: string,
		right?: string,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	/** Confirms the open lift: step 2 under step 1's request. */
	confirmLift: (source?: SurfaceSource) => Promise<SurfacePressResult>;
	cancelLift: () => void;
	/** Close: `dismiss('close')` with the banner's view. */
	close: (view?: SurfaceView | null, source?: SurfaceSource) => void;
	/** An explicit Continue: `dismiss('continue')` with the banner's view. */
	continue: (view?: SurfaceView | null, source?: SurfaceSource) => void;
	toggle: (
		control: string,
		value: boolean,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	/** Escape or Cancel on settings: closes them and drops the draft; nothing is recorded. */
	closeSettings: (host: SurfaceHost) => void;
	/** Hide the open banner locally without recording a dismissal. */
	hideBanner: () => void;
	/** Register a mounted banner surface that is showing the first layer; returns an unregister callback. */
	mountBanner: () => () => void;
	/** Reopen the banner when the current envelope owes a first layer; returns whether it opened. */
	showBanner: () => boolean;
	/**
	 * Call when the settings surface first opens: loads the ICU wording
	 * formatter with the settings code and hands it to the session (§2.5).
	 */
	settingsOpened: () => void;
	/** Records a tap made on the server-rendered banner before hydration (§2.5 rule 2). */
	replayTap: (
		tap: { action: string; at: number; prompt: string | null },
		host: SurfaceHost
	) => boolean;
	bind: (control: string, element: Element) => () => void;
	/**
	 * Delivers `carrier`'s targets once `element` is visible for a frame,
	 * and watches again whenever what the carrier delivers changes. `code`
	 * marks text code replaced on that element: it delivers nothing.
	 */
	observe: (
		carrier: CarrierId,
		element: Element,
		options?: { code?: boolean }
	) => () => void;
	/** The viewport width, for hosts without `matchMedia`; it only decides the container an act records. */
	setViewportWidth: (width: number) => void;
	/**
	 * @deprecated Ignored on the policies session: the envelope decides the
	 * container, edge style and page blocking. Passing `container`, `edgeStyle`
	 * or `blockUntilChoice` logs a one-time development warning.
	 */
	setPresentation: (presentation: SurfaceLayoutInput['presentation']) => void;
	/** Stops every observer, timer and subscription. */
	dispose: () => void;
}

/** First paint renders at this width on every runtime, server included. */
export const FIRST_PAINT_WIDTH = 1024;

const ANSWERS_FIRST_LAYER = new Set(['accept-all', 'reject-all']);
const PRESSES_AT_ONCE = new Set(['objection-switch', 'consent-step']);
const CODE_VENDOR_CONTROL_PREFIX = 'code-vendor:';
export const CODE_VENDOR_SWITCH_KIND = 'code-vendor-switch';

const codeVendorControlId = (vendorId: string, purpose: string): string =>
	`${CODE_VENDOR_CONTROL_PREFIX}${vendorId}@${purpose}`;

const parseCodeVendorControlId = (
	id: string
): { readonly purpose: string; readonly vendorId: string } | null => {
	if (!id.startsWith(CODE_VENDOR_CONTROL_PREFIX)) {
		return null;
	}
	const rest = id.slice(CODE_VENDOR_CONTROL_PREFIX.length);
	const sep = rest.lastIndexOf('@');
	if (sep <= 0 || sep === rest.length - 1) {
		return null;
	}
	return {
		purpose: rest.slice(sep + 1),
		vendorId: rest.slice(0, sep),
	};
};

const policyOperationIdsOf = (env: SurfaceEnvelope): Set<string> => {
	const ids = new Set<string>();
	for (const control of env.controls) {
		if (
			control.kind === 'operation-switch' ||
			control.kind === 'objection-switch'
		) {
			if (control.operation !== undefined) {
				ids.add(control.operation);
			}
			if (control.vendor) {
				ids.add(control.vendor);
			}
		}
	}
	return ids;
};

const syntheticCodeVendorControl = (
	vendor: SurfaceCodeVendor,
	purpose: string,
	parentId: string | undefined,
	refused: boolean
): SurfaceControl => ({
	disabled: vendor.disabled === true || purpose === 'necessary',
	group: 'settings',
	id: codeVendorControlId(vendor.id, purpose),
	kind: CODE_VENDOR_SWITCH_KIND,
	layer: 'settings',
	locked: false,
	operation: vendor.id,
	parent: parentId,
	purposes: [purpose],
	required: false,
	value: !refused,
	vendor: vendor.id,
});

/** What the draft edit `id` made in `seen` no longer matches in `now`. */
const changedSince = function changedSince(
	seen: SurfaceEnvelope,
	now: SurfaceEnvelope,
	id: string
): boolean {
	const before = seen.controls.find((c) => c.id === id);
	const after = now.controls.find((c) => c.id === id);
	return (
		after === undefined ||
		before?.value !== after.value ||
		before?.preselected !== after.preselected ||
		before?.disabled !== after.disabled ||
		before?.lockReason !== after.lockReason
	);
};

// Typed here so the UI needs no Node types; bundlers replace the expression.
declare const process: { env: { NODE_ENV?: string } };

const isProduction = (): boolean => {
	try {
		return process.env.NODE_ENV === 'production';
	} catch {
		return false;
	}
};

let warnedPresentation = false;

/**
 * The request id of a confirmation the controller asks itself: for a right
 * core lifts in one step, so every "allow again" is confirmed.
 */
const OWN_CONFIRM = 'own:';
/** How long that confirmation stays open: core's two-step window. */
const OWN_CONFIRM_MS = 15 * 60 * 1000;
const isOwnConfirm = (requestId: string): boolean =>
	requestId.startsWith(OWN_CONFIRM);

/**
 * A policies session takes container, edge style and page blocking from
 * the policy; a host that passes any of them hears it once in development.
 */
export const warnIgnoredPresentation = function warnIgnoredPresentation(
	presentation: SurfaceLayoutInput['presentation']
): void {
	if (
		warnedPresentation ||
		(presentation?.container === undefined &&
			presentation?.edgeStyle === undefined &&
			presentation?.blockUntilChoice === undefined) ||
		isProduction()
	) {
		return;
	}
	warnedPresentation = true;
	console.warn(
		"[inth] A policies session takes its container, edge style and page blocking from the policy; `container`, `edgeStyle` and `blockUntilChoice` are ignored. Set page blocking with the policy's scroll lock, per region or as the site default."
	);
};

const loadFormatter = async (): Promise<SurfaceWordingFormatter> => {
	const { formatMessage } = await import('@inth/policy-packs/message');
	return (template, variables) => formatMessage(template, variables as never);
};

/** What an open banner shows, fixed when it opened. */
type Shown = Omit<SurfaceBanner, 'actions' | 'policy'>;

interface BannerContext {
	/** The policy (hash) this banner is for. */
	policy: string | undefined;
	/** What it shows: set only while `open`. */
	shown: Shown | null;
	/** How it ended: set only while `done`. */
	by: 'answered' | 'dismissed' | undefined;
}

type BannerEvent =
	| { type: 'reset'; policy: string | undefined }
	| { type: 'open'; policy: string | undefined; shown: Shown }
	| {
			type: 'end';
			policy: string | undefined;
			by?: 'answered' | 'dismissed';
	  }
	| { type: 'dismissed' };

const openBanner = ({
	event,
}: {
	event: { policy: string | undefined; shown: Shown };
}): { context: BannerContext; target: 'open' } => ({
	context: { by: undefined, policy: event.policy, shown: event.shown },
	target: 'open',
});

const resetBanner = ({
	event,
}: {
	event: { policy: string | undefined };
}): { context: BannerContext; target: 'unseen' } => ({
	context: { by: undefined, policy: event.policy, shown: null },
	target: 'unseen',
});

const endBanner = ({
	event,
}: {
	event: { policy: string | undefined; by?: 'answered' | 'dismissed' };
}): { context: BannerContext; target: 'done' } => ({
	context: { by: event.by, policy: event.policy, shown: null },
	target: 'done',
});

/**
 * The banner of one policy on this page load (§4.3): `unseen` until a first
 * layer is first due, `open` until answered, then `done`. Another policy's
 * banner starts `unseen` again. Only `open` shows something, and only
 * `done` says how it ended.
 */
const bannerMachine = createFSM<
	BannerContext,
	BannerEvent,
	Record<'done' | 'open' | 'unseen', unknown>
>({
	context: { by: undefined, policy: undefined, shown: null },
	initial: 'unseen',
	states: {
		done: {
			on: {
				dismissed: { context: { by: 'dismissed' } },
				open: openBanner,
				reset: resetBanner,
			},
		},
		open: { on: { end: endBanner, open: openBanner, reset: resetBanner } },
		unseen: { on: { end: endBanner, open: openBanner, reset: resetBanner } },
	},
});

// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure over the session, its draft and listeners.
export const createSurfaceController = function createSurfaceController(
	session: ControllerSession,
	options: {
		adapter?: SurfaceAdapter;
		/** Without `matchMedia`, the width a responsive act is recorded at until the viewport is read. */
		viewportWidth?: number;
		/** Loads the formatter `settingsOpened` hands the session; the ICU one by default. */
		loadFormatter?: () => Promise<SurfaceWordingFormatter>;
		/**
		 * @deprecated Ignored on the policies session: the envelope decides the
		 * container, edge style and page blocking (see {@link SurfaceController.setPresentation}).
		 */
		presentation?: SurfaceLayoutInput['presentation'];
	} = {}
): SurfaceController {
	const adapter = options.adapter ?? createDomAdapter();
	const listeners = new Set<() => void>();
	const running = new Set<() => void>();
	const delivered = new Set<string>();
	const reported = new Set<string>();
	const draft = new Map<string, boolean>();
	const codeVendorDraft = new Map<string, boolean>();
	const codeVendorStagedAt = new Map<string, number>();
	let draftView: SurfaceView | null = null;
	let width = options.viewportWidth ?? FIRST_PAINT_WIDTH;
	warnIgnoredPresentation(options.presentation);
	let confirm: SurfaceConfirm | null = null;
	/** The surface the open question was last asked on: a prompt's ends with it. */
	let confirmFrom: SurfaceSource | undefined;
	/**
	 * Edits staged so far, with each switch's last one and the view it was
	 * made in, and prompts ended: what a slow answer compares with.
	 */
	let edits = 0;
	const stagedAt = new Map<
		string,
		{ at: number; view: SurfaceView | null | undefined }
	>();
	let prompts = 0;
	let staleNote = false;
	let formatterAsked = false;
	const banner = runFSM(bannerMachine);
	let local = 0;
	/** The view a lift waiting for the controller's own confirmation was asked in. */
	let ownLiftView: SurfaceView | null | undefined;
	/** Takes a step back in core. The controller's own question has none there. */
	const cancelStep = (requestId: string): void => {
		if (!isOwnConfirm(requestId)) {
			session.cancel(requestId);
		}
	};
	let mountedBanners = 0;
	let cached: SurfaceState | null = null;
	let cachedFrom: {
		awaiting: boolean;
		codeRefused: unknown;
		codeVendors: unknown;
		envelope: unknown;
		gates: unknown;
		policy: unknown;
		dismissed: unknown;
		staleRejections: number;
		view: unknown;
		local: number;
		lifts: string;
	} | null = null;
	let unsubscribe: (() => void) | null = null;
	let disposed = false;
	/** Dismissals this controller has in flight, and core's last one it has followed. */
	let dismissing = 0;
	let seenDismissal: unknown = null;
	let seenStaleRejections = session.staleRejections ?? 0;

	interface Watch {
		readonly carrier: CarrierId;
		readonly element: Element;
		readonly code: boolean;
		armed: string | null;
		stop: (() => void) | null;
	}
	const watches = new Set<Watch>();

	const track = function track(cancel: () => void): () => void {
		const stop = () => {
			running.delete(stop);
			cancel();
		};
		running.add(stop);
		return stop;
	};

	/** Reports a slot the pack did not send, once per page. */
	const reportMissing = function reportMissing(slot: string): void {
		const error = `${slot}: no pack wording for this slot`;
		if (!reported.has(error)) {
			reported.add(error);
			console.error(`@inth/sdk: ${error}; it renders empty.`);
		}
	};

	const textNow = (
		onMissing: (slot: string) => void = reportMissing
	): SurfaceText =>
		createSurfaceText(
			{
				language: session.view?.wording?.language ?? 'en',
				slotText: (slot) => session.slotText(slot),
				template: (slot) => {
					const row = session.view?.wording?.slots.find(([id]) => id === slot);
					return row ? { lang: row[3], locked: row[2], text: row[1] } : null;
				},
			},
			getTextDirection,
			onMissing
		);

	const viewSessionViews = new WeakMap<
		SurfaceView,
		ControllerSession['view']
	>();

	const viewOf = (env: SurfaceEnvelope, text: SurfaceText): SurfaceView => {
		const result: SurfaceView = {
			authority: session.subjectId ?? null,
			capture: session.capture(),
			container: env.container,
			envelope: env,
			language: text.language,
			policy: session.view?.policy.hash,
			revision: env.controls[0]?.viewRevision,
			wording: session.view?.wording?.templateSet,
		};
		viewSessionViews.set(result, session.view);
		return result;
	};

	const isViewCurrent = (shownIn: SurfaceView | null | undefined): boolean => {
		if (!shownIn || !session.envelope || !session.view) {
			return false;
		}
		if (
			viewSessionViews.has(shownIn) &&
			viewSessionViews.get(shownIn) !== session.view
		) {
			return false;
		}
		if (
			shownIn.envelope !== session.envelope ||
			shownIn.envelope.hash !== session.envelope.hash ||
			shownIn.policy !== session.view.policy.hash ||
			shownIn.authority !== (session.subjectId ?? null) ||
			shownIn.revision !== session.envelope.controls[0]?.viewRevision ||
			shownIn.wording !== session.view.wording?.templateSet
		) {
			return false;
		}
		if (
			shownIn.capture &&
			(shownIn.capture.envelope !== session.envelope ||
				shownIn.capture.envelope.hash !== session.envelope.hash)
		) {
			return false;
		}
		return true;
	};

	/** The layout `env` renders with: its own container, edge style and blocking, within the policy's limits. */
	const layoutOf = (env: SurfaceEnvelope): SurfaceLayout =>
		resolveSurfaceLayout(env, {
			iab:
				session.view?.policy.adapters?.some((a) => a.kind === 'iab-tcf') ===
				true,
			pageBlocking: session.view?.policy.duties?.pageBlocking,
		});

	/** The container on screen now, by the media query the stock banner picks its layout with. */
	const onScreen = function onScreen(view: SurfaceView): SurfaceContainer {
		const layout = layoutOf(view.envelope);
		const phone = adapter.narrow?.() ?? isPhoneWidth(width);
		return renderedContainerOf(phone ? layout.phone : layout.desktop);
	};

	const carriersOf = function carriersOf(
		env: SurfaceEnvelope,
		text: SurfaceText,
		keep: (id: CarrierId) => boolean
	): Partial<Record<CarrierId, SurfaceCarrier>> {
		const targets = carrierTargets(env, session.view?.policy.notices ?? []);
		const links = surfaceLinks(env);
		const unsent = (label: SurfaceLabel | null) =>
			!label || label.code === true;
		const copy: Partial<Record<CarrierId, string | undefined>> = {
			firstLayer: unsent(text.slot(NOTICE_SLOTS.firstLayerBody))
				? NOTICE_SLOTS.firstLayerBody
				: undefined,
			noticeAtCollection:
				links.noticeAtCollection &&
				unsent(text.labelOf(links.noticeAtCollection))
					? NOTICE_SLOTS.noticeAtCollection
					: undefined,
			settingsLink:
				links.settings && unsent(text.labelOf(links.settings))
					? NOTICE_SLOTS.settingsLink
					: undefined,
		};
		const out: Partial<Record<CarrierId, SurfaceCarrier>> = {};
		for (const [id, list] of Object.entries(targets) as [
			CarrierId,
			readonly string[],
		][]) {
			if (!keep(id)) {
				continue;
			}
			const objection = id.startsWith('objection:')
				? env.controls.find((c) => `objection:${c.id}` === id)
				: undefined;
			const missing =
				copy[id] ??
				(objection && unsent(text.labelOf(objection))
					? objection.id
					: undefined);
			out[id] = { missing: missing ? [missing] : [], targets: list };
		}
		return out;
	};

	const placedPersistent = (control: SurfaceControl): boolean =>
		(control.rights ?? []).some((id) =>
			session.view?.policy.rights
				?.find((r) => r.id === id)
				?.placement.includes('persistent-link')
		);

	const snapshotBanner = function snapshotBanner(env: SurfaceEnvelope): Shown {
		const text = textNow();
		const links = surfaceLinks(env);
		return {
			body: text.slot(NOTICE_SLOTS.firstLayerBody),
			carriers: carriersOf(
				env,
				text,
				(id) => id === 'firstLayer' || id.startsWith('objection:')
			),
			close: links.close?.layer === 'first' ? links.close : undefined,
			footer: surfaceActions(env, 'first'),
			objections: links.objections.filter((c) => c.layer === 'first'),
			rights: links.rights.filter(
				(c) => c.layer === 'first' && !placedPersistent(c)
			),
			title: text.slot(NOTICE_SLOTS.firstLayerTitle),
			view: viewOf(env, text),
		};
	};

	/**
	 * Moves the banner. Leaving `open` ends the prompt: it counts as an
	 * ended prompt, and a lift it asked for is no longer asked, confirmed or
	 * not, unless an answer ends it (`answered`), which leaves the question
	 * to whoever handles that answer. A local helper because the runner ends
	 * a state's scope on a context change too, and a banner shown again is
	 * no ended prompt.
	 */
	const moveBanner = function moveBanner(
		event: BannerEvent,
		answer = false
	): void {
		const wasOpen = banner.matches('open');
		banner.send(event);
		if (!wasOpen || banner.matches('open')) {
			return;
		}
		prompts += 1;
		if (!answer && confirm && confirmFrom === 'banner') {
			const { requestId } = confirm;
			confirm = null;
			confirmFrom = undefined;
			// Core takes it back once the change that ended the banner is
			// over: a session notifying its subscribers is not re-entered.
			queueMicrotask(() => {
				// Unless another surface has asked for it since.
				if (!disposed && confirm?.requestId !== requestId) {
					cancelStep(requestId);
				}
			});
		}
	};

	const bannerPolicy = (): string | undefined =>
		banner.getSnapshot().context.policy;

	const rebaseDraft = function rebaseDraft(env: SurfaceEnvelope | null): void {
		if (!draftView || !env) {
			return;
		}
		for (const id of [...draft.keys()]) {
			// Against the view the switch itself was staged in: one made
			// after the change it is refused for has seen it.
			const seen = stagedAt.get(id)?.view ?? draftView;
			if (changedSince(seen.envelope, env, id)) {
				draft.delete(id);
				stagedAt.delete(id);
			}
		}
		draftView = draft.size > 0 ? viewOf(env, textNow()) : null;
		// What is left was shown again in this view.
		for (const edit of stagedAt.values()) {
			edit.view = draftView;
		}
	};

	/**
	 * Follows a Close or Continue core accepted that this controller did not
	 * make (a host's own `session.dismiss`): it ends this policy's banner as
	 * the banner's own × does, and the switches staged before it are dropped
	 * (§3.4, §4.3). Core keeps the prompt ended for this page load, so a
	 * banner not opened yet stays closed.
	 */
	const followDismissal = function followDismissal(
		policy: string | undefined
	): void {
		const dismissal = session.dismissed ?? null;
		// One of the controller's own is followed by its own answer.
		if (dismissing > 0 || dismissal === seenDismissal) {
			return;
		}
		seenDismissal = dismissal;
		if (dismissal === null || dismissal.policy !== policy) {
			return;
		}
		if (banner.matches('done')) {
			banner.send({ type: 'dismissed' });
			return;
		}
		if (banner.matches('open')) {
			draft.clear();
			stagedAt.clear();
			codeVendorDraft.clear();
			codeVendorStagedAt.clear();
			draftView = null;
			staleNote = false;
		}
		moveBanner({ by: 'dismissed', policy, type: 'end' });
	};

	/**
	 * Follows a server `422 stale-view` rejection of a non-restrictive act:
	 * rebases as a locally refused press does, and opens a banner this
	 * controller ended with an answer (not a dismissal) while a first layer
	 * is still due.
	 */
	const followStaleRejections = function followStaleRejections(
		env: SurfaceEnvelope | null,
		policy: string | undefined
	): void {
		const count = session.staleRejections ?? 0;
		if (count <= seenStaleRejections) {
			return;
		}
		seenStaleRejections = count;
		if (banner.matches('open')) {
			moveBanner(
				env === null || env.firstLayer === 'none'
					? { policy: bannerPolicy(), type: 'end' }
					: { policy: bannerPolicy(), shown: snapshotBanner(env), type: 'open' }
			);
		} else if (
			banner.matches('done') &&
			banner.getSnapshot().context.by === 'answered' &&
			env !== null &&
			env.firstLayer !== 'none'
		) {
			moveBanner({ policy, shown: snapshotBanner(env), type: 'open' });
		}
		rebaseDraft(env);
		staleNote = true;
	};

	/**
	 * Follows the session: opens the banner the first time a first layer is
	 * due, once per page and policy, and ends it as the session says. Runs
	 * when the session changes and when an action resumes, never on a
	 * read, so a banner ends the same whether a surface read in between.
	 */
	const reconcile = function reconcile(): void {
		const before = banner.getSnapshot();
		const asked = confirm;
		const env = session.envelope;
		const policy = session.view?.policy.hash;
		if (bannerPolicy() !== policy) {
			// Another policy's banner is another prompt: a lift the old one
			// asked for is not asked on the new, answered yet or not.
			moveBanner({ policy, type: 'reset' });
		}
		followDismissal(policy);
		followStaleRejections(env, policy);
		if (
			env !== null &&
			env.firstLayer !== 'none' &&
			banner.matches('unseen') &&
			// Not yet: the session is still asking the server what this
			// visitor chose. An open banner is never taken from under a
			// visitor, so one opened now would stay up when the answer is
			// that nothing is owed.
			session.awaitingFirstState !== true
		) {
			moveBanner({
				policy,
				shown: snapshotBanner(session.firstDueEnvelope ?? env),
				type: 'open',
			});
		}
		// The next read builds the state again.
		if (banner.getSnapshot() !== before || confirm !== asked) {
			local += 1;
		}
	};

	/** A row's label, description and note, each with its language. */
	const labelled = function labelled(
		text: SurfaceText,
		control: SurfaceControl
	): Omit<SurfaceRowView, 'checked' | 'children' | 'disabled'> {
		const label = text.labelOf(control);
		const description = text.descriptionOf(control);
		const note = text.noteOf(control);
		return {
			description: description?.text,
			descriptionLang: description?.lang,
			id: control.id,
			kind: control.kind,
			lang: label?.lang ?? text.language,
			note: note?.text,
			noteLang: note?.lang,
			title: label?.text ?? '',
		};
	};

	const refusedSetOf = (): Set<string> => {
		const refused = session.codeVendors?.refused;
		return refused && refused.length > 0 ? new Set(refused) : new Set<string>();
	};

	const isPolicyOwnedVendor = (
		vendorId: string,
		covered: ReadonlySet<string>
	): boolean =>
		covered.has(vendorId) ||
		session.gates?.has(vendorId) === true ||
		session.policy?.operations?.some(
			(op) =>
				op.key === vendorId ||
				op.service === vendorId ||
				op.key.startsWith(`${vendorId}/`)
		) === true ||
		session.view?.services?.some(
			(svc) =>
				svc.id === vendorId ||
				svc.operations.some(
					(op) => op === vendorId || op.startsWith(`${vendorId}/`)
				)
		) === true;

	const eligibleCodeVendors = (
		env: SurfaceEnvelope | null
	): readonly SurfaceCodeVendor[] => {
		const declared = session.codeVendors?.declared;
		if (!env || !declared || declared.length === 0) {
			return [];
		}
		const covered = policyOperationIdsOf(env);
		return declared.filter(
			(vendor) => !isPolicyOwnedVendor(vendor.id, covered)
		);
	};

	const checkedPurposesOf = (rows: readonly SurfaceRow[]): Set<string> =>
		new Set(
			rows.flatMap((row) => {
				const purpose =
					row.control.kind === 'purpose-switch'
						? row.control.purposes?.[0]
						: undefined;
				return purpose !== undefined && row.checked ? [purpose] : [];
			})
		);

	const activeCodeVendorDecisions = (
		codeVendorsById: ReadonlyMap<string, SurfaceCodeVendor>,
		checkedPurposes: ReadonlySet<string>,
		refusedSet: ReadonlySet<string>
	): Map<string, boolean> => {
		const decisions = new Map<string, boolean>();
		for (const [id, value] of codeVendorDraft) {
			const vendor = codeVendorsById.get(id);
			if (!vendor || vendor.disabled === true) {
				continue;
			}
			if (value === !refusedSet.has(id)) {
				continue;
			}
			if (!vendor.categories.some((purpose) => checkedPurposes.has(purpose))) {
				continue;
			}
			decisions.set(id, value);
		}
		return decisions;
	};

	const codeVendorGranted = (
		vendor: SurfaceCodeVendor,
		refusedSet: ReadonlySet<string>
	): boolean => {
		if (vendor.disabled === true) {
			return true;
		}
		const staged = codeVendorDraft.get(vendor.id);
		return staged === undefined ? !refusedSet.has(vendor.id) : staged;
	};

	const rowsWithCodeVendors = (
		env: SurfaceEnvelope | null,
		codeVendors: readonly SurfaceCodeVendor[],
		refusedSet: ReadonlySet<string>
	): SurfaceRow[] => {
		const baseRows = env ? surfaceRows(env, draft) : [];
		if (codeVendors.length === 0) {
			return baseRows;
		}
		return baseRows.map((row) => {
			const purpose =
				row.control.kind === 'purpose-switch'
					? row.control.purposes?.[0]
					: undefined;
			if (purpose === undefined) {
				return row;
			}
			const matching = codeVendors.filter((vendor) =>
				vendor.categories.includes(purpose)
			);
			if (matching.length === 0) {
				return row;
			}
			const parentActive =
				row.checked ||
				((draft.get(row.control.id) ?? controlInitiallyChecked(row.control)) &&
					matching.some(
						(vendor) =>
							vendor.disabled !== true && codeVendorGranted(vendor, refusedSet)
					));
			const extra = matching.map((vendor): SurfaceRow => {
				const control = syntheticCodeVendorControl(
					vendor,
					purpose,
					row.control.id,
					refusedSet.has(vendor.id)
				);
				const disabled = control.disabled === true;
				const checked = disabled
					? true
					: parentActive && codeVendorGranted(vendor, refusedSet);
				return {
					checked,
					children: [],
					control,
					disabled,
					needsGuardian: false,
					unanswered: false,
				};
			});
			return {
				...row,
				checked: parentActive,
				children: [...row.children, ...extra],
			};
		});
	};

	const codeVendorRowView = (
		text: SurfaceText,
		vendor: SurfaceCodeVendor,
		control: SurfaceControl,
		checked: boolean,
		disabled: boolean
	): SurfaceRowView => ({
		checked,
		children: [],
		description: vendor.description,
		descriptionLang: undefined,
		disabled,
		id: control.id,
		kind: control.kind,
		lang: text.language,
		note: vendor.description,
		noteLang: undefined,
		title: vendor.name ?? vendor.id,
	});

	const rowView = function rowView(
		text: SurfaceText,
		row: SurfaceRow,
		codeVendorsById?: ReadonlyMap<string, SurfaceCodeVendor>
	): SurfaceRowView {
		const { control } = row;
		if (
			control.kind === CODE_VENDOR_SWITCH_KIND &&
			control.operation !== undefined
		) {
			const vendor = codeVendorsById?.get(control.operation);
			if (vendor) {
				return codeVendorRowView(
					text,
					vendor,
					control,
					row.checked,
					row.disabled
				);
			}
		}
		return {
			...labelled(text, control),
			checked: row.checked,
			children: row.children.map((child) =>
				rowView(text, child, codeVendorsById)
			),
			disabled: row.disabled,
		};
	};

	/** Why a lift of `right` is refused now: the session's rule, never a copy. */
	const liftRefusalOf = (right: string): string | undefined =>
		session.liftRefusal?.(right);

	const rightEntriesOf = (
		text: SurfaceText,
		links: SurfaceLinks | null
	): SurfaceRightEntry[] =>
		(links?.rights ?? []).flatMap((control) =>
			(control.rights ?? []).map((right) => {
				const exercised = control.exercised?.includes(right) ?? false;
				const liftRefusal = exercised ? liftRefusalOf(right) : undefined;
				// The entry's control reads as locked, so every surface that
				// shows a locked right with its note shows this one.
				const shown: SurfaceControl =
					liftRefusal === undefined
						? control
						: { ...control, disabled: true, lockReason: liftRefusal };
				return {
					control: shown,
					exercised,
					label:
						(control.rights?.length ?? 0) > 1
							? (text.slot(`control.right:${right}`)?.text ??
								text.label(control))
							: text.label(control),
					liftNote:
						liftRefusal === undefined ? undefined : text.noteOf(shown)?.text,
					liftRefusal,
					right,
				};
			})
		);

	const confirmNow = function confirmNow(): SurfaceConfirm | null {
		if (confirm && isOwnConfirm(confirm.requestId)) {
			// The controller's own question, open for the same window as core's.
			return Date.now() < confirm.deadline ? confirm : null;
		}
		// Core lists a step 1 only inside its window on the session clock.
		return confirm &&
			session.pendingLifts.some((p) => p.requestId === confirm?.requestId)
			? confirm
			: null;
	};

	// oxlint-disable-next-line complexity -- One projection of the envelope.
	const compute = function compute(): SurfaceState {
		const env = session.envelope;
		const missing = new Set<string>();
		const text = textNow((slot) => {
			missing.add(slot);
			reportMissing(slot);
		});
		const slots = Object.fromEntries(
			SURFACE_SLOTS.map((id) => [id, env ? text.ui(id) : ''])
		) as Record<SurfaceSlot, string>;
		// The panel's own wording must come from the pack too.
		if (env) {
			for (const id of SURFACE_PANEL_SLOTS) {
				text.panelOf(id);
			}
		}
		// Every control's label, description and note must come from the pack.
		for (const c of env?.controls ?? []) {
			text.labelOf(c);
			text.descriptionOf(c);
			text.noteOf(c);
		}
		const view = env ? viewOf(env, text) : null;
		const { shown } = banner.getSnapshot().context;
		// The banner's own view: delivery that ends the first layer does not move it.
		const layoutEnv = shown?.view.envelope ?? env;
		const layout = layoutEnv ? layoutOf(layoutEnv) : null;
		const settings = env ? surfaceActions(env, 'settings') : null;
		const labels: Partial<Record<SurfaceAction, string>> = {};
		for (const actions of [settings, shown?.footer]) {
			for (const [action, id] of Object.entries(actions?.controls ?? {})) {
				labels[action as SurfaceAction] =
					id === SAVE_CONTROL
						? text.ui('control.save')
						: (text.slot(`control.${id}`)?.text ?? '');
			}
		}
		const links = env ? surfaceLinks(env) : null;
		const codeVendors = eligibleCodeVendors(env);
		const codeVendorsById = new Map(
			codeVendors.map((vendor) => [vendor.id, vendor])
		);
		const refusedSet = refusedSetOf();
		const rows = rowsWithCodeVendors(env, codeVendors, refusedSet);
		const hasNecessaryRow = rows.some(
			(row) =>
				row.control.kind === 'purpose-switch' &&
				row.control.purposes?.[0] === 'necessary'
		);
		const necessaryCodeVendors =
			!hasNecessaryRow && codeVendors.length > 0
				? codeVendors
						.filter((vendor) => vendor.categories.includes('necessary'))
						.map((vendor) => {
							const control = syntheticCodeVendorControl(
								vendor,
								'necessary',
								undefined,
								false
							);
							return {
								control,
								rowView: codeVendorRowView(text, vendor, control, true, true),
							};
						})
				: [];
		const checkedPurposes = checkedPurposesOf(rows);
		const legal = session.view?.legalLinks ?? {};
		const carriers = env
			? carriersOf(
					env,
					text,
					(id) => id === 'noticeAtCollection' || id === 'settingsLink'
				)
			: {};
		const errors = [
			...Object.entries({ ...shown?.carriers, ...carriers }).flatMap(
				([id, c]) =>
					c && c.missing.length > 0
						? [`${id}: no pack wording for ${c.missing.join(', ')}`]
						: []
			),
			...(env?.controls ?? [])
				.filter((c) => c.locked && !text.labelOf(c))
				.map((c) => `${c.id}: no pack wording for this locked control`),
			...[...missing].map((slot) => `${slot}: no pack wording for this slot`),
		];
		const shownBanner: SurfaceBanner | null = shown
			? {
					...shown,
					// oxlint-disable-next-line no-use-before-define -- `compute` runs only once a state is read, after every action exists.
					actions: makeActions('first', () => shown.view, 'banner'),
					objections: shown.objections.map(
						(c) =>
							env?.controls.find((now) => now.id === c.id) ?? {
								...c,
								disabled: true,
							}
					),
					policy: bannerPolicy(),
					// A right's status shows as soon as it is exercised.
					rights: shown.rights.map(
						(c) => env?.controls.find((now) => now.id === c.id) ?? c
					),
				}
			: null;
		const hasCodeVendorChanges =
			activeCodeVendorDecisions(codeVendorsById, checkedPurposes, refusedSet)
				.size > 0;
		const envelopeDirty =
			(env?.controls.some(
				(c) =>
					c.disabled !== true &&
					c.value === 'unanswered' &&
					c.preselected === true
			) ??
				false) ||
			[...draft].some(([id, value]) => {
				const control = env?.controls.find((c) => c.id === id);
				return (
					control !== undefined && value !== controlInitiallyChecked(control)
				);
			});
		const dirty = envelopeDirty || hasCodeVendorChanges;
		const sessionCanSave =
			session.canSave === undefined
				? envelopeDirty
				: session.canSave({
						draft,
						view: (draftView ?? view)?.capture ?? undefined,
					});
		const canSave = sessionCanSave || hasCodeVendorChanges;
		const rightEntries = rightEntriesOf(text, links);
		const vendorPolicies: Record<string, string> = {};
		for (const vendor of codeVendors) {
			if (vendor.privacyPolicyUrl) {
				vendorPolicies[vendor.id] = vendor.privacyPolicyUrl;
			}
		}
		for (const service of session.view?.services ?? []) {
			const url = service.vendor.privacyPolicyUrl;
			if (url) {
				for (const operation of service.operations) {
					vendorPolicies[operation] = url;
				}
			}
		}
		return {
			// oxlint-disable-next-line no-use-before-define -- As above.
			actions: makeActions('settings', () => view, 'dialog'),
			appearance: session.view?.policy.appearance,
			banner: shownBanner,
			bannerOpen: shownBanner !== null && mountedBanners > 0,
			blocking: layout?.desktop.blocking ?? false,
			canSave,
			cancelText: slots['control.cancel'],
			carriers,
			closeText: slots['control.close'],
			confirm: confirmNow(),
			confirmText: slots['confirm.lift'],
			confirmYesText: slots['confirm.lift.yes'],
			container: layoutEnv?.container ?? null,
			description: shown?.body?.text,
			dirty,
			envelope: env,
			errors,
			exercisedText: slots['status.exercised'],
			first: shown?.footer ?? null,
			labels,
			layout,
			liftText: slots['control.lift'],
			links,
			necessaryCodeVendors:
				necessaryCodeVendors.length > 0 ? necessaryCodeVendors : undefined,
			noticeHref:
				(links?.noticeAtCollection && legal[links.noticeAtCollection.id]) ??
				legal.privacyPolicy ??
				'#',
			persistent: {
				// oxlint-disable-next-line no-use-before-define -- As above.
				actions: makeActions('first', () => view, 'widget'),
				label: slots['links.label'],
				noticeAtCollection: links?.noticeAtCollection,
				rights: (links?.rights ?? []).filter(placedPersistent),
				settings: links?.settings,
				// "Opt-Out Request Honored" is true while a right is held. After a
				// lift none is, whatever the browser still sends.
				signalStatus:
					rightEntries.length === 0 ||
					rightEntries.some((entry) => entry.exercised)
						? links?.signalStatus
						: undefined,
			},
			rightEntries,
			rowViews: [
				...rows.map((row) => rowView(text, row, codeVendorsById)),
				...(links?.objections ?? []).map((c) => ({
					...labelled(text, c),
					checked: c.value === true,
					children: [],
					disabled: c.disabled === true,
				})),
			],
			rows,
			settings,
			slots,
			staleNote: staleNote ? slots['note.stale-view'] : undefined,
			text,
			title: shown?.title?.text,
			vendorPolicies,
			view,
		};
	};

	const liftsKey = () => session.pendingLifts.map((p) => p.requestId).join(' ');

	const sameStateInputs = (
		left: NonNullable<typeof cachedFrom>,
		right: NonNullable<typeof cachedFrom>
	): boolean =>
		left.awaiting === right.awaiting &&
		left.codeRefused === right.codeRefused &&
		left.codeVendors === right.codeVendors &&
		left.envelope === right.envelope &&
		left.gates === right.gates &&
		left.policy === right.policy &&
		left.dismissed === right.dismissed &&
		left.staleRejections === right.staleRejections &&
		left.view === right.view &&
		left.local === right.local &&
		left.lifts === right.lifts;

	// The same envelope, view and local state give the same state object,
	// subscribed or not, so a framework can compare snapshots by identity.
	const getState = (): SurfaceState => {
		const { envelope, gates, policy, view } = session;
		const nextFrom: NonNullable<typeof cachedFrom> = {
			awaiting: session.awaitingFirstState === true,
			codeRefused: session.codeVendors?.refused,
			codeVendors: session.codeVendors?.declared,
			dismissed: session.dismissed ?? null,
			envelope,
			gates,
			lifts: confirm ? liftsKey() : '',
			local,
			policy,
			staleRejections: session.staleRejections ?? 0,
			view,
		};
		if (
			cached === null ||
			cachedFrom === null ||
			!sameStateInputs(cachedFrom, nextFrom)
		) {
			// Keyed before the state is built: a lift that expires while it is
			// built leaves a key that is behind, so the next read builds again.
			cached = compute();
			cachedFrom = nextFrom;
			for (const error of cached.errors) {
				if (!reported.has(error)) {
					reported.add(error);
					console.error(
						`@inth/sdk: ${error}; nothing it carries is delivered.`
					);
				}
			}
		}
		return cached;
	};

	const carriedBy = (state: SurfaceState, carrier: CarrierId) =>
		carrier === 'firstLayer' || carrier.startsWith('objection:')
			? state.banner?.carriers[carrier]
			: state.carriers[carrier];

	/** (Re)watches `watch` when what its carrier still has to deliver changed. */
	const arm = function arm(watch: Watch): void {
		const seen = carriedBy(getState(), watch.carrier);
		const owed =
			seen && !watch.code && seen.missing.length === 0
				? seen.targets.filter((t) => !delivered.has(t))
				: [];
		const key = owed.length > 0 ? owed.join('\n') : null;
		if (key === watch.armed && (key === null || watch.stop)) {
			return;
		}
		watch.stop?.();
		watch.stop = null;
		watch.armed = key;
		if (key === null) {
			return;
		}
		watch.stop = adapter.observeVisible(watch.element, () => {
			watch.stop = null;
			watch.armed = null;
			// At the frame: deliver only what the carrier still renders.
			const still = carriedBy(getState(), watch.carrier);
			if (!still || still.missing.length > 0) {
				return;
			}
			for (const target of owed) {
				if (still.targets.includes(target) && !delivered.has(target)) {
					delivered.add(target);
					session.markDelivered(target);
				}
			}
		});
	};

	// The banner follows the session as it changes, read or not.
	reconcile();
	const stopReconciling = session.subscribe(reconcile);

	const notify = function notify(): void {
		local += 1;
		for (const watch of watches) {
			arm(watch);
		}
		for (const listener of listeners) {
			listener();
		}
	};

	/**
	 * Ends the banner for an answer core took under `policy`, the policy
	 * when the act was made. Core checks the view as it takes an act, then
	 * stores it before it answers: an answer that lands once another policy
	 * arrived is not the new banner's, which the visitor has yet to see.
	 */
	const answered = function answered(
		by: 'answered' | 'dismissed',
		policy: string | undefined
	): void {
		if (policy !== session.view?.policy.hash) {
			return;
		}
		if (!banner.matches('done')) {
			// An answer ends the prompt even before its banner opened.
			if (banner.matches('unseen')) {
				prompts += 1;
			}
			moveBanner({ by, policy, type: 'end' }, true);
			notify();
		} else if (by === 'dismissed') {
			banner.send({ type: 'dismissed' });
		}
	};

	/** Takes back a lift's open question, unconfirmed; whether one was open. */
	const dropConfirm = function dropConfirm(): boolean {
		if (!confirm) {
			return false;
		}
		cancelStep(confirm.requestId);
		confirm = null;
		confirmFrom = undefined;
		return true;
	};

	/**
	 * Core refused a choice made in a view that changed (§3.4 rule 3): show
	 * the current one, keep only edits to controls that did not change, and
	 * say so. Nothing retries with the old view.
	 */
	const rebase = function rebase(): void {
		const env = session.envelope;
		if (banner.matches('open')) {
			if (env === null || env.firstLayer === 'none') {
				// Its open question goes with it, taken back at once.
				if (confirmFrom === 'banner') {
					dropConfirm();
				}
				moveBanner({ policy: bannerPolicy(), type: 'end' });
			} else {
				moveBanner({
					policy: bannerPolicy(),
					shown: snapshotBanner(env),
					type: 'open',
				});
			}
		}
		rebaseDraft(env);
		staleNote = true;
		notify();
	};

	/** What every act carries: the view it was made in and the container on screen (§3.4 rule 3, §4.3). */
	const stamp = function stamp(
		view: SurfaceView | null | undefined
	): SurfacePressOptions {
		const shownIn = view ?? getState().view;
		if (!shownIn) {
			return {};
		}
		const out: SurfacePressOptions = { container: onScreen(shownIn) };
		if (shownIn.capture) {
			out.view = shownIn.capture;
		}
		return out;
	};

	const settled = async function settled<T extends SurfacePressResult>(
		result: Promise<T>
	): Promise<T> {
		const out = await result;
		if (!disposed && !out.ok && out.reason === 'stale-view') {
			rebase();
		} else if (!disposed && out.ok && staleNote) {
			staleNote = false;
			notify();
		}
		return out;
	};

	const openConfirm = function openConfirm(
		control: string,
		right: string | undefined,
		step: { requestId: string; expiresAt: string },
		source: SurfaceSource | undefined
	): void {
		// A question another surface has open is never the banner's for
		// asking again: only the banner's own ends with the prompt.
		if (confirm?.requestId !== step.requestId || source !== 'banner') {
			confirmFrom = source;
		}
		confirm = {
			control,
			deadline: Date.parse(step.expiresAt),
			// Asked for again while its confirmation is open: a nudge.
			nudges: confirm?.requestId === step.requestId ? confirm.nudges + 1 : 0,
			requestId: step.requestId,
			right,
		};
		notify();
	};

	const press = async function press(
		control: string,
		pressOptions: SurfacePressOptions,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		const shownIn = (view ?? getState().view)?.envelope;
		const entry = shownIn?.controls.find((c) => c.id === control);
		const asked = prompts;
		const pressedUnder = session.view?.policy.hash;
		const result = await settled(
			session.press(control, { ...stamp(view), ...pressOptions })
		);
		if (disposed) {
			return result;
		}
		if (result.ok && result.confirmationRequired) {
			// A policy that changed meanwhile has ended the banner that asked,
			// read yet or not.
			reconcile();
			if (confirm?.requestId === result.confirmationRequired.requestId) {
				// Already open, asked on two surfaces: a banner's answer never
				// takes the question back from another surface, and another
				// surface's makes it its own, whichever comes first.
				if (pressOptions.source !== 'banner') {
					confirmFrom = pressOptions.source;
				}
			} else if (pressOptions.source === 'banner' && prompts !== asked) {
				// The prompt that asked ended before core answered: its
				// question is not put to anyone, and the lift stays unconfirmed.
				session.cancel(result.confirmationRequired.requestId);
			} else {
				openConfirm(
					control,
					pressOptions.right,
					result.confirmationRequired,
					pressOptions.source
				);
			}
		}
		if (result.ok && entry && ANSWERS_FIRST_LAYER.has(entry.kind)) {
			answered('answered', pressedUnder);
		}
		return result;
	};

	const discardDraft = function discardDraft(): void {
		if (draft.size > 0 || codeVendorDraft.size > 0 || draftView || staleNote) {
			draft.clear();
			stagedAt.clear();
			codeVendorDraft.clear();
			codeVendorStagedAt.clear();
			draftView = null;
			staleNote = false;
			notify();
		}
	};

	const dropStagedUpTo = function dropStagedUpTo(pressedAt: number): void {
		let dropped = false;
		for (const [id, edit] of stagedAt) {
			if (edit.at <= pressedAt) {
				draft.delete(id);
				stagedAt.delete(id);
				dropped = true;
			}
		}
		for (const [id, at] of codeVendorStagedAt) {
			if (at <= pressedAt) {
				codeVendorDraft.delete(id);
				codeVendorStagedAt.delete(id);
				dropped = true;
			}
		}
		if (draft.size === 0 && codeVendorDraft.size === 0) {
			discardDraft();
		} else if (dropped) {
			const [first] = [...stagedAt.values()].sort((a, b) => a.at - b.at);
			draftView = first?.view ?? null;
			notify();
		}
	};

	const settle = async function settle(
		result: Promise<SurfacePressResult>,
		host: SurfaceHost
	): Promise<boolean> {
		const pressedAt = edits;
		const savedUnder = session.view?.policy.hash;
		const { ok } = await result;
		if (!ok || disposed) {
			return false;
		}
		dropStagedUpTo(pressedAt);
		host.closeSettings();
		answered('answered', savedUnder);
		// The host may end the session as it closes its settings.
		return !disposed;
	};

	const save = async function save(
		source: SurfaceSource,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		const targetView = draftView ?? view;
		const saveEnv = targetView?.envelope ?? session.envelope;
		const codeVendors = eligibleCodeVendors(saveEnv);
		const codeVendorsById = new Map(
			codeVendors.map((vendor) => [vendor.id, vendor])
		);
		const saveRows = rowsWithCodeVendors(saveEnv, codeVendors, refusedSetOf());
		const codeDecisions = activeCodeVendorDecisions(
			codeVendorsById,
			checkedPurposesOf(saveRows),
			refusedSetOf()
		);
		const hasEnvelopeWork =
			draft.size > 0 ||
			(session.canSave !== undefined &&
				session.canSave({
					draft,
					view: targetView?.capture ?? undefined,
				}));
		const prepared =
			codeDecisions.size > 0 && session.codeVendors
				? session.codeVendors.prepareSave(codeDecisions)
				: null;
		if (!hasEnvelopeWork && prepared) {
			if (targetView && session.envelope && !isViewCurrent(targetView)) {
				prepared.rollback();
				return settled(
					Promise.resolve<SurfacePressResult>({
						ok: false,
						reason: 'stale-view',
					})
				);
			}
			prepared.commit();
			return { ok: true };
		}
		let committed = false;
		try {
			// The draft keeps the view of its first edit; a retry sends the same,
			// until core refuses it as stale and the draft is rebased.
			const result = await settled(
				session.save({
					...stamp(targetView),
					draft: new Map(draft),
					source,
				})
			);
			if (result.ok) {
				prepared?.commit();
				committed = true;
			}
			return result;
		} finally {
			if (!committed) {
				prepared?.rollback();
			}
		}
	};

	const buildBulkDraft = (
		shownIn: SurfaceView | null | undefined,
		value: boolean
	): Map<string, boolean> => {
		const bulkDraft = new Map<string, boolean>();
		for (const c of shownIn?.envelope.controls ?? []) {
			if (
				(c.kind === 'purpose-switch' || c.kind === 'operation-switch') &&
				c.disabled !== true
			) {
				bulkDraft.set(c.id, value);
			}
		}
		return bulkDraft;
	};

	const bulkSaveSettings = async function bulkSaveSettings(
		value: boolean,
		source: SurfaceSource,
		view: SurfaceView | null | undefined,
		actionAt?: number
	): Promise<SurfacePressResult> {
		const shownIn = view ?? getState().view;
		const bulkDraft = buildBulkDraft(shownIn, value);
		const viewIsCurrent = isViewCurrent(shownIn);
		if (shownIn && session.envelope && !viewIsCurrent) {
			return settled(
				Promise.resolve<SurfacePressResult>({
					ok: false,
					reason: 'stale-view',
				})
			);
		}
		const prepared = session.codeVendors?.prepareClear() ?? null;
		const hasEnvelopeWork =
			session.canSave === undefined
				? bulkDraft.size > 0
				: session.canSave({
						draft: bulkDraft,
						view: shownIn?.capture ?? undefined,
					});
		if (!hasEnvelopeWork && viewIsCurrent) {
			prepared?.commit();
			return { ok: true };
		}
		const saveOptions: SurfaceSaveOptions = {
			...stamp(shownIn),
			draft: bulkDraft,
			source,
		};
		if (actionAt !== undefined) {
			saveOptions.actionAt = actionAt;
		}
		let committed = false;
		try {
			const result = await settled(session.save(saveOptions));
			if (result.ok) {
				prepared?.commit();
				committed = true;
			}
			return result;
		} finally {
			if (!committed) {
				prepared?.rollback();
			}
		}
	};

	// Acknowledge and close only end the prompt (§4.6): once delivery has
	// answered the first layer they have nothing to record, and still close it.
	const after = async function after(
		result: Promise<SurfacePressResult>,
		by: 'answered' | 'dismissed' = 'answered'
	): Promise<boolean> {
		const pressedAt = edits;
		const endedUnder = session.view?.policy.hash;
		const out = await settled(result);
		const ended =
			!disposed && (out.ok || session.envelope?.firstLayer === 'none');
		if (!ended) {
			return false;
		}
		// Ending the prompt saves nothing: the switches staged when it was
		// pressed are dropped, and a lift the prompt asked about stays
		// unconfirmed, whichever answer came first (§3.4, §10.7). A switch
		// staged since, and a question asked on another surface, were made
		// in the dialog (opened while core answered) and stay.
		const asked = confirmFrom === 'banner' && dropConfirm();
		let dropped = false;
		for (const [id, edit] of stagedAt) {
			if (edit.at <= pressedAt) {
				draft.delete(id);
				stagedAt.delete(id);
				dropped = true;
			}
		}
		for (const [id, at] of codeVendorStagedAt) {
			if (at <= pressedAt) {
				codeVendorDraft.delete(id);
				codeVendorStagedAt.delete(id);
				dropped = true;
			}
		}
		if (draft.size === 0 && codeVendorDraft.size === 0) {
			discardDraft();
		} else if (dropped) {
			// What is left keeps the view it was staged in (the earliest, as
			// a draft does), so core still refuses it when a choice changed
			// since: this dismissal's own refusals included (§3.4 rule 3).
			const [first] = [...stagedAt.values()].sort((a, b) => a.at - b.at);
			draftView = first?.view ?? null;
		}
		answered(by, endedUnder);
		if (asked || dropped) {
			notify();
		}
		// A subscriber may end the session as the banner goes.
		return !disposed;
	};

	const bannerView = (view: SurfaceView | null | undefined) =>
		view ?? getState().banner?.view ?? getState().view;

	const sourceOf = (layer: 'first' | 'settings'): SurfaceSource =>
		layer === 'first' ? 'banner' : 'dialog';

	const actOnSettings = (
		action: SurfaceAction,
		id: string,
		host: SurfaceHost,
		view: SurfaceView | null | undefined,
		state: SurfaceState,
		source: SurfaceSource,
		actionAt: number | undefined
	): Promise<boolean> => {
		const shownIn = view ?? state.view;
		const inEnvelope =
			shownIn?.envelope.controls.some((c) => c.id === id) === true;
		if (!inEnvelope && (action === 'accept' || action === 'reject')) {
			return settle(
				bulkSaveSettings(action === 'accept', source, view, actionAt),
				host
			);
		}
		const at = actionAt === undefined ? {} : { actionAt };
		return settle(press(id, { source, ...at }, view), host);
	};

	/**
	 * A footer action. Everything up to core's answer runs at once, as the
	 * press it is; the promise resolves whether the action was recorded.
	 */
	const act = async function act(
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view: SurfaceView | null | undefined,
		source: SurfaceSource,
		actionAt?: number
	): Promise<boolean> {
		const state = getState();
		const actions = layer === 'first' ? state.first : state.settings;
		const id = actions?.controls[action];
		const at = actionAt === undefined ? {} : { actionAt };
		if (action === 'customize') {
			host.openSettings();
			// The host may end the session as it opens its settings.
			if (disposed || id === undefined) {
				return !disposed;
			}
			const opened = await press(id, { source, ...at }, view);
			return opened.ok && !disposed;
		}
		if (action === 'save') {
			return settle(save(source, view), host);
		}
		if (action === 'dismiss') {
			const shownIn = bannerView(view);
			const shown = shownIn?.envelope.controls.find(
				(c) => c.kind === 'acknowledge'
			);
			const acknowledged: Parameters<ControllerSession['acknowledge']>[0] = {
				source,
				...stamp(shownIn),
				...at,
			};
			if (shown?.notice) {
				acknowledged.notice = shown.notice.id;
			}
			return after(session.acknowledge(acknowledged));
		}
		if (id === undefined) {
			return false;
		}
		if (layer === 'settings') {
			return actOnSettings(action, id, host, view, state, source, actionAt);
		}
		const result = await press(id, { source, ...at }, view);
		return result.ok && !disposed;
	};

	/**
	 * {@link act} for a caller that does not wait: a failure is core's to
	 * report, never an unhandled rejection here.
	 */
	const actNow = async function actNow(
		...args: Parameters<typeof act>
	): Promise<boolean> {
		try {
			return await act(...args);
		} catch {
			return false;
		}
	};

	const pressRight = function pressRight(
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const entry = (view ?? getState().view)?.envelope.controls.find(
			(c) => c.id === control
		);
		if (right === undefined && (entry?.rights?.length ?? 0) > 1) {
			host.openSettings();
			return;
		}
		void press(control, right ? { right, source } : { source }, view);
	};

	const lift = function lift(
		control: string,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const rights =
			right === undefined
				? getState()
						.rightEntries.filter(
							(entry) => entry.control.id === control && entry.exercised
						)
						.map((entry) => entry.right)
				: [right];
		if (rights.some((id) => liftRefusalOf(id) !== undefined)) {
			// Shown disabled with its reason. The session refuses it too.
			return;
		}
		const step = session.pendingLifts.find(
			(p) => p.control === control && (right === undefined || p.right === right)
		);
		if (step) {
			// Step 1 is still open in core: only its confirmation completes the lift.
			openConfirm(control, right, step, source);
			return;
		}
		const policyRights = session.view?.policy.rights ?? [];
		const coreAsks =
			rights.length > 0 &&
			rights.every((id) =>
				policyRights.some((r) => r.id === id && r.twoStepLift === true)
			);
		if (coreAsks) {
			// Core records step 1 and asks for the confirmation (§10.7).
			void press(
				control,
				right ? { lift: true, right, source } : { lift: true, source },
				view
			);
			return;
		}
		// Every "allow again" is confirmed. Core does not ask for this right,
		// so the controller does, and sends the lift on the confirmation.
		ownLiftView = view;
		openConfirm(
			control,
			right,
			{
				expiresAt: new Date(Date.now() + OWN_CONFIRM_MS).toISOString(),
				requestId: `${OWN_CONFIRM}${control}:${right ?? ''}`,
			},
			source
		);
	};

	const stageCodeVendorValue = (
		vendorId: string,
		value: boolean,
		refusedSet: ReadonlySet<string>
	): void => {
		const initial = !refusedSet.has(vendorId);
		if (value === initial) {
			codeVendorDraft.delete(vendorId);
			codeVendorStagedAt.delete(vendorId);
			return;
		}
		codeVendorDraft.set(vendorId, value);
		codeVendorStagedAt.set(vendorId, edits);
	};

	const stageSingleControl = (
		controlId: string,
		value: boolean,
		controls: readonly SurfaceControl[],
		shownIn: SurfaceView
	): void => {
		const entry = controls.find((item) => item.id === controlId);
		const initial = entry ? controlInitiallyChecked(entry) : undefined;
		if (initial !== undefined && value === initial && draft.has(controlId)) {
			draft.delete(controlId);
			stagedAt.delete(controlId);
			if (draft.size === 0) {
				draftView = null;
			}
			return;
		}
		draftView ??= shownIn;
		draft.set(controlId, value);
		stagedAt.set(controlId, { at: edits, view: shownIn });
	};

	// oxlint-disable-next-line complexity -- Handles envelope switches and code-declared vendor switches together.
	const toggle = function toggle(
		control: string,
		value: boolean,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const shownIn = view ?? getState().view;
		const controls = shownIn?.envelope.controls ?? [];
		const parsedCodeVendor = parseCodeVendorControlId(control);
		if (parsedCodeVendor !== null) {
			if (!shownIn) {
				return;
			}
			const eligible = eligibleCodeVendors(shownIn.envelope);
			const vendor = eligible.find(
				(item) => item.id === parsedCodeVendor.vendorId
			);
			if (
				!vendor ||
				vendor.disabled === true ||
				parsedCodeVendor.purpose === 'necessary'
			) {
				return;
			}
			const parentControl = controls.find(
				(c) =>
					c.kind === 'purpose-switch' &&
					c.purposes?.[0] === parsedCodeVendor.purpose
			);
			if (!parentControl) {
				return;
			}
			const currentRows = getState().rows;
			const parentRow = currentRows.find(
				(r) => r.control.id === parentControl.id
			);
			const parentChecked = parentRow?.checked ?? false;
			const refusedSet = refusedSetOf();
			const siblings = eligible.filter(
				(item) =>
					item.disabled !== true &&
					item.categories.includes(parsedCodeVendor.purpose)
			);
			if (!parentChecked) {
				if (!value) {
					return;
				}
				edits += 1;
				if (parentControl.disabled !== true) {
					stageSingleControl(parentControl.id, true, controls, shownIn);
					for (const child of parentRow?.children ?? []) {
						if (
							child.control.kind === 'operation-switch' &&
							!child.disabled &&
							!child.checked &&
							!draft.has(child.control.id)
						) {
							stageSingleControl(child.control.id, false, controls, shownIn);
						}
					}
				}
				for (const sib of siblings) {
					stageCodeVendorValue(sib.id, sib.id === vendor.id, refusedSet);
				}
				notify();
				return;
			}
			edits += 1;
			stageCodeVendorValue(vendor.id, value, refusedSet);
			const anyPolicyChildOn = (parentRow?.children ?? []).some(
				(child) =>
					child.control.kind === 'operation-switch' &&
					!child.disabled &&
					child.checked
			);
			const anyCodeChildOn = siblings.some((sib) =>
				codeVendorGranted(sib, refusedSet)
			);
			if (
				!anyPolicyChildOn &&
				!anyCodeChildOn &&
				parentControl.disabled !== true
			) {
				for (const c of controls) {
					if (
						c.kind === 'operation-switch' &&
						c.parent === parentControl.id &&
						c.disabled !== true &&
						draft.get(c.id) === false &&
						controlInitiallyChecked(c) === false
					) {
						draft.delete(c.id);
						stagedAt.delete(c.id);
					}
				}
				stageSingleControl(parentControl.id, false, controls, shownIn);
				if (draft.size === 0) {
					draftView = null;
				}
			}
			notify();
			return;
		}
		const toggled = controls.find((c) => c.id === control);
		if (toggled !== undefined && PRESSES_AT_ONCE.has(toggled.kind)) {
			void press(control, { source, value }, shownIn);
			return;
		}
		// A site operation that serves two purposes has a row under each, and
		// a save records it for all of them at once. So its rows move together.
		const rows =
			toggled?.kind === 'operation-switch' && toggled.operation !== undefined
				? controls
						.filter(
							(c) =>
								c.kind === 'operation-switch' &&
								c.operation === toggled.operation &&
								(c.id === control || c.disabled !== true)
						)
						.map((c) => c.id)
				: [control];
		// Toggling a purpose switch supersedes any earlier per-operation child
		// overrides staged under it so children inherit the parent's new value.
		// Saved code-vendor refusals are preserved; only unsaved staged edits
		// under this purpose are cleared.
		if (toggled?.kind === 'purpose-switch') {
			for (const c of controls) {
				if (
					c.kind === 'operation-switch' &&
					c.parent === control &&
					c.disabled !== true
				) {
					draft.delete(c.id);
					stagedAt.delete(c.id);
				}
			}
			const purpose = toggled.purposes?.[0];
			if (purpose !== undefined && shownIn) {
				const otherCheckedPurposes = checkedPurposesOf(getState().rows);
				otherCheckedPurposes.delete(purpose);
				for (const vendor of eligibleCodeVendors(shownIn.envelope)) {
					if (
						vendor.disabled !== true &&
						vendor.categories.includes(purpose) &&
						!vendor.categories.some((p) => otherCheckedPurposes.has(p))
					) {
						codeVendorDraft.delete(vendor.id);
						codeVendorStagedAt.delete(vendor.id);
					}
				}
			}
		}
		const allReverting = rows.every((id) => {
			const c = controls.find((item) => item.id === id);
			const initial = c ? controlInitiallyChecked(c) : undefined;
			return initial !== undefined && value === initial && draft.has(id);
		});
		if (allReverting) {
			for (const id of rows) {
				draft.delete(id);
				stagedAt.delete(id);
			}
			if (draft.size === 0) {
				draftView = null;
			}
			notify();
			return;
		}
		draftView ??= shownIn;
		edits += 1;
		for (const id of rows) {
			draft.set(id, value);
			stagedAt.set(id, { at: edits, view: shownIn });
		}
		notify();
	};

	/** Close or Continue; whether it ended the prompt. A failure is core's to report. */
	const ended = async function ended(
		how: 'close' | 'continue',
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): Promise<boolean> {
		dismissing += 1;
		try {
			return await after(
				session.dismiss(how, { source, ...stamp(bannerView(view)) }),
				'dismissed'
			);
		} catch {
			return false;
		} finally {
			dismissing -= 1;
		}
	};

	const end = function end(
		how: 'close' | 'continue',
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		void ended(how, view, source);
	};

	const live =
		<T extends unknown[]>(run: (...args: T) => void) =>
		(...args: T): void => {
			if (!disposed) {
				run(...args);
			}
		};

	// Bound in `compute()`, called only once a state is read.
	const makeActions = function makeActions(
		layer: 'first' | 'settings',
		shownView: () => SurfaceView | null,
		source: SurfaceSource
	): SurfaceBoundActions {
		const current = () => getState().view;
		// A banner objection switch shows the current value and presses from it (B1).
		const viewFor = (control: string) => {
			const kind = current()?.envelope.controls.find(
				(c) => c.id === control
			)?.kind;
			return layer === 'first' && kind === 'objection-switch'
				? current()
				: shownView();
		};
		const actions: SurfaceBoundActions = {
			act: live((action, host) => {
				void actNow(action, layer, host, shownView(), source);
			}),
			// Never rejects: a failure is an action that was not recorded.
			acted: (action, host) =>
				disposed
					? Promise.resolve(false)
					: actNow(action, layer, host, shownView(), source),
			as: (next) => makeActions(layer, shownView, next),
			close: live(() => end('close', shownView(), source)),
			closed: () =>
				disposed ? Promise.resolve(false) : ended('close', shownView(), source),
			continue: live(() => end('continue', shownView(), source)),
			lift: live((control, right) => lift(control, right, shownView(), source)),
			press: (control, pressOptions = {}) =>
				disposed
					? Promise.resolve({ ok: false, reason: 'disposed' })
					: press(control, { ...pressOptions, source }, viewFor(control)),
			pressRight: live((control, host, right) =>
				pressRight(control, layer, host, right, shownView(), source)
			),
			source,
			toggle: live((control, value) =>
				toggle(control, value, shownView(), source)
			),
		};
		return actions;
	};

	const setViewportWidth = function setViewportWidth(next: number): void {
		width = next;
	};

	const setPresentation = function setPresentation(
		next: SurfaceLayoutInput['presentation']
	): void {
		warnIgnoredPresentation(next);
	};

	return {
		act: live((action, layer, host, view, source) => {
			void actNow(action, layer, host, view, source ?? sourceOf(layer));
		}),
		bind: (control, element) => {
			if (
				control.startsWith(CODE_VENDOR_CONTROL_PREFIX) ||
				((control === ACCEPT_ALL_CONTROL || control === REJECT_ALL_CONTROL) &&
					session.envelope?.controls.some((c) => c.id === control) !== true)
			) {
				element.setAttribute('data-inth-control', control);
				return () => undefined;
			}
			return bindControl(session, control, element);
		},
		cancelLift: live(() => {
			dropConfirm();
			notify();
		}),
		close: live((view, source) => end('close', view, source ?? 'banner')),
		closeSettings: live((host) => {
			discardDraft();
			host.closeSettings();
		}),
		async confirmLift(source = 'dialog') {
			const open = confirmNow();
			if (disposed || !open) {
				return { ok: false, reason: 'not-in-envelope' };
			}
			if (isOwnConfirm(open.requestId)) {
				// The controller's own question: the lift is sent now.
				const view = ownLiftView;
				confirm = null;
				confirmFrom = undefined;
				ownLiftView = undefined;
				notify();
				return press(
					open.control,
					open.right === undefined
						? { lift: true, source }
						: { lift: true, right: open.right, source },
					view
				);
			}
			const result = await session.confirm(open.requestId, { source });
			if (
				!disposed &&
				confirm === open &&
				(result.ok || result.reason === 'step-expired')
			) {
				confirm = null;
				notify();
			}
			return result;
		},
		continue: live((view, source) => end('continue', view, source ?? 'banner')),
		dispose() {
			disposed = true;
			stopReconciling();
			for (const watch of watches) {
				watch.stop?.();
			}
			watches.clear();
			for (const stop of [...running]) {
				stop();
			}
			unsubscribe?.();
			unsubscribe = null;
			listeners.clear();
		},
		getState,
		hideBanner: live(() => {
			if (banner.matches('open')) {
				moveBanner({ by: 'dismissed', policy: bannerPolicy(), type: 'end' });
				notify();
			}
		}),
		lift: live((control, right, view, source) =>
			lift(control, right, view, source ?? 'dialog')
		),
		mountBanner() {
			if (disposed) {
				return () => undefined;
			}
			const wasMounted = mountedBanners > 0;
			mountedBanners += 1;
			let released = false;
			if (!wasMounted) {
				notify();
			}
			return () => {
				if (released) {
					return;
				}
				released = true;
				const prevMounted = mountedBanners > 0;
				mountedBanners = Math.max(0, mountedBanners - 1);
				if (!disposed && prevMounted && mountedBanners === 0) {
					notify();
				}
			};
		},
		observe(carrier, element, observeOptions = {}) {
			if (disposed) {
				return () => undefined;
			}
			const watch: Watch = {
				armed: null,
				carrier,
				code: observeOptions.code === true,
				element,
				stop: null,
			};
			watches.add(watch);
			arm(watch);
			return () => {
				watch.stop?.();
				watches.delete(watch);
			};
		},
		press: (control, pressOptions = {}, view = undefined) =>
			disposed
				? Promise.resolve({ ok: false, reason: 'disposed' })
				: press(control, pressOptions, view),
		pressRight: live((control, layer, host, right, view, source) =>
			pressRight(control, layer, host, right, view, source ?? sourceOf(layer))
		),
		replayTap(tap, host) {
			const shown = getState().banner;
			const action = (
				{
					accept: 'accept',
					customize: 'customize',
					dismiss: 'dismiss',
					reject: 'reject',
				} as const
			)[tap.action as 'accept'];
			// A tap counts only on the banner whose envelope it was made on.
			if (
				disposed ||
				!shown ||
				action === undefined ||
				tap.prompt !== shown.view.envelope.hash
			) {
				return false;
			}
			// A side Drawer shows the settings footer from first paint: a tap
			// on a choice only that footer has replays there.
			const state = getState();
			const onSettings =
				(action === 'accept' || action === 'reject') &&
				state.first?.controls[action] === undefined &&
				state.settings?.controls[action] !== undefined;
			void actNow(
				action,
				onSettings ? 'settings' : 'first',
				host,
				shown.view,
				'banner',
				tap.at
			);
			return true;
		},
		setPresentation: live(setPresentation),
		setViewportWidth: live(setViewportWidth),
		settingsOpened: live(() => {
			if (formatterAsked || !session.setWordingFormatter) {
				return;
			}
			formatterAsked = true;
			const load = async () => {
				try {
					const format = await (options.loadFormatter ?? loadFormatter)();
					if (!disposed) {
						session.setWordingFormatter?.(format);
					}
				} catch (failure) {
					formatterAsked = false;
					console.error(
						'@inth/sdk: the wording formatter failed to load; wording keeps plain substitution.',
						failure
					);
				}
			};
			void load();
		}),
		showBanner() {
			if (disposed) {
				return false;
			}
			const env = session.envelope;
			if (env === null || env.firstLayer === 'none') {
				return false;
			}
			const policy = session.view?.policy.hash;
			if (banner.matches('open') && bannerPolicy() === policy) {
				return true;
			}
			moveBanner({ policy, shown: snapshotBanner(env), type: 'open' });
			notify();
			return true;
		},
		subscribe(listener) {
			if (disposed) {
				return () => undefined;
			}
			listeners.add(listener);
			if (unsubscribe === null) {
				const stopSession = session.subscribe(notify);
				const stopCodeVendors = session.codeVendors?.subscribe(notify);
				const measured = adapter.viewportWidth();
				if (measured !== undefined) {
					width = measured;
				}
				const stopViewport = track(adapter.watchViewport(setViewportWidth));
				unsubscribe = () => {
					stopSession();
					stopCodeVendors?.();
					stopViewport();
				};
			}
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) {
					unsubscribe?.();
					unsubscribe = null;
				}
			};
		},
		toggle: live((control, value, view, source) =>
			toggle(control, value, view, source ?? 'dialog')
		),
	};
};

/** What a server render has instead of a session: the `/init` view and its envelope. */
export interface FirstPaintInput {
	readonly envelope: SurfaceEnvelope | null;
	readonly view: ControllerSession['view'];
	readonly subjectId?: string;
	/** Formatted slot text; defaults to the `/init` wording with no substitution. */
	readonly slotText?: (slot: string) => SurfaceLabel | null;
	/**
	 * @deprecated Ignored on the policies session: the envelope decides the
	 * container, edge style and page blocking.
	 */
	readonly presentation?: SurfaceLayoutInput['presentation'];
}

const refused = (): Promise<SurfacePressResult> =>
	Promise.resolve({ ok: false, reason: 'first-paint' });

/**
 * The state a server render paints from an envelope, with no session
 * (Astro, §4.2): the same projection the browser's controller starts with,
 * so hydration matches. Its actions record nothing.
 */
export const projectFirstPaint = function projectFirstPaint(
	input: FirstPaintInput
): SurfaceState {
	const slots = new Map(
		(input.view?.wording?.slots ?? []).map(([id, text, locked, lang]) => [
			id,
			{ lang, locked, text },
		])
	);
	const inert: ControllerSession = {
		acknowledge: refused,
		cancel: () => undefined,
		capture: () => null,
		confirm: refused,
		dismiss: refused,
		envelope: input.envelope,
		markDelivered: () => undefined,
		pendingLifts: [],
		press: refused,
		save: refused,
		slotText: input.slotText ?? ((slot) => slots.get(slot) ?? null),
		subjectId: input.subjectId,
		subscribe: () => () => undefined,
		view: input.view,
	};
	const controller = createSurfaceController(inert, {
		adapter: {
			observeVisible: () => () => undefined,
			schedule: () => () => undefined,
			viewportWidth: () => undefined,
			watchViewport: () => () => undefined,
		},
		presentation: input.presentation,
	});
	const state = controller.getState();
	controller.dispose();
	return state;
};
