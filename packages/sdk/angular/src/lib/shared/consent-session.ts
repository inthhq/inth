import { isPlatformBrowser } from '@angular/common';
import {
	afterEveryRender,
	computed,
	DestroyRef,
	DOCUMENT,
	effect,
	inject,
	Injectable,
	InjectionToken,
	isDevMode,
	PendingTasks,
	PLATFORM_ID,
	provideEnvironmentInitializer,
	RendererFactory2,
	signal,
	untracked,
} from '@angular/core';
import type { EnvironmentProviders, Provider, Signal } from '@angular/core';
import type {
	ConsentLayoutOptions,
	PresentationAction,
} from '@inth/sdk/engine';
import { getKernelSession, onKernelSession } from '@inth/sdk/session';
import type { ConsentSession as CoreConsentSession } from '@inth/sdk/session';
import { isOptOutConfirmationOpen } from '@inth/sdk/surface-actions';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfacePressResult,
	SurfaceRowView,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
	SurfaceText,
} from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import { ConsentManager, LEGACY_SESSION_SAVE } from '../core/consent-manager';
import {
	ConsentStyles,
	PARTS_SHEETS,
	STYLE_ATTRIBUTE,
	SURFACE_SCOPES,
} from '../core/consent-styles';
import type { SurfaceStyleSheet } from '../core/consent-styles';
import { ConsentTheme } from '../core/consent-theme';
import { createFirstPaintSession } from '../core/session-first-paint';
import { createRequiredLinks } from './required-links';
import { angularSurfaceAdapter, SESSION_BINDER } from './session-binding';

/** The session rules' `<style>`, which the server render carries too. */
const SESSION_SHEET = 'session';

/** The session members the stock components use. */
export interface AngularConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

/** Optional explicit session provided via `provideConsentSession()`. */
export const CONSENT_SESSION = new InjectionToken<AngularConsentSession>(
	'INTH_CONSENT_SESSION'
);

/**
 * The layer a stock part sits on: the banner provides `first`; a part
 * outside it, such as the preference center, is in `settings`.
 *
 * @internal
 */
export const SESSION_LAYER = new InjectionToken<'first' | 'settings'>(
	'INTH_SESSION_LAYER',
	{ factory: () => 'settings' }
);

/** One envelope control with its text and the action a custom part needs. */
export interface SessionControl {
	readonly control: SurfaceControl;
	/** The policy's text; `null` for a locked control with no text. */
	readonly label: SurfaceLabel | null;
	/** For a switch: on, counting an edit staged in settings. */
	readonly checked: boolean | undefined;
	/**
	 * Presses the control with the view last rendered. A settings switch
	 * stages in the stock draft that Save commits; objection and step
	 * switches, links and buttons act at once.
	 */
	readonly press: (options?: {
		value?: boolean;
		source?: SurfaceSource;
	}) => void;
}

const DRAFT_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

const findRow = function findRow(
	rows: readonly SurfaceRowView[],
	id: string
): boolean | undefined {
	for (const row of rows) {
		if (row.id === id) {
			return row.checked;
		}
		const nested = findRow(row.children, id);
		if (nested !== undefined) {
			return nested;
		}
	}
	return undefined;
};

const NO_HOST: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => undefined,
};

let warnedHostLayout = false;

/** Warns once in development that host container, edge style or blockUntilChoice is ignored. */
const warnHostLayout = function warnHostLayout(
	options: ConsentLayoutOptions | undefined
): void {
	if (
		warnedHostLayout ||
		!isDevMode() ||
		(options?.container === undefined &&
			options?.edgeStyle === undefined &&
			options?.blockUntilChoice === undefined)
	) {
		return;
	}
	warnedHostLayout = true;
	console.warn(
		"[inth] A policies session takes its container, edge style and page blocking from the policy; `container`, `edgeStyle` and `blockUntilChoice` are ignored. Set page blocking with the policy's scroll lock, per region or as the site default."
	);
};

/**
 * The live policies session as signals.
 *
 * Provided automatically by `provideInth()`. The stock components render from
 * its envelope, and it draws any links the resolved policy requires on every
 * page, whatever surfaces the page mounts.
 *
 * @example
 * ```ts
 * @Component({
 *   selector: 'app-analytics',
 *   template: `@if (session.has({ service: 'posthog' })) { Analytics on }`,
 * })
 * export class AppAnalytics {
 *   protected readonly session = inject(ConsentSession);
 * }
 * ```
 */
