/**
 * Ask for App Tracking Transparency in step with the consent prompt.
 *
 * The provider runs this. Asking is gated on Apple's answer being
 * `not-determined`, which is only true on iOS with
 * `NSUserTrackingUsageDescription` in the binary and the subject never asked:
 * Android and an iOS build without the prompt string read `unsupported`, so
 * nothing here runs there. Apple's answer never changes stored consent.
 *
 * Everything one client's sequence knows lives in one {@link TrackingFlow}:
 * the provider's settings, the auto-present hold for `beforeConsent` (a
 * {@link BeforeConsentHold}), the launch ask (a {@link LaunchAsk}), and the
 * before-consent wait the provider installed. Each wait a step makes belongs
 * to a {@link SequenceToken}, a state scope that the calling effect closes,
 * so nothing a step started outlives the effect that wanted it.
 */

import { isPromptOwed, isSnapshotReady } from '../lib/consent-selectors.model';
import { openStateScope } from '../lib/machine';
import type { OpenStateScope } from '../lib/machine';
import type { ConsentClient } from '../native/create-consent-client';
import { getNativeAppLifecycle } from '../native/get-native-inth';
import { setBeforeConsentPrompt } from '../native/presenter';
import type { TrackingRequestPayload } from '../protocol';
import {
	isConsentScreenBusy,
	onConsentScreenChange,
} from '../provider/configure-auto-present';
import {
	isRepromptDue,
	shouldRequestTracking,
} from './tracking-sequence.model';
import type {
	ConsentTrackingReprompt,
	ConsentTrackingRequest,
	ConsentTrackingStage,
	TrackingInputs,
} from './tracking-sequence.model';

/**
 * How long a step waits for an Inth screen to close before it gives up.
 *
 * A screen whose outcome never arrives, such as one a native host lost track
 * of, must not hold the sequence, or a prompt the app asks for, forever. A
 * step that gives up asks Apple nothing; the next prompt or settings session
 * runs the rule again.
 */
export const SCREEN_WAIT_TIMEOUT_MS = 300_000;

/**
 * One effect's claim on the sequence: a scope the calling effect closes in
 * its cleanup. Every step checks it after each wait, so a provider that
 * unmounted or switched to `manual` never asks Apple or presents anything
 * later, and every listener or timer a wait started goes with it.
 */
export type SequenceToken = OpenStateScope;

/** @returns A live token. */
export const createSequenceToken = (): SequenceToken => openStateScope();

/** Cancel `token` and release whatever it is waiting on. */
export const cancelSequence = function cancelSequence(
	token: SequenceToken
): void {
	token.close();
};

/**
 * The auto-present hold for `beforeConsent`.
 *
 * - `held`: native must not present an owed prompt by itself.
 * - `checking`: an owed prompt is being checked (Apple asked, or found not to
 *   need asking) under `token`.
 * - `released`: that prompt was checked; native may present it. Its session
 *   closing holds the next one again (`rehold`).
 * - `answered`: Apple answered once this launch, so nothing holds again.
 */
export type BeforeConsentHold =
	| { readonly kind: 'held' }
	| { readonly kind: 'checking'; readonly token: SequenceToken }
	| { readonly kind: 'released' }
	| { readonly kind: 'answered' };

/** What moves {@link BeforeConsentHold}. */
export type BeforeConsentHoldEvent =
	| { readonly type: 'check'; readonly token: SequenceToken }
	| {
			readonly type: 'checked';
			readonly token: SequenceToken;
			readonly result: SequenceResult;
	  }
	| { readonly type: 'rehold' }
	| { readonly type: 'answered' };

/**
 * The next hold. A check a cancelled effect started, such as strict mode's
 * first mount, is replaced by the effect that replaced it; the answer of a
 * check that is no longer the current one changes nothing but an answer.
 *
 * @param hold - The current hold.
 * @param event - What happened.
 * @returns The next hold.
 */
export const holdTransition = function holdTransition(
	hold: BeforeConsentHold,
	event: BeforeConsentHoldEvent
): BeforeConsentHold {
	if (hold.kind === 'answered') {
		return hold;
	}
	switch (event.type) {
		case 'answered':
			return { kind: 'answered' };
		case 'check':
			return hold.kind === 'held' ||
				(hold.kind === 'checking' && !hold.token.active)
				? { kind: 'checking', token: event.token }
				: hold;
		case 'checked': {
			if (event.result === 'answered' || event.result === 'paused') {
				return { kind: 'answered' };
			}
			if (hold.kind !== 'checking' || hold.token !== event.token) {
				return hold;
			}
			return event.result === 'skipped'
				? { kind: 'released' }
				: { kind: 'held' };
		}
		default:
			return hold.kind === 'released' ? { kind: 'held' } : hold;
	}
};

