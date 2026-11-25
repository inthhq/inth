/**
 * The stock native screens under contract 2 (impl/sdk.md §4.7, PP-57).
 *
 * The session stays in JavaScript and stays the only place that records
 * acts. This hands the native screens the envelope, its words and the view
 * revision through `showSessionScreen`, and turns what native sends back
 * (`onSessionScreenIntent`) into the same session calls the JavaScript
 * stock components make: presses carry the envelope they were pressed on,
 * switches stage into one draft saved with `save({ draft, view })`, Close
 * goes to `dismiss` with its source, and a surface counts as delivered only
 * when native saw it half on screen and every locked control on it has the
 * pack's wording.
 */

import type { ConsentCopy } from '../components/internal/copy';
import {
	liftKey,
	LIFT_WINDOW_MS,
	pendingLifts,
	setLiftStarted,
	signalHolds,
	subscribePendingLifts,
} from '../components/internal/session-rights';
import {
	buildSessionRows,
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
} from '../protocol/commit';
import type {
	Envelope,
	EnvelopeControl,
	NativeSessionControlText,
	NativeSessionRight,
	NativeSessionScreen,
} from '../protocol/snapshot';
import { createSessionDraft } from './session-draft';
import type { SessionDraft } from './session-draft';
import { controlLabel, lockedWording, sessionText } from './session-text';
import type { SessionText } from './session-text';
import type { ConsentSession, PressOptions } from './types';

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

/** How many sent envelopes an intent may still name. */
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
	envelope: Envelope,
	text: SessionText | null,
	copy: ConsentCopy
): Record<string, string> {
	const notice = envelope.firstLayer === 'notice';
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
		title:
			text?.slot('firstLayer.title')?.text ??
			(notice ? copy.noticeTitle : copy.bannerTitle),
	};
};

