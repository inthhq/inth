/**
 * The JavaScript handle on the native consent kernel.
 *
 * One client per app. It reads the handshake once, decodes each snapshot
 * payload once, and hands consumers slices of that single immutable value.
 * There is deliberately no consent logic here: no evaluation, no storage, no
 * queue. The Swift and Kotlin cores own all of it, and this file only decides
 * when to pull a new snapshot and who needs to hear about it.
 *
 * Two rules shape the shape of this file:
 *
 * 1. The native side emits a revision, not a snapshot. A revision the client
 *    already holds costs nothing: no `getSnapshot()`, no `JSON.parse`.
 * 2. A subscriber is notified only when the value it selected changed, so a
 *    consent change that does not touch a component cannot rerender it.
 */

import type { ConsentDecision } from '../lib/consent-selectors.model';
import {
	categoryDecision,
	isCategoryAllowed,
	isSnapshotReady,
} from '../lib/consent-selectors.model';
import {
	denyAllSnapshot,
	INVALID_NATIVE_SNAPSHOT_CODE,
} from '../lib/deny-all-snapshot';
import { noteRegisteredConsentCategories } from '../lib/registered-consent-categories';
import {
	CONSENT_EVENT_NAMES,
	EMPTY_OPT_OUT_STATE,
	describeSnapshotWireDrift,
	isProtocolVersionSupported,
	NATIVE_EVENT_NAMES,
	parseTrackingAnsweredAt,
	parseTrackingAuthorization,
	parseTrackingRequest,
	withAdditiveSnapshotDefaults,
} from '../protocol';
import type {
	BootstrapPayload,
	CodeVendor,
	CommitIntent,
	CommitResult,
	ConsentEventMap,
	ConsentEventName,
	ConsentSnapshot,
	IABLegalBasis,
	NativeAgeInput,
	NativeEventName,
	NativeOptInResult,
	NativeOverridesInput,
	OptInResult,
	OptOutRecord,
	OptOutRefusal,
	OptOutRequest,
	OptOutResult,
	OptOutState,
	NativeTrackingRequestOptions,
	SiteAge,
	TrackingAuthorization,
	TrackingRequestPayload,
} from '../protocol';
import type * as BridgeSchema from '../protocol/bridge-schema';
import type { BridgePayloadName } from '../protocol/bridge-schema';
import type { AllConsentNames } from '../protocol/consent-vocabulary.model';
import { CONSENT_CATEGORIES } from '../protocol/consent-vocabulary.model';
import {
	ADDITIVE_BOOTSTRAP_DEFAULTS,
	withAdditiveIABDefaults,
} from '../protocol/snapshot-wire-shape.model';
import type { HasTarget } from '../session/types';
import { isTrackingPermitted } from '../tracking/tracking-permission.model';
import { parseWebViewConsent } from '../webview/webview-payload.model';
import type { WebViewConsentPayload } from '../webview/webview-payload.model';
import { runClientDisposeHooks } from './client-disposal';
import { getNativeInth, getNativeInthEvents } from './get-native-inth';
import type {
	NativeInthTurboModule,
	NativeEventSubscription,
	NativeEventsLike,
} from './get-native-inth';
import { InthProtocolMismatchError } from './inth-protocol-mismatch-error';
import { NativeBridgeError } from './native-bridge-error';
import { watchWithoutNativeUI } from './watch-without-native-ui';

/**
 * Read one field out of a snapshot.
 */
export type SnapshotSelector<ResultType> = (
	snapshot: ConsentSnapshot
) => ResultType;

/**
 * Decide whether two selected values are the same for rendering purposes.
 */
export type SnapshotEquality<ResultType> = (
	current: ResultType,
	next: ResultType
) => boolean;

/**
 * The consent client the provider hands to hooks.
 */
/**
 * Called at most once per request when `/v1/consent/state` or
 * `/v1/consent/commands` rejects the current `identityToken` with HTTP 401
 * (`identity_token_invalid`). Return a freshly minted token from your server
 * to retry once, or `null` / `undefined` to drop signed-in state cleanly.
 */
export type IdentityTokenExpiredHandler = () =>
	| Promise<string | null | undefined>
	| string
	| null
	| undefined;

