/**
 * The stock native screens under contract 2 (impl/sdk.md §4.7, PP-57).
 *
 * The session stays in JavaScript and stays the only place that records
 * acts. This hands the native screens the envelope, its words and the view
 * through `showSessionScreen`, and turns what native sends back
 * (`onSessionScreenIntent`) into the same session calls the JavaScript
 * stock components make: presses carry the `session.capture()` they were
 * pressed in, switches stage into one draft with the view each was set in
 * and save with `views`, a two-step lift's second step is `confirm` of the
 * request it shows, Close and Continue go to `dismiss` with their source,
 * and each surface body, link and objection row counts as delivered only
 * when native saw it half on screen and every locked control on its
 * surface has the pack's wording.
 */

import { AppState } from 'react-native';

import { signalHolds } from '../components/internal/session-rights';
import {
	buildSessionRows,
	carriesNotice,
	deliverLinks,
	deliverSurface,
	persistentLinks,
	rightTitle,
} from '../components/internal/session-rows';
import type { ConsentSessionRow } from '../components/internal/session-rows';
import { runMachine } from '../lib/machine';
import type {
	NativeSessionIntent,
	NativeSessionIntentResult,
	PressResult,
} from '../protocol/commit-payload.model';
import type {
	Envelope,
	EnvelopeControl,
	NativePresentation,
	NativeSessionControlText,
	NativeSessionRight,
	NativeSessionScreen,
	NativeSessionSurface,
} from '../protocol/consent-snapshot.model';
import { firstLayerLatch, latchHolds } from './first-layer-latch';
import { createSessionDraft } from './session-draft';
import type { SessionDraft } from './session-draft';
import {
	controlLabel,
	lockedTextMissing,
	lockedWording,
	sessionText,
	slotsUnder,
} from './session-text';
import type { SessionText } from './session-text';
import { SURFACE_SLOTS } from './surface-slots';
import type { ConsentSession, PressOptions, SessionCapture } from './types';

/** The native module's contract-2 screen methods. */
export interface NativeScreensModule {
	readonly showSessionScreen: (screen: string) => Promise<void>;
	readonly closeSessionScreen: () => Promise<void>;
	readonly answerSessionIntent: (id: string, result: string) => Promise<void>;
}

/** Where native's intents arrive. */
export interface NativeScreensEvents {
	readonly addListener: (
		event: 'onSessionScreenIntent',
		listener: (payload: string) => void
	) => { readonly remove: () => void };
}

/** What {@link connectNativeScreens} reads besides the session. */
export interface NativeScreensOptions {
	/** The privacy policy the screens link to when `/init` names none. */
	readonly privacyPolicyUrl?: string | null;
	/** How the screens draw the first layer and the notice, when the app chose. */
	readonly presentation?: NativePresentation;
	/** Told when native rejects a screen; the next change sends it again. */
	readonly report?: (failure: unknown) => void;
}

/** The connected screens. */
export interface NativeScreens {
	/** Open settings, as the persistent settings link does. */
	readonly showSettings: () => void;
	/** Stop updating and take the screens off screen. */
	readonly stop: () => void;
}

/** The revision of the view an envelope is. */
export const viewRevisionOf = (envelope: Envelope): string =>
	envelope.controls[0]?.viewRevision ?? envelope.hash;

/** How many sent views an intent may still name. */
const KEPT_VIEWS = 8;

const flatten = (rows: readonly ConsentSessionRow[]): ConsentSessionRow[] =>
	rows.flatMap((row) => [row, ...flatten(row.children)]);

/**
 * Every named slot the stock screens render, from the pack's wording, keyed
 * by slot id (`firstLayer.title`, `control.save`, `dialog.title`, …). A slot
 * the wording lacks is sent empty and reported; nothing stands in for it.
 */
const screenStrings = (text: SessionText | null): Record<string, string> =>
	Object.fromEntries(SURFACE_SLOTS.map((slot) => [slot, text?.ui(slot) ?? '']));

/** Each right of the envelope's right links, as the stock components show it. */
const rightsOf = function rightsOf(
	session: ConsentSession,
	text: SessionText | null,
	envelopes: readonly Envelope[]
): Record<string, NativeSessionRight> {
	const rights: Record<string, NativeSessionRight> = {};
	for (const control of envelopes.flatMap((envelope) => envelope.controls)) {
		for (const right of control.rights ?? []) {
			const policy = session.policy?.rights.find((each) => each.id === right);
			rights[right] ??= {
				held: signalHolds(session, right),
				icon: policy?.icon ?? control.icon ?? null,
				persistent: policy?.placement.includes('persistent-link') === true,
				title: rightTitle(session, text, control, right),
			};
		}
	}
	return rights;
};