/**
 * The launch ask: once per launch, when the core first has an answer and no
 * prompt is owed. `undecided` until the first ready snapshot, `owed` when it
 * owed no prompt, `settled` once an ask ran to an end or was not owed.
 */
export type LaunchAsk =
	| { readonly kind: 'undecided' }
	| { readonly kind: 'owed' }
	| { readonly kind: 'settled' };

/** The before-consent wait one client's provider installed. */
interface BeforeConsentRegistration {
	readonly token: SequenceToken;
	readonly remove: () => void;
	/**
	 * `installed` while the provider asks for it; `releasing` once a cleanup
	 * asked for removal, which a remount in the same commit takes back;
	 * `proceed` once removed because the provider stopped asking for it, so a
	 * request waiting on it opens; `removed` once the provider has gone.
	 */
	phase: 'installed' | 'releasing' | 'proceed' | 'removed';
}

/** Everything one client's sequence knows. */
interface TrackingFlow {
	/** The outermost provider's `trackingReprompt`. */
	reprompt: ConsentTrackingReprompt;
	/** Whether something will handle Apple's Additional Information button. */
	informationHandled: boolean;
	/** The yearly re-ask was called this launch. */
	repromptCalled: boolean;
	/** Apple paused on Additional Information and the controls opened. */
	afterInformation: boolean;
	hold: BeforeConsentHold;
	launch: LaunchAsk;
	registration: BeforeConsentRegistration | null;
}

const flows = new WeakMap<ConsentClient, TrackingFlow>();

const flowOf = function flowOf(client: ConsentClient): TrackingFlow {
	let flow = flows.get(client);
	if (flow === undefined) {
		flow = {
			afterInformation: false,
			hold: { kind: 'held' },
			informationHandled: false,
			launch: { kind: 'undecided' },
			registration: null,
			reprompt: 'never',
			repromptCalled: false,
		};
		flows.set(client, flow);
	}
	return flow;
};

const sendHold = function sendHold(
	client: ConsentClient,
	event: BeforeConsentHoldEvent
): void {
	const flow = flowOf(client);
	flow.hold = holdTransition(flow.hold, event);
};

/**
 * Record whether the outermost provider can handle Additional Information:
 * the stock native screens can open, or the app passed
 * `onTrackingAdditionalInformation`. Without either, Apple shows no button.
 *
 * @param client - The provider's client.
 * @param handled - Whether a tap would open something.
 */
export const setTrackingInformationHandled =
	function setTrackingInformationHandled(
		client: ConsentClient,
		handled: boolean
	): void {
		flowOf(client).informationHandled = handled;
	};

/**
 * Record the outermost provider's `trackingReprompt`, while it renders.
 *
 * @param client - The provider's client.
 * @param reprompt - Its setting.
 */
export const setTrackingReprompt = function setTrackingReprompt(
	client: ConsentClient,
	reprompt: ConsentTrackingReprompt
): void {
	flowOf(client).reprompt = reprompt;
};

/**
 * Note that Apple paused on Additional Information and Inth's settings opened:
 * closing them applies the after-consent rule in either order.
 *
 * @param client - The provider's client.
 */
export const markAfterInformation = function markAfterInformation(
	client: ConsentClient
): void {
	flowOf(client).afterInformation = true;
};

/**
 * What the rule reads, now.
 *
 * @param client - The client to read.
 * @returns The inputs.
 */
export const trackingInputs = function trackingInputs(
	client: ConsentClient
): TrackingInputs {
	const flow = flowOf(client);
	const snapshot = client.getSnapshot();
	let marketing = client.decision('marketing');
	// A stored refusal, and a GPC or explicit-denial restriction on marketing,
	// both count: a US opt-out policy with GPC owes no prompt but was opted out of.
	const restrictions = snapshot.restrictions.marketing ?? [];
	let marketingRefused =
		snapshot.explicitChoice?.categories.marketing?.value === false ||
		restrictions.includes('gpc') ||
		restrictions.includes('explicit-denial');
	// TCF records the legal consent and ATT is Apple's own gate: tracking needs
	// both, so under an IAB policy the TC String has to grant marketing too.
	if (snapshot.model === 'iab') {
		const consented = snapshot.iabMarketingPurposes;
		if (consented !== true && marketing === 'granted') {
			marketing = 'denied';
		}
		if (consented === false) {
			marketingRefused = true;
		}
	}
	return {
		authorization: client.refreshTrackingAuthorization(),
		marketing,
		marketingRefused,
		repromptDue:
			!flow.repromptCalled &&
			isRepromptDue(flow.reprompt, client.getTrackingAnsweredAt(), Date.now()),
	};
};

