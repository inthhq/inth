/**
 * The consent client on web, over the browser engine from `@inth/sdk/engine`.
 *
 * iOS and Android run consent in the native core, and the client in
 * `native/create-consent-client.ts` only reads its snapshot. A web build has no native core,
 * so this file runs the same engine the Inth web SDKs run: a `@inth/sdk/engine`
 * runtime with persistence, talking to the same Inth project. It implements
 * the {@link ConsentClient} contract, so the provider, the hooks, the headless
 * components and the drawn components are the same code on all three
 * platforms.
 *
 * The kernel snapshot is mapped onto the React Native snapshot shape. Fields
 * that have no web source are said to be absent in the way the native
 * contract defines absence: `iab`, `gppString` and `iabMarketingPurposes`
 * are `null`, because this client does not run IAB TCF or GPP. The features
 * that exist only on a device answer the way a device without them answers:
 * App Tracking Transparency is `unsupported`, as on Android, and there are no
 * native consent screens, as in a build with `nativeUI: false`.
 *
 * Only `*.web.ts` files may import `@inth/sdk/engine`, and only web bundles reach
 * them; `src/__tests__/dependency-boundary.test.ts` holds both rules.
 */

import type {
	ConsentSnapshot as KernelSnapshot,
	ProviderTransportFactory,
} from '@inth/sdk/engine';
import { hasIn } from '@inth/sdk/engine';
import { createConsentRuntime } from '@inth/sdk/runtime';
import type { ConsentRuntime, ConsentRuntimeOptions } from '@inth/sdk/runtime';
import { createFSM, runFSM } from '@inth/sdk/runtime/fsm';
import type {
	ConsentSession,
	KeyValueStore,
	V2Transport,
} from '@inth/sdk/session';
import {
	createV2Transport,
	getKernelSession,
	policies,
	resolveSessionLocation,
	resolveSessionOptOut,
} from '@inth/sdk/session';

import { normalizeProjectUrl } from '../expo-plugin/project-url';
import {
	categoryDecision,
	isCategoryAllowed,
	isPromptOwed,
	isSnapshotReady,
} from '../lib/consent-selectors.model';
import { denyAllSnapshot } from '../lib/deny-all-snapshot';
import {
	noteRegisteredConsentCategories,
	registeredConsentCategories,
} from '../lib/registered-consent-categories';
import { runClientDisposeHooks } from '../native/client-disposal';
import type {
	ConsentClient,
	IdentityTokenExpiredHandler,
	SnapshotEquality,
	SnapshotSelector,
} from '../native/create-consent-client';
import { watchWithoutNativeUI } from '../native/watch-without-native-ui';
import type {
	BootstrapPayload,
	CodeVendor,
	CommitIntent,
	CommitResult,
	ConsentSnapshot,
	NativeOverridesInput,
	OptInResult,
	OptOutRequest,
	OptOutResult,
	OptOutState,
	SiteAge,
	TrackingAuthorization,
	TrackingRequestPayload,
} from '../protocol';
import type {
	AllConsentNames,
	OptionalConsentCategory,
} from '../protocol/consent-vocabulary.model';
import { OPTIONAL_CONSENT_CATEGORIES } from '../protocol/consent-vocabulary.model';
import { DEFAULT_NATIVE_LANGUAGE } from '../protocol/native-overrides.model';
import { EMPTY_OPT_OUT_STATE } from '../protocol/opt-out.model';
import {
	MAX_SUPPORTED_PROTOCOL_VERSION,
	MIN_SUPPORTED_PROTOCOL_VERSION,
	PROTOCOL_VERSION,
} from '../protocol/protocol-version.model';
import type { HasTarget } from '../session/types';
import { isTrackingPermitted } from '../tracking/tracking-permission.model';
import type { WebConsentOptions } from './web-options-from-manifest.web';

declare const __INTH_MOBILE_VERSION__: string;

/**
 * Whether this is a production bundle.
 *
 * Reads the literal `process.env.NODE_ENV`, which Expo's bundler replaces
 * at build time, as `isProductionBuild` in `@inth/sdk/engine` does. A browser has
 * no `process`, so reading it through `globalThis.process` would hide the
 * value from that replacement and let `dryRun` run in a release. Without a
 * bundler the read throws and counts as development.
 */
const isProduction = (): boolean => {
	try {
		return process.env.NODE_ENV === 'production';
	} catch {
		return false;
	}
};

/**
 * Where one web client is in its life.
 *
 * - `idle`: built; the engine has not read the browser yet.
 * - `started`: the first subscriber or command started the engine.
 * - `disposed`: terminal. The engine is disposed and nothing reads, starts
 *   or announces anything again; commands are refused as not bootstrapped.
 */
type WebLifecycle = 'idle' | 'started' | 'disposed';

type WebLifecycleEvent =
	| { readonly type: 'started' }
	| { readonly type: 'dispose' };

const webLifecycle = createFSM<
	Record<string, never>,
	WebLifecycleEvent,
	Record<WebLifecycle, unknown>
>({
	context: {},
	initial: 'idle',
	states: {
		disposed: {},
		idle: {
			on: { dispose: { target: 'disposed' }, started: { target: 'started' } },
		},
		started: { on: { dispose: { target: 'disposed' } } },
	},
});

/** Whether two snapshots owe the same prompt under the same policy. */
const isSamePrompt = function isSamePrompt(
	previous: ConsentSnapshot,
	next: ConsentSnapshot
): boolean {
	const before = previous.promptRequirement;
	const owed = next.promptRequirement;
	return (
		before.kind === owed.kind &&
		('reason' in before ? before.reason : null) ===
			('reason' in owed ? owed.reason : null) &&
		previous.resolution.fingerprint === next.resolution.fingerprint
	);
};

/** The code the snapshot carries when a production bundle refuses `dryRun`. */
export const WEB_CONFIGURATION_DRY_RUN_CODE = 'INTH_CONFIGURATION_DRY_RUN';

/** What {@link createWebConsentClient} needs besides the options. */
export interface WebConsentClientDependencies {
	/**
	 * The transport, in place of the hosted one the options describe. Tests
	 * pass `testing()`'s transport with policy rules so nothing touches the network.
	 */
	readonly mode?: ProviderTransportFactory;
	/** Whether this is a production bundle. Defaults to the bundle's flag. */
	readonly production?: boolean;
}

