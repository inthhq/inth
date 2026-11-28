/**
 * The consent runtime: a kernel plus every opt-in module, wired, with a
 * lifecycle hosts drive and do not re-derive.
 *
 * - `start()` mounts the modules, then runs `init()` or adopts a resolved
 *   prefetch; `dispose()` undoes it in reverse, the kernel last.
 * - `clearRecords()` is the one clear sequence.
 * - `setLanguage()` switches copy and asks the backend again.
 *
 * The modules come in through {@link ConsentRuntimeModules}. Options are
 * read when they are used, not copied at construction, so the provider
 * runtime (`provider-runtime.ts`) can hand in a live view of a component's
 * props and stop and start the runtime around the same kernel. A host that
 * configures once never loads that code.
 */
import type { UserConsent } from '@inth/sdk-schema/types';

import type { HydrationRecords, KernelUser } from '../consent-kernel.model';
import { displayedCategories } from '../consent/consent-types';
import type { AllConsentNames } from '../consent/consent-types';
import { clearKernelRecords } from '../kernel/clear-records.model';
import type { InternalKernel } from '../kernel/kernel-internals.model';
import { hostExperiment, startExperiment } from '../libs/experiment';
import { extractConsentNamesFromCondition } from '../libs/has';
import { removeLegacySubjectId } from '../libs/legacy-subject-id.store';
import { storageFor } from '../libs/storage-for';
import { generateUuidV7 } from '../libs/subject-uuid.model';
import type { IframeBlockerHandle } from '../modules/iframe-blocker/iframe-blocker.model';
import { holdNetworkRequests, NOT_HELD } from '../modules/network-blocker/hold';
import type { NetworkHold } from '../modules/network-blocker/hold';
import type { PersistenceHandle } from '../modules/persistence/persistence.model';
import type { ScriptLoaderHandle } from '../modules/script-loader/script-loader.model';
import { resolveWindowDebugMode } from '../modules/window-debug';
import { watchPendingOptOutConfirmation } from '../surface-actions/opt-out-reload';
import { withCachedScriptRegistry } from './cached-script-registry';
import type {
	ConsentRuntime,
	ConsentRuntimeIABHandle,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
} from './consent-runtime.model';
import {
	createJourneyController,
	withJourney,
} from './create-journey-controller';
import {
	createRuntimeKernel,
	hasResolvedPrefetch,
	normalizeKernelUser,
	requireTransportFactory,
} from './create-runtime-kernel';
import { afterModuleLoaded } from './lazy-runtime-module';
import { mountRuntimeGPP } from './mount-runtime-gpp';
import {
	rememberScriptRegistry,
	remoteScripts,
	scriptRegistry,
} from './script-registry';
import { createUserConsentSyncController } from './user-consent-sync';
import {
	stringifyRuntimeError,
	wireRuntimeCallbacks,
} from './wire-runtime-callbacks';

/** What the provider runtime needs beyond the public interface. @internal */
export interface AssembledRuntime {
	/**
	 * Send the requests held for a runtime parked before it ran: a disabled
	 * provider grants every category, so nothing waits for its blocker.
	 * `start()` holds again until its blocker takes over.
	 */
	releaseHold: () => void;
	/**
	 * Continue the consent journey a streamed prefetch started. See
	 * `JourneyController.adopt`.
	 */
	adoptJourney: (id: string | null | undefined) => void;
	/**
	 * Monotonic identity epoch bumped on real user change/sign-out,
	 * `userConsent: null`, `clearRecords()`, and `dispose()`.
	 */
	getIdentityEpoch: () => number;
	/**
	 * Atomically update the user, drop any mismatched account layer, optionally
	 * arm/release `userConsentPending` or apply a resolved `userConsent` in one
	 * kernel commit, and bump the identity epoch whenever `externalId` changes
	 * or `userConsent` is `null`.
	 */
	setUser: (
		user: KernelUser | null,
		options?: {
			readonly pending?: boolean;
			readonly userConsent?: UserConsent | null;
		}
	) => void;
	runtime: ConsentRuntime;
	/**
	 * Unmount every module and `window.__inthDebug` and detach callbacks, keeping
	 * the kernel and its records. `start()` mounts them again, then adopts
	 * the prefetch at the current clock or runs `init()`.
	 */
	stop: () => void;
}

/**
 * Whether a prefetch's records seed the kernel in place of storage.
 *
 * Records a server read from the request cookie are the seed: persistence
 * then applies only newer stored denials over them. A prefetch that names
 * nothing but a subject (a `/v1/consent/init` answer's `subjectId`) read no records,
 * so storage hydrates the kernel as it would without a prefetch.
 */
