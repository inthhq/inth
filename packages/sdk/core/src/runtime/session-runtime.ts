/**
 * Session-only consent runtime: builds a policies session kernel directly
 * without pulling in the contract-1 kernel, page-side policy rule evaluator,
 * v1 transports, or the contract-1 persistence writer.
 *
 * Legacy stored choices (v3 / c15t) are still read once on startup via
 * `session/legacy-read` and handed to the session kernel so returning
 * visitors are never asked again.
 */

import { deepMergeTranslations } from '@inth/sdk-translations';
import type { I18nConfig } from '@inth/sdk-translations';

import type {
	ConsentState,
	HydrationRecords,
	KernelConfig,
	KernelTranslations,
	KernelUser,
	TranslationsResponse,
} from '../consent-kernel.model';
import { displayedCategories } from '../consent/consent-types';
import type { AllConsentNames } from '../consent/consent-types';
import type { InternalKernel } from '../kernel/kernel-internals.model';
import type { StorageConfig } from '../libs/cookie';
import { extractConsentNamesFromCondition } from '../libs/has';
import { removeLegacySubjectId } from '../libs/legacy-subject-id.store';
import { storageFor } from '../libs/storage-for';
import type { IframeBlockerHandle } from '../modules/iframe-blocker/iframe-blocker.model';
import { holdNetworkRequests, NOT_HELD } from '../modules/network-blocker/hold';
import type { NetworkHold } from '../modules/network-blocker/hold';
import type { ScriptLoaderHandle } from '../modules/script-loader/script-loader.model';
import type { User } from '../options/user-options.model';
import type { V3OptOutRecord } from '../session/legacy-import.model';
import {
	optOutSinceEpoch,
	vendorChoiceSinceEpoch,
} from '../session/legacy-read/epoch.model';
import {
	consentSinceEpoch,
	readStoredClearEpoch,
	readStoredConsentRecord,
	readStoredOptOutRecord,
	readStoredVendorChoice,
} from '../session/legacy-read/record-storage.store';
import { policyPacks } from '../session/policy-packs';
import { getKernelSession } from '../session/session-kernel-bridge';
import { defaultTranslationConfig } from '../translations';
import type {
	ConsentRuntime,
	ConsentRuntimeIABHandle,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
} from './consent-runtime.model';
import { afterModuleLoaded } from './lazy-runtime-module';
import { mountRuntimeGPP } from './mount-runtime-gpp';
import { scriptRegistry } from './script-registry';
import {
	stringifyRuntimeError,
	wireRuntimeCallbacks,
} from './wire-runtime-callbacks';

/** Module factories mounted by {@link createSessionRuntimeWith}. */
export type SessionRuntimeModules = Pick<
	ConsentRuntimeModules,
	| 'connectConsentSource'
	| 'createClearOnRevocation'
	| 'createIframeBlocker'
	| 'createNetworkBlocker'
	| 'createScriptLoader'
	| 'createWindowDebug'
	| 'mountIAB'
	| 'watchRevocationReload'
>;

const ALL_CONSENTS_GRANTED: Readonly<ConsentState> = Object.freeze({
	experience: true,
	functionality: true,
	marketing: true,
	measurement: true,
	necessary: true,
});

const normalizeSessionUser = function normalizeSessionUser(
	user: User | KernelUser | undefined
): KernelUser | undefined {
	if (!user) {
		return undefined;
	}
	if ('externalId' in user) {
		return user;
	}
	return {
		externalId: user.id,
		identityProvider: user.identityProvider,
	};
};