/** One registered consumer and the value it last rendered. */
interface Subscriber<ResultType> {
	readonly selector: SnapshotSelector<ResultType>;
	readonly equals: SnapshotEquality<ResultType>;
	readonly onStoreChange: () => void;
	value: ResultType;
}

/** The fields the client keeps itself rather than reading off the kernel. */
interface ClientState {
	readonly revision: number;
	readonly ready: boolean;
	readonly promptOwedSince: number | null;
}

type DryRunBatch = Parameters<V2Transport['commands']>[0];
type DryRunCommandsResponse = Awaited<ReturnType<V2Transport['commands']>>;
type DryRunCommandResult = DryRunCommandsResponse['results'][number];
type DryRunState = Awaited<ReturnType<V2Transport['state']>>;

const emptyDryRunState = (): DryRunState => ({
	adapters: { device: [], 'known-person': [] },
	grants: [],
	notices: [],
	objections: [],
	pendingOptBackIns: [],
	refusals: [],
	revision: 'root',
	revisions: { device: 'root', 'known-person': 'root' },
	rights: [],
	signals: [],
});

const cloneDryRunState = (state: DryRunState): DryRunState => ({
	adapters: {
		device: [...state.adapters.device],
		'known-person': [...state.adapters['known-person']],
	},
	grants: [...state.grants],
	notices: [...state.notices],
	objections: [...state.objections],
	pendingOptBackIns: [...state.pendingOptBackIns],
	refusals: [...state.refusals],
	revision: state.revision,
	revisions: { ...state.revisions },
	rights: [...state.rights],
	signals: [...state.signals],
});

type DryRunCommand = DryRunBatch['commands'][number];

const applyDryRunDecisions = function applyDryRunDecisions(
	state: DryRunState,
	command: DryRunCommand,
	seq: number,
	eventId: string,
	granted: boolean
): void {
	const decisions = command.decisions ?? [];
	const actor =
		command.actor.type === 'guardian' || command.actor.type === 'agent'
			? command.actor.type
			: 'subject';
	for (const decision of decisions) {
		const sameTarget = (item: { operation: string; scope: string }) =>
			item.operation === decision.operation && item.scope === command.scope;
		state.grants = state.grants.filter((item) => !sameTarget(item));
		state.refusals = state.refusals.filter((item) => !sameTarget(item));
		if (granted) {
			state.grants.push({
				...(decision.activity !== undefined && {
					activity: decision.activity,
				}),
				actor,
				at: command.occurredAt,
				eventId,
				legacy: false,
				operation: decision.operation,
				purpose: decision.purpose,
				requestId: command.requestId,
				scope: command.scope,
				seq,
			});
		} else {
			state.refusals.push({
				...(decision.activity !== undefined && {
					activity: decision.activity,
				}),
				at: command.occurredAt,
				eventId,
				migratedVendorDenial: false,
				operation: decision.operation,
				purpose: decision.purpose,
				requestId: command.requestId,
				scope: command.scope,
				seq,
			});
		}
	}
};

const applyDryRunCommand = function applyDryRunCommand(
	state: DryRunState,
	command: DryRunCommand,
	seq: number
): DryRunCommandResult {
	const revision = `r${seq}`;
	const eventId = `dryrun-${command.idempotencyKey}`;
	if (command.action === 'grant') {
		applyDryRunDecisions(state, command, seq, eventId, true);
	} else if (command.action === 'refuse' || command.action === 'withdraw') {
		applyDryRunDecisions(state, command, seq, eventId, false);
	} else if (command.action === 'object') {
		const target = command.target.startsWith('operation:')
			? command.target.slice('operation:'.length)
			: command.target;
		state.objections.push({
			at: command.occurredAt,
			eventId,
			requestId: command.requestId,
			scope: command.scope,
			seq,
			target,
		});
	} else if (command.action === 'acknowledge' && command.notice) {
		state.notices.push({
			deliveredAt: command.occurredAt,
			scope: command.scope,
			version: command.notice,
			via: 'acknowledged',
		});
	} else if (command.action === 'opt-out' && command.right) {
		state.rights.push({
			eventId,
			exercisedAt: command.occurredAt,
			requestId: command.requestId,
			right: command.right,
			scope: command.scope,
			seq,
		});
	} else if (command.action === 'opt-back-in' && command.right) {
		state.rights = state.rights.filter(
			(item) => !(item.right === command.right && item.scope === command.scope)
		);
	} else if (command.action === 'signal' && command.bindings) {
		for (const binding of command.bindings) {
			state.signals.push({
				activity: binding.activity,
				firstSeenAt: command.occurredAt,
				optedBackInAt: null,
				optedBackInRevision: null,
				requestId: command.requestId,
				right: binding.right,
				scope: command.scope,
				seq,
				signal: 'gpc',
				status: 'active',
			});
		}
	}
	state.revision = revision;
	state.revisions = { ...state.revisions, [command.scope]: revision };
	return {
		effective: true,
		eventId,
		idempotencyKey: command.idempotencyKey,
		receipt: null,
		resultingRevision: revision,
		status: 'recorded',
		verification: 'verified',
		verificationReason: null,
	};
};

interface ActRejectionDetail {
	readonly code: string;
	readonly idempotencyKey: string;
}

const createDryRunStorage = function createDryRunStorage(): KeyValueStore {
	const entries = new Map<string, string>();
	return {
		getItem: (key) => entries.get(key) ?? null,
		key: (index) => [...entries.keys()][index] ?? null,
		get length() {
			return entries.size;
		},
		removeItem: (key) => {
			entries.delete(key);
		},
		setItem: (key, value) => {
			entries.set(key, value);
		},
	};
};

/**
 * Schema-3 transport for `dryRun`: fetches the project's real `/v1/consent/init`,
 * while `/state`, `/commands` and `/impressions` stay in memory and never post.
 *
 * Native dry runs drop each consent record instead of queueing it, and
 * identity calls change local state only.
 */
