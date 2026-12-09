/**
 * Codegen TurboModule spec for the Inth native consent cores.
 *
 * New Architecture only: no legacy bridge, no `NativeModules` lookup. The
 * build reads this file through the `codegenConfig` in `package.json` and
 * generates the Swift protocol and the Java/Kotlin interfaces, so the list
 * below is the whole surface for both platforms. The native side registers
 * the module under `Inth`, the string at the bottom of this file.
 *
 * Every structured payload crosses the bridge as a JSON string. Codegen
 * cannot express the unions in the snapshot or the commit intent, the
 * contract already requires event payloads to be JSON strings, and one
 * encoding keeps the Swift, Kotlin, and JavaScript reads identical. Parse the
 * result with the exported protocol types.
 */

import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * The module surface the native cores implement.
 *
 * `getBootstrap` and `getSnapshot` are synchronous and must not touch the
 * network, the disk, or a lock held across either: ad SDKs call them on the
 * main thread. Everything that can wait returns a promise.
 */
export interface Spec extends TurboModule {
	/**
	 * Handshake payload as a JSON-encoded `BootstrapPayload`.
	 * Synchronous, read once per provider mount.
	 */
	getBootstrap: () => string;
	/**
	 * Current snapshot as a JSON-encoded `ConsentSnapshot`.
	 * Synchronous and non-blocking.
	 */
	getSnapshot: () => string;
	/**
	 * WebView consent as JSON `{ state, token, key }`: the state a page reads,
	 * and a fresh 128-bit update token and preferences request key for one
	 * WebView. See "WebView consent" in `packages/native-protocol/CONTRACT.md`. Synchronous and
	 * non-blocking.
	 */
	getWebViewConsent: () => string;
	/**
	 * Apply a consent action, where `intent` is a JSON-encoded `CommitIntent`.
	 * Resolves with a JSON-encoded `CommitResult`.
	 */
	commit: (intent: string) => Promise<string>;
	/**
	 * Replace the country, region, language, or GPC override, where `overrides`
	 * is a JSON-encoded `NativeOverridesInput`. Re-resolves the policy. There is
	 * no test override: publisher test mode is a client option.
	 */
	setOverrides: (overrides: string) => Promise<void>;
	/**
	 * Record that the current notice was dismissed. Synchronous and local: it
	 * never writes to the backend.
	 */
	dismissNotice: () => void;
	/**
	 * Declare categories used at runtime, a JSON array of category names, so a
	 * category-only policy's choice controls offer them. Synchronous and local.
	 */
	registerConsentCategories: (categories: string) => void;
	/**
	 * The opt-out state and receipt as a JSON-encoded `OptOutState`, web's
	 * shape. Synchronous and non-blocking. A binary that predates it has no
	 * such method.
	 */
	getOptOutState: () => string;
	/**
	 * Exercise every opt-out right the policy offers, where `request` is a
	 * JSON-encoded `OptOutRequest`. Resolves with a JSON-encoded
	 * `OptOutResult`. A binary that predates it has no such method.
	 */
	optOut: (request: string) => Promise<string>;
	/**
	 * Lift every exercised opt-out right, confirming a two-step lift: the
	 * caller has shown its opt-in confirmation. `request` is a JSON-encoded
	 * `OptOutRequest`. Resolves with a JSON-encoded `OptInResult`. A binary
	 * that predates it has no such method.
	 */
	optIn: (request: string) => Promise<string>;
	/**
	 * Whether a purpose, service or operation's gate is open, where `target`
	 * is a JSON-encoded `NativeHasTarget`. Answers a JSON `{ allowed }`.
	 * Synchronous and non-blocking. A binary that predates it has no such
	 * method.
	 */
	has: (target: string) => string;
	/**
	 * Whether the committed TC String allows IAB vendor `vendorId` purpose
	 * `purposeId` on `basis` (`consent` or `legitimateInterest`). Answers a
	 * JSON `{ allowed }`; `false` outside an IAB policy. Synchronous.
	 */
	isIABAllowed: (vendorId: number, purposeId: number, basis: string) => string;
	/**
	 * Whether the committed Additional Consent string allows Google ad tech
	 * provider `providerId`. Answers a JSON `{ allowed }`. Synchronous.
	 */
	isAdTechProviderAllowed: (providerId: number) => string;
	/**
	 * Set what the app knows of the person's age, a JSON-encoded
	 * `NativeAgeInput` (`{}` for unknown), and re-resolve the policy for it.
	 */
	setAge: (age: string) => Promise<void>;
	/**
	 * The vendors the app declared in code, as a JSON `NativeCodeVendors`.
	 * Synchronous.
	 */
	getCodeVendors: () => string;
	/**
	 * Switch code-declared vendors on or off on this device, a JSON-encoded
	 * `NativeCodeVendorDecisions`. Sends nothing to the backend. Resolves with
	 * a JSON `{ ok }`.
	 */
	saveCodeVendors: (decisions: string) => Promise<string>;
	/** Re-resolve policy, re-evaluate, and retry the offline queue. */
	refresh: () => Promise<void>;
	/**
	 * Attach an external id to the subject. With an identity token, the core
	 * also links the subject to that person on the backend and fetches known-person
	 * state; without one it only tags `externalId` locally.
	 *
	 * Both optional slots are required on the wire (`null` when absent): iOS
	 * places the promise blocks after the arguments it was given, so a missing
	 * trailing argument would shift them into an earlier slot.
	 */
	identify: (
		externalId: string,
		identityToken: string | null,
		identityProvider: string | null
	) => Promise<void>;
	/**
	 * Tell native whether JavaScript registered an `onIdentityTokenExpired`
	 * handler, where `settings` is a JSON-encoded `NativeIdentityTokenRefreshSettings`
	 * (`{"enabled": boolean}`). Synchronous and local. A binary that predates it
	 * has no such method.
	 */
	setIdentityTokenRefresh: (settings: string) => void;
	/**
	 * Answer a native `identityTokenExpired` event for `requestId` with a fresh
	 * token, or `null` to drop signed-in state cleanly. A binary that predates it
	 * has no such method.
	 */
	answerIdentityTokenRefresh: (
		requestId: string,
		token: string | null
	) => Promise<void>;
	/**
	 * Detach the external id. The Inth subject id is kept, so consent does not
	 * reset on sign-out.
	 */
	logout: () => Promise<void>;
	/**
	 * Wipe consent and return the device to the state a first launch is in.
	 *
	 * The choice prompt is owed again afterwards, so the banner or dialog comes
	 * back: this is a withdrawal, not a recorded reject-everything. The Inth
	 * subject id is kept, because the backend holds an audit history keyed to it.
	 * Overrides, privacy-signal overrides, and the configured category scope are
	 * kept too, since those are configuration rather than consent.
	 *
	 * Resolves once the local state is durable, and then re-resolves the policy in
	 * the background the way a first launch does. It deliberately does not wait on
	 * a consent save that was already on its way when the wipe landed: the native
	 * core cannot recall a request it has handed to the transport, and the outcome
	 * is not something a caller can act on. Anything still queued goes with the
	 * queue, because those bodies carry a decision the subject just withdrew.
	 */
	reset: () => Promise<void>;
	/**
	 * Platform tracking authorization as a JSON-encoded
	 * `TrackingAuthorizationPayload`.
	 *
	 * Synchronous: it reads a state the OS already holds and touches no disk and
	 * no network. It is never an answer about consent, and it reports
	 * `unsupported` where the platform has no tracking gate for this build to
	 * satisfy: on Android always, and on iOS when the build carries no
	 * `NSUserTrackingUsageDescription`. It requests nothing.
	 */
	getTrackingAuthorization: () => string;
	/**
	 * Ask the platform for tracking authorization, resolving with a JSON-encoded
	 * `TrackingAuthorizationPayload`.
	 *
	 * Never called by this package. A host calls it, after its own consent UI, so
	 * the platform prompt is never the first thing a subject reads. On iOS it
	 * rejects when the build carries no `NSUserTrackingUsageDescription`, because
	 * Apple then suppresses the dialog and reports the answer back as denied
	 * without saying why; on Android it rejects because there is nothing to ask.
	 */
	requestTrackingAuthorization: () => Promise<string>;
	/**
	 * The same request, with JSON options. `{"additionalInformation": true}` asks
	 * Apple to show the Additional Information button on its EU sheet, for a
	 * caller that will handle the tap; without it there is no button. The plain
	 * method above shows no button.
	 */
	requestTrackingAuthorizationWithOptions: (options: string) => Promise<string>;
	/** Open the shared native flow. Resolves a JSON PresenterSession, not a decision. */
	presentConsentPrompt: (privacyPolicyURL: string) => Promise<string>;
	/** Open standing native preferences on the installed engine. */
	presentPreferences: (privacyPolicyURL: string) => Promise<string>;
	/** Request dismissal of the matching session. Pending commits remain locked. */
	closeConsentPresenter: (sessionId: string) => Promise<void>;
	/**
	 * Hand native the provider's auto-present settings, a JSON-encoded
	 * `NativeAutoPresentSettings`. The native `ConsentPrompt` decides when a
	 * prompt is owed and presents it; JavaScript only hears
	 * `onConsentPresenterPresented`, `onConsentPresenterUnavailable` and
	 * `onConsentPresenterOutcome`. Rejects with `INTH_PRESENTER_INVALID_URL`
	 * for a URL native refuses, and `INTH_NATIVE_UI_EXCLUDED` in a build
	 * without the stock screens. A binary that predates it has no such method.
	 */
	configureAutoPresent: (settings: string) => Promise<void>;
	/**
	 * Store the contract-2 session's gate state, a JSON-encoded
	 * `NativeSessionGateState`, for the native pre-JS gate. Native keeps the
	 * last one durably and evaluates it on the next launch. Rejects with
	 * `INTH_SESSION_GATE_STATE_REJECTED` for a payload it cannot read, after
	 * dropping the stored one, so its gates read closed. A binary that
	 * predates it has no such method.
	 */
	setSessionGateState: (state: string) => Promise<void>;
	/**
	 * Remove the stored contract-2 gate state, so the pre-JS gate reads
	 * contract-1 state again. Resolves once the removal is durable, and when
	 * nothing is stored. Rejects with `INTH_SESSION_GATE_STATE_NOT_CLEARED`
	 * when it could not remove it. A binary that predates it has no such
	 * method.
	 */
	clearSessionGateState: () => Promise<void>;
	/**
	 * Show the stock native screens for the contract-2 session, or update the
	 * ones on screen, where `screen` is a JSON-encoded `NativeSessionScreen`.
	 * Native renders the envelope's controls and sends what the person does
	 * back as `onSessionScreenIntent`; it records nothing itself. Rejects with
	 * `INTH_NATIVE_UI_EXCLUDED` in a build without the stock screens and
	 * `INTH_SESSION_SCREEN_REJECTED` for a payload it cannot read. A binary
	 * that predates it has no such method.
	 */
	showSessionScreen: (screen: string) => Promise<void>;
	/** Take the contract-2 screens off screen. Records nothing. */
	closeSessionScreen: () => Promise<void>;
	/**
	 * Answer the `press`, `save` or `dismiss` intent `id` with a JSON-encoded
	 * `NativeSessionIntentResult`.
	 */
	answerSessionIntent: (id: string, result: string) => Promise<void>;
	/** Register interest in an event; required by the event-emitter spec. */
	addListener: (eventName: string) => void;
	/** Report the number of live listeners; required by the emitter spec. */
	removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('Inth');