export interface ConsentClient {
	/**
	 * Handshake payload, read once from `getBootstrap()` for the whole app.
	 */
	readonly bootstrap: BootstrapPayload;
	/**
	 * Read the current snapshot.
	 *
	 * Repeated calls on unchanged state return the identical cached object, so
	 * it is safe as a store snapshot and cheap in a render path.
	 *
	 * @returns The snapshot the native core holds, or a deny-all snapshot when
	 *   the current payload cannot be read.
	 */
	getSnapshot: () => ConsentSnapshot;
	/**
	 * Whether a category may run right now.
	 *
	 * @param category - Category to check.
	 * @returns `true` when the snapshot allows it.
	 */
	/**
	 * Why a category may or may not run, in the three states a host has to separate.
	 *
	 * `pending` while the native core has not been told yet, which is the state that
	 * tells an SDK to keep listening instead of giving up. Read off the same snapshot
	 * {@link ConsentClient.getSnapshot} returns, so the answer cannot disagree with
	 * what the consent UI is showing.
	 *
	 * @param category - Category to answer for.
	 * @returns `'granted'`, `'denied'`, or `'pending'`.
	 */
	decision: (category: AllConsentNames) => ConsentDecision;
	/**
	 * Whether a permission can be read as an answer rather than a placeholder.
	 *
	 * @returns `true` once hydration finished and the first init resolved a policy.
	 */
	isReady: () => boolean;
	/**
	 * Whether a category may run right now.
	 *
	 * @param category - Category to check.
	 * @returns `true` when the snapshot allows it.
	 */
	isAllowed: (category: AllConsentNames) => boolean;
	/**
	 * WebView consent from the native core: the state a page reads and a
	 * fresh token. `null` when the native build predates
	 * `getWebViewConsent`, or replied with something unreadable; then a
	 * WebView gets nothing and the page shows its own banner.
	 *
	 * Read through `useWebViewConsent()` rather than directly.
	 *
	 * @returns The payload, or `null`.
	 */
	getWebViewConsent: () => WebViewConsentPayload | null;
	/**
	 * What the platform says about tracking, for the category an SDK is about to
	 * start.
	 *
	 * A read of state the operating system already holds, so it is synchronous and
	 * answers on the same thread as {@link ConsentClient.isAllowed}. The answer is
	 * cached, because reading the bridge on every render would keep returning what
	 * the first read returned: Apple resolves the arm at launch, and the only events
	 * that genuinely move it are a request through {@link requestTracking} and a
	 * subject coming back from the Settings app. The second is why this cache is not
	 * permanent, and {@link refreshTrackingAuthorization} is the read that clears it.
	 *
	 * This is never a consent answer. `unsupported` means the platform asks nothing
	 * of this build, which is Android's answer always and iOS's when the binary
	 * carries no `NSUserTrackingUsageDescription`.
	 *
	 * @returns The arm the native core reported, or `denied` when it reported
	 *   nothing this build can name.
	 */
	getTrackingAuthorization: () => TrackingAuthorization;
	/**
	 * Ask the platform for tracking authorization.
	 *
	 * {@link InthProvider} calls it after the consent prompt closes with
	 * marketing granted, unless `trackingRequest` says otherwise. A platform
	 * prompt that arrives before the subject has been told anything is the
	 * rejection Apple writes back to the developer, and it is the ordering the ATT
	 * prompt string exists to serve.
	 *
	 * How often this can produce a prompt is Apple's decision and not this
	 * package's. Outside the European Union Apple shows its dialog once and answers
	 * from the device afterwards. Inside it, an answered request may be presented
	 * again a year after the answer, whichever way it went. So this always asks
	 * Apple and never answers from a cached arm, which is the only way an eligible
	 * install can ever be asked again, and it costs nothing when it is not eligible:
	 * Apple shows nothing and calls back with the arm on file. The provider asks
	 * only while the answer is `not-determined`, so it never re-prompts by itself.
	 *
	 * It rejects with `INTH_TRACKING_NOT_CONFIGURED` on an iOS build that carries no
	 * `NSUserTrackingUsageDescription`, because Apple then suppresses the dialog and
	 * records the answer as denied without telling the host why, and with
	 * `INTH_TRACKING_UNSUPPORTED` on Android, where there is nothing to ask.
	 *
	 * @returns The arm the platform reported after the request settled. Use
	 *   {@link requestTracking} when the answer might be a pause rather than a
	 *   decision.
	 */
	requestTrackingAuthorization: () => Promise<TrackingAuthorization>;
	/**
	 * Ask the platform, and say how the request ended.
	 *
	 * Same call as {@link requestTrackingAuthorization}, with the two fields that
	 * make Apple's Additional Information tap legible. That tap closes Apple's sheet
	 * without an answer and still reports `not-determined`, so a caller reading only
	 * the arm cannot tell "the subject stopped to read more" from "nobody has been
	 * asked yet", and reporting the first as the second tells the subject they
	 * refused something they did not.
	 *
	 * {@link useTrackingRequest} is the surface most hosts want: it drives the
	 * preference centre through the pause, so nothing has to be assembled by hand.
	 *
	 * @param options - `additionalInformation: true` asks Apple for the
	 *   Additional Information button on its EU sheet, for a caller that will
	 *   show its own controls when the request resolves with
	 *   `stage: 'additional-information'`. Without it there is no button. A
	 *   binary that predates the option shows no button either.
	 * @returns The arm, the stage, and which call ran.
	 */
	requestTracking: (options?: {
		readonly additionalInformation?: boolean;
	}) => Promise<TrackingRequestPayload>;
	/**
	 * Read the platform answer again, after a cached one.
	 *
	 * {@link getTrackingAuthorization} reads the bridge once and keeps the answer,
	 * which is right for a render path and wrong for the one moment the answer
	 * genuinely moves: the subject went to the Settings app, changed tracking, and
	 * came back. Apple tells a running process nothing when that happens, so this is
	 * the read that has to be asked for, and it is what {@link InthProvider} calls
	 * when the app returns to the foreground.
	 *
	 * @returns The freshly read arm, with subscribers notified only when it moved.
	 */
	refreshTrackingAuthorization: () => TrackingAuthorization;
	/**
	 * Whether tracking behaviour may run for one category.
	 *
	 * Both halves have to say yes: the Inth decision for `category` must be
	 * `granted`, and the platform must not be holding tracking back. Neither half
	 * moves the other. A device with ATT authorized and the category denied is
	 * denied, and a policy that has not resolved stays `pending` no matter what
	 * Apple reported. See {@link isTrackingPermitted}.
	 *
	 * `necessary` is not a tracking category and returns `true`, exactly as
	 * {@link ConsentClient.decision} reports it as granted.
	 *
	 * @param category - Category the caller wants to run.
	 * @returns `true` when consent and the platform both allow it.
	 */
	isTrackingAllowed: (category: AllConsentNames) => boolean;
	/**
	 * When the SDK last saw Apple answer `authorized` or `denied`, in epoch
	 * milliseconds, as of the last tracking read. `null` while no such answer is
	 * on file and on Android. Read by the yearly re-ask.
	 *
	 * @internal
	 * @returns Epoch milliseconds, or `null`.
	 */
	getTrackingAnsweredAt: () => number | null;
	/**
	 * Register interest in the platform tracking answer.
	 *
	 * The native cores push no tracking event, because there is nothing to push:
	 * the answer moves when the host asks for it and when the process relaunches.
	 * This exists so a hook can rerender on the request rather than poll the
	 * bridge.
	 *
	 * @internal
	 */
	subscribeTracking: (onTrackingChange: () => void) => () => void;
	/**
	 * Register interest in one slice of the snapshot.
	 *
	 * @param selector - Slice to watch.
	 * @param onStoreChange - Called when the selected value changes.
	 * @param equals - Comparison for the selected value. Defaults to `Object.is`.
	 * @returns A function that drops the subscription.
	 */
	subscribe: <ResultType>(
		selector: SnapshotSelector<ResultType>,
		onStoreChange: () => void,
		equals?: SnapshotEquality<ResultType>
	) => () => void;
	/**
	 * Forward a consent decision.
	 *
	 * @param intent - The action the subject took.
	 * @returns What the native core recorded.
	 */
	commit: (intent: CommitIntent) => Promise<CommitResult>;
	/**
	 * Pin geographic, language, or test overrides.
	 *
	 * @param overrides - Fields to change; omitted fields keep their value.
	 */
	setOverrides: (overrides: NativeOverridesInput) => Promise<void>;
	/**
	 * Record that the current notice was seen and dismissed. Local only.
	 */
	dismissNotice: () => void;
	/**
	 * Declare categories the app uses at runtime, such as a vendor SDK's, so a
	 * category-only policy's choice controls offer them. The integrations call
	 * it for the categories they bind; call it yourself for an SDK you gate by
	 * hand, before the first prompt shows. A native build without it ignores
	 * the call.
	 *
	 * @param categories - Categories to add to the declared ones.
	 */
	registerConsentCategories: (categories: readonly AllConsentNames[]) => void;
	/**
	 * Hear web's `choice:recorded`: an accept, reject, save or close that
	 * decided at least one optional category. Opt-out and opt-in send none.
	 * The event's `snapshot` is the one this client holds when it hears the
	 * event, at or after the choice. A native build without consent events
	 * never calls it.
	 *
	 * @param listener - Called once per recorded choice.
	 * @returns A function that removes the listener.
	 */
	onChoiceRecorded: (
		listener: (event: ConsentEventMap['choiceRecorded']) => void
	) => () => void;
	/**
	 * Hear web's `surface:shown`: the banner became visible. The native
	 * screens do not report the dialog, so only `banner` arrives.
	 *
	 * @param listener - Called once per impression.
	 * @returns A function that removes the listener.
	 */
	onSurfaceShown: (
		listener: (event: ConsentEventMap['surfaceShown']) => void
	) => () => void;
	/**
	 * Hear web's `permissions:changed`: `effectivePermissions` changed by
	 * value, for any reason.
	 *
	 * @param listener - Called once per change, with the permissions before it.
	 * @returns A function that removes the listener.
	 */
	onPermissionsChanged: (
		listener: (event: ConsentEventMap['permissionsChanged']) => void
	) => () => void;
	/**
	 * What an opt-out link and its receipt show, read from the native core.
	 * Web's `OptOutState`. A native build without opt-out answers the empty
	 * state, with `available: false`.
	 */
	getOptOutState: () => OptOutState;
	/**
	 * Exercise every opt-out right the policy offers and the person has not
	 * exercised. Web's `optOut()`. Answers `not-available` when no policy is
	 * ready or it offers no right.
	 *
	 * @param request - The surface the person used; default the open one.
	 * @returns What native recorded.
	 * @throws {NativeBridgeError} When the native build has no opt-out.
	 */
	optOut: (request?: OptOutRequest) => Promise<OptOutResult>;
	/**
	 * Lift every exercised opt-out right. Web's `optIn()`. Show your opt-in
	 * confirmation first: this call is its second step. It lifts all or none.
	 *
	 * @param request - The surface the person used; default the open one.
	 * @returns `ok`, or why the opt-out stays.
	 * @throws {NativeBridgeError} When the native build has no opt-in.
	 */
	optIn: (request?: OptOutRequest) => Promise<OptInResult>;
	/**
	 * Whether a purpose, a service or one of a service's operations may run,
	 * web's `has()`: the policy's gate, else a code-declared vendor's category,
	 * closed while the person switched the vendor off. A category reads the
	 * snapshot; a service or operation asks native, and reads `false` on a
	 * binary without it.
	 *
	 * @param target - A category, `{ service }` or `{ service, operation }`.
	 */
	has: (target: HasTarget) => boolean;
	/**
	 * Whether the committed TC String allows an IAB vendor a purpose on a
	 * legal basis, with publisher restrictions and expiry applied. `false`
	 * outside an IAB policy and on a binary without it.
	 */
	isIABAllowed: (
		vendorId: number,
		purposeId: number,
		basis?: IABLegalBasis
	) => boolean;
	/**
	 * Whether the committed Additional Consent string allows a Google ad tech
	 * provider. `false` on a binary without it.
	 */
	isAdTechProviderAllowed: (providerId: number) => boolean;
	/**
	 * Tell the core what the app knows of the person's age, in whole years, and
	 * re-resolve the policy for it. Web's `set.age`. Gates read closed until
	 * the policy for the new age arrives. Never stored.
	 *
	 * @throws {RangeError} For a range without a whole-year bound.
	 * @throws {NativeBridgeError} When the native build has no `setAge`.
	 */
	setAge: (age: SiteAge) => Promise<void>;
	/**
	 * The vendors the app declared in code (web's `vendors` option), each with
	 * the category whose gate it follows. Read `refusedServices` on the
	 * snapshot for the ones switched off. Empty on a binary without it.
	 */
	getCodeVendors: () => readonly CodeVendor[];
	/**
	 * Switch code-declared vendors on or off on this device. Sends nothing to
	 * the backend; `has({ service })` reads the switch.
	 *
	 * @param decisions - On or off by vendor id. Ids without a switch are skipped.
	 * @returns Whether the switches were stored.
	 * @throws {NativeBridgeError} When the native build has no `saveCodeVendors`.
	 */
	saveCodeVendors: (
		decisions: Readonly<Record<string, boolean>>
	) => Promise<boolean>;
	/**
	 * Re-resolve policy, re-evaluate, and retry the offline queue.
	 */
	refresh: () => Promise<void>;
	/**
	 * Attach an external id to the subject.
	 *
	 * The id goes on every later consent record. With an identity token the
	 * native core also links the subject to that person on the backend and
	 * syncs known-person consent state. Without one, or under `dryRun`, no
	 * backend identity sync occurs. Pass `identityProvider` (for example
	 * `'workos'` or `'clerk'`) when your backend namespaces external IDs by
	 * provider.
	 *
	 * @param externalId - Id from the app's own account system.
	 * @param identityToken - Signed proof of `externalId` from your server.
	 * @param identityProvider - Optional identity provider name (for example `'workos'`, `'clerk'`).
	 */
	identify: (
		externalId: string,
		identityToken?: string | null,
		identityProvider?: string | null
	) => Promise<void>;
	/**
	 * Register or clear the callback invoked when the backend rejects the
	 * current `identityToken` with HTTP 401 (`identity_token_invalid`).
	 *
	 * @param handler - Refresh callback, or `null` to clear.
	 * @returns Unsubscribe function that clears `handler` if it is still active.
	 */
	setOnIdentityTokenExpired: (
		handler: IdentityTokenExpiredHandler | null
	) => () => void;
	/**
	 * Detach the external id. Consent stays with the Inth subject id.
	 */
	logout: () => Promise<void>;
	/**
	 * Wipe consent and go back to the state a first launch boots with.
	 *
	 * The choice prompt is owed again afterwards, so the banner or dialog comes
	 * back: this is a withdrawal, not a recorded reject-everything. The Inth
	 * subject id is kept.
	 */
	reset: () => Promise<void>;
	/**
	 * Detach from native events.
	 *
	 * @internal
	 */
	dispose: () => void;
}