/** Each right of the envelope's right links, as the stock components show it. */
const rightsOf = function rightsOf(
	session: ConsentSession,
	text: SessionText | null,
	envelope: Envelope
): Record<string, NativeSessionRight> {
	const rights: Record<string, NativeSessionRight> = {};
	for (const control of envelope.controls) {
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

/** What {@link buildNativeSessionScreen} needs besides the session. */
export interface NativeScreenState {
	readonly copy: ConsentCopy;
	readonly draft: SessionDraft;
	readonly firstLayerClosed: boolean;
	readonly privacyPolicyUrl: string | null;
	readonly show: NativeSessionScreen['show'];
	/** The current time, epoch milliseconds. */
	readonly now?: number;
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
	const { copy, draft } = state;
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
	const controls: Record<string, NativeSessionControlText> = {};
	for (const control of envelope.controls) {
		const row = rowText.get(control.id);
		controls[control.id] = {
			description: row?.description ?? '',
			label:
				row?.label ??
				controlLabel(
					text,
					control,
					fallbackLabel(session, text, control, copy)
				),
			missing: control.locked && text?.control(control) === undefined,
		};
	}
	return {
		envelope,
		firstLayerClosed: state.firstLayerClosed,
		lifts: pendingLifts(session, state.now).map(([key, at]) => {
			const split = key.lastIndexOf('|');
			return {
				control: key.slice(0, split),
				right: key.slice(split + 1),
				until: at + LIFT_WINDOW_MS,
			};
		}),
		privacyPolicyUrl:
			session.view?.legalLinks.privacyPolicy ?? state.privacyPolicyUrl,
		rights: rightsOf(session, text, envelope),
		show: state.show,
		staged: Object.fromEntries(staged),
		v: 1,
		viewRevision: viewRevisionOf(envelope),
		wording: {
			controls,
			language: text?.language ?? '',
			strings: screenStrings(envelope, text, copy),
		},
	};
};

/**
 * Deliver what a native surface showed, as the JavaScript surface does on
 * the same envelope: nothing while a locked control on it lacks the pack's
 * wording.
 *
 * @param session - The session.
 * @param envelope - The envelope the surface showed.
 * @param surface - Which surface.
 */
export const deliverNativeSurface = function deliverNativeSurface(
	session: ConsentSession,
	envelope: Envelope,
	surface: 'first-layer' | 'settings' | 'persistent-links'
): void {
	const text = sessionText(session);
	if (surface === 'persistent-links') {
		const links = persistentLinks(session, envelope);
		if (links.length > 0 && lockedWording(session, text, links)) {
			deliverLinks(session, envelope, links);
		}
		return;
	}
	if (surface === 'first-layer') {
		const first = envelope.controls.filter(
			(control) => control.layer === 'first'
		);
		if (lockedWording(session, text, first)) {
			deliverSurface(
				session,
				[],
				first.filter((control) => control.kind === 'objection-switch')
			);
			deliverLinks(
				session,
				envelope,
				first.filter(
					(control) =>
						control.group === 'links' || control.kind === 'right-link'
				)
			);
		}
		return;
	}
	const links = envelope.controls.filter(
		(control) =>
			control.kind === 'right-link' ||
			control.kind === 'notice-at-collection-link' ||
			control.kind === 'signal-status'
	);
	const shown = envelope.controls.filter(
		(control) => control.layer === 'settings' || links.includes(control)
	);
	if (lockedWording(session, text, shown)) {
		deliverSurface(
			session,
			envelope.notices,
			envelope.controls.filter((control) => control.kind === 'objection-switch')
		);
		deliverLinks(session, envelope, links);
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
	const views = new Map<string, Envelope>();
	let show: NativeSessionScreen['show'] = 'first-layer';
	let closedFor: string | null = null;
	let sent: string | null = null;
	let stopped = false;
	let expiry: ReturnType<typeof setTimeout> | undefined;

	const layerKey = (envelope: Envelope): string =>
		`${session.policy?.hash ?? ''}|${envelope.firstLayer}`;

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
		const { envelope } = session;
		const screen = buildNativeSessionScreen(session, {
			copy: options.copy(),
			draft,
			firstLayerClosed: envelope !== null && closedFor === layerKey(envelope),
			privacyPolicyUrl: options.privacyPolicyUrl ?? null,
			show,
		});
		if (screen === null) {
			if (sent !== null) {
				void close();
			}
			return;
		}
		views.set(screen.envelope.hash, screen.envelope);
		while (views.size > KEPT_VIEWS) {
			views.delete(views.keys().next().value as string);
		}
		clearTimeout(expiry);
		const next = Math.min(...screen.lifts.map((lift) => lift.until));
		if (Number.isFinite(next)) {
			expiry = setTimeout(push, Math.max(0, next - Date.now()));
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
		act: () => Promise<PressResult>
	): Promise<PressResult | null> => {
		let result: PressResult;
		try {
			result = await act();
		} catch {
			void answer(id, { ok: false, reason: 'bridge' });
			return null;
		}
		void answer(id, answerOf(result));
		return result;
	};

	const press = async (
		intent: NativePress,
		shown: Envelope | undefined
	): Promise<void> => {
		const { control, right } = intent;
		// A view this side no longer holds is named by its revision alone.
		const named =
			shown === undefined
				? { viewRevision: intent.viewRevision }
				: { view: shown };
		const result = await run(intent.id, () =>
			session.press(control, pressOptions(intent, named))
		);
		if (result === null) {
			return;
		}
		if (right !== undefined) {
			// A restrictive act on the right cancels a lift waiting for its second step.
			const waits =
				intent.lift === true &&
				result.ok &&
				result.confirmationRequired !== undefined;
			setLiftStarted(
				session,
				liftKey(control, right),
				waits ? Date.now() : null
			);
		}
		const kind = (shown ?? session.envelope)?.controls.find(
			(each) => each.id === control
		)?.kind;
		if (
			result.ok &&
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

	const dismiss = async (id: string, view: Envelope | null): Promise<void> => {
		const result = await run(id, () =>
			session.dismiss('close', { source: 'banner' })
		);
		if (result?.ok === true && view !== null) {
			closedFor = layerKey(view);
		}
	};

	const handle = async (intent: NativeSessionIntent): Promise<void> => {
		const shown = views.get(intent.view);
		const view = shown ?? session.envelope;
		switch (intent.type) {
			case 'press':
				await press(intent, shown);
				break;
			case 'set':
				if (shown !== undefined) {
					draft.set(intent.control, intent.value, shown);
				}
				break;
			case 'save':
				await save(intent.id);
				break;
			case 'dismiss':
				await dismiss(intent.id, view);
				break;
			case 'cancel-lift':
				setLiftStarted(session, liftKey(intent.control, intent.right), null);
				break;
			case 'delivered':
				if (view !== null) {
					deliverNativeSurface(session, view, intent.surface);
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
	const stops = [
		session.subscribe(push),
		draft.subscribe(push),
		subscribePendingLifts(push),
	];
	push();

	return {
		showSettings() {
			show = 'settings';
			push();
		},
		stop() {
			stopped = true;
			clearTimeout(expiry);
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