const createDryRunTransport = function createDryRunTransport(
	projectUrl: string
): { readonly transport: V2Transport; readonly clear: () => void } {
	const hostedTransport = createV2Transport({
		backendURL: projectUrl,
		sdkPackage: '@inth/react-native',
		sdkVersion: __INTH_MOBILE_VERSION__,
	});
	const bySubject = new Map<string, { seq: number; state: DryRunState }>();

	const entryFor = (subjectId: string) => {
		let entry = bySubject.get(subjectId);
		if (!entry) {
			entry = { seq: 0, state: emptyDryRunState() };
			bySubject.set(subjectId, entry);
		}
		return entry;
	};

	const transport: V2Transport = {
		commands(batch: DryRunBatch): Promise<DryRunCommandsResponse> {
			const entry = entryFor(batch.subjectId);
			const results: DryRunCommandResult[] = [];
			for (const command of batch.commands) {
				entry.seq += 1;
				results.push(applyDryRunCommand(entry.state, command, entry.seq));
			}
			return Promise.resolve({
				results,
				state: cloneDryRunState(entry.state),
			});
		},
		impressions: () => Promise.resolve(),
		init: (query) => hostedTransport.init(query),
		state: (request) =>
			Promise.resolve(
				cloneDryRunState(
					bySubject.get(request.subjectId)?.state ?? emptyDryRunState()
				)
			),
	};

	return {
		clear: () => {
			bySubject.clear();
		},
		transport,
	};
};

/** The resolution as the snapshot carries it: the kernel's, without the rule. */
const toResolution = function toResolution(
	resolution: KernelSnapshot['resolution'],
	sessionFailed: boolean
): ConsentSnapshot['resolution'] {
	if (resolution.status === 'matched') {
		return {
			fingerprint: resolution.fingerprints.policy,
			policyId: resolution.policyId,
			status: 'matched',
		};
	}
	if (resolution.status === 'failed') {
		return {
			fingerprint: null,
			policyId: null,
			reason: resolution.reason,
			status: 'failed',
		};
	}
	if (sessionFailed) {
		return {
			fingerprint: null,
			policyId: null,
			reason: 'transport',
			status: 'failed',
		};
	}
	return { fingerprint: null, policyId: null, status: resolution.status };
};

const toOptOut = function toOptOut(
	kernel: KernelSnapshot,
	session: ConsentSession | null | undefined
): ConsentSnapshot['optOut'] {
	if (kernel.optOut) {
		return {
			heldBy: kernel.optOut.heldBy,
			method: kernel.optOut.method,
			recordedAt: kernel.optOut.recordedAt,
			rights: [...kernel.optOut.rights],
		};
	}
	if (!session) {
		return null;
	}
	const optOut = resolveSessionOptOut(session, kernel);
	if (!optOut.optedOut) {
		return null;
	}
	return {
		heldBy: optOut.scope === 'account' ? 'person' : 'device',
		method: optOut.source === 'gpc' ? 'gpc' : 'button',
		recordedAt: optOut.at ?? kernel.evaluatedAt,
		rights: [...optOut.rights],
	};
};

const resolveNativeModel = function resolveNativeModel(
	kernel: KernelSnapshot
): ConsentSnapshot['model'] {
	if (kernel.model !== 'policies') {
		return kernel.model;
	}
	return kernel.resolution.status === 'matched'
		? kernel.policyRule.model
		: 'opt-in';
};

/**
 * The snapshot keys the native bridges add beyond the kernel wire, read from
 * the browser kernel's snapshot.
 */
const bridgeOnlyFields = function bridgeOnlyFields(
	kernel: KernelSnapshot
): Pick<ConsentSnapshot, 'refusedServices' | 'surfaceShownAt' | 'unclaimed'> {
	return {
		refusedServices: kernel.refusedServices ?? [],
		surfaceShownAt: {
			banner: kernel.surfaceShownAt?.banner ?? null,
			dialog: kernel.surfaceShownAt?.dialog ?? null,
		},
		unclaimed: kernel.unclaimed ?? null,
	};
};

/**
 * The React Native snapshot for one kernel snapshot.
 *
 * @param kernel - The kernel snapshot.
 * @param categories - Categories the surfaces list.
 * @param state - The fields this client keeps itself.
 * @param session - Underlying policies session when running on schema 3.
 * @returns The snapshot the hooks read.
 * @internal
 */
export const toNativeSnapshot = function toNativeSnapshot(
	kernel: KernelSnapshot,
	categories: readonly AllConsentNames[],
	state: ClientState,
	session?: ConsentSession | null
): ConsentSnapshot {
	const { overrides, resolution, subject } = kernel;
	const { gpc } = kernel.privacySignals;
	const sessionFailed = kernel.session?.status === 'failed';
	const mappedResolution = toResolution(resolution, sessionFailed);
	const failedReason =
		mappedResolution.status === 'failed'
			? (mappedResolution.reason ?? 'transport')
			: null;

	return {
		activeUI: kernel.activeUI,
		consentCategories: categories,
		effectivePermissions: kernel.effectivePermissions,
		error:
			failedReason === null
				? null
				: {
						code: failedReason,
						message: `Inth could not resolve the consent policy from the project (${failedReason}). Optional categories stay denied until it can.`,
					},
		evaluatedAt: kernel.evaluatedAt,
		explicitChoice: kernel.explicitChoice,
		gppString: null,
		iab: null,
		iabMarketingPurposes: null,
		location: session
			? resolveSessionLocation(
					session.view?.resolution.place.territory,
					kernel.location
				)
			: kernel.location,
		model: resolveNativeModel(kernel),
		nextDeadline: kernel.nextDeadline,
		optOut: toOptOut(kernel, session),
		overrides: {
			country: overrides.country ?? null,
			gpc: overrides.gpc ?? null,
			language:
				overrides.language ??
				kernel.translations?.language ??
				DEFAULT_NATIVE_LANGUAGE,
			region: overrides.region ?? null,
		},
		policyPending: kernel.policyPending,
		policySnapshotToken: kernel.policySnapshotToken,
		privacySignals: {
			gpc: {
				active: gpc.active,
				detected: gpc.detected,
				override: gpc.override ?? null,
			},
		},
		promptOwedSince: state.promptOwedSince,
		promptRequirement: kernel.promptRequirement,
		ready: state.ready,
		resolution: mappedResolution,
		restrictions: kernel.restrictions,
		revision: state.revision,
		// Neither native subject model carries an identity provider, so the
		// snapshot does not either.
		subject:
			subject === null
				? null
				: (Object.fromEntries(
						Object.entries(subject).filter(
							([key]) => key !== 'identityProvider'
						)
					) as unknown as ConsentSnapshot['subject']),
		translations: kernel.translations,
		...bridgeOnlyFields(kernel),
	};
};