/**
 * Wait for the app to be active. Apple shows nothing while it is not.
 *
 * @returns `false` when `token` was cancelled first.
 */
const whenActive = (token: SequenceToken): Promise<boolean> =>
	new Promise((resolve) => {
		const lifecycle = getNativeAppLifecycle();
		if (!token.active || lifecycle.isActive()) {
			resolve(token.active);
			return;
		}
		let done = false;
		const settle = function settle(active: boolean): void {
			if (!done) {
				done = true;
				// oxlint-disable-next-line no-use-before-define -- Assigned before any event can arrive.
				subscription.remove();
				resolve(active && token.active);
			}
		};
		const subscription = lifecycle.addActiveListener(() => {
			settle(true);
		});
		token.onExit(() => {
			settle(false);
		});
	});

/**
 * Wait until native reports no Inth screen open, for at most
 * {@link SCREEN_WAIT_TIMEOUT_MS}. Apple will not show its alert over a
 * presentation, and the person should finish one screen first.
 *
 * @returns `false` when `token` was cancelled or the wait timed out.
 */
const whenScreensClosed = (
	client: ConsentClient,
	token: SequenceToken
): Promise<boolean> =>
	new Promise((resolve) => {
		if (!token.active || !isConsentScreenBusy(client)) {
			resolve(token.active);
			return;
		}
		let done = false;
		const stops: (() => void)[] = [];
		const settle = function settle(clear: boolean): void {
			if (!done) {
				done = true;
				for (const stop of stops) {
					stop();
				}
				resolve(clear && token.active);
			}
		};
		stops.push(
			onConsentScreenChange(client, () => {
				if (!isConsentScreenBusy(client)) {
					settle(true);
				}
			}),
			token.setTimeout(() => {
				settle(false);
			}, SCREEN_WAIT_TIMEOUT_MS)
		);
		token.onExit(() => {
			settle(false);
		});
	});

/** Both waits, again until they hold at once. */
const whenClear = async function whenClear(
	client: ConsentClient,
	token: SequenceToken
): Promise<boolean> {
	if (!(await whenActive(token)) || !(await whenScreensClosed(client, token))) {
		return false;
	}
	return getNativeAppLifecycle().isActive() && !isConsentScreenBusy(client)
		? true
		: whenClear(client, token);
};

/**
 * How one sequenced step ended. `paused` means Apple's EU sheet was closed
 * with Additional Information, so the caller opens privacy settings.
 */
export type SequenceResult = 'answered' | 'cancelled' | 'paused' | 'skipped';

/**
 * Ask Apple at `stage` if the rule says so.
 *
 * The client shares one request in flight between every caller, so two
 * effects, or this and `useTrackingRequest`, ask once.
 *
 * @param client - The client whose snapshot and tracking answer decide.
 * @param timing - The provider's `trackingRequest`.
 * @param stage - Where the flow is.
 * @param token - The calling effect's claim. Checked after every wait.
 * @returns How the step ended.
 */
export const requestSequencedTracking = async function requestSequencedTracking(
	client: ConsentClient,
	timing: ConsentTrackingRequest,
	stage: ConsentTrackingStage,
	token: SequenceToken
): Promise<SequenceResult> {
	if (!(await whenClear(client, token))) {
		return 'cancelled';
	}
	const flow = flowOf(client);
	// Back from Additional Information: the after-consent rule applies in either order.
	let order = timing;
	if (
		stage === 'afterPrompt' &&
		timing === 'beforeConsent' &&
		flow.afterInformation
	) {
		flow.afterInformation = false;
		order = 'afterConsent';
	}
	const inputs = trackingInputs(client);
	if (!shouldRequestTracking(order, stage, inputs)) {
		return 'skipped';
	}
	if (
		inputs.authorization === 'authorized' ||
		inputs.authorization === 'denied'
	) {
		flow.repromptCalled = true;
	}
	let answer: TrackingRequestPayload;
	try {
		answer = await client.requestTracking({
			additionalInformation: flow.informationHandled,
		});
	} catch {
		// A build without the prompt string, or no ATT at all. Consent is unaffected.
		answer = { stage: 'final', status: 'denied' };
	}
	if (!token.active) {
		return 'cancelled';
	}
	return answer.stage === 'additional-information' ? 'paused' : 'answered';
};

