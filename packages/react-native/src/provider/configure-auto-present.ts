/**
 * Auto-present belongs to native. The native `ConsentPrompt` on each platform
 * decides when a prompt is owed and presents it, exactly as it does for a
 * Swift or Kotlin app. This file only tells native the provider's settings and
 * mirrors what native reports on screen, so the ATT sequence can wait for a
 * Inth screen to close.
 *
 * There is one mirror per client, so React strict mode, a remounted provider
 * and a nested provider all see the same record.
 */

import { runMachine } from '../lib/machine';
import type { Machine } from '../lib/machine';
import { onClientDispose } from '../native/client-disposal';
import { isProduction } from '../native/create-consent-client';
import type { ConsentClient } from '../native/create-consent-client';
import {
	configureNativeAutoPresent,
	onConsentPresenterOutcome,
	onConsentPresenterPresented,
	onConsentPresenterSession,
	onConsentPresenterUnavailable,
} from '../native/presenter';
import type {
	ConsentPresenterPresentation,
	NativeAutoPresentSettings,
} from '../native/presenter';
import type { NativePresentation } from '../protocol/consent-snapshot.model';
import { isPrivacyPolicyUrl } from './privacy-policy-url';
import type { NativeThemePayload } from './serialize-native-theme';

/**
 * The code a native presenter rejects with when it refuses the privacy-policy URL.
 *
 * Permanent: the same URL fails the same way on every attempt.
 */
export const PRESENTER_INVALID_URL_CODE = 'INTH_PRESENTER_INVALID_URL';

/**
 * The code presenters reject with in a binary built without the stock native screens
 * (`inth.nativeUI=false`, the Expo plugin's `nativeUI: false`). Permanent: the binary
 * cannot gain them, so it is reported once.
 */
export const NATIVE_UI_EXCLUDED_CODE = 'INTH_NATIVE_UI_EXCLUDED';

/**
 * Whether the running binary links the stock native consent screens.
 *
 * Reads `bootstrap.nativeUI` without depending on it being declared: only an explicit
 * `false` means the screens are absent. A binary that predates the flag always links them.
 *
 * @param client - The client whose handshake to read.
 * @returns `false` only for a build without the stock native screens.
 */
export const linksNativeUI = function linksNativeUI(
	client: ConsentClient
): boolean {
	const bootstrap: unknown = client.bootstrap;
	return !(
		typeof bootstrap === 'object' &&
		bootstrap !== null &&
		'nativeUI' in bootstrap &&
		bootstrap.nativeUI === false
	);
};

/**
 * What one client knows of native's consent screens.
 *
 * - `idle`: nothing of Inth's is on screen.
 * - `on-screen`: native reported a session presented and no outcome for it yet.
 * - `unreadable`: native sent an outcome this bundle cannot read. It is
 *   terminal, because this bundle can no longer tell when a screen closes;
 *   nothing waits on a screen from then on, and it is reported once.
 */
export type ScreenMirror =
	| { readonly kind: 'idle' }
	| {
			readonly kind: 'on-screen';
			readonly sessionId: string;
			readonly presentation: ConsentPresenterPresentation;
	  }
	| { readonly kind: 'unreadable' };

/** What moves {@link ScreenMirror}. */
export type ScreenMirrorEvent =
	| {
			readonly type: 'presented';
			readonly sessionId: string;
			readonly presentation: ConsentPresenterPresentation;
	  }
	| { readonly type: 'outcome'; readonly sessionId: string }
	| { readonly type: 'unreadable' };

/**
 * The next mirror state. A session presented replaces the one on screen; an
 * outcome clears only its own session, so the outcome of a session it
 * replaced does not.
 *
 * @param state - The current state.
 * @param event - What native reported.
 * @returns The next state, or `state` to stay.
 */
export const screenMirrorTransition = function screenMirrorTransition(
	state: ScreenMirror,
	event: ScreenMirrorEvent
): ScreenMirror {
	if (state.kind === 'unreadable') {
		return state;
	}
	if (event.type === 'unreadable') {
		return { kind: 'unreadable' };
	}
	if (event.type === 'presented') {
		return state.kind === 'on-screen' &&
			state.sessionId === event.sessionId &&
			state.presentation === event.presentation
			? state
			: {
					kind: 'on-screen',
					presentation: event.presentation,
					sessionId: event.sessionId,
				};
	}
	return state.kind === 'on-screen' && state.sessionId === event.sessionId
		? { kind: 'idle' }
		: state;
};

/** What one client knows of native's consent screens, and what it sent. */
interface PresenterMirror {
	/** What is on screen; see {@link ScreenMirror}. */
	readonly screen: Machine<ScreenMirror, ScreenMirrorEvent>;
	/** The settings native was last sent, so an unchanged render sends nothing. */
	sent: string | null;
	/** Reported once each: an old binary, a binary without screens, a refused URL. */
	readonly reported: Set<string>;
	/** Told after every change, for steps that wait until no Inth screen is up. */
	readonly watchers: Set<() => void>;
	/** Detaches the native listeners, for a client that is thrown away. */
	readonly listeners: (() => void)[];
}