/** A failed commit, in the shape the native cores report one. */
const refusedCommit = function refusedCommit(
	reason: NonNullable<CommitResult['reason']>,
	snapshot: ConsentSnapshot,
	detail?: string
): CommitResult {
	const result: CommitResult = {
		confirmed: [],
		delivered: false,
		ok: false,
		queued: false,
		reason,
		revision: null,
		subjectId: snapshot.subject?.subjectId ?? null,
	};
	return detail === undefined ? result : { ...result, detail };
};

/** The rejection for the App Tracking Transparency request, which web lacks. */
const trackingUnsupported = function trackingUnsupported(): Error {
	return Object.assign(
		new Error(
			'Inth: App Tracking Transparency is an iOS prompt, and a web build has nothing to ask. Consent alone decides tracking on web.'
		),
		{ code: 'INTH_TRACKING_UNSUPPORTED' }
	);
};

/**
 * The save input for a commit intent, or `null` for an intent the web engine
 * cannot honour as written.
 */
const saveInputFor = function saveInputFor(
	intent: CommitIntent
): 'all' | 'none' | Partial<Record<OptionalConsentCategory, boolean>> | null {
	// As the native decoders do, refuse any key the action does not take, so a
	// malformed intent such as `consents` on `all` is never widened.
	const allowed =
		intent.action === 'explicit'
			? ['action', 'consents', 'revision']
			: ['action'];
	if (Object.keys(intent).some((key) => !allowed.includes(key))) {
		return null;
	}
	if (intent.action === 'all') {
		return 'all';
	}
	if (intent.action === 'necessary') {
		return 'none';
	}
	if (intent.action !== 'explicit') {
		return null;
	}
	// Exactly the categories the subject touched, as on native, so a partial
	// save cannot renew a receipt nobody looked at.
	if (
		typeof intent.consents !== 'object' ||
		intent.consents === null ||
		Array.isArray(intent.consents)
	) {
		return null;
	}
	const picked: Partial<Record<OptionalConsentCategory, boolean>> = {};
	for (const [key, value] of Object.entries(intent.consents)) {
		if (
			!(OPTIONAL_CONSENT_CATEGORIES as readonly string[]).includes(key) ||
			typeof value !== 'boolean'
		) {
			return null;
		}
		picked[key as OptionalConsentCategory] = value;
	}
	return picked;
};

/** What an intent the decoder refused carries for diagnostics. */
const intentDetail = (intent: unknown): string =>
	String(JSON.stringify(intent)).slice(0, 200);

/**
 * The refusal an intent earns before anything is saved, or null to go ahead.
 *
 * @param intent - What the caller passed, which untyped callers can get wrong.
 * @param current - The snapshot the intent is checked against.
 * @returns The refusal, or null.
 */
const intentRefusal = function intentRefusal(
	intent: CommitIntent,
	current: ConsentSnapshot
): CommitResult | null {
	// Refuse a non-object like the bridge decoders do, rather than throw.
	if (typeof intent !== 'object' || intent === null) {
		return refusedCommit('invalid-intent', current, intentDetail(intent));
	}
	if (intent.action === 'iab') {
		return refusedCommit(
			'iab-unavailable',
			current,
			'IAB TCF runs in the native cores. The web client records category consent only.'
		);
	}
	if (
		intent.action === 'explicit' &&
		intent.revision !== undefined &&
		intent.revision !== current.revision
	) {
		return refusedCommit('concurrent-change', current);
	}
	return null;
};

const buildWebRuntimeOptions = function buildWebRuntimeOptions(params: {
	options: WebConsentOptions;
	projectUrl: string;
	property: string | undefined;
	mode: ProviderTransportFactory | undefined;
	dryRunTransport: V2Transport | undefined;
	onActRejected: (detail: ActRejectionDetail) => void;
	onIdentityTokenExpired: () =>
		| Promise<string | null | undefined>
		| string
		| null
		| undefined;
}): ConsentRuntimeOptions & { projectUrl: string } {
	const {
		dryRunTransport,
		mode,
		onActRejected,
		onIdentityTokenExpired,
		options,
		projectUrl,
		property,
	} = params;
	const transportOptions =
		mode === undefined
			? {
					contract: policies({
						backendURL: projectUrl,
						...(property !== undefined && { property }),
						onDiagnostic: (code, detail) => {
							if (
								code === 'act-rejected' &&
								typeof detail === 'object' &&
								detail !== null &&
								'code' in detail &&
								'idempotencyKey' in detail &&
								typeof detail.code === 'string' &&
								typeof detail.idempotencyKey === 'string'
							) {
								onActRejected({
									code: detail.code,
									idempotencyKey: detail.idempotencyKey,
								});
							}
						},
						onIdentityTokenExpired,
						...(dryRunTransport !== undefined && {
							cookie: null,
							indexedDB: null,
							locks: null,
							storage: createDryRunStorage(),
							storageEvents: null,
							writeV3Projection: false,
						}),
						transport:
							dryRunTransport ??
							createV2Transport({
								backendURL: projectUrl,
								sdkPackage: '@inth/react-native',
								sdkVersion: __INTH_MOBILE_VERSION__,
							}),
					}),
				}
			: { mode };
	return {
		consentCategories:
			options.consentCategories === null ||
			options.consentCategories === undefined
				? undefined
				: [...options.consentCategories],
		...transportOptions,
		...(dryRunTransport !== undefined && {
			persistence: { skipHydration: true, sync: false },
		}),
		projectUrl,
		// A decision input from the first request on, so /init resolves the
		// policy for a GPC visitor; the kernel derives the signal from it.
		...(options.forceGPC === true && { overrides: { gpc: true } }),
		pkg: '@inth/react-native',
		// A native app does not restart when consent is withdrawn, so neither
		// does the page: consumers hear the change through the client.
		reloadOnConsentRevoked: false,
	};
};