/** Whether the stock components draw `control` as a link with its `settingsLink.*` words. */
const showsNoticeWords = (control: EnvelopeControl): boolean =>
	control.kind === 'settings-link' &&
	control.notice !== undefined &&
	control.group !== 'primary';

/** What {@link buildNativeSessionScreen} needs besides the session. */
export interface NativeScreenState {
	readonly draft: SessionDraft;
	/** The first layer on screen, or `null`. */
	readonly layer: Envelope | null;
	readonly privacyPolicyUrl: string | null;
	readonly show: NativeSessionScreen['show'];
	/** The name of the view this screen shows. */
	readonly view: string;
}

/**
 * The policy's look and the backend's branding for a screen payload, leaving
 * out each field the session does not set.
 *
 * @param session - The session.
 * @returns The look fields the session sets.
 */
const screenLook = function screenLook(
	session: ConsentSession
): Pick<NativeSessionScreen, 'appearance' | 'branding'> {
	const look: {
		appearance?: NativeSessionScreen['appearance'];
		branding?: NativeSessionScreen['branding'];
	} = {};
	if (session.policy?.appearance !== undefined) {
		look.appearance = session.policy.appearance;
	}
	if (session.view?.branding !== undefined) {
		look.branding = session.view.branding;
	}
	return look;
};

/**
 * The screen for the session as it is now, or `null` before an envelope.
 *
 * Every label is what the JavaScript stock components show for the same
 * control: the pack's wording, and never package copy.
 *
 * @param session - The session.
 * @param state - Draft and what is on screen.
 * @returns The payload `showSessionScreen` takes, before encoding.
 */
export const buildNativeSessionScreen = function buildNativeSessionScreen(
	session: ConsentSession,
	state: NativeScreenState
): NativeSessionScreen | null {
	const { envelope } = session;
	if (envelope === null) {
		return null;
	}
	const text = sessionText(session);
	const { draft, layer } = state;
	const staged = draft.getValues();
	const rows = buildSessionRows(envelope, { staged, text });
	const rowText = new Map(
		flatten([...rows.purposes, ...rows.objections]).map((row) => [
			row.control.id,
			row,
		])
	);
	const disclosure = slotsUnder(session, text, 'settingsLink.');
	const controls: Record<string, NativeSessionControlText> = {};
	for (const control of [...envelope.controls, ...(layer?.controls ?? [])]) {
		const row = rowText.get(control.id);
		const words = showsNoticeWords(control) ? disclosure : [];
		controls[control.id] ??= {
			description: row?.description ?? '',
			label:
				words.find(([id]) => id === 'settingsLink.label')?.[1].text ??
				row?.label ??
				controlLabel(text, control),
			lines: words
				.filter(([id]) => id !== 'settingsLink.label')
				.map(([, slot]) => slot.text),
			missing: lockedTextMissing(text, control),
		};
	}
	return {
		envelope,
		layer,
		lifts: session.pendingOptBackIns.flatMap((lift) =>
			lift.control === null
				? []
				: [
						{
							control: lift.control,
							expiresAt: lift.expiresAt,
							requestId: lift.requestId,
							right: lift.right,
						},
					]
		),
		...screenLook(session),
		privacyPolicyUrl:
			session.view?.legalLinks.privacyPolicy ?? state.privacyPolicyUrl,
		rights: rightsOf(
			session,
			text,
			layer === null ? [envelope] : [envelope, layer]
		),
		show: state.show,
		staged: Object.fromEntries(staged),
		v: 1,
		view: state.view,
		viewRevision: viewRevisionOf(envelope),
		wording: {
			controls,
			language: text?.language ?? '',
			strings: screenStrings(text),
		},
	};
};

/** What a screen showed, as an intent names it. */
export interface NativeShownView {
	/** The envelope settings and the persistent links showed. */
	readonly envelope: Envelope;
	/** The first layer it showed, or `null`. */
	readonly layer: Envelope | null;
}