@Injectable()
export class ConsentSession {
	readonly #explicit = inject(CONSENT_SESSION, { optional: true });
	readonly #consent = inject(ConsentManager);
	readonly #pendingTasks = inject(PendingTasks);
	readonly #adapter = angularSurfaceAdapter();
	readonly #host: SurfaceHost = {
		closeSettings: () => this.#consent.setActiveUI('none'),
		openSettings: () => this.#consent.setActiveUI('dialog'),
	};
	readonly #controls = new Map<string, Signal<SessionControl | undefined>>();
	readonly #bannerPresentation = signal<ConsentLayoutOptions | undefined>(
		undefined
	);
	readonly #liveSession = signal<CoreConsentSession | null>(null);
	readonly #liveReady = signal(false);

	#activeSession: AngularConsentSession;
	#controller: SurfaceController;
	#unsubscribeController: () => void = () => undefined;
	#shown: SurfaceState;
	readonly #state: ReturnType<typeof signal<SurfaceState>>;
	readonly #earlyTapHosts = new Map<SurfaceHost, () => void>();
	readonly #bannerMounts = new Map<symbol, () => void>();

	/** The shared controller's state: banner, footers, rows, links, carriers. */
	readonly state: Signal<SurfaceState>;
	/** The current envelope, or `null` before the policy arrives. */
	readonly envelope: Signal<SurfaceEnvelope | null>;
	/** `none`, `notice` or `choice`. */
	readonly firstLayer: Signal<SurfaceEnvelope['firstLayer']>;
	/** The surface's wording. @internal */
	readonly surfaceText: Signal<SurfaceText>;

	/** The active policies session backing this service. */
	get session(): AngularConsentSession {
		return this.#activeSession;
	}

	constructor() {
		const initialSession = this.#pickSession(
			this.#explicit,
			null,
			false,
			untracked(this.#consent.ɵfirstPaint),
			untracked(this.#consent.options).enabled !== false
		);
		this.#activeSession = initialSession;
		this.#controller = createSurfaceController(initialSession, {
			adapter: this.#adapter,
		});
		const state = signal(this.#controller.getState());
		this.#state = state;
		this.#shown = state();
		this.state = state.asReadonly();
		this.envelope = computed(() => state().envelope);
		this.firstLayer = computed(() => state().envelope?.firstLayer ?? 'none');
		this.surfaceText = computed(() => state().text);
		this.#unsubscribeController = this.#controller.subscribe(() => {
			state.set(this.#controller.getState());
		});

		const rendered = afterEveryRender(() => {
			this.#shown = untracked(state);
		});

		// Follow the live CoreConsentSession on ConsentManager's kernel when no
		// explicit session was supplied through `provideConsentSession()`.
		const browser = isPlatformBrowser(inject(PLATFORM_ID));
		if (!this.#explicit) {
			effect((onCleanup) => {
				const kernel = this.#consent.kernel();
				// Also react when the kernel finishes init and attaches its session.
				this.#consent.snapshot();
				let unsubscribeLive: (() => void) | undefined;
				const attach = (live: CoreConsentSession) => {
					this.#liveSession.set(live);
					this.#liveReady.set(
						live.envelope !== null || live.status !== 'pending'
					);
					unsubscribeLive?.();
					unsubscribeLive = live.subscribe(() => {
						if (live.envelope !== null || live.status !== 'pending') {
							this.#liveReady.set(true);
						}
					});
				};
				const existing = getKernelSession(kernel);
				if (existing) {
					untracked(() => attach(existing));
				} else {
					untracked(() => {
						this.#liveSession.set(null);
						this.#liveReady.set(false);
					});
				}
				const stopWait = onKernelSession(kernel, (created) => {
					attach(created);
				});
				onCleanup(() => {
					stopWait();
					unsubscribeLive?.();
				});
			});

			// Swap the SurfaceController whenever the backing session source changes
			// (first-paint -> live session, server first-paint arriving, enabled toggle).
			effect(() => {
				const next = this.#pickSession(
					null,
					this.#liveSession(),
					this.#liveReady(),
					this.#consent.ɵfirstPaint(),
					this.#consent.options().enabled !== false
				);
				if (next === this.#activeSession) {
					return;
				}
				untracked(() => {
					this.#swapController(next);
				});
			});
		}

		// Opening settings loads the wording formatter; leaving them by
		// any way but Save drops the draft.
		let settingsOpen = false;
		effect(() => {
			const open = this.#consent.activeUI() === 'dialog';
			if (open) {
				this.#controller.settingsOpened();
			} else if (settingsOpen) {
				this.#controller.closeSettings(NO_HOST);
			}
			settingsOpen = open;
		});

		// Keep kernel activeUI aligned with the envelope's banner unless IAB TCF
		// owns the first layer.
		if (browser) {
			effect((onCleanup) => {
				const kernel = this.#consent.kernel();
				const iabActive = this.#consent.isIabActive();
				state();
				if (iabActive) {
					return;
				}
				const follow = () => {
					if (
						untracked(this.#consent.isIabActive) ||
						this.#consent.ɵisSaving()
					) {
						return;
					}
					const current = this.#controller.getState();
					if (
						current.banner !== null &&
						this.#activeSession.envelope?.firstLayer === 'none' &&
						current.banner.view.envelope.firstLayer !== 'notice'
					) {
						this.#controller.hideBanner();
						return;
					}
					const bannerOpen = current.banner !== null;
					const shown = kernel.getSnapshot().activeUI ?? 'none';
					if (
						bannerOpen &&
						shown === 'none' &&
						!isOptOutConfirmationOpen(kernel)
					) {
						kernel.set.activeUI('banner');
					} else if (!bannerOpen && shown === 'banner') {
						kernel.set.activeUI('none');
					}
				};
				untracked(follow);
				// The kernel hears a session notify before the controller does
				// when it subscribed first, so on `ready` it shows the banner
				// while the controller has none yet. Follow once every
				// listener of that notify ran, or a stale controller closes
				// the banner the session is about to show.
				let stopped = false;
				const stop = kernel.subscribe(() => {
					queueMicrotask(() => {
						if (!stopped) {
							follow();
						}
					});
				});
				onCleanup(() => {
					stopped = true;
					stop();
				});
			});
		}

		effect(() => {
			warnHostLayout(this.#consent.presentation()?.prompt);
			warnHostLayout(this.#bannerPresentation());
		});

		const links = this.#drawRequiredLinks();
		inject(DestroyRef).onDestroy(() => {
			this.#unsubscribeController();
			rendered.destroy();
			links();
			this.#controller.dispose();
		});
	}

	#firstPaintCache: {
		boot: unknown;
		session: AngularConsentSession;
	} | null = null;
	readonly #emptySession: AngularConsentSession = createFirstPaintSession(null);

	#pickSession(
		explicit: AngularConsentSession | null,
		live: CoreConsentSession | null,
		liveReady: boolean,
		firstPaint: ReturnType<ConsentManager['ɵfirstPaint']>,
		enabled: boolean
	): AngularConsentSession {
		if (explicit) {
			return explicit;
		}
		if (!enabled) {
			return this.#emptySession;
		}
		// While the live session is still fetching `/init` and we have a server
		// first paint, hold the first-paint view so the banner does not flicker.
		// Also skip minimal test stubs that omit the full `ControllerSession` surface.
		if (
			live &&
			typeof (live as { capture?: unknown }).capture === 'function' &&
			(live.view === null ||
				(live.view as { policy?: unknown }).policy !== undefined) &&
			(liveReady || !firstPaint)
		) {
			return live as unknown as AngularConsentSession;
		}
		if (firstPaint) {
			if (this.#firstPaintCache?.boot !== firstPaint) {
				this.#firstPaintCache = {
					boot: firstPaint,
					session: createFirstPaintSession(firstPaint),
				};
			}
			return this.#firstPaintCache.session;
		}
		return this.#emptySession;
	}

	#swapController(nextSession: AngularConsentSession): void {
		this.#unsubscribeController();
		this.#controller.dispose();
		this.#activeSession = nextSession;
		const next = createSurfaceController(nextSession, {
			adapter: this.#adapter,
		});
		this.#controller = next;
		for (const token of [...this.#bannerMounts.keys()]) {
			this.#bannerMounts.set(token, next.mountBanner());
		}
		const nextState = next.getState();
		this.#shown = nextState;
		this.#state.set(nextState);
		this.#unsubscribeController = next.subscribe(() => {
			this.#state.set(next.getState());
		});
		// Replay any pre-hydration taps waiting for the live session controller.
		if (this.#isLiveSession()) {
			for (const [host, stop] of [...this.#earlyTapHosts]) {
				stop();
				this.#earlyTapHosts.set(host, replayEarlyTaps(next, host));
			}
		}
	}

	#isLiveSession(): boolean {
		return this.#explicit !== null || this.#liveReady();
	}

	/**
	 * The session's one `has()`: a purpose, `{ service }` or
	 * `{ service, operation }`. Reads the state signal so templates and
	 * `computed()`s update.
	 */
	has(target: unknown): boolean {
		this.state();
		return this.#activeSession.has(target);
	}

	/**
	 * One envelope control by id, as a signal, with an action bound to the
	 * view last rendered and the same draft the stock settings use;
	 * `undefined` while the envelope does not offer it.
	 */
	control(id: string): Signal<SessionControl | undefined> {
		let entry = this.#controls.get(id);
		if (!entry) {
			entry = computed(() => {
				const state = this.state();
				const control = state.envelope?.controls.find((c) => c.id === id);
				if (!control) {
					return undefined;
				}
				const checked =
					control.value === undefined
						? undefined
						: (findRow(state.rowViews, id) ?? control.value === true);
				return {
					checked,
					control,
					label: state.text.labelOf(control),
					press: (options = {}) =>
						this.#pressControl(control, checked, options),
				};
			});
			this.#controls.set(id, entry);
		}
		return entry;
	}

	/** A wording slot, formatted, or `null`. */
	text(slot: string): SurfaceLabel | null {
		return this.state().text.slot(slot);
	}

	/**
	 * A footer action on the banner (`first`) or in settings, recorded as
	 * the layer's source or as `source`.
	 *
	 * @internal
	 */
	act(
		action: PresentationAction,
		layer: 'first' | 'settings',
		source?: SurfaceSource,
		host: SurfaceHost = this.#host
	): void {
		const done = this.#pendingTasks.add();
		const run = async (): Promise<void> => {
			try {
				await this.#actions(
					layer === 'first' ? 'banner' : 'dialog',
					source
				).acted(action, host);
			} finally {
				done();
			}
		};
		void run();
	}

	/** @internal */
	setBannerPresentation(presentation: ConsentLayoutOptions | undefined): void {
		this.#bannerPresentation.set(presentation);
	}

	/** @internal */
	settingsOpened(): void {
		this.#controller.settingsOpened();
	}

	/** @internal */
	dropDraft(): void {
		this.#controller.closeSettings(NO_HOST);
	}

	/**
	 * Under an opt-out right placed as a persistent link: the controls
	 * "Your Privacy Choices" stands for, from the envelope.
	 *
	 * @internal
	 */
	readonly rightControls = computed(() => {
		const state = this.state();
		const seen = new Set<string>();
		const controls: SurfaceControl[] = [];
		for (const control of [
			...state.persistent.rights,
			...state.rightEntries.map((entry) => entry.control),
		]) {
			if (!seen.has(control.id)) {
				seen.add(control.id);
				controls.push(control);
			}
		}
		return controls;
	});

	/**
	 * Presses a control through the rendered state's set for `source`.
	 *
	 * @internal
	 */
	press(
		control: string,
		options: { source?: SurfaceSource; value?: boolean } = {}
	): Promise<SurfacePressResult> {
		const { source = 'dialog', value } = options;
		return this.#actions(source).press(
			control,
			value === undefined ? {} : { value }
		);
	}

	/** @internal */
	pressRight(
		control: string,
		layer: 'first' | 'settings',
		right?: string,
		host: SurfaceHost = this.#host
	): void {
		this.#actions(layer === 'first' ? 'banner' : 'dialog').pressRight(
			control,
			host,
			right
		);
	}

	readonly #ignoredText = new Set<string>();

	/**
	 * Reports, once per component and input, host text passed to a stock
	 * component: a warning in development, ignored either way.
	 *
	 * @internal
	 */
	ignoreHostText(
		component: string,
		inputs: Readonly<Record<string, unknown>>
	): void {
		if (!isDevMode()) {
			return;
		}
		for (const [name, value] of Object.entries(inputs)) {
			const key = `${component}:${name}`;
			if (value === undefined || value === null || this.#ignoredText.has(key)) {
				continue;
			}
			this.#ignoredText.add(key);
			console.warn(
				`[inth] ${component}'s \`${name}\` is ignored: every word comes from the policy wording. Change it in your project's wording instead.`
			);
		}
	}

	/**
	 * The Privacy Choices link's text, from the policy wording.
	 *
	 * @internal
	 */
	privacyChoicesLabel(variant: string): string {
		const state = this.state();
		if (variant !== 'privacy-choices' && variant !== 'choices') {
			const right = this.rightControls().find(
				(control) => control.icon === OPT_OUT_ICON_KIND
			);
			const title = right ? state.text.persistentLinkLabel(right) : '';
			if (title) {
				return title;
			}
		}
		return state.slots['link.privacy-choices'];
	}

	/**
	 * A one-click opt-out link: presses each right link the envelope places
	 * on every page that is not exercised yet (source `widget`).
	 *
	 * @internal
	 */
	optOut(): void {
		const { persistent } = this.#shown;
		const rights =
			persistent.rights.length > 0
				? persistent.rights
				: untracked(this.rightControls);
		for (const control of rights) {
			if ((control.exercised?.length ?? 0) === 0) {
				persistent.actions.pressRight(control.id, this.#host);
			}
		}
	}

	/** "Allow again": a two-step right asks for confirmation first. @internal */
	lift(control: string, right?: string): void {
		this.#shown.actions.lift(control, right);
	}

	/** Confirms the open lift (step 2), recorded under `source`. @internal */
	confirmLift(source?: SurfaceSource): Promise<SurfacePressResult> {
		return this.#controller.confirmLift(source);
	}

	/** @internal */
	cancelLift(): void {
		this.#controller.cancelLift();
	}

	/** Close: `dismiss('close')`. @internal */
	close(): void {
		this.#actions('banner').close();
	}

	/** An explicit Continue: `dismiss('continue')`. @internal */
	continue(): void {
		this.#actions('banner').continue();
	}

	/** @internal */
	toggle(control: string, value: boolean, source?: SurfaceSource): void {
		const { actions } = this.#shown;
		(source === undefined || source === actions.source
			? actions
			: actions.as(source)
		).toggle(control, value);
	}

	/** Escape or Cancel on settings: closes them and drops the draft. @internal */
	closeSettings(): void {
		this.#controller.closeSettings(this.#host);
	}

	/** Opens the settings surface. @internal */
	openSettings(): void {
		this.#host.openSettings();
	}

	/** Binds an element to a control for the render check. @internal */
	bind(control: string, element: Element): () => void {
		return this.#controller.bind(control, element);
	}

	/** Delivers `carrier`'s notices once `element` is visible for a frame. @internal */
	observe(
		carrier: CarrierId,
		element: Element,
		options?: { code?: boolean }
	): () => void {
		return this.#controller.observe(carrier, element, options);
	}

	/** Registers a mounted banner surface that is showing the first layer. @internal */
	mountBanner(): () => void {
		const token = Symbol('banner');
		this.#bannerMounts.set(token, this.#controller.mountBanner());
		return () => {
			this.#bannerMounts.get(token)?.();
			this.#bannerMounts.delete(token);
		};
	}

	/**
	 * Records a tap the early-tap script kept on the server-rendered banner
	 * before hydration, on the envelope it was made on.
	 *
	 * @internal
	 */
	replayEarlyTaps(host: SurfaceHost = this.#host): () => void {
		const stop = this.#isLiveSession()
			? replayEarlyTaps(this.#controller, host)
			: () => undefined;
		this.#earlyTapHosts.set(host, stop);
		return () => {
			this.#earlyTapHosts.get(host)?.();
			this.#earlyTapHosts.delete(host);
		};
	}

	/**
	 * Bulk save adapter for explicit `provideConsentSession()` usage.
	 *
	 * @internal
	 */
	saveLegacy(type: 'all' | 'custom' | 'necessary'): Promise<void> {
		if (type === 'custom') {
			this.act('save', 'settings', 'custom-ui');
			return Promise.resolve();
		}
		const state = untracked(this.state);
		const action = type === 'all' ? 'accept' : 'reject';
		const id =
			state.settings?.controls[action] ?? state.banner?.footer.controls[action];
		if (id === undefined) {
			return Promise.resolve();
		}
		// oxlint-disable-next-line promise/prefer-await-to-then -- Drops the result.
		return this.press(id, { source: 'custom-ui' }).then(() => undefined);
	}

	#actions(layer: SurfaceSource, source?: SurfaceSource): SurfaceBoundActions {
		const { actions: settings, banner, persistent } = this.#shown;
		let actions = settings;
		if (layer === 'banner') {
			actions = banner?.actions ?? settings;
		} else if (layer === 'widget') {
			({ actions } = persistent);
		} else if (layer === 'custom-ui') {
			actions = settings.as('custom-ui');
		}
		return source === undefined || source === actions.source
			? actions
			: actions.as(source);
	}

	#pressControl(
		control: SurfaceControl,
		checked: boolean | undefined,
		options: { value?: boolean; source?: SurfaceSource }
	): void {
		const actions = this.#actions(
			control.layer === 'first' && this.#shown.banner ? 'banner' : 'dialog',
			options.source ?? 'custom-ui'
		);
		if (control.value !== undefined) {
			const value = options.value ?? !checked;
			if (DRAFT_KINDS.has(control.kind)) {
				actions.toggle(control.id, value);
			} else {
				void actions.press(control.id, { value });
			}
		} else if (control.kind === 'right-link') {
			actions.pressRight(control.id, this.#host);
		} else if (control.kind === 'close') {
			actions.close();
		} else if (control.kind === 'acknowledge') {
			actions.act('dismiss', this.#host);
		} else if (control.kind === 'settings-link') {
			this.openSettings();
		} else {
			void actions.press(control.id);
		}
	}

	/** The required links and session CSS, in `<body>` after the page's sheets. */
	#drawRequiredLinks(): () => void {
		const document = inject(DOCUMENT);
		const theme = inject(ConsentTheme);
		const styles = inject(ConsentStyles);
		const renderer = inject(RendererFactory2).createRenderer(null, null);
		for (const stale of document.querySelectorAll(
			`style[${STYLE_ATTRIBUTE}="${SESSION_SHEET}"]`
		)) {
			renderer.removeChild(stale.parentNode, stale);
		}
		const css = renderer.createElement('style');
		renderer.setAttribute(css, STYLE_ATTRIBUTE, SESSION_SHEET);
		const nonce = theme.nonce();
		if (nonce) {
			renderer.setAttribute(css, 'nonce', nonce);
		}
		renderer.appendChild(css, renderer.createText(SESSION_CSS));
		renderer.appendChild(document.body, css);
		const links = createRequiredLinks(document, renderer, {
			bind: (control, element) => this.bind(control, element),
			observe: (carrier, element) => this.observe(carrier, element),
			openSettings: () => this.openSettings(),
			pressNotice: (control) => {
				void this.#shown.persistent.actions.press(control);
			},
			pressRight: (control) =>
				this.#shown.persistent.actions.pressRight(control, this.#host),
		});
		const look = signal<{
			linkClass: string | undefined;
			sheet: SurfaceStyleSheet;
		} | null>(null);
		let lookLoaded = false;
		const pendingTasks = inject(PendingTasks);
		const ensureLook = () => {
			if (lookLoaded) {
				return;
			}
			lookLoaded = true;
			void pendingTasks.run(async () => {
				try {
					const [classes, sheet] = await Promise.all([
						import('@inth/sdk/ui/styles/components/consent-surface'),
						import('@inth/sdk/ui/styles/sheets/links-deferred'),
					]);
					look.set({ linkClass: classes.default.rightLink, sheet });
				} catch {
					// Unstyled links beat none; the next page load fetches it again.
				}
			});
		};
		const order = afterEveryRender(() => links.keepInOrder());
		const draw = effect(() => {
			const state = this.state();
			const hasPersistent = Boolean(
				state.persistent.settings ||
				state.persistent.noticeAtCollection ||
				state.persistent.signalStatus ||
				state.persistent.rights.length > 0
			);
			const noStyle = theme.noStyle();
			if (hasPersistent) {
				untracked(ensureLook);
				const loaded = look();
				styles.ensure(
					loaded ? [...PARTS_SHEETS, loaded.sheet] : PARTS_SHEETS,
					noStyle,
					SURFACE_SCOPES.banner
				);
				links.update(state, noStyle, noStyle ? undefined : loaded?.linkClass);
			} else {
				links.update(state, noStyle, undefined);
			}
		});
		return () => {
			order.destroy();
			draw.destroy();
			links.destroy();
			renderer.removeChild(css.parentNode, css);
		};
	}
}

/**
 * Provides an explicit pre-created policies session to override the one
 * `provideInth()` creates automatically.
 *
 * Most apps do not need this: `provideInth()` runs the policies session and
 * provides {@link ConsentSession} by default. Keep this only when sharing an
 * externally created `createConsentSession()` instance directly.
 */
export const provideConsentSession = function provideConsentSession(
	session: AngularConsentSession
): (Provider | EnvironmentProviders)[] {
	return [
		{ provide: CONSENT_SESSION, useValue: session },
		ConsentSession,
		{ provide: LEGACY_SESSION_SAVE, useExisting: ConsentSession },
		{ provide: SESSION_BINDER, useExisting: ConsentSession },
		provideEnvironmentInitializer(() => {
			inject(ConsentSession);
		}),
	];
};