const isRecordSeed = function isRecordSeed(
	records: HydrationRecords | undefined
): boolean {
	return Boolean(
		records && Object.keys(records).some((key) => key !== 'subject')
	);
};

/**
 * Build a runtime from options and module factories.
 *
 * @param options - The runtime configuration, read when used.
 * @returns The runtime and its `stop()`.
 * @throws {Error} When the options select no transport factory.
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle: construct, start, stop, dispose.
export const assembleConsentRuntime = function assembleConsentRuntime(
	options: ConsentRuntimeOptions,
	modules: ConsentRuntimeModules
): AssembledRuntime {
	const { consentSource } = options;
	const enabled = options.enabled ?? true;
	const mountsPersistence = (): boolean =>
		enabled && !consentSource && options.persistence !== false;
	const experiment = hostExperiment(options.experiment, options.prefetch);
	const journey = createJourneyController({
		// A server state that says the page has no journey wins.
		option: options.prefetch?.journey === null ? false : options.journey,
		serverId: options.prefetch?.journey?.id,
	});
	const mode = requireTransportFactory(options, modules.hostedMode);
	const readCached = modules.readCachedScriptRegistry;
	const kernel: InternalKernel = createRuntimeKernel(
		options,
		(transport) => {
			const withJourneyId = withJourney(transport, journey);
			// Read when an answer arrives, once `kernel` is set: a list the
			// runtime already holds is the one to keep.
			return readCached
				? withCachedScriptRegistry(withJourneyId, () =>
						kernel.getSnapshot().scriptRegistry ? undefined : readCached()
					)
				: withJourneyId;
		},
		mode
	);
	// `start()` installs the blocker, often after the host rendered its
	// children. Hold matching requests until then; the blocker takes over this
	// runtime's hold and replays them. A runtime disposed before it started
	// ends its hold itself, failing what it held closed. Either way, other
	// callers' holds stay in place.
	const holdRequests = (): NetworkHold | null =>
		enabled &&
		options.networkBlocker &&
		options.networkBlocker.enabled !== false
			? holdNetworkRequests(options.networkBlocker.rules)
			: null;
	let hold = holdRequests();

	let iabHandle: ConsentRuntimeIABHandle | null = null;
	let iframeBlocker: IframeBlockerHandle | null = null;
	let persistenceHandle: PersistenceHandle | null = null;
	let started = false;
	let disposed = false;
	let adopted = false;

	const iabListeners = new Set<() => void>();
	const emitIAB = function emitIAB(handle: ConsentRuntimeIABHandle | null) {
		iabHandle = handle;
		for (const listener of iabListeners) {
			listener();
		}
	};

	// Attached at construction, so they hear events from the first `start()`.
	const wire = (): (() => void)[] => [
		wireRuntimeCallbacks({
			callbacks: options.callbacks,
			kernel,
		}),
		modules.watchRevocationReload({
			getOnBeforeReload: () =>
				options.callbacks?.onBeforeConsentRevocationReload,
			isEnabled: () =>
				options.reloadOnConsentRevoked !== false &&
				(mountsPersistence() || Boolean(enabled && consentSource)),
			kernel,
		}),
		// Vendors the backend declares arrive with init. Their categories
		// become selectable the same way a code-declared vendor's do at
		// construction.
		kernel.events.on('init:applied', ({ snapshot }) => {
			const declared = snapshot.vendors?.declared ?? [];
			if (declared.length > 0) {
				kernel.set.registerConsentCategories(
					declared.flatMap((vendor) =>
						extractConsentNamesFromCondition(vendor.category)
					)
				);
			}
		}),
	];
	// Teardown runs in reverse push order, so the wiring, pushed first, is
	// detached after every module that reads from the kernel.
	let disposers: (() => void)[] = wire();

	const runInit = async function runInit(): Promise<void> {
		if (disposed || consentSource || !enabled) {
			return;
		}
		await kernel.commands.init();
	};

	let identityEpoch = 0;
	const getIdentityEpoch = (): number => identityEpoch;
	// Value of `userConsent` in force when `records:cleared`, imperative
	// `syncUserConsent(null)`, or a `null`-resolving Promise ran: applies until
	// the option value changes so `start()` and re-enable never reapply it.
	let clearedOption: { readonly value: unknown } | null = null;
	const currentOptionConsent = (): unknown =>
		options.userConsent === undefined
			? options.prefetch?.initialUserConsent
			: options.userConsent;
	const markClearedAndBumpRef: {
		run?: (epochOptions?: { readonly preservePending?: boolean }) => void;
	} = {};
	const userConsentSync = createUserConsentSyncController(
		kernel,
		undefined,
		getIdentityEpoch,
		() => {
			markClearedAndBumpRef.run?.({ preservePending: true });
		}
	);
	const bumpIdentityEpoch = (epochOptions?: {
		readonly preservePending?: boolean;
	}): number => {
		identityEpoch += 1;
		userConsentSync.onIdentityEpochChanged(epochOptions);
		return identityEpoch;
	};
	const markOptionClearedAndBump = (epochOptions?: {
		readonly preservePending?: boolean;
	}): void => {
		clearedOption = { value: currentOptionConsent() };
		bumpIdentityEpoch(epochOptions);
	};
	markClearedAndBumpRef.run = markOptionClearedAndBump;
	const stopRecordsClearedWatch = kernel.events.on('records:cleared', () => {
		markOptionClearedAndBump();
	});
	let hasStartedOnce = false;

	const stop = function stop(): void {
		started = false;
		for (const dispose of disposers.reverse()) {
			dispose();
		}
		disposers = [];
	};

	const runtime: ConsentRuntime = {
		clearRecords() {
			if (persistenceHandle) {
				persistenceHandle.clear();
				return;
			}
			clearKernelRecords(kernel);
		},
		get consentCategories(): AllConsentNames[] {
			const snapshot = kernel.getSnapshot();
			return displayedCategories(snapshot.evaluationPolicy.choiceScope);
		},
		dispose() {
			disposed = true;
			stopRecordsClearedWatch();
			stop();
			bumpIdentityEpoch({ preservePending: true });
			userConsentSync.dispose();
			kernel.dispose();
			// No blocker took the hold over, so nothing else ends it, and
			// nothing checked consent for what it held: those requests fail
			// as blocked rather than wait for the rest of the page.
			hold?.block();
			hold = null;
			iabListeners.clear();
		},
		experiment,
		get iab() {
			return iabHandle;
		},
		async identify(user) {
			const nextUser = normalizeKernelUser(user);
			const prevExternalId = kernel.getSnapshot().user?.externalId ?? null;
			if (!nextUser) {
				if (prevExternalId !== null) {
					bumpIdentityEpoch({ preservePending: true });
				}
				// Signing out: no one is identified from here on, and an answer
				// to a request the previous account started no longer applies.
				kernel.clearIdentity();
				if (prevExternalId !== null) {
					// The hold ends only once the account layer has dropped.
					kernel.setUserWithPending(null, { pending: false });
				}
				return;
			}
			if (prevExternalId !== nextUser.externalId) {
				bumpIdentityEpoch({ preservePending: true });
				kernel.setUserWithPending(nextUser, { pending: false });
			}
			try {
				await kernel.commands.identify(nextUser);
			} catch {
				// Surfaced through the `command:error` event and `onError`.
			}
		},
		kernel,
		processIframes() {
			iframeBlocker?.processAllIframes();
		},
		reconcileStorage() {
			return persistenceHandle?.reconcile() ?? false;
		},
		reinit: runInit,
		get scripts() {
			return options.scripts ?? [];
		},
		setConsentCategories(categories) {
			kernel.set.consentCategories(categories);
		},
		setLanguage(language) {
			if (language !== kernel.getSnapshot().overrides.language) {
				kernel.set.language(language);
				void runInit();
			}
		},
		setOverrides(overrides) {
			kernel.set.overrides(overrides);
		},
		// oxlint-disable-next-line complexity -- Starts the runtime modules in dependency order.
		start() {
			if (started || disposed || typeof document === 'undefined') {
				return;
			}
			started = true;
			if (disposers.length === 0) {
				disposers = wire();
			}

			const windowDebug = modules.createWindowDebug({
				getHosting: () => kernel.getSnapshot().hosting,
				mode: resolveWindowDebugMode(mode),
				pkg: options.pkg ?? '@inth/sdk/engine',
			});
			disposers.push(() => windowDebug.dispose());

			const { persistence: persistenceOption } = options;
			if (mountsPersistence()) {
				const { now, skipHydration, sync } =
					typeof persistenceOption === 'object' ? persistenceOption : {};
				const seed = options.prefetch?.initialRecords;
				const seeded = skipHydration ?? isRecordSeed(seed);
				const persistence = modules.createPersistence({
					kernel,
					now,
					skipHydration: seeded,
					storageConfig: storageFor(options),
					sync,
				});
				persistenceHandle = persistence;
				disposers.push(() => {
					persistence.dispose();
					persistenceHandle = null;
				});
			} else {
				// Persistence removes a `<key>-sid` copy c15t 3.2 left. Without
				// it, a 3.2 server adapter's copy would stay until it expires.
				// The key comes from the nested storage options even with a
				// consent source, which `storageFor` leaves out.
				removeLegacySubjectId(
					(typeof persistenceOption === 'object'
						? persistenceOption.storageConfig
						: undefined) ?? options.storageConfig
				);
			}
			// After hydrating both browser and stored account layers, sync the
			// initial `userConsent` value or Promise (converting raw SSR docs
			// with the client clock and persisting them), unless that exact value
			// was cleared by `clearRecords()`, `syncUserConsent(null)`, or a
			// `null`-resolving Promise. Only the first `start()` passes `initialStart`.
			const isFirstStart = !hasStartedOnce;
			hasStartedOnce = true;
			if (enabled && !consentSource) {
				const initialUserConsent =
					options.userConsent === undefined
						? options.prefetch?.initialUserConsent
						: options.userConsent;
				const isClearedValue =
					clearedOption !== null && initialUserConsent === clearedOption.value;
				if (initialUserConsent !== undefined && !isClearedValue) {
					userConsentSync.apply(initialUserConsent, {
						initialStart: isFirstStart,
					});
				}
			}
			// Persistence gives a browser runtime its subject ID at startup.
			// Without it the ID lives in memory for the page.
			const { externalPermissions, subject } = kernel.getSnapshot();
			if (
				enabled &&
				!consentSource &&
				!externalPermissions &&
				!subject?.subjectId
			) {
				const subjectId = generateUuidV7();
				// It lives in memory for this page only, until a save records it.
				kernel.markProvisionalSubject(subjectId);
				kernel.hydrate({ subject: { ...subject, subjectId } });
			}
			// After hydration, so the journey knows whether a choice was
			// stored, and before init, which carries it.
			if (enabled && !consentSource) {
				disposers.push(journey.start(kernel));
				disposers.push(watchPendingOptOutConfirmation(kernel));
			}
			if (enabled && consentSource) {
				disposers.push(modules.connectConsentSource(kernel, consentSource));
				kernel.events.emit({
					snapshot: kernel.getSnapshot(),
					type: 'init:applied',
				});
			}
			// After hydration, so a returning visitor's subject id seeds the
			// arm. The controller loads as its own chunk; a held prompt waits.
			if (enabled && experiment && !consentSource) {
				disposers.push(
					startExperiment({
						experiment,
						kernel,
						presentation: options.presentation,
						storageConfig: options.storageConfig,
						theme: options.theme,
					})
				);
			}

			// A server-resolved prefetch already holds the init answer; asking
			// for it again is one request per page load on every SSR route.
			if (enabled && !consentSource) {
				if (hasResolvedPrefetch(options.prefetch)) {
					// What the server rendered is the visitor's first impression,
					// so evaluate at its clock; a restart evaluates now.
					// A streamed config adopted after construction carries its
					// clock; the server snapshot predates it.
					kernel.hydrate({
						now: adopted
							? Date.now()
							: (options.prefetch?.now ??
								kernel.getServerSnapshot().evaluatedAt),
					});
					adopted = true;
					// No init call marks this kernel live, so do it here.
					kernel.markLive();
					const { gpc } = kernel.getSnapshot().privacySignals;
					if (gpc.detected && gpc.active) {
						kernel.set.privacySignals({ gpc: true });
					}
					// The prefetch stands in for the response, so replay the event
					// the applied response would have raised.
					kernel.events.emit({
						snapshot: kernel.getSnapshot(),
						type: 'init:applied',
					});
				} else {
					void runInit();
				}
			}

			// Not gated on `enabled`: a disabled runtime grants every category, so
			// the loader mounts the configured scripts straight away. Skipping it
			// would silently drop every consent-gated integration on a site that
			// turned consent management off.
			let loader: ScriptLoaderHandle | undefined;
			const registry = scriptRegistry(options, enabled && !consentSource);
			const remote = remoteScripts(options, modules);
			if ((options.scripts && options.scripts.length > 0) || remote) {
				loader = modules.createScriptLoader({
					kernel,
					nonce: options.nonce,
					onDebug: options.scriptLoader?.onDebug,
					registry,
					remote,
					scripts: options.scripts ?? [],
					sources: options.scriptLoader?.sources,
				});
				const mounted = loader;
				disposers.push(() => mounted.dispose());
			} else if (registry?.memory) {
				disposers.push(rememberScriptRegistry(kernel, registry.memory));
			}

			if (enabled && options.networkBlocker) {
				// Never omitted: without a hold, the blocker ends every caller's
				// hold, including ones a disabled blocker must not. A restart,
				// or a start after `releaseHold()`, holds again: a blocker that
				// loads on demand would otherwise let requests through until
				// its chunk lands.
				const claimed = hold ?? holdRequests() ?? NOT_HELD;
				hold = null;
				const blocker = modules.createNetworkBlocker({
					enabled: options.networkBlocker.enabled,
					hold: claimed,
					kernel,
					logBlockedRequests: options.networkBlocker.logBlockedRequests,
					onRequestBlocked: options.networkBlocker.onRequestBlocked,
					rules: options.networkBlocker.rules,
				});
				// A lazy blocker whose chunk failed to load never takes the hold
				// over: fail what it holds closed now rather than leave it
				// pending, and keep blocking until a later load takes over. A
				// no-op once a blocker took over.
				afterModuleLoaded(blocker, claimed.fail);
				disposers.push(() => {
					blocker.dispose();
					// A lazy blocker disposed before it loaded never took the hold
					// over, and nothing checked consent for what it held: fail it
					// closed. A no-op once a blocker took over.
					claimed.block();
				});
			}

			if (enabled && options.iframeBlocker !== false) {
				const blocker = modules.createIframeBlocker({
					kernel,
					...(options.iframeBlocker ?? {}),
				});
				iframeBlocker = blocker;
				disposers.push(() => {
					iframeBlocker = null;
					blocker.dispose();
				});
			}

			const { createIAB, iab } = options;
			if (enabled && createIAB && iab && !consentSource && modules.mountIAB) {
				disposers.push(
					modules.mountIAB({ createIAB, iab, kernel, onHandle: emitIAB })
				);
			}
			const { gpp, loadGPP } = options;
			if (enabled && gpp && loadGPP && !consentSource) {
				disposers.push(
					mountRuntimeGPP({
						gpp,
						kernel,
						loadGPP,
						onError: (error) =>
							options.callbacks?.onError?.({
								error: stringifyRuntimeError(error),
							}),
					})
				);
			}
			const { clearOnRevocation } = options;
			if (enabled && clearOnRevocation) {
				// Data clearing subscribes after the script loader, so revocation
				// callbacks finish before browser data is removed. A loader that
				// loads on demand subscribes when its chunk lands.
				let cleanup: { dispose: () => void } | null = null;
				let cancelled = false;
				const mountCleanup = () => {
					if (!cancelled) {
						cleanup = modules.createClearOnRevocation({
							config: clearOnRevocation,
							kernel,
							storageConfig: storageFor(options),
						});
					}
				};
				disposers.push(() => {
					cancelled = true;
					cleanup?.dispose();
				});
				afterModuleLoaded(loader, mountCleanup);
			}
		},
		get started() {
			return started;
		},
		subscribe(listener) {
			iabListeners.add(listener);
			return function unsubscribeIAB() {
				iabListeners.delete(listener);
			};
		},
		syncUserConsent(value) {
			if (!enabled || consentSource) {
				return;
			}
			if (value === null) {
				markOptionClearedAndBump({ preservePending: true });
				userConsentSync.apply(null);
				return;
			}
			if (
				clearedOption !== null &&
				value !== undefined &&
				value !== clearedOption.value
			) {
				clearedOption = null;
			}
			userConsentSync.apply(value);
		},
	};
	const releaseHold = function releaseHold(): void {
		const held = hold;
		hold = null;
		held?.release()();
	};
	const setUser = function setUser(
		user: KernelUser | null,
		setOptions?: {
			readonly pending?: boolean;
			readonly userConsent?: UserConsent | null;
		}
	): void {
		const prevExternalId = kernel.getSnapshot().user?.externalId ?? null;
		const nextExternalId = user?.externalId ?? null;
		const allowUserConsent = enabled && !consentSource;
		const nextUserConsent = allowUserConsent
			? setOptions?.userConsent
			: undefined;
		const nextPending =
			prevExternalId === nextExternalId
				? undefined
				: Boolean(
						allowUserConsent &&
						nextExternalId &&
						nextUserConsent === undefined &&
						setOptions?.pending
					);
		if (nextUserConsent === null) {
			clearedOption = { value: currentOptionConsent() };
		} else if (
			clearedOption !== null &&
			nextUserConsent !== undefined &&
			nextUserConsent !== clearedOption.value
		) {
			clearedOption = null;
		}
		kernel.setUserWithPending(user, {
			pending: nextPending,
			userConsent: nextUserConsent,
		});
		if (prevExternalId !== nextExternalId || nextUserConsent === null) {
			bumpIdentityEpoch({ preservePending: nextPending === true });
		}
	};
	return {
		adoptJourney: journey.adopt,
		getIdentityEpoch,
		releaseHold,
		runtime,
		setUser,
		stop,
	};
};
