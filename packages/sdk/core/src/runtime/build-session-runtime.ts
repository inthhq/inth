/**
 * Policies session runtime assembly: builds a session kernel from an explicit
 * `RuntimeContract` without importing `@inth/policies`, the legacy kernel,
 * page-side policy rule evaluator, v1 transports, or legacy persistence writer.
 *
 * Legacy stored choices (v3 / c15t) are still read once on startup via
 * `session/legacy-read` and handed to the session kernel so returning
 * visitors are never asked again. The readers load as their own chunk, and
 * only when a legacy name holds something (`legacy-readers.ts`).
 */

import type {
	ConsentState,
	HydrationRecords,
	KernelConfig,
} from '../consent-kernel.model';
import { displayedCategories } from '../consent/consent-types';
import type { AllConsentNames } from '../consent/consent-types';
import type { SharedInternalKernel } from '../kernel/kernel-internals.model';
import type { StorageConfig } from '../libs/cookie';
import { readCookieValueFromHeader } from '../libs/cookie/read-cookie-value-from-header';
import { removeLegacySubjectId } from '../libs/legacy-subject-id.store';
import { storageFor } from '../libs/storage-for';
import {
	isRecordV4CookieValue,
	OUTBOX_V2_KEY,
	resolveRecordKey,
} from '../libs/storage-keys';
import { removeStoredVendorChoice } from '../libs/stored-vendor-choice.store';
import {
	declareOwnedVendors,
	forgetOwnedVendors,
	resolveVendors,
} from '../libs/vendors';
import type { IframeBlockerHandle } from '../modules/iframe-blocker/iframe-blocker.model';
import { holdNetworkRequests, NOT_HELD } from '../modules/network-blocker/hold';
import type { NetworkHold } from '../modules/network-blocker/hold';
import type { ScriptLoaderHandle } from '../modules/script-loader/script-loader.model';
import type { V3OptOutRecord } from '../session/legacy-import.model';
import {
	optOutSinceEpoch,
	vendorChoiceSinceEpoch,
} from '../session/legacy-read/epoch.model';
import {
	hasLegacyNames,
	legacyReaders,
} from '../session/legacy-read/legacy-readers';
import type { LegacyReaders } from '../session/legacy-read/legacy-readers';
import { getKernelSession } from '../session/session-kernel-bridge';
import { watchPendingOptOutConfirmation } from '../surface-actions/opt-out-reload';
import type {
	ConsentRuntime,
	ConsentRuntimeIABHandle,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
	RuntimeContract,
} from './consent-runtime.model';
import { afterModuleLoaded } from './lazy-runtime-module';
import { mountRuntimeGPP } from './mount-runtime-gpp';
import {
	inferConsentCategories,
	normalizeKernelUser,
} from './runtime-options.model';
import {
	rememberScriptRegistry,
	remoteScripts,
	scriptRegistry,
} from './script-registry';
import {
	stringifyRuntimeError,
	wireRuntimeCallbacks,
} from './wire-runtime-callbacks';

/** Module factories mounted by {@link buildSessionRuntime}. */
export type SessionRuntimeModules = Pick<
	ConsentRuntimeModules,
	| 'connectConsentSource'
	| 'createClearOnRevocation'
	| 'createIframeBlocker'
	| 'createNetworkBlocker'
	| 'createScriptLoader'
	| 'createWindowDebug'
	| 'loadManifestRuntime'
	| 'mountAgent'
	| 'mountIAB'
	| 'watchRevocationReload'
>;

const ALL_CONSENTS_GRANTED: Readonly<ConsentState> = Object.freeze({
	analytics: true,
	experience: true,
	functionality: true,
	marketing: true,
	necessary: true,
});

const resolveSessionProjectUrl = function resolveSessionProjectUrl(
	options: Pick<ConsentRuntimeOptions, 'mode' | 'projectUrl'>
): string | undefined {
	if (options.projectUrl !== undefined) {
		return options.projectUrl;
	}
	const raw = (options.mode as { projectUrl?: unknown } | undefined)
		?.projectUrl;
	return typeof raw === 'string' ? raw : undefined;
};

const isManifestDebugMode = (mode: ConsentRuntimeOptions['mode']): boolean =>
	mode !== undefined &&
	mode !== null &&
	((typeof mode === 'object' && 'type' in mode && mode.type === 'manifest') ||
		(typeof mode === 'function' && mode.kind === 'manifest'));