/**
 * Ask Apple before a prompt opens, for `beforeConsent`, until Apple has
 * answered once this launch. A skip (a stored refusal, ATT already answered or
 * not enabled) is not an answer, so the next prompt checks again: a refusal
 * that a reset cleared no longer holds the ask back.
 *
 * @param client - The client to ask for.
 * @param token - The calling effect's claim.
 * @returns How the check ended; `skipped` without asking once Apple answered.
 */
const checkBeforeConsentPrompt = async function checkBeforeConsentPrompt(
	client: ConsentClient,
	token: SequenceToken
): Promise<SequenceResult> {
	if (flowOf(client).hold.kind === 'answered') {
		return token.active ? 'skipped' : 'cancelled';
	}
	const result = await requestSequencedTracking(
		client,
		'beforeConsent',
		'beforePrompt',
		token
	);
	if (result === 'answered' || result === 'paused') {
		sendHold(client, { type: 'answered' });
	}
	// Apple paused on Additional Information before the prompt: the prompt
	// about to open is those controls, and closing it applies the
	// after-consent rule, so Apple is asked again only if marketing is granted.
	if (result === 'paused') {
		flowOf(client).afterInformation = true;
	}
	return result;
};

/**
 * Ask Apple before a prompt opens, for `beforeConsent`.
 *
 * @param client - The client to ask for.
 * @param token - The calling effect's claim.
 * @returns `false` when `token` was cancelled, so the caller presents nothing.
 */
export const requestTrackingBeforeConsent =
	async function requestTrackingBeforeConsent(
		client: ConsentClient,
		token: SequenceToken
	): Promise<boolean> {
		return (await checkBeforeConsentPrompt(client, token)) !== 'cancelled';
	};

/** Ask Apple, or find it need not, for the owed prompt; then release the hold. */
const checkHeldPrompt = async function checkHeldPrompt(
	client: ConsentClient,
	token: SequenceToken,
	release: () => void
): Promise<void> {
	const result = await checkBeforeConsentPrompt(client, token);
	sendHold(client, { result, token, type: 'checked' });
	if (token.active) {
		release();
	}
};

/**
 * Whether native auto-present must wait for Apple, for `beforeConsent`.
 *
 * Native opens an owed prompt the moment its core owes it, before JavaScript
 * hears the snapshot, so the hold is in place before a prompt is owed. Until
 * Apple has answered in this launch, auto-present is released for one owed
 * prompt at a time: once a prompt is owed, this asks Apple, or finds it need
 * not, and calls `release` to turn auto-present on. {@link reholdAutoPresent}
 * takes it back when that prompt's session closes, so the next owed prompt is
 * checked again: a refusal that a reset cleared no longer skips the ask. A
 * build where Apple asks nothing (Android, no prompt string) never holds.
 *
 * This is the ATT order only. When a prompt is owed is native's to decide.
 *
 * @param client - The provider's client.
 * @param timing - The provider's `trackingRequest`.
 * @param token - The calling effect's claim.
 * @param release - Called once the owed prompt was checked, to read the hold again.
 * @returns `true` while native must not present by itself.
 */
export const holdsAutoPresent = function holdsAutoPresent(
	client: ConsentClient,
	timing: ConsentTrackingRequest,
	token: SequenceToken,
	release: () => void
): boolean {
	const { hold } = flowOf(client);
	if (
		timing !== 'beforeConsent' ||
		hold.kind === 'answered' ||
		hold.kind === 'released'
	) {
		return false;
	}
	const authorization = client.getTrackingAuthorization();
	if (authorization === 'unsupported' || authorization === 'restricted') {
		return false;
	}
	if (isPromptOwed(client.getSnapshot())) {
		const before = flowOf(client).hold;
		sendHold(client, { token, type: 'check' });
		if (flowOf(client).hold !== before) {
			void checkHeldPrompt(client, token, release);
		}
	}
	return true;
};

/**
 * A session closed: hold auto-present again until the next owed prompt is
 * checked, for `beforeConsent`. See {@link holdsAutoPresent}.
 *
 * @param client - The provider's client.
 */
export const reholdAutoPresent = function reholdAutoPresent(
	client: ConsentClient
): void {
	sendHold(client, { type: 'rehold' });
};

