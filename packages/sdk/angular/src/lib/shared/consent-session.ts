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
import { createRequiredLinks } from './required-links';
import { angularSurfaceAdapter, SESSION_BINDER } from './session-binding';

/** The contract-2 rules' `<style>`, which the server render carries too. */
const SESSION_SHEET = 'session';

/** The contract-2 session members the stock components use. */
export interface AngularConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

/** The started contract-2 session `provideConsentSession()` was given. */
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
	/** The pack's text; `null` for a locked control the pack sent none for. */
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

/**
 * The one layout option a host still sets under contract 2: the envelope's
 * container and edge style decide the layout (the site's project config),
 * so a host `container` or `edgeStyle` is never forwarded.
 */
const layoutOptionsOf = function layoutOptionsOf(
	options: ConsentLayoutOptions | undefined
): ConsentLayoutOptions {
	return options?.blockUntilChoice === undefined
		? {}
		: { blockUntilChoice: options.blockUntilChoice };
};

let warnedHostLayout = false;

/** Warns once in development that a host container or edge style is ignored. */
const warnHostLayout = function warnHostLayout(
	options: ConsentLayoutOptions | undefined
): void {
	if (
		warnedHostLayout ||
		!isDevMode() ||
		(options?.container === undefined && options?.edgeStyle === undefined)
	) {
		return;
	}
	warnedHostLayout = true;
	console.warn(
		'[inth] A contract-2 session takes its container and edge style from the project config (the envelope); the `container` and `edgeStyle` you passed are ignored.'
	);
};