const hasConfirmedV4RecordInStorage = (recordKey: string): boolean => {
	const raw = window.localStorage.getItem(recordKey);
	if (raw === null) {
		return false;
	}
	const record = JSON.parse(raw) as {
		clearGen?: unknown;
		server?: unknown;
		subject?: { subjectId?: unknown };
		v?: unknown;
	} | null;
	const outbox = JSON.parse(
		window.localStorage.getItem(OUTBOX_V2_KEY) ?? 'null'
	) as { clearGen?: unknown } | null;
	return (
		record?.v === 4 &&
		typeof record.subject?.subjectId === 'string' &&
		record.server !== null &&
		record.server !== undefined &&
		Number(record.clearGen ?? 0) >= Number(outbox?.clearGen ?? 0)
	);
};

/**
 * Whether storage already holds a current v4 record (confirmed server state
 * in localStorage, or a v4 cookie carrying `s=<subjectId>`). When true,
 * leftover `c15t` / `privacy-consent-storage` fallback records must not
 * override the visitor's current v4 subject or decisions.
 */
const hasCurrentV4Identity = function hasCurrentV4Identity(
	storageConfig: StorageConfig | undefined
): boolean {
	const recordKey = resolveRecordKey(storageConfig);
	try {
		if (hasConfirmedV4RecordInStorage(recordKey)) {
			return true;
		}
	} catch {
		// Malformed or unreadable localStorage must not block the cookie check.
	}
	try {
		const cookie = readCookieValueFromHeader(document.cookie, recordKey);
		return (
			cookie !== undefined &&
			isRecordV4CookieValue(cookie) &&
			/(?:&|%26)s(?:=|%3D)[^&]/u.test(cookie)
		);
	} catch {
		return false;
	}
};

/**
 * One-time read of legacy v3 / c15t stored choices for the session's
 * migration import (`importV3`). Never writes.
 */
const readLegacyV3Hydration = function readLegacyV3Hydration(
	{
		consentSinceEpoch,
		readStoredClearEpoch,
		readStoredConsentRecord,
		readStoredOptOutRecord,
		readStoredVendorChoice,
	}: LegacyReaders,
	storageConfig: StorageConfig | undefined,
	now: number
): (HydrationRecords & { optOut?: V3OptOutRecord | null }) | null {
	const clearEpoch = readStoredClearEpoch(storageConfig, now);
	const consent = readStoredConsentRecord(storageConfig, now);
	const epoch = Math.max(clearEpoch, consent.selected?.epoch ?? 0);
	const selected = consentSinceEpoch(consent.selected, clearEpoch);
	const vendorRead = readStoredVendorChoice(
		storageConfig,
		now,
		undefined,
		clearEpoch
	);
	const optOutRead = readStoredOptOutRecord(
		storageConfig,
		now,
		undefined,
		clearEpoch
	);
	const vendorRecord = vendorChoiceSinceEpoch(
		vendorRead?.ok ? vendorRead.record : null,
		epoch
	);
	const optOutRecord = optOutSinceEpoch(
		optOutRead?.ok ? optOutRead.record : null,
		epoch
	);
	const records: HydrationRecords & { optOut?: V3OptOutRecord | null } = {};
	let found = false;
	if (selected) {
		records.choice = selected.choice;
		found = true;
	}
	if (vendorRecord) {
		records.vendorChoice = vendorRecord;
		found = true;
	}
	if (optOutRecord) {
		records.optOut = optOutRecord;
		found = true;
	}
	const subject =
		selected?.subject ?? vendorRecord?.subject ?? optOutRecord?.subject ?? null;
	if (subject) {
		records.subject = subject;
		found = true;
	}
	return found ? records : null;
};