const sessionConfirmedCategories = function sessionConfirmedCategories(
	kernel: KernelSnapshot,
	input: 'all' | 'none' | Partial<Record<OptionalConsentCategory, boolean>>
): OptionalConsentCategory[] {
	if (input === 'all' || input === 'none') {
		return kernel.policyRule.scope.filter((category) =>
			(OPTIONAL_CONSENT_CATEGORIES as readonly string[]).includes(category)
		);
	}
	return Object.keys(input) as OptionalConsentCategory[];
};

const commitRevisionOf = function commitRevisionOf(
	before: number,
	produced: number,
	after: number
): number | null {
	if (produced !== before) {
		return produced;
	}
	return after === before ? null : after;
};

const failedSessionCommit = function failedSessionCommit(params: {
	current: ConsentSnapshot;
	session: ConsentSession;
	after: ConsentSnapshot;
	savedError: Error | undefined;
	intent: CommitIntent;
}): CommitResult {
	const { after, current, intent, savedError, session } = params;
	if (current.resolution.status !== 'matched' || session.status !== 'ready') {
		return refusedCommit('policy-pending', after);
	}
	return refusedCommit(
		'invalid-intent',
		after,
		savedError?.message ?? intentDetail(intent)
	);
};

const finishSessionCommit = async function finishSessionCommit(params: {
	session: ConsentSession;
	ownKeys: ReadonlySet<string>;
	confirmed: readonly OptionalConsentCategory[];
	rejectedActs: readonly ActRejectionDetail[];
	savedSubjectId: string | undefined;
	dryRun: boolean;
	currentRevision: number;
	producedRevision: number;
	read: () => ConsentSnapshot;
}): Promise<CommitResult> {
	const {
		confirmed,
		currentRevision,
		dryRun,
		ownKeys,
		producedRevision,
		read,
		rejectedActs,
		savedSubjectId,
		session,
	} = params;
	let delivered = false;
	let queued = false;
	if (confirmed.length > 0) {
		try {
			await session.flush();
		} catch {
			// Undelivered acts stay queued in the session outbox for retry.
		}
		if (rejectedActs.length > 0) {
			const finalSnapshot = read();
			const [first] = rejectedActs;
			return refusedCommit(
				first?.code === 'stale-view' ? 'concurrent-change' : 'invalid-intent',
				finalSnapshot,
				first?.code
			);
		}
		queued = session.outbox
			.open()
			.some((act) => ownKeys.has(act.command.idempotencyKey));
		delivered = !dryRun && !queued;
	}
	const finalSnapshot = read();
	return {
		confirmed: [...confirmed],
		delivered,
		ok: true,
		queued,
		revision: commitRevisionOf(
			currentRevision,
			producedRevision,
			finalSnapshot.revision
		),
		subjectId: savedSubjectId ?? finalSnapshot.subject?.subjectId ?? null,
	};
};

const finishLegacyCommit = function finishLegacyCommit(params: {
	saved: Awaited<ReturnType<ConsentRuntime['kernel']['commands']['save']>>;
	dryRun: boolean;
	current: ConsentSnapshot;
	produced: ConsentSnapshot;
	after: ConsentSnapshot;
}): CommitResult {
	const { after, current, dryRun, produced, saved } = params;
	return {
		confirmed: [...(saved.confirmed ?? [])],
		// The transport's answer. A dry run sends nothing; a policy with the
		// none model, or a save that confirms no category, records nothing to
		// send even though core answers ok; and a save the network refused
		// waits in the engine's queue and is retried.
		delivered:
			saved.ok &&
			!dryRun &&
			current.model !== 'none' &&
			(saved.confirmed?.length ?? 0) > 0,
		ok: true,
		queued: !saved.ok,
		// null when the save changed nothing, such as under the none model.
		revision: produced.revision === current.revision ? null : produced.revision,
		subjectId: saved.subjectId ?? after.subject?.subjectId ?? null,
	};
};