/** The controls a surface of `shown` puts on screen. */
const surfaceControls = function surfaceControls(
	session: ConsentSession,
	shown: NativeShownView,
	surface: NativeSessionSurface
): EnvelopeControl[] {
	const { envelope, layer } = shown;
	if (surface === 'first-layer') {
		return (layer?.controls ?? []).filter(
			(control) => control.layer === 'first'
		);
	}
	if (surface === 'persistent-links') {
		return persistentLinks(session, envelope);
	}
	return envelope.controls.filter(
		(control) =>
			control.layer === 'settings' ||
			control.kind === 'right-link' ||
			control.kind === 'notice-at-collection-link' ||
			control.kind === 'signal-status'
	);
};

/**
 * Deliver what one native element showed, as the JavaScript surface does on
 * the same view: a surface body its notices (the first layer's body its
 * first-layer notice), an objection row its route, a link carrying a notice
 * its notice. Nothing while a locked control on that surface lacks the
 * pack's wording, and nothing from a settings link carrying a notice without
 * its `settingsLink.*` words.
 *
 * @param session - The session.
 * @param shown - The view the element was on.
 * @param surface - Which surface.
 * @param controlId - The link or objection row; absent for the body.
 */
export const deliverNativeElement = function deliverNativeElement(
	session: ConsentSession,
	shown: NativeShownView,
	surface: NativeSessionSurface,
	controlId?: string
): void {
	const text = sessionText(session);
	const controls = surfaceControls(session, shown, surface);
	const body = surface === 'first-layer' ? shown.layer : shown.envelope;
	if (controlId === undefined) {
		if (
			body !== null &&
			surface !== 'persistent-links' &&
			lockedWording(session, text, controls)
		) {
			deliverSurface(session, body.notices, []);
		}
		return;
	}
	const control = controls.find((each) => each.id === controlId);
	if (
		body === null ||
		control === undefined ||
		lockedTextMissing(text, control) ||
		!lockedWording(session, text, controls)
	) {
		return;
	}
	if (control.kind === 'objection-switch') {
		deliverSurface(session, [], [control]);
	} else if (
		carriesNotice(control) &&
		(control.kind !== 'settings-link' ||
			slotsUnder(session, text, 'settingsLink.').length > 0)
	) {
		deliverLinks(session, body, [control]);
	}
};

const answerOf = function answerOf(
	result: PressResult
): NativeSessionIntentResult {
	if (!result.ok) {
		return { ok: false, reason: result.reason };
	}
	return result.confirmationRequired === undefined
		? { ok: true }
		: { confirmationRequired: true, ok: true };
};

type NativePress = Extract<NativeSessionIntent, { type: 'press' }>;

/** A native press as the session's press options, with the view it names. */
const pressOptions = function pressOptions(
	intent: NativePress,
	named: Pick<PressOptions, 'view' | 'viewRevision'>
): PressOptions {
	const options: PressOptions = { source: intent.source, ...named };
	if (intent.value !== undefined) {
		options.value = intent.value;
	}
	if (intent.right !== undefined) {
		options.right = intent.right;
	}
	if (intent.lift !== undefined) {
		options.lift = intent.lift;
	}
	return options;
};

/** A view this side sent, as an intent names it. */
interface SentView extends NativeShownView {
	readonly capture: SessionCapture;
	/** The capture of `layer` when a kept first layer came from an earlier view. */
	readonly layerCapture: SessionCapture | null;
}

/** The first-layer control a banner press names on the view it was made on. */
const firstLayerControl = (
	intent: NativePress,
	shown: SentView | undefined
): EnvelopeControl | undefined =>
	intent.source === 'banner'
		? shown?.layer?.controls.find(
				(each) => each.id === intent.control && each.layer === 'first'
			)
		: undefined;

/**
 * What a native press names as its view: the capture it was made in; its
 * revision alone for a view this side no longer holds; the kept layer's own
 * capture when a first layer stayed on screen after the session moved on.
 */
const namedView = function namedView(
	intent: NativePress,
	shown: SentView | undefined
): Pick<PressOptions, 'view' | 'viewRevision'> {
	if (shown === undefined) {
		return { viewRevision: intent.viewRevision };
	}
	const kept =
		firstLayerControl(intent, shown) !== undefined &&
		shown.layer?.hash !== shown.capture.envelope.hash;
	if (kept) {
		return shown.layerCapture === null ? {} : { view: shown.layerCapture };
	}
	return { view: shown.capture };
};