const mirrors = new WeakMap<ConsentClient, PresenterMirror>();

const report = function report(
	mirror: PresenterMirror,
	key: string,
	log: () => void
): void {
	if (!mirror.reported.has(key)) {
		mirror.reported.add(key);
		log();
	}
};

/**
 * Stop mirroring for a client that is thrown away, detaching its native
 * listeners. An app's client lives as long as the app and never needs this;
 * `@inth/react-native/testing` calls it when a test client is disposed.
 *
 * @internal
 * @param client - The client to forget.
 */
export const releaseConsentPresenter = function releaseConsentPresenter(
	client: ConsentClient
): void {
	const mirror = mirrors.get(client);
	if (mirror === undefined) {
		return;
	}
	mirrors.delete(client);
	for (const release of mirror.listeners.splice(0)) {
		release();
	}
	mirror.watchers.clear();
};

const mirrorFor = function mirrorFor(client: ConsentClient): PresenterMirror {
	const existing = mirrors.get(client);
	if (existing !== undefined) {
		return existing;
	}
	const watchers = new Set<() => void>();
	const mirror: PresenterMirror = {
		listeners: [],
		reported: new Set(),
		// Every state entered is a change the waiting steps read again.
		screen: runMachine<ScreenMirror, ScreenMirrorEvent>(
			{ kind: 'idle' },
			screenMirrorTransition,
			() => {
				for (const watcher of [...watchers]) {
					watcher();
				}
			}
		),
		sent: null,
		watchers,
	};
	mirrors.set(client, mirror);
	// A client that is disposed takes its native listeners with it.
	mirror.listeners.push(
		onClientDispose(client, () => {
			releaseConsentPresenter(client);
		})
	);
	const show = (
		sessionId: string,
		presentation: ConsentPresenterPresentation
	): void => {
		mirror.screen.send({ presentation, sessionId, type: 'presented' });
	};
	// The app's own calls answer with the session they find open.
	mirror.listeners.push(onConsentPresenterSession(show));
	// For the client's lifetime, so a session reported open is always heard closing.
	try {
		mirror.listeners.push(
			onConsentPresenterPresented(({ presentation, sessionId }) => {
				show(sessionId, presentation);
			})
		);
		mirror.listeners.push(
			onConsentPresenterOutcome(
				({ sessionId }) => {
					mirror.screen.send({ sessionId, type: 'outcome' });
				},
				(payload, error) => {
					mirror.screen.send({ type: 'unreadable' });
					report(mirror, 'unreadable-outcome', () => {
						// oxlint-disable-next-line no-console -- A screen this bundle can no longer track must be visible in every build.
						console.error(
							`InthProvider: could not read a native presenter outcome (${payload.slice(0, 200)}), so this bundle no longer waits for an Inth screen to close before asking for App Tracking Transparency. The native build and this JavaScript package disagree; rebuild the app.`,
							error
						);
					});
				}
			)
		);
		mirror.listeners.push(
			onConsentPresenterUnavailable((unavailable) => {
				if (isProduction()) {
					return;
				}
				// Native keeps the owed prompt and shows it once it can. Said once
				// per launch: it is a note for the developer, not an error.
				report(mirror, 'unavailable', () => {
					console.warn(
						`InthProvider: the native presenter could not show the owed consent prompt yet (${unavailable.code}). It shows it once the app has a foreground window or Activity.`,
						unavailable.message
					);
				});
			})
		);
	} catch {
		// No native event emitter: nothing can be presented either.
	}
	return mirror;
};

/**
 * Start mirroring what native shows for `client`, whether or not anything
 * auto-presents. The outermost provider calls it while it renders, before any
 * child effect can open a session. Idempotent.
 *
 * @param client - The client.
 */
export const recordConsentPresenter = function recordConsentPresenter(
	client: ConsentClient
): void {
	mirrorFor(client);
};

const failed = function failed(
	mirror: PresenterMirror,
	settings: NativeAutoPresentSettings,
	error: unknown
): void {
	const code =
		typeof error === 'object' && error !== null && 'code' in error
			? String(error.code)
			: undefined;
	// Sent again on the next change, so a corrected URL is tried.
	mirror.sent = null;
	if (code === PRESENTER_INVALID_URL_CODE) {
		report(mirror, `url:${String(settings.privacyPolicyURL)}`, () => {
			// oxlint-disable-next-line no-console -- An owed consent prompt that can never show must be visible in every build.
			console.error(
				`InthProvider: the native presenter refused privacyPolicyUrl ${JSON.stringify(settings.privacyPolicyURL)}, so the owed consent prompt cannot show. Pass an absolute HTTPS URL with a DNS host.`,
				error
			);
		});
	} else if (code === NATIVE_UI_EXCLUDED_CODE) {
		report(mirror, 'excluded', () => {
			// oxlint-disable-next-line no-console -- An owed consent prompt that can never show must be visible in every build.
			console.error(
				'InthProvider: this binary was built without the stock native consent screens (inth.nativeUI=false), so the owed consent prompt cannot be presented natively. Pass autoPresent={false} and draw the consent UI in JavaScript.',
				error
			);
		});
	} else if (!isProduction()) {
		console.warn(
			'InthProvider: native refused the auto-present settings.',
			error
		);
	}
};

