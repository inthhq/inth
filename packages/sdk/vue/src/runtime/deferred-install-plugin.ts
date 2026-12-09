/**
 * Browser SPA plugin installer swapped in by `@inth/vue/vite` when
 * `staticBanner` is enabled.
 *
 * When `index.html` carries `[data-inth-static-banner]` and no eager feature
 * (`networkBlocker`, `iab`, `gpp`, `experiment`, `consentSource`, `manifest()`,
 * `testing()`, or an immediate `necessary`/`alwaysLoad` script) needs the
 * engine at first paint, this shell provides a lightweight stand-in kernel
 * and keeps `session-core`, `createVueConsentKernelContext`, and the stock
 * banner components out of the first-load bundle until consent interaction,
 * an early tap, a policy/stored-choice mismatch, or a programmatic consent
 * action wakes the engine.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot, KernelIABState } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	applyStaticBannerChoice,
	clearPendingStaticTap,
	pendingStaticTapMatchesScope,
	readPendingStaticTap,
	staticBannerChoicePurposes,
	storePendingStaticTap,
	hasImmediateStaticBannerScript,
	hasStaticBannerInDom,
	pendingBootSnapshot,
	removeStaticBannerFromDom,
	resolvedStaticBannerSnapshot,
	startEarlyStaticBannerScripts,
	staticBannerHas,
	staticBannerInitialGates,
	watchStaticBannerWake,
	whenNotPressingStaticBanner,
} from '@inth/sdk/runtime/deferred-boot';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { EARLY_TAP_STYLE_ID } from '@inth/sdk/runtime/page-globals';
import { createStandInKernel } from '@inth/sdk/runtime/stand-in-kernel';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import { computed, getCurrentInstance, shallowRef } from 'vue';
import type { App } from 'vue';

import { consentConfigKey } from './composables/config';
import type { VueConsentDisplayData } from './display-data.model';
import type * as InstallPluginNamespace from './install-plugin';
import type {
	InthVuePluginOptions,
	MountedVuePluginEngine,
} from './install-plugin';
import { provideVueConsentContext } from './provide-vue-consent-context';
import type { SessionSurface, VueConsentSession } from './session-surface';
import type {
	RuntimeConsentConfig,
	VueConsentKernelContext,
} from './vue-consent-kernel-context.model';
import { withRegisteredScripts } from './with-registered-scripts';
import type { RegisteredScripts } from './with-registered-scripts';

type InstallPluginModule = typeof InstallPluginNamespace;

const warmAsync = (load: () => Promise<unknown>): void => {
	void (async () => {
		try {
			await load();
		} catch {
			// Preload failure is retried on actual boot.
		}
	})();
};

const readWordingSlot = (wording: unknown, slotKey: string): string => {
	if (!wording || typeof wording !== 'object') {
		return '';
	}
	const record = wording as {
		rights?: { privacyChoices?: unknown };
		slots?: Record<string, unknown>;
		trigger?: { label?: unknown };
	};
	const direct = record.slots?.[slotKey];
	if (typeof direct === 'string' && direct.length > 0) {
		return direct;
	}
	if (
		slotKey === 'link.privacy-choices' &&
		typeof record.rights?.privacyChoices === 'string'
	) {
		return record.rights.privacyChoices;
	}
	if (
		slotKey === 'trigger.label' &&
		typeof record.trigger?.label === 'string'
	) {
		return record.trigger.label;
	}
	return '';
};

const hasConfiguredOverrides = (
	overrides: Record<string, unknown> | undefined
): boolean =>
	Boolean(
		overrides && Object.values(overrides).some((value) => value !== undefined)
	);

const hasEagerVueOption = (options: InthVuePluginOptions): boolean =>
	Boolean(
		options.runtime ||
		options.enabled === false ||
		options.remoteScripts === true ||
		options.consentSource ||
		options.experiment ||
		options.iab ||
		options.gpp ||
		options.contract ||
		options.clearOnRevocation ||
		Boolean(options.callbacks?.onSurfaceShown) ||
		(options.legalLinks && Object.values(options.legalLinks).some(Boolean)) ||
		hasConfiguredOverrides(
			options.overrides as Record<string, unknown> | undefined
		) ||
		(options.networkBlocker && options.networkBlocker.enabled !== false)
	);

const canDeferStaticBanner = function canDeferStaticBanner(
	options: InthVuePluginOptions
): boolean {
	if (!hasStaticBannerInDom() || hasEagerVueOption(options)) {
		return false;
	}
	if (options.mode && options.mode.type !== 'hosted') {
		return false;
	}
	if (hasImmediateStaticBannerScript(options.scripts)) {
		return false;
	}
	if (
		typeof window !== 'undefined' &&
		window.location.hash === '#inth-preferences'
	) {
		return false;
	}
	return true;
};

const toVueUI = (ui: ConsentSnapshot['activeUI']): ConsentActiveUI =>
	ui === 'none' ? null : ui;

const EMPTY_TRANSLATIONS = {
	language: 'en',
	translations: {} as VueConsentDisplayData['translations']['translations'],
};

/** Options for {@link createDeferredStaticBannerContext}. @internal */
export interface DeferredStaticBannerContextOptions {
	app: App;
	options: InthVuePluginOptions;
	loadInstallModule?: () => Promise<InstallPluginModule>;
}