/**
 * Level 0 and 1 (impl/sdk.md §4.4): the live contract-2 session as
 * signals. The stock components render from it when
 * `provideConsentSession()` is in the injector, and as today (contract 1)
 * without it. It also draws the links the envelope requires on every page,
 * whatever surfaces the page mounts.
 *
 * Its behaviour is the shared `createSurfaceController`, the same one the
 * browser and React surfaces wrap. Every action goes through the bound
 * action sets of the state last rendered (§3.4 rule 3).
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
	/** The started session from `createConsentSession({ contract: 2, … })`. */
	readonly session: AngularConsentSession = inject(CONSENT_SESSION);
	readonly #consent = inject(ConsentManager);
	readonly #controller: SurfaceController;
	readonly #host: SurfaceHost = {
		closeSettings: () => this.#consent.setActiveUI('none'),
		openSettings: () => this.#consent.setActiveUI('dialog'),
	};
	readonly #controls = new Map<string, Signal<SessionControl | undefined>>();
	/** The stock banner's own presentation inputs; only `blockUntilChoice` is read. */
	readonly #bannerPresentation = signal<ConsentLayoutOptions | undefined>(
		undefined
	);
	/** The state the page last rendered: what the person saw when they act. */
	#shown: SurfaceState;

	/** The shared controller's state: banner, footers, rows, links, carriers. */
	readonly state: Signal<SurfaceState>;
	/** The current envelope, or `null` before the policy arrives. */
	readonly envelope: Signal<SurfaceEnvelope | null>;
	/** `none`, `notice` or `choice`. */
	readonly firstLayer: Signal<SurfaceEnvelope['firstLayer']>;
	/** The surface's wording. @internal */
	readonly surfaceText: Signal<SurfaceText>;

	constructor() {
		const hostPresentation = computed(
			(): ConsentLayoutOptions => {
				const provider = this.#consent.presentation()?.prompt;
				const banner = this.#bannerPresentation();
				warnHostLayout(provider);
				warnHostLayout(banner);
				return {
					...layoutOptionsOf(provider),
					...layoutOptionsOf(banner),
				};
			},
			{ equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) }
		);
		const controller = createSurfaceController(this.session, {
			adapter: angularSurfaceAdapter(),
			presentation: untracked(hostPresentation),
		});
		this.#controller = controller;
		const state = signal(controller.getState());
		this.#shown = state();
		this.state = state.asReadonly();
		this.envelope = computed(() => state().envelope);
		this.firstLayer = computed(() => state().envelope?.firstLayer ?? 'none');
		this.surfaceText = computed(() => state().text);
		const unsubscribe = controller.subscribe(() => {
			state.set(controller.getState());
		});
		const rendered = afterEveryRender(() => {
			this.#shown = untracked(state);
		});

		// Opening settings loads the wording formatter (§2.5); leaving them by
		// any way but Save drops the draft (§3.4: nothing is recorded).
		let settingsOpen = false;
		effect(() => {
			const open = this.#consent.activeUI() === 'dialog';
			if (open) {
				controller.settingsOpened();
			} else if (settingsOpen) {
				controller.closeSettings(NO_HOST);
			}
			settingsOpen = open;
		});

		// The kernel's surface follows the envelope's banner: open while a
		// first layer waits for an answer, none once it is answered. The
		// prompt's in-place options and Escape run on the kernel's surface
		// session, which only expands a banner the kernel shows; a contract-1
		// rule (an opt-out region's, say) must not decide that. It follows
		// before the page renders, so a press as soon as the banner shows
		// already expands, and again whenever the kernel settles its own
		// surface (its rule resolving later). The browser's only: the server
		// renders from the envelope.
		if (isPlatformBrowser(inject(PLATFORM_ID))) {
			effect((onCleanup) => {
				const kernel = this.#consent.kernel();
				// Re-run when the banner opens or ends.
				state();
				const follow = () => {
					const bannerOpen = controller.getState().banner !== null;
					const shown = kernel.getSnapshot().activeUI ?? 'none';
					if (bannerOpen && shown === 'none') {
						this.#consent.setActiveUI('banner');
					} else if (!bannerOpen && shown === 'banner') {
						this.#consent.setActiveUI('none');
					}
				};
				untracked(follow);
				onCleanup(kernel.subscribe(follow));
			});
		}

		// The envelope decides the Card, Banner or Drawer (§4.3); the host may
		// still ask to block: the provider's `presentation.prompt`, then the
		// stock banner's input.
		effect(() => {
			controller.setPresentation(hostPresentation());
		});

		const links = this.#drawRequiredLinks();
		inject(DestroyRef).onDestroy(() => {
			unsubscribe();
			rendered.destroy();
			links();
			controller.dispose();
		});
	}

	/**
	 * The session's one `has()` (impl/sdk.md §3.5): a purpose, `{ service }`
	 * or `{ service, operation }`. Reads the state signal, so templates and
	 * `computed()`s that call it update.
	 */
	has(target: unknown): boolean {
		this.state();
		return this.session.has(target);
	}

	/**
	 * Level 1: one envelope control by id, as a signal, with an action bound
	 * to the view last rendered and the same draft the stock settings use;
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
		this.#actions(layer === 'first' ? 'banner' : 'dialog', source).act(
			action,
			host
		);
	}

	/**
	 * The stock banner's own presentation inputs, over the provider's
	 * `presentation.prompt`; `undefined` when the banner leaves.
	 *
	 * @internal
	 */
	setBannerPresentation(presentation: ConsentLayoutOptions | undefined): void {
		this.#bannerPresentation.set(presentation);
	}

	/**
	 * Choices opened in place on the banner: loads the wording formatter,
	 * as settings opening does (§2.5).
	 *
	 * @internal
	 */
	settingsOpened(): void {
		this.#controller.settingsOpened();
	}

	/**
	 * Choices folded on the banner without Save: drops the draft, nothing
	 * is recorded (§3.4).
	 *
	 * @internal
	 */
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
	 * Presses a control through the rendered state's set for `source`: the
	 * banner's, settings', the required links' (`widget`), or settings' as
	 * `custom-ui`.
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
	 * component: a warning in development, ignored either way. Every word
	 * comes from the policy pack; a site changes it with the project's
	 * wording.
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
				`[inth] ${component}'s \`${name}\` is ignored under a contract-2 session: every word comes from the policy pack. Change it with the project's wording instead.`
			);
		}
	}

	/**
	 * Contract 2: the Privacy Choices link's text, from the pack: the
	 * opt-out right's own title for an opt-out variant (`do-not-sell`,
	 * `california-privacy-choices`), else `link.privacy-choices`.
	 *
	 * @internal
	 */
	privacyChoicesLabel(variant: string): string {
		const state = this.state();
		if (variant !== 'privacy-choices' && variant !== 'choices') {
			const right = this.rightControls().find(
				(control) => control.icon === OPT_OUT_ICON_KIND
			);
			const title = right ? state.text.label(right) : '';
			if (title) {
				return title;
			}
		}
		return state.slots['link.privacy-choices'];
	}

	/**
	 * A one-click opt-out link under contract 2: presses each right link the
	 * envelope places on every page that is not exercised yet, as the
	 * required links do (source `widget`). The session's restrictions are
	 * the record; nothing reads `snapshot.optOut`.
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

	/**
	 * Confirms the open lift (step 2), recorded under `source`; resolves
	 * with core's answer.
	 *
	 * @internal
	 */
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

	/**
	 * A switch row: objection and step switches press at once, others stage
	 * in settings' draft, recorded under `source` when given (the banner's
	 * choices in place record as `banner`). @internal
	 */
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

	/**
	 * Delivers `carrier`'s notices once `element` is visible for a frame;
	 * `code` marks text code put in place of the pack's, which delivers
	 * nothing. @internal
	 */
	observe(
		carrier: CarrierId,
		element: Element,
		options?: { code?: boolean }
	): () => void {
		return this.#controller.observe(carrier, element, options);
	}

	/**
	 * Records a tap the early-tap script kept on the server-rendered banner
	 * before hydration, on the envelope it was made on (§2.5 rule 2).
	 *
	 * @internal
	 */
	replayEarlyTaps(host: SurfaceHost = this.#host): () => void {
		return replayEarlyTaps(this.#controller, host);
	}

	/**
	 * The footer a legacy bulk save stands for: `all` presses accept-all,
	 * `necessary` reject-all and `custom` saves the settings draft, each
	 * recorded as `custom-ui`.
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

	/**
	 * The rendered state's bound actions for `layer`: the banner's (settings'
	 * once it closed), settings', or the required links'; a headless source
	 * records under settings' set unless it acts on the open banner.
	 */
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
		// The banner's set while the banner shows this control, else settings'.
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

	/** The required links and the contract-2 rules, in `<body>` after the page's sheets. */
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
		// The links take the surface's right-link look, as React's do. Its
		// class and rules load on demand, so a contract-1 page never reaches
		// them; the server render waits for them, so its HTML carries both.
		const look = signal<{
			linkClass: string | undefined;
			sheet: SurfaceStyleSheet;
		} | null>(null);
		void inject(PendingTasks).run(async () => {
			try {
				const [classes, sheet] = await Promise.all([
					import('@inth/sdk/ui/styles/components/consent-surface'),
					import('@inth/sdk/ui/styles/sheets/surface-deferred'),
				]);
				look.set({ linkClass: classes.default.rightLink, sheet });
			} catch {
				// Unstyled links beat none; the next page load fetches it again.
			}
		});
		const order = afterEveryRender(() => links.keepInOrder());
		const draw = effect(() => {
			const noStyle = theme.noStyle();
			const loaded = look();
			styles.ensure(
				loaded ? [...PARTS_SHEETS, loaded.sheet] : PARTS_SHEETS,
				noStyle,
				SURFACE_SCOPES.banner
			);
			links.update(
				this.state(),
				noStyle,
				noStyle ? undefined : loaded?.linkClass
			);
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
 * Renders the stock components from a contract-2 session's envelope
 * (impl/sdk.md §4.2), draws the links it requires on every page and
 * provides {@link ConsentSession}. Add it next to `provideInth()`. Without
 * it the components render as before.
 *
 * @example
 * ```ts
 * const session = createConsentSession({ contract: 2, backendURL });
 * await session.start();
 * bootstrapApplication(App, {
 *   providers: [provideInth(options), provideConsentSession(session)],
 * });
 * ```
 */
export const provideConsentSession = function provideConsentSession(
	session: AngularConsentSession
): (Provider | EnvironmentProviders)[] {
	return [
		{ provide: CONSENT_SESSION, useValue: session },
		ConsentSession,
		{ provide: LEGACY_SESSION_SAVE, useExisting: ConsentSession },
		{ provide: SESSION_BINDER, useExisting: ConsentSession },
		// The required links render whether or not a component asks for the session.
		provideEnvironmentInitializer(() => {
			inject(ConsentSession);
		}),
	];
};