/**
 * Ask once per launch when the core first has an answer and no prompt is owed.
 * With `afterConsent` that is a stored choice that grants marketing; with
 * `beforeConsent`, any stored choice that does not refuse it. Either asks only
 * while Apple has not answered, or for a due yearly re-ask. A cancelled ask
 * stays owed for the next effect.
 *
 * @param client - The client to check.
 * @param token - The calling effect's claim.
 * @param timing - The provider's `trackingRequest`.
 * @param onPaused - Opens privacy settings after Additional Information.
 * @returns Whether the launch decision is made, so the caller can stop listening.
 */
export const checkTrackingAtLaunch = function checkTrackingAtLaunch(
	client: ConsentClient,
	token: SequenceToken,
	timing: ConsentTrackingRequest,
	onPaused: () => void
): boolean {
	const flow = flowOf(client);
	if (flow.launch.kind === 'undecided') {
		const snapshot = client.getSnapshot();
		if (!isSnapshotReady(snapshot)) {
			return false;
		}
		flow.launch =
			snapshot.promptRequirement.kind === 'none'
				? { kind: 'owed' }
				: { kind: 'settled' };
	}
	const before = timing === 'beforeConsent';
	const ask = async (): Promise<void> => {
		const result = await requestSequencedTracking(
			client,
			timing,
			before ? 'beforePrompt' : 'afterPrompt',
			token
		);
		if (result !== 'cancelled') {
			flow.launch = { kind: 'settled' };
		}
		// One beforeConsent ask per launch, as the prompt path counts it.
		if (before && (result === 'answered' || result === 'paused')) {
			sendHold(client, { type: 'answered' });
		}
		if (result === 'paused') {
			onPaused();
		}
	};
	if (
		flow.launch.kind === 'owed' &&
		!(before && flow.hold.kind === 'answered')
	) {
		void ask();
	}
	return true;
};

const removeBeforeConsentPrompt = function removeBeforeConsentPrompt(
	client: ConsentClient,
	proceed: boolean
): void {
	const flow = flowOf(client);
	const { registration } = flow;
	if (registration !== null) {
		registration.phase = proceed ? 'proceed' : 'removed';
		flow.registration = null;
		cancelSequence(registration.token);
		registration.remove();
	}
};

/**
 * Install or remove the wait that holds every prompt the app asks for until
 * Apple has been asked, for `beforeConsent`. A prompt native opens by itself
 * is held by {@link holdsAutoPresent} instead.
 *
 * The provider calls this while it renders, before any descendant effect can
 * call `presentConsentPrompt`: React runs child effects, layout and passive,
 * before the parent's. It is idempotent, so strict mode's second render changes
 * nothing.
 *
 * @param client - The provider's client.
 * @param on - Whether the outermost provider says `beforeConsent`.
 */
export const syncBeforeConsentPrompt = function syncBeforeConsentPrompt(
	client: ConsentClient,
	on: boolean
): void {
	const flow = flowOf(client);
	if (!on) {
		// The provider now says another order: a request waiting on this one opens.
		removeBeforeConsentPrompt(client, true);
		return;
	}
	if (flow.registration !== null) {
		flow.registration.phase = 'installed';
		return;
	}
	const token = createSequenceToken();
	const holder: { registration?: BeforeConsentRegistration } = {};
	const wait = async function wait(): Promise<boolean> {
		const asked = await requestTrackingBeforeConsent(client, token);
		return asked || holder.registration?.phase === 'proceed';
	};
	const remove = setBeforeConsentPrompt((): Promise<boolean> =>
		isPromptOwed(client.getSnapshot()) ? wait() : Promise.resolve(true)
	);
	holder.registration = { phase: 'installed', remove, token };
	flow.registration = holder.registration;
};

/**
 * Remove the wait once the provider has really gone.
 *
 * Strict mode runs every cleanup and then every mount effect again, children
 * first, in the same commit. Removing at once would leave that second child
 * effect without the wait, so removal waits for a microtask and a remount in
 * between keeps it.
 *
 * @param client - The provider's client.
 */
export const releaseBeforeConsentPrompt = function releaseBeforeConsentPrompt(
	client: ConsentClient
): void {
	const flow = flowOf(client);
	const { registration } = flow;
	if (registration === null) {
		return;
	}
	registration.phase = 'releasing';
	queueMicrotask(() => {
		if (
			registration.phase === 'releasing' &&
			flow.registration === registration
		) {
			// The provider has gone: nothing waits on it any more.
			removeBeforeConsentPrompt(client, false);
		}
	});
};