/** What makes two views one: the capture's fields and the first layer drawn. */
const viewKey = (capture: SessionCapture, layer: Envelope | null): string =>
	JSON.stringify([
		capture.envelope.hash,
		capture.expected,
		capture.observed,
		capture.restrictions,
		capture.policy,
		capture.templateSet,
		capture.language,
		capture.account,
		capture.authority,
		capture.subjectId,
		capture.resets,
		layer?.hash ?? null,
	]);

const DECISIONS: ReadonlySet<EnvelopeControl['kind']> = new Set([
	'accept-all',
	'reject-all',
	'acknowledge',
]);

/** Where the screen native shows stands. */
export type ScreenPhase =
	/** Nothing on native; `close` takes down what was there. */
	| { readonly kind: 'hidden'; readonly close: boolean }
	/** `showSessionScreen(json)` is in flight. */
	| {
			readonly kind: 'sending';
			readonly json: string;
			readonly failures: number;
	  }
	/** Native acknowledged `json`. */
	| { readonly kind: 'shown'; readonly json: string }
	/** Native refused `json`; it goes again after a backoff or on the next foreground. */
	| {
			readonly kind: 'retrying';
			readonly json: string;
			readonly failures: number;
	  }
	/** Stopped for good; `close` takes down what was there. */
	| { readonly kind: 'stopped'; readonly close: boolean };

/** What moves {@link ScreenPhase}. */
export type ScreenEvent =
	| { readonly type: 'show'; readonly json: string }
	| { readonly type: 'acknowledged'; readonly json: string }
	| { readonly type: 'failed'; readonly json: string }
	| { readonly type: 'retry' }
	| { readonly type: 'hide' }
	| { readonly type: 'stop' };

/** Longest wait between two tries of a screen native refused. */
export const MAX_SCREEN_RETRY_MS = 60_000;

/**
 * The backoff before try `failures + 1`.
 *
 * @param failures - Refusals so far.
 * @returns Milliseconds.
 */
export const screenRetryDelay = (failures: number): number =>
	Math.min(MAX_SCREEN_RETRY_MS, 1000 * 2 ** Math.max(0, failures - 1));

/**
 * The next phase for `event`. A screen equal to the one native has, is
 * being sent or waits to retry is not sent again; a different one goes at
 * once, and an answer for a screen that is no longer the current one is
 * ignored.
 *
 * @param phase - The current phase.
 * @param event - What happened.
 * @returns The next phase, or `phase` to stay.
 */
export const screenTransition = function screenTransition(
	phase: ScreenPhase,
	event: ScreenEvent
): ScreenPhase {
	if (phase.kind === 'stopped') {
		return phase;
	}
	switch (event.type) {
		case 'show': {
			if (phase.kind !== 'hidden' && phase.json === event.json) {
				return phase;
			}
			return {
				failures: phase.kind === 'retrying' ? phase.failures : 0,
				json: event.json,
				kind: 'sending',
			};
		}
		case 'acknowledged':
			return phase.kind === 'sending' && phase.json === event.json
				? { json: event.json, kind: 'shown' }
				: phase;
		case 'failed':
			return phase.kind === 'sending' && phase.json === event.json
				? { failures: phase.failures + 1, json: phase.json, kind: 'retrying' }
				: phase;
		case 'retry':
			return phase.kind === 'retrying'
				? { failures: phase.failures, json: phase.json, kind: 'sending' }
				: phase;
		case 'hide':
			return phase.kind === 'hidden' ? phase : { close: true, kind: 'hidden' };
		default:
			return { close: phase.kind !== 'hidden', kind: 'stopped' };
	}
};

/**
 * Show the native screens for `session` and keep them current until stopped.
 *
 * A screen native refuses, such as before the app has a window or Activity,
 * is reported and sent again after a backoff, when the app comes back to the
 * foreground, or with the next change, whichever comes first.
 *
 * @param session - The contract-2 session.
 * @param native - The native module's screen methods.
 * @param events - Where native's intents arrive.
 * @param options - The fallback privacy policy and a failure report.
 * @returns The connected screens.
 */
