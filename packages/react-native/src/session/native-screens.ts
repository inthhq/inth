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

import type { ConsentCopy } from '../components/internal/consent-copy.model';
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
import type {
	NativeSessionIntent,
	NativeSessionIntentResult,
	PressResult,
} from '../protocol/commit-payload.model';
import type {
	Envelope,
	EnvelopeControl,
	NativeSessionControlText,
	NativeSessionRight,
	NativeSessionScreen,
	NativeSessionSurface,
} from '../protocol/consent-snapshot.model';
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
	/** The package copy, for every word the session's wording has none for. */
	readonly copy: () => ConsentCopy;
	/** The privacy policy the screens link to when `/init` names none. */
	readonly privacyPolicyUrl?: string | null;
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

/** A control's label fallback where no row covers it, as the stock components pick it. */
const fallbackLabel = function fallbackLabel(
	session: ConsentSession,
	text: SessionText | null,
	control: EnvelopeControl,
	copy: ConsentCopy
): string {
	switch (control.kind) {
		case 'accept-all':
			return copy.acceptAll;
		case 'reject-all':
			return copy.rejectAll;
		case 'acknowledge':
			return copy.acknowledge;
		case 'close':
			return copy.dismiss;
		case 'signal-status':
			return copy.signalStatus;
		case 'notice-at-collection-link':
			return copy.noticeAtCollection;
		case 'right-link': {
			const rights = control.rights ?? [];
			return control.alternativeGroup !== undefined && rights.length > 1
				? rightTitle(session, text, control, rights[0] ?? '')
				: copy.customize;
		}
		default:
			return copy.customize;
	}
};

/** The package strings the native screens show beside the controls. */
const screenStrings = function screenStrings(
	firstLayer: Envelope['firstLayer'],
	text: SessionText | null,
	copy: ConsentCopy
): Record<string, string> {
	const notice = firstLayer === 'notice';
	return {
		acceptAll: copy.acceptAll,
		acknowledge: copy.acknowledge,
		body:
			text?.slot('firstLayer.body')?.text ??
			(notice ? copy.noticeDescription : copy.bannerDescription),
		confirmRightLift: copy.confirmRightLift,
		confirmRightLiftDescription: copy.confirmRightLiftDescription,
		customize: copy.customize,
		dialogDescription: copy.dialogDescription,
		dialogTitle: copy.dialogTitle,
		dismiss: copy.dismiss,
		liftRight: copy.liftRight,
		noticeAtCollection: copy.noticeAtCollection,
		rejectAll: copy.rejectAll,
		rightExercised: copy.rightExercised,
		save: copy.save,
		saveError: copy.saveError,
		signalStatus: copy.signalStatus,
		staleChoice: copy.staleChoice,
		title:
			text?.slot('firstLayer.title')?.text ??
			(notice ? copy.noticeTitle : copy.bannerTitle),
	};
};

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
	readonly copy: ConsentCopy;
	readonly draft: SessionDraft;
	/** The first layer on screen, or `null`. */
	readonly layer: Envelope | null;
	readonly privacyPolicyUrl: string | null;
	readonly show: NativeSessionScreen['show'];
	/** The name of the view this screen shows. */
	readonly view: string;
}