/** One registered consumer and the value it last rendered. */
interface Subscriber<ResultType> {
	readonly selector: SnapshotSelector<ResultType>;
	readonly equals: SnapshotEquality<ResultType>;
	readonly onStoreChange: () => void;
	value: ResultType;
}

/**
 * Read an optional number from a native payload.
 *
 * @param payload - Parsed payload.
 * @param key - Field name.
 * @param fallback - Value to use when the field is absent or the wrong type.
 * @returns The field, or the fallback.
 */
const readNumber = function readNumber(
	payload: unknown,
	key: string,
	fallback: number
): number {
	const value = (payload as Record<string, unknown>)[key];

	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
};

/**
 * Read an optional string from a native payload.
 *
 * @param payload - Parsed payload.
 * @param key - Field name.
 * @param fallback - Value to use when the field is absent or the wrong type.
 * @returns The field, or the fallback.
 */
const readString = function readString(
	payload: unknown,
	key: string,
	fallback: string
): string {
	const value = (payload as Record<string, unknown>)[key];

	return typeof value === 'string' ? value : fallback;
};

/**
 * Whether warnings are worth printing where this code is running.
 *
 * Read off `globalThis` because a React Native bundle may have no `process` at all,
 * depending on the polyfill the bundler chose.
 *
 * @returns `true` in a production bundle.
 * @internal
 */