/** Report a refusal of `call`, once it settles. */
const settle = async function settle(
	mirror: PresenterMirror,
	settings: NativeAutoPresentSettings,
	call: Promise<void>
): Promise<void> {
	try {
		await call;
	} catch (error: unknown) {
		failed(mirror, settings, error);
	}
};

/**
 * Tell native whether to present an owed prompt by itself, and with which URL.
 *
 * Native decides when a prompt is owed; this only hands it the provider's
 * settings. Unchanged settings are not sent again. A binary that predates
 * native auto-present cannot take them: an app that asked for auto-present is
 * told once, with `console.error` in every build, and nothing presents by
 * itself until the app is rebuilt. `presentConsentPrompt` still works there.
 *
 * @param client - The client to configure.
 * @param settings - Whether native presents by itself, and the URL it links to.
 */
export const configureAutoPresent = function configureAutoPresent(
	client: ConsentClient,
	settings: NativeAutoPresentSettings
): void {
	const mirror = mirrorFor(client);
	const encoded = JSON.stringify(settings);
	if (mirror.sent === encoded) {
		return;
	}
	mirror.sent = encoded;
	let call: Promise<void> | null;
	try {
		call = configureNativeAutoPresent(settings);
	} catch (error: unknown) {
		failed(mirror, settings, error);
		return;
	}
	if (call === null) {
		if (settings.autoPresent) {
			report(mirror, 'old-binary', () => {
				// oxlint-disable-next-line no-console -- An owed consent prompt that never shows must be visible in every build.
				console.error(
					'InthProvider: this native build predates native auto-present (no configureAutoPresent), so the consent prompt does not present by itself. Rebuild the app with this version of @inth/react-native, or call presentConsentPrompt yourself until then.'
				);
			});
		}
		return;
	}
	void settle(mirror, settings, call);
};

/**
 * Hand native the provider's `presentation` and runtime `theme` before
 * anything else is sent for `client`, while the provider renders, so a prompt
 * a child effect asks for draws with them. React runs child effects before the
 * parent's, so the provider's own settings arrive after such a prompt was
 * built. Auto-present stays off here; the provider's effect sends its real
 * settings next.
 *
 * @param client - The client.
 * @param presentation - The provider's `presentation`, if any.
 * @param privacyPolicyUrl - The provider's privacy policy, if any.
 * @param theme - The provider's serialized runtime theme overlay, if any.
 */
export const primeNativePresentation = function primeNativePresentation(
	client: ConsentClient,
	presentation: NativePresentation | undefined,
	privacyPolicyUrl: string | undefined,
	theme?: NativeThemePayload
): void {
	if (
		(presentation === undefined && theme === undefined) ||
		mirrorFor(client).sent !== null
	) {
		return;
	}
	const settings: {
		autoPresent: false;
		presentation?: NativePresentation;
		privacyPolicyURL: string | null;
		theme?: NativeThemePayload;
	} = {
		autoPresent: false,
		privacyPolicyURL: privacyPolicyUrl ?? null,
	};
	if (presentation !== undefined) {
		settings.presentation = presentation;
	}
	if (theme !== undefined) {
		settings.theme = theme;
	}
	configureAutoPresent(client, settings);
};

/**
 * Whether native reports an Inth screen on screen.
 *
 * @internal
 * @param client - The client to read.
 * @returns `true` from a session's presentation until its outcome.
 */
export const isConsentScreenBusy = function isConsentScreenBusy(
	client: ConsentClient
): boolean {
	return mirrorFor(client).screen.state().kind === 'on-screen';
};

/**
 * Hear every change to {@link isConsentScreenBusy}.
 *
 * @internal
 * @param client - The client to follow.
 * @param listener - Called after each change.
 * @returns Stop listening.
 */
export const onConsentScreenChange = function onConsentScreenChange(
	client: ConsentClient,
	listener: () => void
): () => void {
	const { watchers } = mirrorFor(client);
	watchers.add(listener);
	return () => {
		watchers.delete(listener);
	};
};

/**
 * Refuse a privacy-policy URL the native host would reject, at render time.
 *
 * @param privacyPolicyUrl - The value the app passed.
 * @throws {TypeError} When it is missing or is a URL a native presenter would
 *   refuse. See {@link isPrivacyPolicyUrl} for the exact rules.
 */
export const assertPrivacyPolicyUrl: (
	privacyPolicyUrl: string | undefined
) => asserts privacyPolicyUrl is string = function assertPrivacyPolicyUrl(
	privacyPolicyUrl
) {
	if (privacyPolicyUrl === undefined || !isPrivacyPolicyUrl(privacyPolicyUrl)) {
		throw new TypeError(
			`<InthProvider> presents the consent prompt and needs an absolute HTTPS privacyPolicyUrl with a DNS host, such as "https://example.com/privacy". Got ${JSON.stringify(privacyPolicyUrl)}. Pass a valid URL, or autoPresent={false} to present the prompt yourself.`
		);
	}
};