export const connectNativeScreens = function connectNativeScreens(
	session: ConsentSession,
	native: NativeScreensModule,
	events: NativeScreensEvents,
	options: NativeScreensOptions
): NativeScreens {
	const draft = createSessionDraft(session);
	const views = new Map<string, SentView>();
	let show: NativeSessionScreen['show'] = 'first-layer';
	/** The first layer a Close or a decision put away; see {@link firstLayerLatch}. */
	let closedFor: string | null = null;
	let held: {
		readonly capture: SessionCapture;
		readonly envelope: Envelope;
		readonly policy: string | null;
		readonly seq: number;
	} | null = null;
	let lastKey: string | null = null;
	let count = 0;

	/**
	 * The first layer on screen: the envelope's while the session owes one,
	 * and a notice layer the person has not acted on after its notice was
	 * delivered, until anything is recorded meanwhile; none once Close put
	 * it away.
	 */
	const currentLayer = (
		capture: SessionCapture | null = session.capture()
	): { envelope: Envelope; capture: SessionCapture } | null => {
		const policy = session.policy?.hash ?? null;
		const { seq } = session.state;
		if (!latchHolds(session)) {
			// Owing nothing, the session ends the latch: a layer owed later is new.
			closedFor = null;
		}
		const live =
			capture !== null && capture.envelope.firstLayer !== 'none'
				? { capture, envelope: capture.envelope }
				: null;
		if (live !== null) {
			if (
				held?.envelope !== live.envelope ||
				held.policy !== policy ||
				held.seq !== seq
			) {
				held = { ...live, policy, seq };
			}
		}
		const kept =
			held?.envelope.firstLayer === 'notice' &&
			held.policy === policy &&
			held.seq === seq
				? held
				: null;
		const layer = live ?? kept;
		return layer !== null &&
			closedFor === firstLayerLatch(session, layer.envelope)
			? null
			: layer;
	};

	/** The person acted on the first layer on screen: put it away. */
	const actedOn = (layer: Envelope | null): void => {
		if (layer !== null) {
			closedFor = firstLayerLatch(session, layer);
		}
		held = null;
	};

	const report = (failure: unknown): void => {
		options.report?.(failure);
	};

	const hideNative = async (): Promise<void> => {
		try {
			await native.closeSessionScreen();
		} catch (failure) {
			report(failure);
		}
	};

	const holder: { send?: (event: ScreenEvent) => void } = {};
	const signal = (event: ScreenEvent): void => {
		holder.send?.(event);
	};
	const phase = runMachine<ScreenPhase, ScreenEvent>(
		{ close: false, kind: 'hidden' },
		screenTransition,
		(state, scope) => {
			if (state.kind === 'sending') {
				const { json } = state;
				void (async () => {
					try {
						await native.showSessionScreen(json);
						signal({ json, type: 'acknowledged' });
					} catch (failure) {
						report(failure);
						signal({ json, type: 'failed' });
					}
				})();
			} else if (state.kind === 'retrying') {
				scope.setTimeout(() => {
					signal({ type: 'retry' });
				}, screenRetryDelay(state.failures));
				// A window or an Activity is back: the screen can go on it now.
				const subscription = AppState.addEventListener('change', (next) => {
					if (next === 'active') {
						signal({ type: 'retry' });
					}
				});
				scope.onExit(() => {
					subscription.remove();
				});
			} else if (state.kind !== 'shown' && state.close) {
				void hideNative();
			}
		}
	);
	holder.send = phase.send;
	const stopped = (): boolean => phase.state().kind === 'stopped';

	const push = (): void => {
		if (stopped()) {
			return;
		}
		const capture = session.capture();
		if (capture === null) {
			phase.send({ type: 'hide' });
			return;
		}
		const layerEntry = currentLayer(capture);
		const layer = layerEntry?.envelope ?? null;
		const key = viewKey(capture, layer);
		if (key !== lastKey) {
			lastKey = key;
			count += 1;
		}
		const view = `view-${count}`;
		views.delete(view);
		views.set(view, {
			capture,
			envelope: capture.envelope,
			layer,
			layerCapture: layerEntry?.capture ?? null,
		});
		while (views.size > KEPT_VIEWS) {
			views.delete(views.keys().next().value as string);
		}
		const built = buildNativeSessionScreen(session, {
			draft,
			layer,
			privacyPolicyUrl: options.privacyPolicyUrl ?? null,
			show,
			view,
		});
		const screen =
			built === null || options.presentation === undefined
				? built
				: { ...built, presentation: options.presentation };
		if (screen === null) {
			// No envelope to draw. While an age change waits for its policy the
			// session still has a capture, for the old age: take that screen down,
			// as the JS banner and dialog hide themselves.
			phase.send({ type: 'hide' });
			return;
		}
		phase.send({ json: JSON.stringify(screen), type: 'show' });
	};

	const answer = async (
		id: string,
		result: NativeSessionIntentResult
	): Promise<void> => {
		try {
			await native.answerSessionIntent(id, JSON.stringify(result));
		} catch (failure) {
			report(failure);
		}
	};

	const run = async (
		id: string,
		act: () => Promise<PressResult>,
		accepts: (result: PressResult) => boolean = (result) => result.ok
	): Promise<PressResult | null> => {
		let result: PressResult;
		try {
			result = await act();
		} catch {
			void answer(id, { ok: false, reason: 'bridge' });
			return null;
		}
		void answer(
			id,
			!result.ok && accepts(result) ? { ok: true } : answerOf(result)
		);
		return result;
	};

	const press = async (
		intent: NativePress,
		shown: SentView | undefined
	): Promise<void> => {
		const { control } = intent;
		const layerControl = firstLayerControl(intent, shown);
		const decides =
			layerControl !== undefined && DECISIONS.has(layerControl.kind);
		// A notice layer whose notice was delivered meanwhile owes nothing to acknowledge.
		const accepts = (result: PressResult): boolean =>
			result.ok ||
			(decides &&
				result.reason === 'not-in-envelope' &&
				session.firstLayer === 'none');
		const result = await run(
			intent.id,
			() =>
				layerControl?.kind === 'acknowledge' && shown !== undefined
					? session.acknowledge({
							source: intent.source,
							// The notice layer drawn, with the capture it was built from.
							view: shown.layerCapture ?? shown.capture,
						})
					: session.press(
							control,
							pressOptions(intent, namedView(intent, shown))
						),
			accepts
		);
		if (result === null || !accepts(result)) {
			return;
		}
		if (decides) {
			actedOn(shown?.layer ?? null);
		}
		const kind = (shown?.envelope ?? session.envelope)?.controls.find(
			(each) => each.id === control
		)?.kind;
		if (
			intent.source === 'dialog' &&
			(kind === 'accept-all' || kind === 'reject-all')
		) {
			draft.reset();
			show = 'first-layer';
		}
	};

	const save = async (id: string): Promise<void> => {
		const result = await run(id, () => draft.save({ source: 'dialog' }));
		if (result?.ok === true) {
			// The save cleared what it committed; a switch set while it was in
			// flight is newer and stays staged.
			show = 'first-layer';
		}
	};

	const dismiss = async (
		id: string,
		how: 'close' | 'continue',
		shown: SentView | undefined
	): Promise<void> => {
		const result = await run(id, () =>
			session.dismiss(how, { source: 'banner' })
		);
		if (result?.ok === true) {
			actedOn(shown?.layer ?? currentLayer()?.envelope ?? null);
		}
	};

	const handle = async (intent: NativeSessionIntent): Promise<void> => {
		const shown = views.get(intent.view);
		switch (intent.type) {
			case 'press':
				await press(intent, shown);
				break;
			case 'set':
				if (shown !== undefined) {
					draft.set(intent.control, intent.value, shown.capture);
				}
				break;
			case 'save':
				await save(intent.id);
				break;
			case 'dismiss':
				await dismiss(intent.id, intent.how, shown);
				break;
			case 'confirm-lift':
				await run(intent.id, () =>
					session.confirm(intent.requestId, { source: 'dialog' })
				);
				break;
			case 'cancel-lift':
				session.cancel(intent.requestId);
				break;
			case 'delivered':
				if (intent.surface === 'settings') {
					void session.loadWordingFormatter?.();
				}
				if (shown !== undefined) {
					deliverNativeElement(session, shown, intent.surface, intent.control);
				}
				break;
			default:
				draft.reset();
				show = 'first-layer';
		}
		push();
	};

	const subscription = events.addListener(
		'onSessionScreenIntent',
		(payload) => {
			let intent: NativeSessionIntent;
			try {
				intent = JSON.parse(payload) as NativeSessionIntent;
			} catch (failure) {
				options.report?.(failure);
				return;
			}
			void handle(intent);
		}
	);
	const stops = [session.subscribe(push), draft.subscribe(push)];
	push();

	return {
		showSettings() {
			show = 'settings';
			void session.loadWordingFormatter?.();
			push();
		},
		stop() {
			phase.send({ type: 'stop' });
			subscription.remove();
			for (const stop of stops) {
				stop();
			}
			// Staged switches die with the screens, and so does their session listener.
			draft.reset();
		},
	};
};