export const isProduction = function isProduction(): boolean {
	return (
		(globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
			?.NODE_ENV === 'production'
	);
};

/**
 * Name the keys a native snapshot got wrong, once per distinct set of problems.
 *
 * A renamed key is the failure this catches. The bridge crosses in a JSON string, so
 * TypeScript cannot see it, and every read of the moved field returns `undefined` with
 * nothing thrown: the app just shows an empty subject, or denies a category nobody
 * denied. Unknown keys stay quiet because the contract allows a newer native build to
 * add one.
 *
 * @param problems - Lines from {@link describeSnapshotWireDrift}.
 * @param seen - Holds the last set already reported, so a repeated snapshot is quiet.
 */
const warnSnapshotDrift = function warnSnapshotDrift(
	problems: readonly string[],
	seen: { value: string | null }
): void {
	if (problems.length === 0 || isProduction()) {
		return;
	}

	const signature = problems.join('\n');

	if (seen.value === signature) {
		return;
	}

	seen.value = signature;
	console.warn(
		'Inth ConsentClient: the native snapshot does not match the declared wire shape. Consent state may read as missing.',
		problems
	);
};

/**
 * React Native's build flag. Metro replaces it with `false` in a release bundle,
 * and it is undefined outside React Native.
 */
declare const __DEV__: boolean | undefined;

/** Payload problem sets already reported, so a repeated payload stays quiet. */
const reportedBridgeDrift = new Set<string>();

/** Whether a drift checker that failed to load has been reported already. */
let warnedDriftLoad = false;

/**
 * Report the drift {@link warnBridgeDrift} found, once the checker has loaded.
 *
 * Never rejects. Jest without `--experimental-vm-modules` refuses the dynamic
 * import, and the check is a development aid, so a runtime that cannot load it
 * skips it rather than failing the test that read the payload.
 *
 * @internal
 * @param schema - The loading bridge-schema module.
 * @param name - Which payload `parsed` is.
 * @param parsed - The parsed JSON.
 */
export const reportBridgeDrift = async function reportBridgeDrift(
	schema: Promise<typeof BridgeSchema>,
	name: BridgePayloadName,
	parsed: unknown
): Promise<void> {
	let checker: typeof BridgeSchema;
	try {
		checker = await schema;
	} catch (error) {
		// Jest's refusal is expected and silent. Anything else means the checker
		// itself broke, which a development build should hear about once.
		const message = error instanceof Error ? error.message : String(error);
		if (!message.includes('experimental-vm-modules') && !warnedDriftLoad) {
			warnedDriftLoad = true;
			console.warn(
				'Inth ConsentClient: the bridge drift check could not load, so native payloads are not checked in this build.',
				error
			);
		}
		return;
	}
	const { describeBridgePayloadDrift } = checker;
	const problems = describeBridgePayloadDrift(name, parsed, {
		allowUnknownKeys: true,
	});
	const signature = `${name}\n${problems.join('\n')}`;
	if (problems.length === 0 || reportedBridgeDrift.has(signature)) {
		return;
	}
	reportedBridgeDrift.add(signature);
	console.warn(
		`Inth ConsentClient: the native ${name} payload does not match the declared wire shape.`,
		problems
	);
};

/**
 * Name the keys a native payload got wrong, once per distinct set of problems,
 * in a development build.
 *
 * Checked against `BRIDGE_PAYLOADS`, the table `packages/native-protocol/bridge/payloads.json`
 * is generated from, so a key one native build renamed shows up here by name
 * instead of as an `undefined` read. Keys a newer native build added stay quiet.
 *
 * The table and its checker load inside the `__DEV__` branch. Metro inlines
 * `__DEV__` as `false` in a release bundle and folds the branch away with the
 * import in it, so a release app carries none of it. The warning therefore
 * arrives a tick after the payload is read.
 *
 * @param name - Which payload `parsed` is.
 * @param parsed - The parsed JSON.
 */
const warnBridgeDrift = function warnBridgeDrift(
	name: BridgePayloadName,
	parsed: unknown
): void {
	// The import stays inside this branch: started anywhere else, Metro would keep it.
	if (typeof __DEV__ !== 'undefined' && __DEV__ && !isProduction()) {
		void reportBridgeDrift(import('../protocol/bridge-schema'), name, parsed);
	}
};

/**
 * Decide whether a parsed value can be used as a snapshot.
 *
 * Checks are shallow and target the fields the JavaScript layer actually reads,
 * so a native build that adds a field is fine and a native build that sends a
 * half-built payload is not.
 */
const isUsableSnapshot = function isUsableSnapshot(
	candidate: unknown
): candidate is ConsentSnapshot {
	if (typeof candidate !== 'object' || candidate === null) {
		return false;
	}

	const record = candidate as Record<string, unknown>;
	const permissions = record.effectivePermissions;

	return (
		typeof record.revision === 'number' &&
		Number.isFinite(record.revision) &&
		typeof record.ready === 'boolean' &&
		typeof record.policyPending === 'boolean' &&
		typeof permissions === 'object' &&
		permissions !== null &&
		CONSENT_CATEGORIES.every(
			(category) =>
				typeof (permissions as Record<string, unknown>)[category] === 'boolean'
		) &&
		typeof record.promptRequirement === 'object' &&
		record.promptRequirement !== null
	);
};

/**
 * Parse the JSON string a native call returned.
 *
 * @param raw - JSON text from the bridge.
 * @returns The parsed value, or `null` when it is not a JSON object.
 */
const parseObject = function parseObject(raw: string): unknown {
	let parsed: unknown = null;

	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}

	return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
		? parsed
		: null;
};

/**
 * Read the handshake payload.
 *
 * @param raw - JSON string from `getBootstrap()`.
 * @returns The bootstrap payload.
 * @throws {NativeBridgeError} When the payload will not parse.
 * @throws {InthProtocolMismatchError} When no protocol version is reported.
 */
const parseBootstrap = function parseBootstrap(raw: string): BootstrapPayload {
	const parsed = parseObject(raw);

	if (parsed === null) {
		throw new NativeBridgeError(
			'@inth/react-native could not read getBootstrap(): the native module returned text that is not a JSON object. The native build does not match this JavaScript package.'
		);
	}

	// An older binary leaves out keys added since protocol version 1; fill what
	// their absence means before grading the shape, so that is not drift.
	warnBridgeDrift('bootstrap', { ...ADDITIVE_BOOTSTRAP_DEFAULTS, ...parsed });

	const {
		commitRevision,
		hasStoredSnapshot,
		nativeUI,
		protocolVersion,
		subjectId,
	} = parsed as Record<string, unknown>;

	if (typeof protocolVersion !== 'number') {
		// A native build that reports no version predates the handshake, which
		// is a mismatch rather than a parse failure.
		throw new InthProtocolMismatchError(null);
	}

	return {
		// Only a boolean from the binary counts; an older binary sends nothing.
		commitRevision:
			typeof commitRevision === 'boolean'
				? commitRevision
				: ADDITIVE_BOOTSTRAP_DEFAULTS.commitRevision,
		hasStoredSnapshot: hasStoredSnapshot === true,
		maxSupportedProtocolVersion: readNumber(
			parsed,
			'maxSupportedProtocolVersion',
			protocolVersion
		),
		minSupportedProtocolVersion: readNumber(
			parsed,
			'minSupportedProtocolVersion',
			protocolVersion
		),
		nativeSdkVersion: readString(parsed, 'nativeSdkVersion', 'unknown'),
		// Only a boolean from the binary counts. An older binary sends nothing, and
		// ADDITIVE_BOOTSTRAP_DEFAULTS says what that means: the screens are linked.
		nativeUI:
			typeof nativeUI === 'boolean'
				? nativeUI
				: ADDITIVE_BOOTSTRAP_DEFAULTS.nativeUI,
		protocolVersion,
		subjectId: typeof subjectId === 'string' ? subjectId : null,
	};
};

/**
 * Read the revision out of a `snapshot` event payload.
 *
 * @param payload - Event payload, normally a JSON string such as
 *   `{"revision":7}`.
 * @returns The revision, or `null` when the payload does not carry one.
 */
const readEventRevision = function readEventRevision(
	payload: unknown
): number | null {
	let record: unknown = null;

	// A dictionary can arrive unserialized on Android, so both shapes are
	// accepted here rather than normalized upstream.
	if (typeof payload === 'string') {
		record = parseObject(payload);
	} else if (typeof payload === 'object' && payload !== null) {
		record = payload;
	}

	if (record === null) {
		return null;
	}

	const { revision } = record as Record<string, unknown>;

	return typeof revision === 'number' && Number.isFinite(revision)
		? revision
		: null;
};

/**
 * Where one client is in its life. `live` listens to native and tells its
 * subscribers; `disposed` is terminal and owns nothing: no native listener,
 * no subscriber, no watcher. Calls on a disposed client still reach the
 * native core, which owns the state, but nothing they change is announced.
 */
export type ClientLifecycle =
	| { readonly kind: 'live' }
	| { readonly kind: 'disposed' };

/** What moves {@link ClientLifecycle}. */
export interface ClientLifecycleEvent {
	readonly type: 'dispose';
}

/**
 * The next lifecycle state. Disposing twice is a no-op.
 *
 * @param state - The current state.
 * @param event - What happened.
 * @returns The next state, or `state` to stay.
 */
