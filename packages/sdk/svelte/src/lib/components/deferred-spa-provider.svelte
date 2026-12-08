<script lang="ts">
	/**
	 * Lightweight `<InthProvider>` shell swapped in by `@inth/svelte/vite` for
	 * static-banner SPA builds (never SvelteKit SSR).
	 *
	 * Keeps `createOwnedRuntime`, `session-core`, `ProviderView`, `policy-appearance`,
	 * `translations/en`, `surface-actions`, and the stock banner components out of
	 * the first-load bundle while the build-time static banner stands in, then
	 * dynamically loads `./spa-engine-host.svelte` on consent interaction, an early
	 * tap, a policy/stored-choice mismatch, or a programmatic consent action without
	 * remounting children.
	 */
	import type {
		ActiveUI,
		AllConsentNames,
		ConsentKernel,
		ConsentSnapshot,
		ConsentState,
		HasCondition,
		HasTarget,
		KernelActiveUI,
		SaveUISource,
	} from '@inth/sdk/engine';
	import type {
		ConsentProviderRuntime,
		ConsentRuntime,
	} from '@inth/sdk/runtime';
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
	} from '@inth/sdk/runtime/deferred-boot';
	import { importChunk } from '@inth/sdk/runtime/import-chunk';
	import { EARLY_TAP_STYLE_ID } from '@inth/sdk/runtime/page-globals';
	import { createStandInKernel } from '@inth/sdk/runtime/stand-in-kernel';
	import type { Theme } from '@inth/sdk/ui/theme';
	import { BROWSER } from 'esm-env';
	import type { Component } from 'svelte';
	import { onDestroy, onMount, untrack } from 'svelte';

	import { setRawConsentContext } from '../consent-context-key';
	import type { ConsentManagerState, SaveType } from '../consent-context.model';
	import { setDeferredSessionHolder } from '../deferred-session-holder';
	import { setThemeContext } from '../get-theme-context';
	import type { ConsentManagerOptions } from '../manager-options.model';
	import { resolveProviderOptions } from '../resolve-provider-options';
	import type {
		ProviderOptionsInput,
		ProviderRuntimeProps,
	} from '../resolve-provider-options';
	import { setSessionStore } from '../session-binding';
	import type {
		SessionParts,
		SessionStore,
		SvelteConsentSession,
	} from '../session-binding';
	import type SpaEngineHostComponent from './spa-engine-host.svelte';

	type InthProviderProps =
		| (ConsentManagerOptions &
				ProviderRuntimeProps & {
					options?: ProviderOptionsInput;
				})
		| (ProviderOptionsInput &
				ProviderRuntimeProps & {
					options: ConsentManagerOptions;
				});

	let props: InthProviderProps = $props();

	const options = $derived(resolveProviderOptions(props));
	const externalRuntime = untrack(() => props.runtime);

	const choiceScope = untrack(() =>
		staticBannerChoicePurposes({
			consentCategories: options.consentCategories,
			networkBlocker: options.networkBlocker,
			scripts: options.scripts,
			vendors: options.vendors,
		})
	);
	const pendingTap = untrack(() => {
		if (!BROWSER) {
			return undefined;
		}
		const raw = readPendingStaticTap();
		if (raw && !pendingStaticTapMatchesScope(raw, choiceScope)) {
			clearPendingStaticTap();
			return undefined;
		}
		return raw;
	});
	if (pendingTap) {
		removeStaticBannerFromDom();
	}

	const hasConfiguredLegalLinks = (
		links: ProviderOptionsInput['legalLinks']
	): boolean => Boolean(links && Object.values(links).some(Boolean));
	const hasActiveNetworkBlocker = (
		blocker: ProviderOptionsInput['networkBlocker']
	): boolean => Boolean(blocker && blocker.enabled !== false);

	const hasConfiguredOverrides = (
		overrides: Record<string, unknown> | undefined
	): boolean =>
		Boolean(
			overrides && Object.values(overrides).some((value) => value !== undefined)
		);

	const hasEagerOption = (current: typeof options): boolean =>
		Boolean(
			current.firstPaint ||
			current.enabled === false ||
			current.remoteScripts === true ||
			current.consentSource ||
			current.experiment ||
			current.iab ||
			current.gpp ||
			current.contract ||
			current.clearOnRevocation ||
			Boolean(current.callbacks?.onSurfaceShown)
		) ||
		hasConfiguredLegalLinks(current.legalLinks) ||
		hasConfiguredOverrides(
			current.overrides as Record<string, unknown> | undefined
		) ||
		hasActiveNetworkBlocker(current.networkBlocker);

	const canDefer = untrack(() => {
		if (pendingTap || !BROWSER || !hasStaticBannerInDom()) {
			return false;
		}
		const current = options;
		if (externalRuntime || hasEagerOption(current)) {
			return false;
		}
		if (
			current.mode &&
			typeof current.mode === 'object' &&
			current.mode.type !== 'hosted'
		) {
			return false;
		}
		if (hasImmediateStaticBannerScript(current.scripts)) {
			return false;
		}
		if (window.location.hash === '#inth-preferences') {
			return false;
		}
		return true;
	});

	const baseBoot = untrack(() =>
		pendingBootSnapshot({
			consentCategories: options.consentCategories,
			overrides: options.overrides,
		})
	);
	let initialSnapshot: ConsentSnapshot = baseBoot;
	if (canDefer) {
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
		webMCP: untrack(() => options.webMCP),
	});

	let snapshot = $state<ConsentSnapshot>(handle.kernel.getSnapshot());
	let liveStore = $state.raw<SessionStore | null>(null);
	let liveState = $state.raw<ConsentManagerState | null>(null);
	let realRuntime = $state.raw<ConsentRuntime | null>(null);
	const queuedOverrides: Parameters<ConsentRuntime['setOverrides']>[0][] = [];
	let queuedLanguage: string | undefined;
	const flushQueuedRuntimeState = (target: ConsentRuntime): void => {
		if (queuedOverrides.length > 0) {
			for (const patch of queuedOverrides.splice(0)) {
				target.setOverrides(patch);
			}
		}
		if (queuedLanguage !== undefined) {
			const nextLanguage = queuedLanguage;
			queuedLanguage = undefined;
			target.setLanguage(nextLanguage);
		}
	};
	let EngineHost = $state.raw<typeof SpaEngineHostComponent | null>(null);
	let liveTheme = $state.raw<Theme | undefined>(undefined);
	let reducedMotion = $state(false);
	let stopWake: (() => void) | undefined;
	let loadingEngine = false;
	let active = true;

	const warmAsync = (load: () => Promise<unknown>): void => {
		void (async () => {
			try {
				await load();
			} catch {
				// Preload failure is retried on actual boot.
			}
		})();
	};

	const loadEngine = async (): Promise<void> => {
		if (EngineHost || loadingEngine || !active) {
			return;
		}
		loadingEngine = true;
		try {
			const loaded = await importChunk(
				() => import('./spa-engine-host.svelte'),
				(mod) =>
					typeof mod.default === 'function'
						? (mod.default as unknown as typeof SpaEngineHostComponent)
						: undefined
			);
			if (active) {
				EngineHost = loaded;
			}
		} catch (error) {
			console.error('[inth] The consent engine failed to load.', error);
			loadingEngine = false;
			if (typeof document !== 'undefined') {
				document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
			}
			handle.fail(error);
		}
	};
	requestEngine = () => {
		void loadEngine();
	};

	const DEFAULT_CATEGORIES: AllConsentNames[] = [
		'necessary',
		'functionality',
		'experience',
		'analytics',
		'marketing',
	];

	const deferredRuntimeProxy: ConsentRuntime = {
		clearRecords: () => {
			if (realRuntime) {
				realRuntime.clearRecords();
				return;
			}
			// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
			void handle.ready.then(() => realRuntime?.clearRecords());
			requestEngine();
		},
		get consentCategories() {
			return (
				realRuntime?.consentCategories ??
				options.consentCategories ??
				DEFAULT_CATEGORIES
			);
		},
		dispose: () => {
			realRuntime?.dispose();
		},
		get experiment() {
			return realRuntime?.experiment ?? options.experiment;
		},
		get iab() {
			return realRuntime?.iab ?? null;
		},
		identify: async (user) => {
			if (!realRuntime) {
				requestEngine();
				await handle.ready;
			}
			await realRuntime?.identify(user);
		},
		get kernel() {
			return handle.kernel;
		},
		processIframes: () => {
			realRuntime?.processIframes();
		},
		reconcileStorage: () => realRuntime?.reconcileStorage() ?? false,
		reinit: async () => {
			if (!realRuntime) {
				requestEngine();
				await handle.ready;
			}
			await realRuntime?.reinit();
		},
		get scripts() {
			return realRuntime?.scripts ?? options.scripts ?? [];
		},
		setConsentCategories: (categories) => {
			if (realRuntime) {
				realRuntime.setConsentCategories(categories);
				return;
			}
			// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
			void handle.ready.then(() =>
				realRuntime?.setConsentCategories(categories)
			);
			requestEngine();
		},
		setLanguage: (code) => {
			if (realRuntime) {
				realRuntime.setLanguage(code);
				return;
			}
			queuedLanguage = code;
			requestEngine();
		},
		setOverrides: (overrides) => {
			if (realRuntime) {
				realRuntime.setOverrides(overrides);
				return;
			}
			queuedOverrides.push(overrides);
			requestEngine();
		},
		start: () => {
			realRuntime?.start();
		},
		get started() {
			return realRuntime?.started ?? false;
		},
		subscribe: (listener) =>
			realRuntime ? realRuntime.subscribe(listener) : () => undefined,
		syncUserConsent: () => {
			throw new Error(
				'@inth/svelte: `userConsent` / `syncUserConsent()` has been removed.'
			);
		},
	};

	const staticHas = (
		target: HasTarget | HasCondition<AllConsentNames>
	): boolean => staticBannerHas(snapshot, target);

	const EMPTY_OPT_OUT = {
		applied: false,
		bannerAction: null,
		exercised: false,
		lock: null,
		locked: false,
		receipt: null,
		rights: [],
	};

	const deferredOverrides: Record<string, () => unknown> = {
		activeUI: () => (snapshot.activeUI ?? 'none') as ActiveUI,
		consentCategories: () => deferredRuntimeProxy.consentCategories,
		consentTypes: () => [],
		copy: () => ({}),
		dismissNotice: () => () => handle.kernel.commands.dismissNotice(),
		getDisplayedConsents: () => () => [],
		has: () => staticHas,
		hasConsentPreferences: () => snapshot.firstLayer !== 'none',
		hasConsentUI: () => snapshot.firstLayer !== 'none',
		hasPolicy: () => snapshot.policy !== null,
		iab: () => null,
		isVendorAllowed: () => (id: string) => staticHas({ service: id }),
		legalLinks: () => options.legalLinks,
		manager: () => null,
		optOutState: () => EMPTY_OPT_OUT,
		presentation: () => options.presentation,
		requestOptOut: () => async (context?: { uiSource?: SaveUISource }) => {
			requestEngine();
			await handle.ready;
			const attached = liveState as ConsentManagerState | null;
			return attached
				? attached.requestOptOut(context)
				: { ok: false, reason: 'not-available' };
		},
		saveConsents: () => async (type: SaveType) => {
			if (type === 'all' || type === 'necessary') {
				const result = await handle.kernel.commands.save(
					type === 'all' ? 'all' : 'none'
				);
				if (!result.ok) {
					throw new Error('Unable to save preferences.');
				}
				return;
			}
			requestEngine();
			await handle.ready;
			const attached = liveState as ConsentManagerState | null;
			if (attached) {
				return attached.saveConsents(type);
			}
		},
		setActiveUI: () => (ui: ActiveUI) => {
			handle.kernel.set.activeUI(ui as KernelActiveUI);
		},
		setLanguage: () => (code: string) => deferredRuntimeProxy.setLanguage(code),
		subscribeToConsentChanges:
			() => (listener: (state: ConsentState) => void) =>
				handle.kernel.subscribe((next: ConsentSnapshot) =>
					listener(next.effectivePermissions as ConsentState)
				),
		theme: () => options.theme,
	};

	const deferredConsentState = new Proxy({} as ConsentManagerState, {
		get(_target, key) {
			if (typeof key !== 'string') {
				return undefined;
			}
			if (liveState) {
				const record = liveState as unknown as Record<string, unknown>;
				const val = record[key];
				return typeof val === 'function' ? val.bind(liveState) : val;
			}
			const getter = deferredOverrides[key];
			if (getter) {
				return getter();
			}
			return (snapshot as unknown as Record<string, unknown>)[key];
		},
	});

	const unsubStandIn = handle.kernel.subscribe((next) => {
		snapshot = next;
	});

	const EMPTY_BOUND_ACTIONS = {
		act: () => {
			requestEngine();
		},
		as: () => EMPTY_BOUND_ACTIONS,
		close: () => {
			requestEngine();
		},
		press: () => {
			requestEngine();
			return Promise.resolve({
				ok: false as const,
				reason: 'pending' as const,
			});
		},
		pressRight: () => {
			requestEngine();
		},
		save: () => {
			requestEngine();
			return Promise.resolve({
				ok: false as const,
				reason: 'pending' as const,
			});
		},
		toggle: () => {
			requestEngine();
		},
	};
	const EMPTY_SURFACE_TEXT = {
		descriptionOf: () => '',
		label: () => '',
		labelOf: () => '',
		noteOf: () => undefined,
		slot: () => '',
		ui: () => '',
	};
	const EMPTY_SURFACE_STATE = Object.freeze({
		actions: EMPTY_BOUND_ACTIONS,
		appearance: undefined,
		banner: null,
		bannerOpen: false,
		blocking: false,
		canSave: false,
		carriers: {},
		confirm: null,
		container: null,
		description: undefined,
		dirty: false,
		envelope: null,
		errors: [],
		first: null,
		labels: {},
		layout: null,
		links: null,
		persistent: {
			actions: EMPTY_BOUND_ACTIONS,
			label: '',
			noticeAtCollection: undefined,
			rights: [],
			settings: undefined,
			signalStatus: undefined,
		},
		rightEntries: [],
		rowViews: [],
		rows: [],
		settings: null,
		slots: {},
		staleNote: undefined,
		text: EMPTY_SURFACE_TEXT,
		title: undefined,
		vendorPolicies: {},
		view: null,
	}) as unknown as SessionStore['state'];
	const deferredHost: SessionStore['host'] = {
		closeSettings: () => {
			if (liveStore) {
				liveStore.host.closeSettings();
				return;
			}
			handle.kernel.set.activeUI('none');
		},
		openSettings: () => {
			if (liveStore) {
				liveStore.host.openSettings();
				return;
			}
			handle.kernel.set.activeUI('dialog');
			requestEngine();
		},
	};
	const deferredSessionFallback = {
		has: (target: unknown) => staticBannerHas(snapshot, target),
		pendingOptBackIns: [],
		press: () => {
			requestEngine();
			return Promise.resolve({
				ok: false as const,
				reason: 'pending' as const,
			});
		},
		save: () => {
			requestEngine();
			return Promise.resolve({
				ok: false as const,
				reason: 'pending' as const,
			});
		},
		slotText: () => null,
		subscribe: () => () => undefined,
		view: null,
	} as unknown as SvelteConsentSession;
	const deferredControllerFallback = {
		bind: () => () => undefined,
		cancelOptBackIn: () => undefined,
		closeSettings: () => deferredHost.closeSettings(),
		confirmOptBackIn: () => Promise.resolve(),
		dispose: () => undefined,
		getState: () => EMPTY_SURFACE_STATE,
		hideBanner: () => undefined,
		observe: () => () => undefined,
		openSettings: () => deferredHost.openSettings(),
		showBanner: () => {
			requestEngine();
		},
		subscribe: () => () => undefined,
	} as unknown as SessionStore['controller'];
	const deferredPartsFallback = {
		close: () => null,
		equalWeight: () => ({
			groupClass: () => undefined,
			shared: () => undefined,
		}),
		legalLinks: () => [],
		noticeAction: () => null,
		vendorSheet: () => ({ description: '', empty: '', rows: [], title: '' }),
	} as unknown as SessionParts;
	const deferredSessionStore: SessionStore = {
		get controller() {
			return liveStore ? liveStore.controller : deferredControllerFallback;
		},
		get host() {
			return liveStore ? liveStore.host : deferredHost;
		},
		set host(next) {
			if (liveStore) {
				liveStore.host = next;
			}
		},
		get parts() {
			return liveStore ? liveStore.parts : deferredPartsFallback;
		},
		get rendered() {
			return liveStore ? liveStore.rendered : EMPTY_SURFACE_STATE;
		},
		get session() {
			return liveStore ? liveStore.session : deferredSessionFallback;
		},
		get state() {
			if (liveStore) {
				return liveStore.state;
			}
			if (!canDefer || snapshot.resolution.status !== 'matched') {
				return EMPTY_SURFACE_STATE;
			}
			const wording = snapshot.wording as {
				rights?: { privacyChoices?: string };
				slots?: Record<string, string>;
				trigger?: { label?: string };
			} | null;
			return {
				...EMPTY_SURFACE_STATE,
				settings: { orderedActions: ['save'] },
				slots: {
					...EMPTY_SURFACE_STATE.slots,
					'link.privacy-choices':
						wording?.slots?.['link.privacy-choices'] ||
						wording?.rights?.privacyChoices ||
						'Your Privacy Choices',
					'trigger.label':
						wording?.slots?.['trigger.label'] || wording?.trigger?.label || '',
				},
			} as unknown as typeof EMPTY_SURFACE_STATE;
		},
	};

	setSessionStore(deferredSessionStore);

	setDeferredSessionHolder({
		get current() {
			return liveStore;
		},
		wake: () => requestEngine(),
	});

	setRawConsentContext({
		clearRecords: () => deferredRuntimeProxy.clearRecords(),
		get explicitIABTab() {
			return liveState?.iab?.preferenceCenterTab ?? null;
		},
		get hostPresentation() {
			return options.presentation;
		},
		get kernel() {
			return handle.kernel;
		},
		get manager() {
			return handle.kernel;
		},
		runtime: deferredRuntimeProxy,
		get snapshot() {
			return snapshot;
		},
		get state() {
			return deferredConsentState;
		},
	});

	setThemeContext({
		get colorScheme() {
			return options.colorScheme;
		},
		get disableAnimation() {
			return options.disableAnimation ?? reducedMotion;
		},
		get legalLinks() {
			return options.legalLinks;
		},
		get noStyle() {
			return options.noStyle;
		},
		get nonce() {
			return options.nonce;
		},
		get preloadDialog() {
			return options.preloadDialog;
		},
		get scrollLock() {
			return options.scrollLock;
		},
		get styles() {
			return options.styles;
		},
		get theme() {
			return liveTheme ?? options.theme;
		},
		get trapFocus() {
			return options.trapFocus;
		},
	});

	const handleEngineReady = (payload: {
		runtime: ConsentRuntime;
		owned?: ConsentProviderRuntime;
		store: SessionStore;
		state: ConsentManagerState;
		replayDecisiveTap: () => boolean;
	}) => {
		stopWake?.();
		stopWake = undefined;
		realRuntime = payload.runtime;
		flushQueuedRuntimeState(payload.runtime);
		liveState = payload.state;
		handle.attach(payload.runtime.kernel);
		const replayedDecisive = payload.replayDecisiveTap();
		liveStore = payload.store;
		if (
			replayedDecisive ||
			(!payload.store.state.banner &&
				payload.runtime.kernel.getSnapshot().activeUI !== 'dialog')
		) {
			removeStaticBannerFromDom();
		}
	};

	const handleRuntimeSwap = (nextKernel: ConsentKernel) => {
		handle.attach(nextKernel);
	};

	let observedInitialOptions = false;
	$effect(() => {
		const current = options;
		void current.enabled;
		void current.scripts;
		void current.legalLinks;
		void current.consentSource;
		void current.remoteScripts;
		void current.overrides;
		void current.iab;
		void current.networkBlocker;
		void current.mode;
		void externalRuntime;
		if (!observedInitialOptions) {
			observedInitialOptions = true;
			return;
		}
		if (!EngineHost) {
			requestEngine();
		}
	});

	onMount(() => {
		if (!canDefer) {
			void loadEngine();
			return;
		}
		stopWake = watchStaticBannerWake({
			iframeBlocker: options.iframeBlocker !== false,
			onBannerIntent: (action) => {
				if (action === 'customize' || action === 'opt-out') {
					warmAsync(() => import('./prompt/prompt.svelte'));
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
					startEarlyStaticBannerScripts(
						options.scripts ?? [],
						next,
						options.nonce,
						options.scriptLoader?.sources
					);
				}
			},
			onMatched: (matchedInit) => {
				handle.setSnapshot(
					resolvedStaticBannerSnapshot(initialSnapshot, matchedInit)
				);
			},
			onWake: () => {
				void loadEngine();
			},
			storageKey: options.storageConfig?.storageKey,
		});
		return () => {
			stopWake?.();
			stopWake = undefined;
		};
	});

	onDestroy(() => {
		active = false;
		stopWake?.();
		stopWake = undefined;
		unsubStandIn();
		handle.dispose();
	});

	const HostComponent = $derived(
		EngineHost as unknown as Component<{
			externalRuntime?: ConsentRuntime;
			standInKernel: ConsentKernel;
			options: ProviderOptionsInput;
			onBeforeStart?: (runtime: ConsentRuntime) => void;
			onReady: typeof handleEngineReady;
			onRuntimeSwap: typeof handleRuntimeSwap;
			onReducedMotionChange: (reduced: boolean) => void;
			onThemeChange: (theme: Theme | undefined) => void;
		}> | null
	);
</script>

{#if props.children}
	{@render props.children()}
{/if}
{#if HostComponent}
	<HostComponent
		{externalRuntime}
		standInKernel={handle.kernel}
		{options}
		onBeforeStart={flushQueuedRuntimeState}
		onReady={handleEngineReady}
		onRuntimeSwap={handleRuntimeSwap}
		onReducedMotionChange={(reduced) => {
			reducedMotion = reduced;
		}}
		onThemeChange={(theme) => {
			liveTheme = theme;
		}}
	/>
{/if}
