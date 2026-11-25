import { isPlatformBrowser } from '@angular/common';
import {
	computed,
	DestroyRef,
	inject,
	Injectable,
	InjectionToken,
	PLATFORM_ID,
	signal,
	untracked,
} from '@angular/core';
import type { Provider, Signal } from '@angular/core';
import type { PresentationAction } from '@inth/sdk/engine';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfacePressOptions,
	SurfacePressResult,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';

import { ConsentManager, LEGACY_SESSION_SAVE } from '../core/consent-manager';
import { followViewportWidth, SESSION_BINDER } from './session-binding';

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

/** One right link a surface lists, with its status. */
export interface SessionRightEntry {
	readonly control: SurfaceControl;
	/** One right of an alternative group, as settings list them. */
	readonly right: string | undefined;
	readonly label: string;
	readonly exercised: boolean;
}

/** The envelope's links on one surface (impl/sdk.md §4.2). */
export interface SessionLinks {
	readonly rights: readonly SessionRightEntry[];
	readonly noticeAtCollection: SurfaceControl | undefined;
	readonly signalStatus: SurfaceControl | undefined;
	/** First-layer objection switches, on the banner only. */
	readonly objections: readonly SurfaceControl[];
	/** The banner's close control. */
	readonly close: SurfaceControl | undefined;
	/** The right control whose lift waits for confirmation, in settings only. */
	readonly confirm: string | null;
	/** Notices the links' box delivers once visible. */
	readonly delivers: readonly string[];
	readonly empty: boolean;
}

/** Whether the banner shows: while its first layer is open, then for the persistent links (§4.2). */
const bannerDue = (state: SurfaceState): boolean =>
	state.first !== null ||
	state.persistent.rights.length > 0 ||
	state.persistent.noticeAtCollection !== undefined ||
	state.persistent.signalStatus !== undefined;

const linksOf = function linksOf(
	state: SurfaceState,
	layer: 'first' | 'persistent' | 'settings'
): SessionLinks | null {
	const { links, text } = state;
	if (!links) {
		return null;
	}
	const single = (control: SurfaceControl): SessionRightEntry => ({
		control,
		exercised: (control.exercised?.length ?? 0) > 0,
		label: text.label(control),
		right: undefined,
	});
	let rights: readonly SessionRightEntry[] = state.rightEntries;
	if (layer === 'first') {
		rights = links.rights
			.filter((c) => c.layer === 'first' || state.persistent.rights.includes(c))
			.map(single);
	} else if (layer === 'persistent') {
		rights = state.persistent.rights.map(single);
	}
	const objections =
		layer === 'first'
			? links.objections.filter((c) => c.layer === 'first')
			: [];
	const close = layer === 'first' ? links.close : undefined;
	const confirm = layer === 'settings' ? state.confirm : null;
	const nac = links.noticeAtCollection;
	const status = links.signalStatus;
	return {
		close,
		confirm,
		delivers:
			layer === 'first'
				? state.deliveries.firstLayer
				: state.deliveries.persistent,
		empty:
			rights.length + objections.length === 0 &&
			!(nac || close || status || confirm),
		noticeAtCollection: nac,
		objections,
		rights,
		signalStatus: status,
	};
};