/**
 * Builds a configure-once policies session runtime with the given modules and
 * explicit `contract`.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle: construct, start, dispose.
export const buildSessionRuntime = function buildSessionRuntime(
	options: ConsentRuntimeOptions,
	modules: SessionRuntimeModules,
	contract: RuntimeContract
): ConsentRuntime {
	const { consentSource } = options;
	const enabled = options.enabled ?? true;
	const storageConfig = storageFor(options);
	const mountsPersistence = (): boolean =>
		enabled && !consentSource && options.persistence !== false;

	let initialExternalPermissions: KernelConfig['initialExternalPermissions'];
	if (!enabled) {
		initialExternalPermissions = ALL_CONSENTS_GRANTED;
	} else if (consentSource) {
		initialExternalPermissions = {};
	}
	const i18nLocale = options.i18n?.locale;
	const i18nMessages = options.i18n?.messages;
	const resolvedConfigVendors =
		options.vendors && options.vendors.length > 0
			? resolveVendors({ config: options.vendors })
			: [];
	const kernelConfig: KernelConfig = {
		consentCategories: options.consentCategories,
		i18nLocale,
		inferredConsentCategories: inferConsentCategories(
			options,
			resolvedConfigVendors
		),
		initialExternalPermissions,
		initialFirstPaint: options.firstPaint,
		initialOverrides: options.overrides,
		initialPrivacySignals:
			options.initialPrivacySignals ?? options.prefetch?.initialPrivacySignals,
		initialTranslations: options.prefetch?.initialTranslations,
		initialUser: normalizeKernelUser(options.user),
		initialVendors:
			resolvedConfigVendors.length > 0
				? { declared: resolvedConfigVendors, listVersion: null }
				: undefined,
		now: 0,
		translationOverrides: i18nMessages,
	};
	const kernel = contract.createKernel(kernelConfig, {
		experiment: enabled && !consentSource ? options.experiment : undefined,
		persistence: enabled && !consentSource ? options.persistence : false,
		pkg: options.sdkPackage ?? options.pkg,
		projectUrl: enabled ? resolveSessionProjectUrl(options) : undefined,
		storageConfig,
	}) as SharedInternalKernel;

	const holdRequests = (): NetworkHold | null =>
		enabled &&
		options.networkBlocker &&
		options.networkBlocker.enabled !== false
			? holdNetworkRequests(options.networkBlocker.rules)
			: null;
	let hold = holdRequests();

	let iabHandle: ConsentRuntimeIABHandle | null = null;
	let iframeBlocker: IframeBlockerHandle | null = null;
	let started = false;
	let disposed = false;
	/** Counts `start()` calls, so a hydration a later start replaced does nothing. */
	let starts = 0;
	/**
	 * Settles once the legacy records this start found are hydrated. `init()`
	 * creates the session, which imports only what was hydrated before it.
	 */
	let legacyReady: Promise<void> | undefined;

	const iabListeners = new Set<() => void>();
	const emitIAB = function emitIAB(handle: ConsentRuntimeIABHandle | null) {
		iabHandle = handle;
		for (const listener of iabListeners) {
			listener();
		}
	};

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
	];
	let disposers: (() => void)[] = wire();

	const runInit = async function runInit(): Promise<void> {
		if (disposed || consentSource || !enabled) {
			return;
		}
		if (legacyReady) {
			await legacyReady;
			if (disposed) {
				return;
			}
		}
		await kernel.commands.init();
	};

	const stop = function stop(): void {
		started = false;
		for (const dispose of disposers.reverse()) {
			dispose();
		}
		disposers = [];
	};

	const runtime: ConsentRuntime = {
		clearRecords() {
			if (mountsPersistence()) {
				removeStoredVendorChoice(storageConfig);
			}
			const session = getKernelSession(kernel);
			if (session) {
				void session.clear();
			}
		},
		get consentCategories(): AllConsentNames[] {
			const snapshot = kernel.getSnapshot();
			return displayedCategories(snapshot.consentCategories ?? []);
		},
		dispose() {
			disposed = true;
			stop();
			kernel.dispose();
			hold?.block();
			hold = null;
			iabListeners.clear();
		},
		experiment: options.experiment,
		get iab() {
			return iabHandle;
		},
		async identify(user) {
			const nextUser = normalizeKernelUser(user);
			if (!nextUser) {
				kernel.clearIdentity();
				return;
			}
			try {
				await kernel.commands.identify(nextUser);
			} catch {
				// Surfaced through `command:error` and `onError`.
			}
		},
		kernel,
		processIframes() {
			iframeBlocker?.processAllIframes();
		},
		reconcileStorage: () => false,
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
			}
		},
		setOverrides(overrides) {
			kernel.set.overrides(overrides);
		},
		// oxlint-disable-next-line complexity -- Mounts runtime modules in dependency order.
		start() {
			if (started || disposed || typeof document === 'undefined') {
				return;
			}
			started = true;
			starts += 1;
			legacyReady = undefined;
			if (disposers.length === 0) {
				disposers = wire();
			}

			const windowDebug = modules.createWindowDebug({
				getHosting: () => kernel.getSnapshot().hosting,
				mode: isManifestDebugMode(options.mode) ? 'manifest' : 'hosted',
				pkg: options.pkg ?? '@inth/sdk/engine',
			});
			disposers.push(() => windowDebug.dispose());

			const persistenceOption = options.persistence;
			if (mountsPersistence()) {
				const skipHydration =
					typeof persistenceOption === 'object' &&
					persistenceOption.skipHydration === true;
				const now =
					typeof persistenceOption === 'object' && persistenceOption.now
						? persistenceOption.now()
						: Date.now();
				// A first visit or returning v4 visit skips legacy consent fallback
				// records (so a leftover `c15t` cookie never overrides the current v4
				// subject); only pending vendor denials still hydrate alongside v4.
				const hasV4 = !skipHydration && hasCurrentV4Identity(storageConfig);
				const needsLegacy =
					!skipHydration &&
					(hasV4
						? hasLegacyNames(storageConfig, ['vendors'])
						: hasLegacyNames(storageConfig));
				if (needsLegacy) {
					const startedAs = starts;
					const hydrate = (readers: LegacyReaders) => {
						if (disposed || !started || startedAs !== starts) {
							return;
						}
						const legacy = readLegacyV3Hydration(readers, storageConfig, now);
						if (legacy) {
							if (hasV4) {
								if (legacy.vendorChoice) {
									kernel.hydrate({ vendorChoice: legacy.vendorChoice });
								}
							} else {
								kernel.hydrate(legacy);
							}
						}
						if (legacy?.vendorChoice) {
							// The kernel drops the kept refusals on "Accept all" and
							// "Reject all"; the stored list they came from goes too.
							let kept = true;
							disposers.push(
								kernel.subscribe((snapshot) => {
									if (kept && !snapshot.refusedServices) {
										kept = false;
										removeStoredVendorChoice(storageConfig);
									}
								})
							);
						}
					};
					legacyReady = (async () => {
						let readers: LegacyReaders;
						try {
							readers = await legacyReaders.load();
						} catch {
							// The chunk failed to load: init without the legacy records, as
							// with none stored. The next page load fetches it again.
							return;
						}
						hydrate(readers);
					})();
				}
			} else {
				removeLegacySubjectId(
					(typeof persistenceOption === 'object'
						? persistenceOption.storageConfig
						: undefined) ?? options.storageConfig
				);
			}

			if (enabled && consentSource) {
				disposers.push(modules.connectConsentSource(kernel, consentSource));
				void kernel.commands.init();
			} else if (enabled) {
				disposers.push(watchPendingOptOutConfirmation(kernel));
				void runInit();
			}

			let loader: ScriptLoaderHandle | undefined;
			const resolvedProjectUrl =
				resolveSessionProjectUrl(options) ?? contract.backendURL;
			const callsInit = enabled && !consentSource;
			const registry = scriptRegistry(
				{
					contract,
					experimentalScriptRegistry: options.experimentalScriptRegistry,
					mode: options.mode,
					persistence: options.persistence,
					projectUrl: resolvedProjectUrl,
				},
				callsInit
			);
			const remote = remoteScripts(options, modules);
			if ((options.scripts && options.scripts.length > 0) || remote) {
				const initialScriptsSource = Symbol('runtime-scripts');
				if (options.scripts && options.scripts.length > 0) {
					declareOwnedVendors(kernel, options.scripts, initialScriptsSource);
				}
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
				afterModuleLoaded(mounted, () => {
					forgetOwnedVendors(kernel, initialScriptsSource);
				});
				disposers.push(() => {
					forgetOwnedVendors(kernel, initialScriptsSource);
					mounted.dispose();
				});
			} else if (registry?.memory) {
				disposers.push(rememberScriptRegistry(kernel, registry.memory));
			}

			if (enabled && options.networkBlocker) {
				const initialRulesSource = Symbol('runtime-network-rules');
				if (options.networkBlocker.rules.length > 0) {
					declareOwnedVendors(
						kernel,
						options.networkBlocker.rules,
						initialRulesSource
					);
				}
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
				afterModuleLoaded(blocker, () => {
					forgetOwnedVendors(kernel, initialRulesSource);
					claimed.fail();
				});
				disposers.push(() => {
					forgetOwnedVendors(kernel, initialRulesSource);
					blocker.dispose();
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
			// The consent tools, on unless `webMCP: false`.
			const { webMCP } = options;
			if (enabled && webMCP !== false && modules.mountAgent) {
				disposers.push(modules.mountAgent({ kernel }));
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
				let cleanup: { dispose: () => void } | null = null;
				let cancelled = false;
				const mountCleanup = () => {
					if (!cancelled) {
						cleanup = modules.createClearOnRevocation({
							config: clearOnRevocation,
							kernel,
							storageConfig,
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
		syncUserConsent() {
			throw new Error(
				`${options.pkg ?? '@inth/sdk'}: \`userConsent\` / \`syncUserConsent()\` has been removed. Use \`readVerifiedState()\` + \`resolveFirstPaint()\` (\`firstPaintInput.state\`) from "@inth/sdk/session" on the server, and \`user: { externalId, identityToken }\` on the client.`
			);
		},
	};

	return runtime;
};