/**
 * Creates the deferred static-banner Vue consent context. Exposed for direct
 * unit testing in addition to {@link installPlugin}.
 *
 * @internal
 */
export const createDeferredStaticBannerContext =
	function createDeferredStaticBannerContext(
		input: DeferredStaticBannerContextOptions
	): { context: VueConsentKernelContext; cleanup: () => void } {
		const { app, options } = input;
		const loadModule =
			input.loadInstallModule ??
			(() =>
				importChunk(
					() => import('./install-plugin'),
					(mod) =>
						typeof mod.createVuePluginEngine === 'function' ? mod : undefined
				));

		const rawPendingTap = readPendingStaticTap();
		const choiceScope = staticBannerChoicePurposes({
			consentCategories: options.consentCategories,
			networkBlocker: options.networkBlocker,
			scripts: options.scripts,
			vendors: options.vendors,
		});
		const pendingTap =
			rawPendingTap && pendingStaticTapMatchesScope(rawPendingTap, choiceScope)
				? rawPendingTap
				: undefined;
		if (rawPendingTap && !pendingTap) {
			clearPendingStaticTap();
		}
		if (pendingTap) {
			removeStaticBannerFromDom();
		}
		const defer = !pendingTap && canDeferStaticBanner(options);
		const baseBoot = pendingBootSnapshot({
			consentCategories: options.consentCategories,
			overrides: options.overrides,
		});
		let initialSnapshot: ConsentSnapshot = baseBoot;
		if (defer) {
			initialSnapshot = Object.freeze({
				...baseBoot,
				contract: 2,
				firstLayer: 'choice',
				gates: staticBannerInitialGates(),
				model: 'policies',
			}) as unknown as ConsentSnapshot;
		}

		let requestEngine: () => void = () => undefined;
		const handle = createStandInKernel({
			localSurfaces: false,
			requestEngine: () => requestEngine(),
			snapshot: initialSnapshot,
			webMCP: options.webMCP,
		});

		const snapshot = shallowRef<ConsentSnapshot>(handle.kernel.getSnapshot());
		const unsubscribeStandIn = handle.kernel.subscribe((next) => {
			snapshot.value = next;
		});

		const engineRef = shallowRef<VueConsentKernelContext>();
		let mountedEngine: MountedVuePluginEngine | undefined;
		let engine: VueConsentKernelContext | undefined;
		let loading: Promise<VueConsentKernelContext | undefined> | undefined;
		let mounted = false;
		let active = true;
		let stopWake: (() => void) | undefined;
		const queuedOverrides: Parameters<
			VueConsentKernelContext['setOverrides']
		>[0][] = [];
		let queuedLanguage: string | undefined;
		const registered = new Map<symbol, readonly Script[]>();
		const handovers = new Map<symbol, RegisteredScripts>();

		const buildEngine = async (): Promise<
			VueConsentKernelContext | undefined
		> => {
			const mod = await loadModule();
			if (!active) {
				return undefined;
			}
			// The loader waits until a static-banner tap has replayed into the
			// session. Its first pass then sees the visitor's choice and adopts
			// the scripts the tap started, rather than removing them and
			// inserting them again once the choice arrives.
			let releaseScriptLoader: () => void = () => undefined;
			const scriptLoaderHold = new Promise<void>((resolve) => {
				releaseScriptLoader = resolve;
			});
			const created = mod.createVuePluginEngine(
				app,
				options,
				undefined,
				scriptLoaderHold
			);
			try {
				if (!active) {
					created.cleanup();
					return undefined;
				}
				mountedEngine = created;
				const real = created.context;
				const flushQueuedState = (): void => {
					if (queuedOverrides.length > 0) {
						for (const patch of queuedOverrides.splice(0)) {
							real.setOverrides(patch);
						}
					}
					if (queuedLanguage !== undefined) {
						const nextLanguage = queuedLanguage;
						queuedLanguage = undefined;
						real.setLanguage(nextLanguage);
					}
					for (const [token, scripts] of registered) {
						if (!handovers.has(token)) {
							handovers.set(token, real.registerScripts(scripts));
						}
					}
				};
				flushQueuedState();
				if (mounted) {
					real.start();
					await real.kernel.commands.init();
					if (!active) {
						handovers.clear();
						created.cleanup();
						mountedEngine = undefined;
						return undefined;
					}
				}
				await whenNotPressingStaticBanner();
				if (!active) {
					handovers.clear();
					created.cleanup();
					mountedEngine = undefined;
					return undefined;
				}
				stopWake?.();
				stopWake = undefined;
				engine = real;
				flushQueuedState();
				handle.attach(real.kernel);
				const replayedDecisive = mod.replayDecisiveEarlyTap(real);
				if (
					replayedDecisive &&
					real.kernel.getSnapshot().explicitChoice === null
				) {
					await new Promise<void>((resolve) => {
						let stop = (): void => undefined;
						const timer = setTimeout(() => {
							stop();
							resolve();
						}, 500);
						stop = real.kernel.subscribe((next) => {
							if (next.explicitChoice !== null) {
								clearTimeout(timer);
								stop();
								resolve();
							}
						});
					});
				}
				engineRef.value = real;
				if (
					replayedDecisive ||
					(!real.sessionSurface.value?.banner &&
						real.snapshot.value.activeUI !== 'dialog')
				) {
					removeStaticBannerFromDom();
				}
				return real;
			} finally {
				releaseScriptLoader();
			}
		};

		const loadEngine = (): Promise<VueConsentKernelContext | undefined> => {
			if (engine) {
				return Promise.resolve(engine);
			}
			loading ??= (async () => {
				try {
					return await buildEngine();
				} catch (error) {
					console.error('[inth] The consent engine failed to load.', error);
					if (handle.attached()) {
						return engine;
					}
					engine = undefined;
					loading = undefined;
					if (typeof document !== 'undefined') {
						document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
					}
					handle.fail(error);
					return undefined;
				}
			})();
			return loading;
		};
		requestEngine = () => {
			void loadEngine();
		};

		const activeUI = computed<ConsentActiveUI>({
			get: () => toVueUI(snapshot.value.activeUI),
			set: (value) => {
				handle.kernel.set.activeUI(value ?? 'none');
			},
		});
		const storedConsent = computed(() => snapshot.value.explicitChoice);
		const iabState = computed<Readonly<KernelIABState> | null>(
			() => engineRef.value?.iabState.value ?? null
		);
		const iabUnavailable = computed(
			() => engineRef.value?.iabUnavailable.value ?? false
		);
		const init = computed<VueConsentDisplayData | undefined>(() => {
			if (engineRef.value) {
				return engineRef.value.init.value;
			}
			if (snapshot.value.policy === null && !snapshot.value.wording) {
				return undefined;
			}
			const wording = snapshot.value.wording as { language?: string } | null;
			const language =
				wording?.language ?? snapshot.value.overrides.language ?? 'en';
			return {
				branding: snapshot.value.branding,
				location: { countryCode: null, regionCode: null },
				translations:
					language === 'en'
						? EMPTY_TRANSLATIONS
						: { ...EMPTY_TRANSLATIONS, language },
			};
		});
		const session = computed<VueConsentSession | null>(
			() => engineRef.value?.session.value ?? null
		);
		const sessionSurface = computed<SessionSurface | null>(() => {
			if (engineRef.value) {
				return engineRef.value.sessionSurface.value;
			}
			if (!defer || snapshot.value.resolution.status !== 'matched') {
				return null;
			}
			const { wording } = snapshot.value;
			return {
				appearance: undefined,
				banner: null,
				dialog: null,
				envelope: null,
				first: null,
				layout: null,
				openSettings: () => {
					requestEngine();
					// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
					void handle.ready.then(() => {
						engine?.sessionSurface.value?.openSettings();
					});
				},
				persistent: { rights: [] },
				rightEntries: [],
				rowViews: [],
				session: {
					has: (target: unknown) => staticBannerHas(snapshot.value, target),
					press: () => {
						requestEngine();
						return Promise.resolve({ ok: false, reason: 'pending' });
					},
					save: () => {
						requestEngine();
						return Promise.resolve({ ok: false, reason: 'pending' });
					},
					slotText: () => null,
					subscribe: () => () => undefined,
					view: null,
				},
				settings: { orderedActions: ['save'] },
				slots: {
					'link.privacy-choices':
						readWordingSlot(wording, 'link.privacy-choices') ||
						'Your Privacy Choices',
					'trigger.label': readWordingSlot(wording, 'trigger.label'),
				},
				text: {
					dir: 'ltr',
					language: 'en',
					noteOf: () => null,
					persistentLinkLabel: () => '',
				},
			} as unknown as SessionSurface;
		});
		const promptPending = shallowRef(false);

		const cleanup = (): void => {
			active = false;
			stopWake?.();
			stopWake = undefined;
			unsubscribeStandIn();
			handle.dispose();
			mountedEngine?.cleanup();
			mountedEngine = undefined;
		};

		const context: VueConsentKernelContext = {
			activeUI,
			clearRecords: () => {
				if (engine) {
					engine.clearRecords();
					return;
				}
				// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
				void loadEngine().then((attached) => attached?.clearRecords());
			},
			dispose: cleanup,
			experimentDefinition: options.experiment,
			get iab() {
				return engineRef.value?.iab;
			},
			set iab(value) {
				if (engineRef.value) {
					engineRef.value.iab = value;
				}
			},
			iabState,
			iabUnavailable,
			init,
			kernel: handle.kernel,
			ownsKernel: !options.runtime,
			promptPending,
			// oxlint-disable-next-line promise/prefer-await-to-then -- Settles once attached.
			ready: handle.ready.then(() => undefined),
			registerScripts(scripts) {
				if (engine) {
					return engine.registerScripts(scripts);
				}
				const token = Symbol('registered scripts');
				registered.set(token, scripts);
				if (hasImmediateStaticBannerScript(scripts)) {
					requestEngine();
				}
				return {
					dispose: () => {
						registered.delete(token);
						const handed = handovers.get(token);
						handovers.delete(token);
						handed?.dispose();
					},
					update: (next) => {
						if (!registered.has(token)) {
							return;
						}
						registered.set(token, next);
						const handed = handovers.get(token);
						if (handed) {
							handed.update(next);
							return;
						}
						if (pendingTap?.action === 'accept') {
							startEarlyStaticBannerScripts(
								next,
								handle.kernel.getSnapshot(),
								options.nonce
							);
						}
						if (hasImmediateStaticBannerScript(next)) {
							requestEngine();
						}
					},
				};
			},
			get runtime(): ConsentRuntime | undefined {
				return engineRef.value?.runtime;
			},
			session,
			sessionSurface,
			setLanguage(language) {
				if (engine) {
					engine.setLanguage(language);
					return;
				}
				queuedLanguage = language;
				requestEngine();
			},
			setOverrides(overrides) {
				if (engine) {
					engine.setOverrides(overrides);
					return;
				}
				queuedOverrides.push(overrides);
				const currentSnap = handle.kernel.getSnapshot();
				const nextOverrides: Record<string, unknown> = {
					...currentSnap.overrides,
				};
				for (const [key, value] of Object.entries(overrides)) {
					if (value === undefined) {
						Reflect.deleteProperty(nextOverrides, key);
					} else {
						nextOverrides[key] = value;
					}
				}
				handle.setSnapshot({
					...currentSnap,
					overrides: nextOverrides as typeof currentSnap.overrides,
				});
				requestEngine();
			},
			snapshot,
			start() {
				if (mounted || !active) {
					return;
				}
				mounted = true;
				if (engine) {
					engine.start();
					return;
				}
				if (!defer) {
					requestEngine();
					return;
				}
				stopWake = watchStaticBannerWake({
					iframeBlocker: options.iframeBlocker !== false,
					onBannerIntent: (action) => {
						if (action === 'customize' || action === 'opt-out') {
							warmAsync(() => import('./components/prompt/prompt.vue'));
						}
					},
					onDecisiveTap: (action, at) => {
						const currentSnap = handle.kernel.getSnapshot();
						const policyHash =
							(currentSnap.policy as { hash?: string } | null)?.hash ??
							'static-banner';
						storePendingStaticTap({
							action,
							at,
							choicePurposes: choiceScope,
							policy: policyHash,
						});
						const next = applyStaticBannerChoice(
							currentSnap,
							action,
							at,
							options.consentCategories
						);
						handle.commit(next, []);
						if (action === 'accept') {
							const merged = withRegisteredScripts(
								{ scripts: options.scripts ?? [] } as RuntimeConsentConfig,
								registered.values()
							);
							startEarlyStaticBannerScripts(
								merged.scripts ?? [],
								next,
								options.nonce,
								(options.scriptLoader as { sources?: unknown } | undefined)
									?.sources
							);
						}
					},
					onMatched: (matchedInit) => {
						const resolved = resolvedStaticBannerSnapshot(
							initialSnapshot,
							matchedInit
						);
						handle.setSnapshot({
							...resolved,
							overrides: handle.kernel.getSnapshot().overrides,
						});
					},
					onWake: () => {
						requestEngine();
					},
					storageKey: options.storageConfig?.storageKey,
				});
			},
			storedConsent,
			update(next: RuntimeConsentConfig) {
				engine?.update(next);
			},
		};

		return { cleanup, context };
	};

/**
 * Deferred plugin installation swapped in for static-banner Vue SPAs.
 *
 * @internal
 */
export const installPlugin = function installPlugin(
	app: App,
	options: InthVuePluginOptions
): void {
	app.provide(consentConfigKey, options);
	const { cleanup, context } = createDeferredStaticBannerContext({
		app,
		options,
	});
	provideVueConsentContext(app, context);

	app.mixin({
		mounted() {
			if (getCurrentInstance()?.parent === null) {
				context.start();
			}
		},
	});

	if (typeof app.onUnmount === 'function') {
		app.onUnmount(cleanup);
	}
};