/**
 * Build the web consent client.
 *
 * Nothing touches the browser until the first subscriber or the first action.
 * The server render of a statically rendered Expo Router page and the first
 * client render then read the same not-ready snapshot, so hydration matches,
 * and storage and `/init` are read right after.
 *
 * @param options - The project URL and the other plugin values.
 * @param dependencies - Test seams.
 * @returns A client. Call {@link ConsentClient.dispose} to stop the engine.
 * @throws {ProjectUrlError} When `projectUrl` breaks the project URL rule.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure holds the client state, as `createConsentClient` does on native.
export const createWebConsentClient = function createWebConsentClient(
	options: WebConsentOptions,
	dependencies: WebConsentClientDependencies = {}
): ConsentClient {
	const production = dependencies.production ?? isProduction();
	const dryRun = options.dryRun === true;
	const projectUrl = normalizeProjectUrl(options.projectUrl, {
		relaxed: dryRun,
	});
	// The native cores trim and lowercase the property, so the same app names
	// one property everywhere.
	const property = options.property?.trim().toLowerCase() || undefined;

	const bootstrap: BootstrapPayload = {
		commitRevision: true,
		// Read before the engine loads storage, so it cannot know yet. The web
		// docs tell apps to wait for a ready snapshot instead.
		hasStoredSnapshot: false,
		maxSupportedProtocolVersion: MAX_SUPPORTED_PROTOCOL_VERSION,
		minSupportedProtocolVersion: MIN_SUPPORTED_PROTOCOL_VERSION,
		nativeSdkVersion: 'web',
		// No native consent screens: the app draws its consent UI in JavaScript.
		nativeUI: false,
		protocolVersion: PROTOCOL_VERSION,
		// There is no native handshake. The browser engine assigns the subject
		// id when it reads storage, and `snapshot.subject` carries it.
		subjectId: null,
	};

	// A production bundle refuses dryRun, as a native release build does: no
	// engine starts and every read answers deny-all.
	const refused = dryRun && production;
	if (refused) {
		// oxlint-disable-next-line no-console -- A consent engine that never starts must be visible in every build.
		console.error(
			`Inth: dryRun is on in a production web bundle, so Inth did not start and every optional category is denied (${WEB_CONFIGURATION_DRY_RUN_CODE}). Remove dryRun, or leave its environment variable unset, before you build a release.`
		);
	}

	const actRejectionListeners = new Set<(detail: ActRejectionDetail) => void>();
	let identityTokenExpiredHandler: IdentityTokenExpiredHandler | null = null;
	let sessionSaveQueue: Promise<void> = Promise.resolve();
	const dryRunHandle =
		!refused && dependencies.mode === undefined && dryRun
			? createDryRunTransport(projectUrl)
			: null;
	const runtime: ConsentRuntime | null = refused
		? null
		: createConsentRuntime(
				buildWebRuntimeOptions({
					dryRunTransport: dryRunHandle?.transport,
					mode: dependencies.mode,
					onActRejected: (detail) => {
						for (const listener of actRejectionListeners) {
							listener(detail);
						}
					},
					onIdentityTokenExpired: () => {
						const handler = identityTokenExpiredHandler;
						return handler === null ? null : handler();
					},
					options,
					projectUrl,
					property,
				})
			);
	// As on native, a category an integration registers counts as declared.
	const declareRegisteredCategories = (): void => {
		const registered = registeredConsentCategories();
		if (registered.length > 0) {
			runtime?.kernel.set.consentCategories([
				...(options.consentCategories ?? []),
				...registered,
			]);
		}
	};

	const subscribers = new Set<Subscriber<unknown>>();
	const trackingSubscribers = new Set<() => void>();
	/** Set in the disposed state's handler, which needs `api` from below. */
	const teardown: { run: () => void } = { run: () => undefined };
	const lifecycle = runFSM(webLifecycle, {
		disposed: () => {
			teardown.run();
		},
	});

	let revision = 0;
	let ready = false;
	let promptOwedSince: number | null = null;
	let mappedFrom: KernelSnapshot | null = null;
	const unstarted = denyAllSnapshot(
		refused
			? `dryRun is on in a production web bundle, so Inth did not start (${WEB_CONFIGURATION_DRY_RUN_CODE}).`
			: 'The web consent engine has not started yet.'
	);
	let snapshot: ConsentSnapshot = refused
		? {
				...unstarted,
				error: {
					code: WEB_CONFIGURATION_DRY_RUN_CODE,
					message: unstarted.error?.message ?? '',
				},
			}
		: unstarted;

	/** The snapshot for the kernel's current state, rebuilt only when it moved. */
	const read = function read(): ConsentSnapshot {
		// A disposed engine is not read again: the last snapshot is what it left.
		if (runtime === null || lifecycle.matches('disposed')) {
			return snapshot;
		}
		const kernel = runtime.kernel.getSnapshot();
		// `ready` latches once storage was read and either a policy resolved or
		// storage held a decision: when a native core is ready after hydration.
		const nextReady =
			ready ||
			(runtime.started &&
				(!kernel.policyPending ||
					kernel.explicitChoice !== null ||
					kernel.noticeDismissal !== null ||
					kernel.optOut !== null));
		if (kernel === mappedFrom && nextReady === ready) {
			return snapshot;
		}
		const previous = snapshot;
		mappedFrom = kernel;
		ready = nextReady;
		revision += 1;
		const next = toNativeSnapshot(
			kernel,
			runtime.consentCategories,
			{
				promptOwedSince,
				ready,
				revision,
			},
			getKernelSession(runtime.kernel)
		);
		// The revision at which the prompt owed now became owed, so a new owed
		// prompt can be told from one already shown. As in both cores, the same
		// requirement under the same policy keeps its value; anything else owed
		// starts again.
		if (!isPromptOwed(next)) {
			promptOwedSince = null;
		} else if (
			!isPromptOwed(previous) ||
			promptOwedSince === null ||
			!isSamePrompt(previous, next)
		) {
			promptOwedSince = revision;
		}
		snapshot =
			next.promptOwedSince === promptOwedSince
				? next
				: { ...next, promptOwedSince };
		return snapshot;
	};

	/** Tell each subscriber whose slice moved, and only those. */
	const notify = function notify(): void {
		if (lifecycle.matches('disposed')) {
			return;
		}
		const current = read();
		for (const subscriber of [...subscribers]) {
			const value = subscriber.selector(current);
			if (subscriber.equals(subscriber.value, value)) {
				continue;
			}
			subscriber.value = value;
			subscriber.onStoreChange();
		}
	};

	const stopKernel =
		runtime?.kernel.subscribe(notify) ?? ((): void => undefined);

	/** Start the engine: storage, `/init` and the debug handle. Idempotent. */
	const start = function start(): void {
		if (runtime === null || !lifecycle.matches('idle')) {
			return;
		}
		runtime.start();
		// A start with no `document`, a server render, does nothing, and the
		// snapshot stays the not-ready one, so the next call tries again.
		if (runtime.started) {
			lifecycle.send({ type: 'started' });
		}
		notify();
	};

	const subscribeInternal = function subscribeInternal<ResultType>(
		selector: SnapshotSelector<ResultType>,
		onStoreChange: () => void,
		equals: SnapshotEquality<ResultType> = Object.is
	): () => void {
		if (lifecycle.matches('disposed')) {
			// Nothing reaches a disposed client, so nothing would call it.
			return () => undefined;
		}
		const subscriber: Subscriber<ResultType> = {
			equals,
			onStoreChange,
			selector,
			value: selector(read()),
		};
		subscribers.add(subscriber as Subscriber<unknown>);
		return () => {
			subscribers.delete(subscriber as Subscriber<unknown>);
		};
	};

	const commitSession = async function commitSession(
		session: ConsentSession,
		input: 'all' | 'none' | Partial<Record<OptionalConsentCategory, boolean>>,
		current: ConsentSnapshot,
		intent: CommitIntent
	): Promise<CommitResult> {
		if (current.model === 'none') {
			return {
				confirmed: [],
				delivered: false,
				ok: true,
				queued: false,
				revision: null,
				subjectId: current.subject?.subjectId ?? null,
			};
		}
		if (runtime === null) {
			return refusedCommit('not-bootstrapped', current);
		}
		const ownKeys = new Set<string>();
		const rejectedActs: ActRejectionDetail[] = [];
		let beforeKeys: ReadonlySet<string> | null = null;
		let saveFinished = false;
		const onActRejected = (detail: ActRejectionDetail): void => {
			if (saveFinished) {
				if (ownKeys.has(detail.idempotencyKey)) {
					rejectedActs.push(detail);
				}
				return;
			}
			if (beforeKeys !== null && !beforeKeys.has(detail.idempotencyKey)) {
				ownKeys.add(detail.idempotencyKey);
				rejectedActs.push(detail);
			}
		};
		actRejectionListeners.add(onActRejected);
		try {
			// Serialize `commands.save()` + outbox key capture so concurrent
			// commits claim only their own acts while network flushes can overlap.
			const previousSave = sessionSaveQueue;
			let releaseSave = (): void => undefined;
			sessionSaveQueue = new Promise<void>((resolve) => {
				releaseSave = resolve;
			});
			await previousSave;
			let beforeSaveRevision: number;
			let confirmed: OptionalConsentCategory[];
			let produced: ConsentSnapshot;
			let saved: Awaited<
				ReturnType<ConsentRuntime['kernel']['commands']['save']>
			>;
			try {
				if (lifecycle.matches('disposed')) {
					return refusedCommit('not-bootstrapped', read());
				}
				beforeSaveRevision = read().revision;
				confirmed = sessionConfirmedCategories(
					runtime.kernel.getSnapshot(),
					input
				);
				beforeKeys = new Set(
					session.outbox.all().map((act) => act.command.idempotencyKey)
				);
				// Core applies the local change before its first await, so the snapshot
				// read right after the call is the one this action produced; reading it
				// after the network wait could pick up another change.
				const pending = runtime.kernel.commands.save(input);
				produced = read();
				saved = await pending;
				for (const act of session.outbox.all()) {
					const key = act.command.idempotencyKey;
					if (!beforeKeys.has(key)) {
						ownKeys.add(key);
					}
				}
				saveFinished = true;
			} finally {
				releaseSave();
			}
			const after = read();
			if (saved.issues !== undefined && saved.issues.length > 0) {
				return refusedCommit('invalid-intent', after, intentDetail(intent));
			}
			if (!saved.ok) {
				return failedSessionCommit({
					after,
					current,
					intent,
					savedError: saved.error,
					session,
				});
			}
			return await finishSessionCommit({
				confirmed,
				currentRevision: beforeSaveRevision,
				dryRun,
				ownKeys,
				producedRevision: produced.revision,
				read,
				rejectedActs,
				savedSubjectId: saved.subjectId,
				session,
			});
		} finally {
			actRejectionListeners.delete(onActRejected);
		}
	};

	const commit = async function commit(
		intent: CommitIntent
	): Promise<CommitResult> {
		start();
		const current = read();
		if (runtime === null || lifecycle.matches('disposed')) {
			return refusedCommit('not-bootstrapped', current);
		}
		if (current.policyPending) {
			return refusedCommit('policy-pending', current);
		}
		const refusal = intentRefusal(intent, current);
		if (refusal !== null) {
			return refusal;
		}
		const input = saveInputFor(intent);
		if (input === null) {
			return refusedCommit('invalid-intent', current, intentDetail(intent));
		}
		const session = getKernelSession(runtime.kernel);
		if (session !== null) {
			return await commitSession(session, input, current, intent);
		}
		// Core applies the local change before its first await, so the snapshot
		// read right after the call is the one this action produced; reading it
		// after the network wait could pick up another change.
		const pending = runtime.kernel.commands.save(input);
		const produced = read();
		const saved = await pending;
		const after = read();
		if (saved.issues !== undefined && saved.issues.length > 0) {
			return refusedCommit('invalid-intent', after, intentDetail(intent));
		}
		return finishLegacyCommit({
			after,
			current,
			dryRun,
			produced,
			saved,
		});
	};

	const setOverrides = async function setOverrides(
		overrides: NativeOverridesInput
	): Promise<void> {
		start();
		if (runtime === null || lifecycle.matches('disposed')) {
			return;
		}
		// `null` clears a value, as on native; an omitted key keeps it.
		const next: Parameters<ConsentRuntime['setOverrides']>[0] = {};
		if ('country' in overrides) {
			next.country = overrides.country ?? undefined;
		}
		if ('region' in overrides) {
			next.region = overrides.region ?? undefined;
		}
		// forceGPC is configuration, not an override the app owns: clearing the
		// app's GPC override falls back to it, as native keeps it as a signal.
		if ('gpc' in overrides) {
			next.gpc =
				overrides.gpc ?? (options.forceGPC === true ? true : undefined);
		}
		if (overrides.language !== undefined) {
			next.language = overrides.language;
		}
		runtime.setOverrides(next);
		await runtime.reinit();
	};

	let stopWatching = (): void => undefined;
	let warnedLogout = false;
	teardown.run = () => {
		// The disposed state owns nothing: the engine, its subscription, every
		// subscriber and watcher, and the per-client work registered on `api`.
		stopWatching();
		stopKernel();
		subscribers.clear();
		trackingSubscribers.clear();
		actRejectionListeners.clear();
		identityTokenExpiredHandler = null;
		runtime?.dispose();
		// oxlint-disable-next-line no-use-before-define -- Runs on dispose, after `api` exists.
		runClientDisposeHooks(api);
	};

	/**
	 * Forward one kernel event to a listener, with this client's snapshot in place
	 * of the kernel's, as the native client does.
	 */
	const onKernelEvent = function onKernelEvent<
		Type extends 'choice:recorded' | 'permissions:changed' | 'surface:shown',
	>(type: Type, listener: (event: never) => void): () => void {
		if (runtime === null || lifecycle.matches('disposed')) {
			return () => undefined;
		}
		return runtime.kernel.events.on(type, (event) => {
			const {
				type: _type,
				snapshot: _snapshot,
				...fields
			} = event as {
				readonly type: string;
				readonly snapshot: unknown;
			};
			(listener as (value: unknown) => void)({ ...fields, snapshot: read() });
		});
	};

	const api: ConsentClient = {
		bootstrap,
		commit,
		decision: (category: AllConsentNames) => categoryDecision(read(), category),
		dismissNotice: (): void => {
			start();
			if (lifecycle.matches('started')) {
				void runtime?.kernel.commands.dismissNotice();
			}
		},
		dispose: (): void => {
			lifecycle.send({ type: 'dispose' });
		},
		getCodeVendors: (): readonly CodeVendor[] => [],
		getOptOutState: (): OptOutState => {
			if (runtime === null || lifecycle.matches('disposed')) {
				return EMPTY_OPT_OUT_STATE;
			}
			return resolveSessionOptOut(
				getKernelSession(runtime.kernel) as ConsentSession | null,
				runtime.kernel.getSnapshot()
			) as OptOutState;
		},
		getSnapshot: read,
		getTrackingAnsweredAt: () => null,
		getTrackingAuthorization: (): TrackingAuthorization => 'unsupported',
		// The WebView bridge carries native consent into a page. On web the app
		// and the page run in one browser, so there is nothing to carry.
		getWebViewConsent: () => null,
		has: (target: HasTarget): boolean => {
			if (runtime === null || lifecycle.matches('disposed')) {
				return false;
			}
			return hasIn(runtime.kernel.getSnapshot(), target, Date.now());
		},
		identify: async (
			externalId: string,
			identityToken?: string | null,
			identityProvider?: string | null
		): Promise<void> => {
			start();
			if (!lifecycle.matches('started')) {
				return;
			}
			await runtime?.identify({
				externalId,
				...(identityToken !== undefined &&
					identityToken !== null && { identityToken }),
				...(identityProvider !== undefined &&
					identityProvider !== null &&
					identityProvider.length > 0 && { identityProvider }),
			});
		},
		isAdTechProviderAllowed: (): boolean => false,
		isAllowed: (category: AllConsentNames) =>
			isCategoryAllowed(read(), category),
		isIABAllowed: (): boolean => false,
		isReady: () => isSnapshotReady(read()),
		isTrackingAllowed: (category: AllConsentNames): boolean =>
			category === 'necessary' ||
			isTrackingPermitted(categoryDecision(read(), category), 'unsupported'),
		logout: (): Promise<void> => {
			// The browser engine cannot detach an external id: it stays linked
			// until the page reloads. Consent stays with the Inth subject id.
			if (!warnedLogout && !production) {
				warnedLogout = true;
				console.warn(
					'Inth: logout() changes nothing on web. The browser engine keeps the external id linked until the page reloads. Call reset() to drop the consent records on a shared device.'
				);
			}
			return Promise.resolve();
		},
		onChoiceRecorded: (listener) => onKernelEvent('choice:recorded', listener),
		onPermissionsChanged: (listener) =>
			onKernelEvent('permissions:changed', listener),
		onSurfaceShown: (listener) => onKernelEvent('surface:shown', listener),
		optIn: async (request: OptOutRequest = {}): Promise<OptInResult> => {
			start();
			if (runtime === null || !lifecycle.matches('started')) {
				return { ok: false, reason: 'not-opted-out' };
			}
			const result = await runtime.kernel.commands.optIn({
				uiSource: request.uiSource,
			});
			notify();
			return result.ok ? { ok: true, optOut: null } : result;
		},
		optOut: async (request: OptOutRequest = {}): Promise<OptOutResult> => {
			start();
			if (runtime === null || !lifecycle.matches('started')) {
				return { ok: false, reason: 'not-available' };
			}
			const result = await runtime.kernel.commands.optOut({
				uiSource: request.uiSource,
			});
			notify();
			return result.ok
				? { changed: result.changed, ok: true, optOut: result.optOut }
				: result;
		},
		refresh: async (): Promise<void> => {
			start();
			if (lifecycle.matches('started')) {
				await runtime?.reinit();
			}
		},
		refreshTrackingAuthorization: (): TrackingAuthorization => 'unsupported',
		registerConsentCategories: (
			categories: readonly AllConsentNames[]
		): void => {
			noteRegisteredConsentCategories(categories);
			declareRegisteredCategories();
		},
		requestTracking: (): Promise<TrackingRequestPayload> =>
			Promise.reject(trackingUnsupported()),
		requestTrackingAuthorization: (): Promise<TrackingAuthorization> =>
			Promise.reject(trackingUnsupported()),
		reset: async (): Promise<void> => {
			start();
			if (!lifecycle.matches('started')) {
				return;
			}
			const session = runtime ? getKernelSession(runtime.kernel) : null;
			if (session !== null) {
				dryRunHandle?.clear();
				await session.clear();
				notify();
				return;
			}
			runtime?.clearRecords();
		},
		saveCodeVendors: (): Promise<boolean> => Promise.resolve(false),
		setAge: (age: SiteAge): Promise<void> => {
			start();
			runtime?.kernel.set.age?.(age);
			notify();
			return Promise.resolve();
		},
		setOnIdentityTokenExpired: (
			handler: IdentityTokenExpiredHandler | null
		): (() => void) => {
			if (lifecycle.matches('disposed')) {
				return () => undefined;
			}
			identityTokenExpiredHandler = handler;
			return () => {
				if (identityTokenExpiredHandler === handler && handler !== null) {
					identityTokenExpiredHandler = null;
				}
			};
		},
		setOverrides,
		subscribe: <ResultType>(
			selector: SnapshotSelector<ResultType>,
			onStoreChange: () => void,
			equals?: SnapshotEquality<ResultType>
		): (() => void) => {
			const unsubscribe = subscribeInternal(selector, onStoreChange, equals);
			// The first subscriber comes from the first committed render, after
			// hydration, so starting now arrives as an update.
			start();
			return unsubscribe;
		},
		subscribeTracking: (onTrackingChange: () => void): (() => void) => {
			// `unsupported` for the life of the page: nothing moves it.
			trackingSubscribers.add(onTrackingChange);
			return () => {
				trackingSubscribers.delete(onTrackingChange);
			};
		},
	};

	// Categories registered before this client existed.
	declareRegisteredCategories();

	// Web has no stock native screens, so nothing else collects consent: say
	// when an owed prompt has no surface, as a `nativeUI: false` build does.
	// Watching does not start the engine; the first real subscriber does.
	if (runtime !== null) {
		// Surfaces claim the prompt on `api`, so the watcher keys its count on
		// `api` while reading through a view that does not start the engine.
		stopWatching = watchWithoutNativeUI(
			{ getSnapshot: read, subscribe: subscribeInternal },
			production,
			api
		);
	}

	return api;
};