const resolveSessionTranslations = function resolveSessionTranslations(
	i18n: Partial<I18nConfig> | undefined
): KernelTranslations | undefined {
	if (!(i18n?.messages || i18n?.locale)) {
		return undefined;
	}
	const language =
		i18n.locale ?? defaultTranslationConfig.defaultLanguage ?? 'en';
	const fallbackTranslations = defaultTranslationConfig.translations
		.en as TranslationsResponse;
	const base = (defaultTranslationConfig.translations[
		language as keyof typeof defaultTranslationConfig.translations
	] ?? fallbackTranslations) as TranslationsResponse;
	if (!i18n.messages) {
		return { language, translations: base };
	}
	const selected =
		i18n.messages[language] ?? i18n.messages.en ?? fallbackTranslations;
	return {
		language,
		translations: deepMergeTranslations(
			base as never,
			selected as never
		) as TranslationsResponse,
	};
};

const inferSessionCategories = function inferSessionCategories(
	options: Pick<ConsentRuntimeOptions, 'networkBlocker' | 'scripts'>
): AllConsentNames[] {
	return [
		...(options.scripts ?? []),
		...(options.networkBlocker ? (options.networkBlocker.rules ?? []) : []),
	].flatMap((declaration) =>
		extractConsentNamesFromCondition(declaration.category)
	);
};

/**
 * One-time read of legacy v3 / c15t stored choices for the session's
 * migration import (`importV3`). Never writes.
 */
const readLegacyV3Hydration = function readLegacyV3Hydration(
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
 * Creates a configure-once policies session runtime with the given modules.
 *
 * Unlike `createConsentRuntimeWith`, this constructor never imports the
 * contract-1 kernel, policy rule evaluator, v1 transports, or contract-1
 * persistence writer.
 */
// oxlint-disable-next-line max-lines-per-function -- One cohesive lifecycle: construct, start, dispose.
export const createSessionRuntimeWith = function createSessionRuntimeWith(
	options: ConsentRuntimeOptions,
	modules: SessionRuntimeModules
): ConsentRuntime {
	const { consentSource } = options;
	const enabled = options.enabled ?? true;
	const storageConfig = storageFor(options);
	const mountsPersistence = (): boolean =>
		enabled && !consentSource && options.persistence !== false;

	const contract = enabled
		? (options.contract ?? policyPacks())
		: policyPacks();
	let initialExternalPermissions: KernelConfig['initialExternalPermissions'];
	if (!enabled) {
		initialExternalPermissions = ALL_CONSENTS_GRANTED;
	} else if (consentSource) {
		initialExternalPermissions = {};
	}
	const kernelConfig: KernelConfig = {
		consentCategories: options.consentCategories,
		inferredConsentCategories: inferSessionCategories(options),
		initialExternalPermissions,
		initialFirstPaint: options.firstPaint,
		initialOverrides: options.overrides,
		initialTranslations: resolveSessionTranslations(options.i18n),
		initialUser: normalizeSessionUser(options.user),
		now: 0,
		translationOverrides: options.i18n?.messages,
	};
	const kernel = contract.createKernel(kernelConfig, {
		experiment: enabled && !consentSource ? options.experiment : undefined,
		projectUrl: enabled ? options.projectUrl : undefined,
		storageConfig: options.storageConfig,
	}) as InternalKernel;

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
			const nextUser = normalizeSessionUser(user);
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
			if (disposers.length === 0) {
				disposers = wire();
			}

			const windowDebug = modules.createWindowDebug({
				getHosting: () => kernel.getSnapshot().hosting,
				mode: 'hosted',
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
				if (!skipHydration) {
					const legacy = readLegacyV3Hydration(storageConfig, now);
					if (legacy) {
						kernel.hydrate(legacy);
					}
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
				void runInit();
			}

			let loader: ScriptLoaderHandle | undefined;
			if (options.scripts && options.scripts.length > 0) {
				loader = modules.createScriptLoader({
					kernel,
					nonce: options.nonce,
					onDebug: options.scriptLoader?.onDebug,
					registry: scriptRegistry(options, enabled && !consentSource),
					scripts: options.scripts,
					sources: options.scriptLoader?.sources,
				});
				const mounted = loader;
				disposers.push(() => mounted.dispose());
			}

			if (enabled && options.networkBlocker) {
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
				afterModuleLoaded(blocker, claimed.fail);
				disposers.push(() => {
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