const clientTransition = (
	state: ClientLifecycle,
	event: ClientLifecycleEvent
): ClientLifecycle =>
	state.kind === 'live' && event.type === 'dispose'
		? { kind: 'disposed' }
		: state;

/**
 * Build a consent client over a native module.
 *
 * The module and the emitter are injected so the client is testable without a
 * device and so an app can drive a mock through the same code path.
 *
 * @param nativeModule - The registered TurboModule.
 * @param events - Emitter for `snapshot`, `initialized`, and `error`.
 * @returns A client. Call {@link ConsentClient.dispose} to detach from events.
 * @throws {InthProtocolMismatchError} When the native protocol is unsupported.
 * @throws {NativeBridgeError} When the bootstrap payload will not parse.
 */
export const createConsentClient = function createConsentClient(
	nativeModule: NativeInthTurboModule,
	events: NativeEventsLike
): ConsentClient {
	const bootstrap = parseBootstrap(nativeModule.getBootstrap());

	if (!isProtocolVersionSupported(bootstrap.protocolVersion)) {
		throw new InthProtocolMismatchError(bootstrap.protocolVersion);
	}

	/** Raw text of the snapshot last decoded, so unchanged bytes skip the parse. */
	let rawSnapshot: string | null = null;
	/** Last key drift reported, so one broken core warns once and not on every pull. */
	const drift = { value: null as string | null };
	/** Decoded snapshot, kept so consumers read one immutable object. */
	let snapshot: ConsentSnapshot | null = null;
	/** Set when native said something changed and nothing has pulled yet. */
	let stale = true;
	/** Native event subscriptions, held for the life of the client. */
	let eventSubscriptions: NativeEventSubscription[] = [];
	/** Where the client is in its life; see {@link ClientLifecycle}. */
	const lifecycle: { state: ClientLifecycle } = { state: { kind: 'live' } };
	const live = (): boolean => lifecycle.state.kind === 'live';

	/**
	 * Platform tracking arm, cached between the reads that can actually move it. See
	 * {@link ConsentClient.getTrackingAuthorization} for why a read on every render
	 * is wasted work, and {@link ConsentClient.refreshTrackingAuthorization} for the
	 * one moment it is not.
	 */
	let tracking: TrackingAuthorization | null = null;
	/**
	 * The arm last handed to anyone. It outlives a dropped cache, so a read
	 * that finds the arm moved still tells the subscribers that rendered it.
	 */
	let published: TrackingAuthorization | null = null;
	/** Apple's request in flight, shared by every caller until it settles. */
	let trackingRequest: Promise<TrackingRequestPayload> | null = null;
	/** When the last tracking read said the SDK last saw an answer. */
	let trackingAnsweredAt: number | null = null;
	/** Consumers that watch the platform answer and no slice of the snapshot. */
	const trackingSubscribers = new Set<() => void>();
	/** Keeps the missing-surface warning to one line per client. */
	const missingTrackingSurface = { value: false };

	const subscribers = new Set<Subscriber<unknown>>();
	/** Consent event listeners, by event name. */
	const consentListeners: {
		readonly [Name in ConsentEventName]: Set<
			(event: ConsentEventMap[Name]) => void
		>;
	} = {
		choiceRecorded: new Set(),
		permissionsChanged: new Set(),
		surfaceShown: new Set(),
	};

	/** Pull from native and decode only when the bytes actually changed. */
	const pullSnapshot = function pullSnapshot(): ConsentSnapshot {
		const raw = nativeModule.getSnapshot();

		stale = false;

		if (raw === rawSnapshot && snapshot !== null) {
			return snapshot;
		}

		rawSnapshot = raw;

		// An older binary leaves out keys added since protocol version 1; fill what
		// their absence means before anything reads or grades the payload, so the
		// public type holds and that is not drift.
		const object = parseObject(raw);
		const parsed =
			typeof object === 'object' && object !== null
				? withAdditiveIABDefaults(
						withAdditiveSnapshotDefaults(object as Record<string, unknown>)
					)
				: object;
		if (typeof parsed === 'object' && parsed !== null) {
			const problems = describeSnapshotWireDrift(parsed, {
				allowUnknownKeys: true,
			});
			const permissions = (parsed as Record<string, unknown>)
				.effectivePermissions;
			const values =
				typeof permissions === 'object' && permissions !== null
					? (permissions as Record<string, unknown>)
					: {};
			for (const category of CONSENT_CATEGORIES) {
				if (typeof values[category] !== 'boolean') {
					problems.push(
						`effectivePermissions.${category}: expected a boolean, found ${typeof values[category]}`
					);
				}
			}
			warnSnapshotDrift(problems, drift);
		}

		if (!isUsableSnapshot(parsed)) {
			snapshot = denyAllSnapshot(
				'getSnapshot() returned text that is not a readable consent snapshot, so every optional category is denied until the native core reports again.',
				snapshot?.revision ?? 0
			);

			return snapshot;
		}

		snapshot = parsed;

		return snapshot;
	};

	/** The snapshot to hand out now, pulling only when something moved. */
	const currentSnapshot = function currentSnapshot(): ConsentSnapshot {
		return stale || snapshot === null ? pullSnapshot() : snapshot;
	};

	/** Tell each subscriber whose slice moved, and only those. */
	const notify = function notify(): void {
		const current = pullSnapshot();

		for (const subscriber of [...subscribers]) {
			const next = subscriber.selector(current);

			if (subscriber.equals(subscriber.value, next)) {
				continue;
			}

			subscriber.value = next;
			subscriber.onStoreChange();
		}
	};

	/** Stop pulling for an empty tree, and re-check state on the next mount. */
	const handleEvent = function handleEvent(
		eventName: NativeEventName,
		payload: unknown
	): void {
		if (!live()) {
			return;
		}
		const revision = readEventRevision(payload);

		if (
			eventName === 'snapshot' &&
			revision !== null &&
			snapshot !== null &&
			snapshot.error?.code !== INVALID_NATIVE_SNAPSHOT_CODE &&
			revision === snapshot.revision
		) {
			return;
		}

		if (subscribers.size === 0) {
			stale = true;
			return;
		}

		notify();
	};

	/**
	 * Hand a consent event to its listeners, with the snapshot this client
	 * holds now. The core sends it after the snapshot it follows, so the pull
	 * reads that revision or a later one.
	 */
	const handleConsentEvent = function handleConsentEvent<
		Name extends ConsentEventName,
	>(eventName: Name, payload: unknown): void {
		const listeners = consentListeners[eventName] as Set<
			(event: ConsentEventMap[Name]) => void
		>;
		if (!live() || listeners.size === 0) {
			return;
		}
		const parsed =
			typeof payload === 'string'
				? parseObject(payload)
				: (payload as Record<string, unknown> | null);
		if (parsed === null || typeof parsed !== 'object') {
			return;
		}
		warnBridgeDrift(`${eventName}Event`, parsed);
		const { revision: _revision, ...fields } = parsed as Record<
			string,
			unknown
		>;
		stale = true;
		const event = {
			...fields,
			snapshot: currentSnapshot(),
		} as unknown as ConsentEventMap[Name];
		for (const listener of [...listeners]) {
			listener(event);
		}
	};

	const addConsentListener = function addConsentListener<
		Name extends ConsentEventName,
	>(
		eventName: Name,
		listener: (event: ConsentEventMap[Name]) => void
	): () => void {
		if (!live()) {
			return () => undefined;
		}
		const listeners = consentListeners[eventName] as Set<
			(event: ConsentEventMap[Name]) => void
		>;
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	};

	let identityTokenExpiredHandler: IdentityTokenExpiredHandler | null = null;
	let identityTokenSubscription: NativeEventSubscription | null = null;

	const syncIdentityTokenRefresh = function syncIdentityTokenRefresh(
		enabled: boolean
	): void {
		if (typeof nativeModule.setIdentityTokenRefresh === 'function') {
			nativeModule.setIdentityTokenRefresh(JSON.stringify({ enabled }));
		}
	};

	const answerIdentityTokenRefresh = async function answerIdentityTokenRefresh(
		requestId: string,
		token: string | null
	): Promise<void> {
		if (typeof nativeModule.answerIdentityTokenRefresh !== 'function') {
			return;
		}
		try {
			await nativeModule.answerIdentityTokenRefresh(requestId, token);
		} catch {
			// Native may have already timed out or detached.
		}
	};

	const handleIdentityTokenExpiredEvent =
		async function handleIdentityTokenExpiredEvent(
			payload: unknown
		): Promise<void> {
			if (!live()) {
				return;
			}
			const parsed =
				typeof payload === 'string'
					? parseObject(payload)
					: (payload as Record<string, unknown> | null);
			if (parsed === null || typeof parsed !== 'object') {
				return;
			}
			warnBridgeDrift('identityTokenExpiredEvent', parsed);
			const requestId =
				typeof (parsed as Record<string, unknown>).requestId === 'string'
					? ((parsed as Record<string, unknown>).requestId as string)
					: null;
			if (requestId === null) {
				return;
			}
			const handler = identityTokenExpiredHandler;
			if (handler === null) {
				await answerIdentityTokenRefresh(requestId, null);
				return;
			}
			let next: string | null = null;
			try {
				const refreshed = await handler();
				if (typeof refreshed === 'string' && refreshed.length > 0) {
					next = refreshed;
				}
			} catch {
				next = null;
			}
			await answerIdentityTokenRefresh(requestId, next);
		};

	const stopListening = function stopListening(): void {
		for (const subscription of eventSubscriptions) {
			subscription.remove();
		}

		eventSubscriptions = [];
	};

	const startListening = function startListening(): void {
		if (eventSubscriptions.length > 0) {
			return;
		}

		eventSubscriptions = [
			...NATIVE_EVENT_NAMES.map((eventName) =>
				events.addListener(eventName, (payload: unknown) => {
					handleEvent(eventName, payload);
				})
			),
			...CONSENT_EVENT_NAMES.map((eventName) =>
				events.addListener(eventName, (payload: unknown) => {
					handleConsentEvent(eventName, payload);
				})
			),
		];
	};

	/**
	 * Run a native mutation, then reconcile.
	 *
	 * Reconciling here rather than waiting for the event means a resolved
	 * promise and the rendered snapshot never disagree, which is what a caller
	 * that awaits `acceptAll()` and then reads `useSnapshot()` expects.
	 */
	const afterMutation = async function afterMutation<ReturnType>(
		settled: Promise<ReturnType>
	): Promise<ReturnType> {
		const value = await settled;

		stale = true;

		// A client disposed while the call was in flight tells nobody.
		if (live() && subscribers.size > 0) {
			notify();
		}

		return value;
	};

	/**
	 * Say once that the binary predates the tracking surface.
	 *
	 * A JavaScript-only update can ship a bundle that calls a method the binary in
	 * the user's hand does not have, and the protocol handshake cannot catch it:
	 * adding a method is an additive change. Failing closed is the answer that is
	 * safe to be wrong about, because the alternative reads "the native build could
	 * not tell me" as "the platform asks nothing of us" and starts tracking on a
	 * device where nobody was asked.
	 */
	const warnTrackingSurfaceMissing =
		function warnTrackingSurfaceMissing(): void {
			if (missingTrackingSurface.value || isProduction()) {
				return;
			}

			missingTrackingSurface.value = true;
			console.warn(
				'Inth ConsentClient: this native build has no tracking authorization methods, so tracking is treated as denied. Rebuild the app: a JavaScript update cannot add a native method.',
				'Rebuilding is the fix. Until then `isTrackingAllowed` answers false and `requestTrackingAuthorization` rejects.'
			);
		};

	/** The platform arm, pulled from native at most once. */
	const currentTracking = function currentTracking(): TrackingAuthorization {
		if (tracking !== null) {
			return tracking;
		}

		if (typeof nativeModule.getTrackingAuthorization !== 'function') {
			warnTrackingSurfaceMissing();

			// Left uncached on purpose: a host that rebuilds recovers without a
			// reset hook, and a warning that never repeats already covers the noise.
			return 'denied';
		}

		const raw = nativeModule.getTrackingAuthorization();
		tracking = parseTrackingAuthorization(raw);
		trackingAnsweredAt = parseTrackingAnsweredAt(raw);
		published = tracking;

		return tracking;
	};

	/** Tell the consumers that watch the platform answer and nothing else. */
	const notifyTracking = function notifyTracking(): void {
		if (!live()) {
			return;
		}
		for (const onTrackingChange of [...trackingSubscribers]) {
			onTrackingChange();
		}
	};

	/**
	 * Forward the platform request.
	 *
	 * The rejection carries the reason from the native side, which is where the
	 * difference between "this build cannot prompt" and "Android has no such
	 * question" lives.
	 */
	const askPlatform = async function askPlatform(options: {
		readonly additionalInformation?: boolean;
	}): Promise<TrackingRequestPayload> {
		if (typeof nativeModule.requestTrackingAuthorization !== 'function') {
			warnTrackingSurfaceMissing();

			throw new NativeBridgeError(
				'@inth/react-native cannot request tracking authorization: this native build has no requestTrackingAuthorization method. Rebuild the app so the binary matches this package; a JavaScript update cannot add it.'
			);
		}

		let outcome: TrackingRequestPayload;

		try {
			// The button needs the options method; an older binary has only the plain one.
			const withOptions =
				options.additionalInformation === true &&
				typeof nativeModule.requestTrackingAuthorizationWithOptions ===
					'function';
			outcome = parseTrackingRequest(
				withOptions
					? await nativeModule.requestTrackingAuthorizationWithOptions(
							JSON.stringify({
								additionalInformation: true,
							} satisfies NativeTrackingRequestOptions)
						)
					: await nativeModule.requestTrackingAuthorization()
			);
		} catch (error: unknown) {
			// Whether the prompt appeared is unknown from here, so drop the cached
			// arm and let the next read ask the platform rather than trust a stale
			// one.
			tracking = null;

			throw error;
		}

		tracking = outcome.status;
		published = outcome.status;

		// Deliberately no `stale = true` and no snapshot notify. The platform
		// answer is not consent: a prompt that changed nothing about any category
		// must not reach a tree that subscribed to categories, and the consent
		// decision a subscriber reads has to be identical before and after.
		notifyTracking();

		return outcome;
	};

	/**
	 * Ask the platform, joining a request already in flight. Apple shows one
	 * sheet at a time, and two callers answering from two requests would let
	 * the later answer overwrite whichever arm the earlier one cached.
	 */
	const requestTracking = function requestTracking(
		options: { readonly additionalInformation?: boolean } = {}
	): Promise<TrackingRequestPayload> {
		if (trackingRequest === null) {
			const request = (async () => {
				try {
					return await askPlatform(options);
				} finally {
					trackingRequest = null;
				}
			})();
			trackingRequest = request;
		}
		return trackingRequest;
	};

	const requestTrackingAuthorization =
		async function requestTrackingAuthorization(): Promise<TrackingAuthorization> {
			return (await requestTracking()).status;
		};

	const refreshTrackingAuthorization =
		function refreshTrackingAuthorization(): TrackingAuthorization {
			const before = published;

			// Dropped rather than overwritten, so the read goes through the same path a
			// first read takes, including the feature detection for a binary that has no
			// tracking surface at all.
			tracking = null;

			const after = currentTracking();

			// `before === null` means nobody had read the arm yet, so there is nothing for a
			// subscriber to be out of date about and a notification would be a rerender for
			// a value nothing was holding. It is the arm last handed out, not the cache, so
			// a cache a rejected request dropped still compares with what was rendered.
			if (before !== null && before !== after) {
				notifyTracking();
			}

			return after;
		};

	// Attach for the life of the client, not the life of a subscription. The
	// pull is still skipped while nothing is mounted, so an idle tree costs no
	// bridge reads, but a read made after a native-only change sees the change
	// instead of a cached snapshot.
	startListening();

	const commit = async function commit(
		intent: CommitIntent
	): Promise<CommitResult> {
		const raw = await nativeModule.commit(JSON.stringify(intent));
		const parsed = parseObject(raw);

		if (
			parsed === null ||
			typeof (parsed as Record<string, unknown>).ok !== 'boolean'
		) {
			throw new NativeBridgeError(
				'@inth/react-native could not read the commit result: the native module replied with text that is not a CommitResult JSON object.'
			);
		}

		warnBridgeDrift('commitResult', parsed);

		// The only field the read path uses is `ok`, and that is guarded above.
		// Everything else rides along, so a native core that adds a field does
		// not have to wait for this package to learn about it.
		const result = parsed as CommitResult;

		return afterMutation(Promise.resolve(result));
	};

	/** Rejects a command the binary in the user's hand does not have. */
	const missingMethod = function missingMethod(name: string): never {
		throw new NativeBridgeError(
			`@inth/react-native cannot ${name}: this native build has no ${name} method. Rebuild the app so the binary matches this package; a JavaScript update cannot add it.`
		);
	};

	/** The last opt-out state read, kept so an unchanged read keeps its identity. */
	let optOutState: { raw: string; value: OptOutState } | null = null;

	const getOptOutState = function getOptOutState(): OptOutState {
		if (typeof nativeModule.getOptOutState !== 'function') {
			return EMPTY_OPT_OUT_STATE;
		}
		const raw = nativeModule.getOptOutState();
		if (optOutState?.raw === raw) {
			return optOutState.value;
		}
		const parsed = parseObject(raw);
		if (
			parsed === null ||
			typeof (parsed as OptOutState).available !== 'boolean'
		) {
			return EMPTY_OPT_OUT_STATE;
		}
		warnBridgeDrift('optOutState', parsed);
		optOutState = { raw, value: parsed as OptOutState };
		return optOutState.value;
	};

	const optOut = async function optOut(
		request: OptOutRequest = {}
	): Promise<OptOutResult> {
		if (typeof nativeModule.optOut !== 'function') {
			return missingMethod('optOut');
		}
		const parsed = parseObject(
			await afterMutation(nativeModule.optOut(JSON.stringify(request)))
		);
		if (
			parsed === null ||
			typeof (parsed as { ok?: unknown }).ok !== 'boolean'
		) {
			throw new NativeBridgeError(
				'@inth/react-native could not read the opt-out result: the native module replied with text that is not an OptOutResult JSON object.'
			);
		}
		warnBridgeDrift('optOutResult', parsed);
		const result = parsed as {
			readonly ok: boolean;
			readonly optOut?: OptOutRecord | null;
			readonly changed?: boolean;
			readonly reason?: OptOutRefusal;
		};
		return result.ok
			? {
					changed: result.changed ?? false,
					ok: true,
					optOut: result.optOut ?? null,
				}
			: { ok: false, reason: result.reason ?? 'not-available' };
	};

	const optIn = async function optIn(
		request: OptOutRequest = {}
	): Promise<OptInResult> {
		if (typeof nativeModule.optIn !== 'function') {
			return missingMethod('optIn');
		}
		const parsed = parseObject(
			await afterMutation(nativeModule.optIn(JSON.stringify(request)))
		);
		if (
			parsed === null ||
			typeof (parsed as { ok?: unknown }).ok !== 'boolean'
		) {
			throw new NativeBridgeError(
				'@inth/react-native could not read the opt-in result: the native module replied with text that is not an OptInResult JSON object.'
			);
		}
		warnBridgeDrift('optInResult', parsed);
		const result = parsed as NativeOptInResult;
		return result.ok
			? { ok: true, optOut: null }
			: { ok: false, reason: result.reason ?? 'not-opted-out' };
	};

	/** Read a native `{ allowed }` answer, closed for anything else. */
	const readAllowed = function readAllowed(raw: string): boolean {
		const parsed = parseObject(raw) as { allowed?: unknown } | null;
		return parsed?.allowed === true;
	};

	const has = function has(target: HasTarget): boolean {
		if (typeof target === 'string') {
			return isCategoryAllowed(currentSnapshot(), target);
		}
		if (typeof nativeModule.has !== 'function') {
			return false;
		}
		return readAllowed(nativeModule.has(JSON.stringify(target)));
	};

	const setAge = async function setAge(age: SiteAge): Promise<void> {
		const input: NativeAgeInput = age === 'unknown' ? {} : age;
		if (age !== 'unknown') {
			const bounds = [age.atLeast, age.below];
			const whole = (value: number | undefined) =>
				value === undefined || (Number.isInteger(value) && value >= 0);
			if (
				bounds.every((value) => value === undefined) ||
				!bounds.every(whole)
			) {
				throw new RangeError('Age must be whole years with a bound');
			}
		}
		if (typeof nativeModule.setAge !== 'function') {
			missingMethod('setAge');
		}
		await afterMutation(nativeModule.setAge(JSON.stringify(input)));
	};

	/** The last code vendor list read, so an unchanged read keeps its identity. */
	let codeVendors: { raw: string; value: readonly CodeVendor[] } | null = null;

	const getCodeVendors = function getCodeVendors(): readonly CodeVendor[] {
		if (typeof nativeModule.getCodeVendors !== 'function') {
			return [];
		}
		const raw = nativeModule.getCodeVendors();
		if (codeVendors?.raw === raw) {
			return codeVendors.value;
		}
		const parsed = parseObject(raw) as { vendors?: unknown } | null;
		const value = Array.isArray(parsed?.vendors)
			? (parsed.vendors as readonly CodeVendor[])
			: [];
		codeVendors = { raw, value };
		return value;
	};

	const saveCodeVendors = async function saveCodeVendors(
		decisions: Readonly<Record<string, boolean>>
	): Promise<boolean> {
		if (typeof nativeModule.saveCodeVendors !== 'function') {
			return missingMethod('saveCodeVendors');
		}
		const raw = await afterMutation(
			nativeModule.saveCodeVendors(JSON.stringify({ vendors: decisions }))
		);
		return (parseObject(raw) as { ok?: unknown } | null)?.ok === true;
	};

	/** Stops the checks a build without the stock native screens runs. */
	let stopWatching = (): void => undefined;

	const api: ConsentClient = {
		bootstrap,
		commit,
		decision: (category: AllConsentNames) =>
			categoryDecision(currentSnapshot(), category),
		dismissNotice: () => {
			nativeModule.dismissNotice();
			stale = true;

			if (live() && subscribers.size > 0) {
				notify();
			}
		},
		dispose: (): void => {
			const next = clientTransition(lifecycle.state, { type: 'dispose' });
			if (next === lifecycle.state) {
				return;
			}
			lifecycle.state = next;
			// The disposed state owns nothing: every listener and watcher goes now.
			stopWatching();
			stopListening();
			identityTokenExpiredHandler = null;
			identityTokenSubscription?.remove();
			identityTokenSubscription = null;
			syncIdentityTokenRefresh(false);
			subscribers.clear();
			trackingSubscribers.clear();
			for (const listeners of Object.values(consentListeners)) {
				listeners.clear();
			}
			runClientDisposeHooks(api);
		},
		getCodeVendors,
		getOptOutState,
		getSnapshot: currentSnapshot,
		getTrackingAnsweredAt: (): number | null => {
			currentTracking();
			return trackingAnsweredAt;
		},
		getTrackingAuthorization: currentTracking,
		getWebViewConsent: () =>
			typeof nativeModule.getWebViewConsent === 'function'
				? parseWebViewConsent(nativeModule.getWebViewConsent())
				: null,
		has,
		identify: (
			externalId: string,
			identityToken?: string | null,
			identityProvider?: string | null
		) =>
			// All three arguments, always: see `identify` in `specs/NativeInth.ts`.
			afterMutation(
				nativeModule.identify(
					externalId,
					identityToken ?? null,
					identityProvider ?? null
				)
			),
		isAdTechProviderAllowed: (providerId: number): boolean =>
			typeof nativeModule.isAdTechProviderAllowed === 'function' &&
			readAllowed(nativeModule.isAdTechProviderAllowed(providerId)),
		isAllowed: (category: AllConsentNames) =>
			isCategoryAllowed(currentSnapshot(), category),
		isIABAllowed: (
			vendorId: number,
			purposeId: number,
			basis: IABLegalBasis = 'consent'
		): boolean =>
			typeof nativeModule.isIABAllowed === 'function' &&
			readAllowed(nativeModule.isIABAllowed(vendorId, purposeId, basis)),
		isReady: () => isSnapshotReady(currentSnapshot()),
		isTrackingAllowed: (category: AllConsentNames): boolean =>
			// `necessary` is not a tracking behaviour, so the platform gate does not
			// apply to it and it reads the same way `decision` reads it: granted.
			category === 'necessary' ||
			isTrackingPermitted(
				categoryDecision(currentSnapshot(), category),
				currentTracking()
			),
		logout: () => afterMutation(nativeModule.logout()),
		onChoiceRecorded: (listener) =>
			addConsentListener('choiceRecorded', listener),
		onPermissionsChanged: (listener) =>
			addConsentListener('permissionsChanged', listener),
		onSurfaceShown: (listener) => addConsentListener('surfaceShown', listener),
		optIn,
		optOut,
		refresh: () => afterMutation(nativeModule.refresh()),
		refreshTrackingAuthorization,
		registerConsentCategories: (categories: readonly AllConsentNames[]) => {
			noteRegisteredConsentCategories(categories);
			if (typeof nativeModule.registerConsentCategories === 'function') {
				nativeModule.registerConsentCategories(JSON.stringify(categories));
			}
		},
		requestTracking,
		requestTrackingAuthorization,
		reset: async (): Promise<void> => {
			// A JavaScript update can ship a bundle that calls a wipe the binary in
			// the user's hand does not have, and the handshake cannot catch it:
			// adding a method is additive. There is no safe stand-in for a wipe
			// here, so this rejects and names the fix.
			if (typeof nativeModule.reset !== 'function') {
				throw new NativeBridgeError(
					'@inth/react-native cannot reset consent: this native build has no reset method. Rebuild the app so the binary matches this package; a JavaScript update cannot add it.'
				);
			}

			await afterMutation(nativeModule.reset());
		},
		saveCodeVendors,
		setAge,
		setOnIdentityTokenExpired: (
			handler: IdentityTokenExpiredHandler | null
		): (() => void) => {
			if (!live()) {
				return () => undefined;
			}
			identityTokenExpiredHandler = handler;
			if (handler !== null) {
				if (identityTokenSubscription === null) {
					identityTokenSubscription = events.addListener(
						'identityTokenExpired',
						(payload: unknown) => {
							void handleIdentityTokenExpiredEvent(payload);
						}
					);
				}
				syncIdentityTokenRefresh(true);
				return () => {
					if (identityTokenExpiredHandler === handler) {
						api.setOnIdentityTokenExpired(null);
					}
				};
			}
			identityTokenSubscription?.remove();
			identityTokenSubscription = null;
			syncIdentityTokenRefresh(false);
			return () => undefined;
		},
		setOverrides: (overrides: NativeOverridesInput) =>
			afterMutation(nativeModule.setOverrides(JSON.stringify(overrides))),
		subscribe: <ResultType>(
			selector: SnapshotSelector<ResultType>,
			onStoreChange: () => void,
			equals: SnapshotEquality<ResultType> = Object.is
		): (() => void) => {
			if (!live()) {
				// A disposed client hears nothing more, so nothing would ever call it.
				return () => undefined;
			}
			const subscriber = {
				equals: equals as SnapshotEquality<unknown>,
				onStoreChange,
				selector: selector as SnapshotSelector<unknown>,
				// Seed from the snapshot already decoded rather than forcing a
				// pull, so a resubscribe costs no bridge read. An event that
				// arrived while nobody was mounted already set `stale`.
				value: selector(currentSnapshot()),
			};

			subscribers.add(subscriber);

			return () => {
				subscribers.delete(subscriber);
			};
		},
		subscribeTracking: (onTrackingChange: () => void): (() => void) => {
			if (!live()) {
				return () => undefined;
			}
			trackingSubscribers.add(onTrackingChange);

			return () => {
				trackingSubscribers.delete(onTrackingChange);
			};
		},
	};

	// Without the stock screens nothing else can collect consent, so say when
	// nothing will.
	if (!bootstrap.nativeUI) {
		stopWatching = watchWithoutNativeUI(api, isProduction());
	}

	return api;
};

