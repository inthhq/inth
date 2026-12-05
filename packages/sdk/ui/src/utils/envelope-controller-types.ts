import type { KernelBranding } from '@inth/sdk-core';
import type { runFSM } from '@inth/sdk-core/runtime/fsm';

import type { PolicyAppearance } from '../theme/policy-appearance';
import type { BindingSession, SurfaceAdapter } from './envelope-binding';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceActions,
	SurfaceContainer,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
	SurfaceLayout,
	SurfaceLayoutInput,
	SurfaceLinks,
	SurfaceNotice,
	SurfaceRow,
	SurfaceText,
	SurfaceWording,
} from './envelope-surface';
import type { SurfaceSlot } from './surface-slots';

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

/** What an open banner shows, fixed when it opened. @internal */
export type BannerShown = Omit<SurfaceBanner, 'actions' | 'policy'>;

/** @internal */
export interface BannerContext {
	/** The policy (hash) this banner is for. */
	policy: string | undefined;
	/** What it shows: set only while `open`. */
	shown: BannerShown | null;
	/** How it ended: set only while `done`. */
	by: 'answered' | 'dismissed' | undefined;
}

/** @internal */
export type BannerEvent =
	| { type: 'reset'; policy: string | undefined }
	| { type: 'open'; policy: string | undefined; shown: BannerShown }
	| {
			type: 'end';
			policy: string | undefined;
			by?: 'answered' | 'dismissed';
	  }
	| { type: 'dismissed' };

/** @internal */
export type BannerRunner = ReturnType<
	typeof runFSM<BannerContext, BannerEvent, 'done' | 'open' | 'unseen'>
>;

/** @internal */
export interface SurfaceWatch {
	readonly carrier: CarrierId;
	readonly element: Element;
	readonly code: boolean;
	armed: string | null;
	stop: (() => void) | null;
}

/** @internal */
export interface CachedStateInputs {
	awaiting: boolean;
	codeRefused: unknown;
	codeVendors: unknown;
	dismissed: unknown;
	envelope: unknown;
	gates: unknown;
	lifts: string;
	local: number;
	policy: unknown;
	staleRejections: number;
	view: unknown;
}

/** @internal */
export interface SurfaceControllerOptions {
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
}

/** Shared mutable runtime state for a single controller instance. @internal */
export interface ControllerRuntime {
	readonly session: ControllerSession;
	readonly adapter: SurfaceAdapter;
	readonly listeners: Set<() => void>;
	readonly running: Set<() => void>;
	readonly delivered: Set<string>;
	readonly reported: Set<string>;
	readonly draft: Map<string, boolean>;
	readonly codeVendorDraft: Map<string, boolean>;
	readonly codeVendorStagedAt: Map<string, number>;
	readonly stagedAt: Map<
		string,
		{ at: number; view: SurfaceView | null | undefined }
	>;
	readonly watches: Set<SurfaceWatch>;
	readonly viewSessionViews: WeakMap<SurfaceView, ControllerSession['view']>;
	readonly banner: BannerRunner;
	draftView: SurfaceView | null;
	width: number;
	confirm: SurfaceConfirm | null;
	/** The surface the open question was last asked on: a prompt's ends with it. */
	confirmFrom: SurfaceSource | undefined;
	edits: number;
	prompts: number;
	staleNote: boolean;
	formatterAsked: boolean;
	local: number;
	/** The view a lift waiting for the controller's own confirmation was asked in. */
	ownLiftView: SurfaceView | null | undefined;
	mountedBanners: number;
	cached: SurfaceState | null;
	cachedFrom: CachedStateInputs | null;
	unsubscribe: (() => void) | null;
	disposed: boolean;
	dismissing: number;
	seenDismissal: unknown;
	seenStaleRejections: number;
}