/**
 * The screen for the session as it is now, or `null` before an envelope.
 *
 * Every label is what the JavaScript stock components show for the same
 * control: the session's wording, else the same package copy.
 *
 * @param session - The session.
 * @param state - Copy, draft and what is on screen.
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
	const { copy, draft, layer } = state;
	const staged = draft.getValues();
	const rows = buildSessionRows(envelope, {
		copy,
		staged,
		text,
		view: session.view,
	});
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
				controlLabel(
					text,
					control,
					fallbackLabel(session, text, control, copy)
				),
			lines: words
				.filter(([id]) => id !== 'settingsLink.label')
				.map(([, slot]) => slot.text),
			missing: lockedTextMissing(text, control),
		};
	}
	return {
		envelope,
		layer,
		lifts: session.pendingLifts.flatMap((lift) =>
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
			strings: screenStrings(
				layer?.firstLayer ?? envelope.firstLayer,
				text,
				copy
			),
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
 * revision alone for a view this side no longer holds; nothing for a first
 * layer kept on screen after the session moved on, which is not the view it
 * captured.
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
	return kept ? {} : { view: shown.capture };
};

/** What makes two views one: the capture's fields and the first layer drawn. */
const viewKey = (capture: SessionCapture, layer: Envelope | null): string =>
	JSON.stringify([
		capture.envelope.hash,
		capture.expected,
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

/**
 * Show the native screens for `session` and keep them current until stopped.
 *
 * @param session - The contract-2 session.
 * @param native - The native module's screen methods.
 * @param events - Where native's intents arrive.
 * @param options - Copy, the fallback privacy policy and a failure report.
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
	let closedFor: string | null = null;
	let held: {
		readonly envelope: Envelope;
		readonly policy: string | null;
		readonly seq: number;
	} | null = null;
	let lastKey: string | null = null;
	let count = 0;
	let sent: string | null = null;
	let stopped = false;

	const layerKey = (envelope: Envelope): string =>
		`${session.policy?.hash ?? ''}|${envelope.firstLayer}`;

	/**
	 * The first layer on screen: the envelope's while the session owes one,
	 * and a notice layer the person has not acted on after its notice was
	 * delivered, until anything is recorded meanwhile; none once Close put
	 * it away.
	 */
	const currentLayer = (): Envelope | null => {
		const { envelope } = session;
		const policy = session.policy?.hash ?? null;
		const { seq } = session.state;
		const live =
			envelope !== null && envelope.firstLayer !== 'none' ? envelope : null;
		if (
			live !== null &&
			(held?.envelope !== live || held.policy !== policy || held.seq !== seq)
		) {
			held = { envelope: live, policy, seq };
		}
		const kept =
			held !== null &&
			held.envelope.firstLayer === 'notice' &&
			held.policy === policy &&
			held.seq === seq
				? held.envelope
				: null;
		const layer = live ?? kept;
		return layer !== null && closedFor === layerKey(layer) ? null : layer;
	};

	/** The person acted on the first layer on screen: put it away. */
	const actedOn = (layer: Envelope | null): void => {
		if (layer !== null) {
			closedFor = layerKey(layer);
		}
		held = null;
	};

	const report = (failure: unknown): void => {
		options.report?.(failure);
	};

	const close = async (): Promise<void> => {
		sent = null;
		try {
			await native.closeSessionScreen();
		} catch (failure) {
			report(failure);
		}
	};

	const send = async (json: string): Promise<void> => {
		sent = json;
		try {
			await native.showSessionScreen(json);
		} catch (failure) {
			if (sent === json) {
				sent = null;
			}
			report(failure);
		}
	};

	const push = (): void => {
		if (stopped) {
			return;
		}
		const capture = session.capture();
		if (capture === null) {
			if (sent !== null) {
				void close();
			}
			return;
		}
		const layer = currentLayer();
		const key = viewKey(capture, layer);
		if (key !== lastKey) {
			lastKey = key;
			count += 1;
		}
		const view = `view-${count}`;
		views.delete(view);
		views.set(view, { capture, envelope: capture.envelope, layer });
		while (views.size > KEPT_VIEWS) {
			views.delete(views.keys().next().value as string);
		}
		const screen = buildNativeSessionScreen(session, {
			copy: options.copy(),
			draft,
			layer,
			privacyPolicyUrl: options.privacyPolicyUrl ?? null,
			show,
			view,
		});
		if (screen === null) {
			return;
		}
		const json = JSON.stringify(screen);
		if (json !== sent) {
			void send(json);
		}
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
							// The notice layer drawn, which stays on screen after the session moved on.
							view: {
								...shown.capture,
								envelope: shown.layer ?? shown.capture.envelope,
							},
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
			draft.reset();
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
			actedOn(shown?.layer ?? currentLayer());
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
			stopped = true;
			subscription.remove();
			for (const stop of stops) {
				stop();
			}
			if (sent !== null) {
				void close();
			}
		},
	};
};