/**
 * The one client for the running app, or `null` before the first provider.
 *
 * `getBootstrap()` is the handshake and the subject read, so it happens once
 * however many providers and consumers mount.
 */
let client: ConsentClient | null = null;

/**
 * Get the app's consent client, creating it on first use.
 *
 * @returns The shared client, attached to the registered native module.
 * @throws {NativeInthUnavailableError} When the native module is missing.
 * @throws {InthProtocolMismatchError} When the native protocol is unsupported.
 */
export const getConsentClient = function getConsentClient(): ConsentClient {
	if (client === null) {
		client = createConsentClient(getNativeInth(), getNativeInthEvents());
	}

	return client;
};

/**
 * Make `next` the app's shared client, so {@link getConsentClient} returns it.
 *
 * Only `@inth/react-native/testing` calls this, so an app's own
 * `<InthProvider>` and its integrations reach the test client.
 *
 * @internal
 * @param next - The client to share. The previous one is disposed.
 */
export const setConsentClient = function setConsentClient(
	next: ConsentClient
): void {
	if (client !== next) {
		client?.dispose();
	}
	client = next;
};

/**
 * Drop the shared client and its native listener.
 *
 * Host-app tests need this between cases, and a test harness that swaps the
 * native module needs it too. Production code should never call it: the client
 * lives as long as the app.
 *
 * @internal
 */
export const resetConsentClient = function resetConsentClient(): void {
	client?.dispose();
	client = null;
};