/**
 * Level 0 and 1 (impl/sdk.md §4.4): the live contract-2 session as signals.
 * The stock components render from it when `provideConsentSession()` is
 * in the injector, and as today (contract 1) without it.
 *
 * Its behaviour is the shared `createSurfaceController`, the same one the
 * browser and React surfaces wrap; this service only exposes its state as
 * a signal and opens and closes the consent dialog for it.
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
	readonly #controls = new Map<string, Signal<SurfaceControl | undefined>>();

	/** The shared controller's state: footers, rows, links, deliveries. */
	readonly state: Signal<SurfaceState>;
	/** The current envelope, or `null` before the policy arrives. */
	readonly envelope: Signal<SurfaceEnvelope | null>;
	/** `none`, `notice` or `choice`. */
	readonly firstLayer: Signal<SurfaceEnvelope['firstLayer']>;
	/**
	 * Whether the banner shows: from the first time a first layer is due
	 * until the person answers it, then for the persistent links.
	 *
	 * @internal
	 */
	readonly bannerDue: Signal<boolean>;

	constructor() {
		const browser = isPlatformBrowser(inject(PLATFORM_ID));
		const controller = createSurfaceController(this.session, {
			viewportWidth: browser ? window.innerWidth : undefined,
		});
		this.#controller = controller;
		const state = signal(controller.getState());
		this.state = state.asReadonly();
		this.envelope = computed(() => state().envelope);
		this.firstLayer = computed(() => state().envelope?.firstLayer ?? 'none');
		this.bannerDue = computed(() => bannerDue(state()));
		const unsubscribe = controller.subscribe(() => {
			state.set(controller.getState());
		});
		const stopViewport = browser
			? followViewportWidth((width) => controller.setViewportWidth(width))
			: undefined;
		inject(DestroyRef).onDestroy(() => {
			unsubscribe();
			stopViewport?.();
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

	/** One envelope control by id, as a signal; `undefined` while the envelope does not offer it. */
	control(id: string): Signal<SurfaceControl | undefined> {
		let entry = this.#controls.get(id);
		if (!entry) {
			entry = computed(() =>
				this.state().envelope?.controls.find((c) => c.id === id)
			);
			this.#controls.set(id, entry);
		}
		return entry;
	}

	/** A wording slot (`control.<id>` for a control's label), or `null`. */
	text(slot: string): SurfaceLabel | null {
		return this.state().text.slot(slot);
	}

	/** Press a control through the session, with the view it was pressed in. */
	press(
		control: string,
		options?: SurfacePressOptions
	): Promise<SurfacePressResult> {
		return this.#controller.press(control, options);
	}

	/** @internal */
	act(action: PresentationAction, layer: 'first' | 'settings'): void {
		this.#controller.act(action, layer, this.#host);
	}

	/** @internal */
	pressRight(
		control: string,
		layer: 'first' | 'settings',
		right?: string
	): void {
		this.#controller.pressRight(control, layer, this.#host, right);
	}

	/** @internal */
	lift(control: string, right?: string): void {
		this.#controller.lift(control, right);
	}

	/** @internal */
	close(): void {
		this.#controller.close();
	}

	/** @internal */
	toggle(control: string, value: boolean): void {
		this.#controller.toggle(control, value);
	}

	/** @internal */
	cancelConfirm(): void {
		this.#controller.cancelConfirm();
	}

	/** Bind an element to a control for the render check. @internal */
	bind(control: string, element: Element): () => void {
		return this.#controller.bind(control, element);
	}

	/** Mark `targets` delivered once `element` is visible for a frame. @internal */
	observe(element: Element, targets: readonly string[]): () => void {
		return this.#controller.observe(element, targets);
	}

	/** @internal */
	links(layer: 'first' | 'persistent' | 'settings'): SessionLinks | null {
		return linksOf(this.state(), layer);
	}

	/**
	 * The footer a legacy bulk save stands for: `all` presses accept-all,
	 * `necessary` reject-all and `custom` saves the settings draft.
	 *
	 * @internal
	 */
	saveLegacy(type: 'all' | 'custom' | 'necessary'): Promise<void> {
		const state = untracked(this.state);
		if (type === 'custom') {
			this.act('save', 'settings');
			return Promise.resolve();
		}
		const action = type === 'all' ? 'accept' : 'reject';
		const id =
			state.settings?.controls[action] ?? state.first?.controls[action];
		if (id === undefined) {
			return Promise.resolve();
		}
		// oxlint-disable-next-line promise/prefer-await-to-then -- Drops the result.
		return this.press(id, { source: 'custom-ui' }).then(() => undefined);
	}
}

/**
 * Renders the stock components from a contract-2 session's envelope
 * (impl/sdk.md §4.2) and provides {@link ConsentSession}. Add it next to
 * `provideInth()`. Without it the components render as before.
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
): Provider[] {
	return [
		{ provide: CONSENT_SESSION, useValue: session },
		ConsentSession,
		{ provide: LEGACY_SESSION_SAVE, useExisting: ConsentSession },
		{ provide: SESSION_BINDER, useExisting: ConsentSession },
	];
};
