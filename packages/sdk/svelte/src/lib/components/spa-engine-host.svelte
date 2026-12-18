<script lang="ts">
	/**
	 * Dynamically loaded policies session engine host for static-banner Svelte
	 * SPAs. Runs inside `<DeferredSpaProvider>` only once consent interaction,
	 * an early tap, a policy/stored-choice mismatch, or a programmatic consent
	 * API call wakes the engine.
	 *
	 * @internal
	 */
	import {
		applyExperimentTheme,
		contractTwoHas,
		IABUnavailableError,
	} from '@inth/sdk/engine';
	import type { ConsentKernel } from '@inth/sdk/engine';
	import type { IABHandle } from '@inth/sdk/iab';
	import type {
		ConsentProviderRuntime,
		ConsentRuntime,
	} from '@inth/sdk/runtime';
	import {
		readPendingStaticTap,
		whenNotPressingStaticBanner,
	} from '@inth/sdk/runtime/deferred-boot';
	import { onKernelSession } from '@inth/sdk/session';
	import { iabSurfaceActions } from '@inth/sdk/surface-state';
	import {
		generatePolicyAppearanceCSS,
		mergePolicyAppearanceTheme,
		POLICY_APPEARANCE_STYLE_ID,
	} from '@inth/sdk/ui/theme';
	import type { PolicyAppearance, Theme } from '@inth/sdk/ui/theme';
	import {
		prefersReducedMotion,
		setupColorScheme,
		subscribeReducedMotion,
	} from '@inth/sdk/ui/utils';
	import { replayStaticBannerTap } from '@inth/sdk/ui/utils/static-banner-replay';
	import { onDestroy, onMount, untrack } from 'svelte';

	import type {
		ConsentManagerState,
		SvelteIABState,
	} from '../consent-context.model';
	import { createOwnedRuntime } from '../create-owned-runtime';
	import { createFirstPaintSession } from '../first-paint-session';
	import {
		createConsentState,
		isSessionIAB,
	} from '../get-consent-context.svelte';
	import { isIABConfigured } from '../lazy-create-iab';
	import { runtimeOptionsFor } from '../resolve-provider-options';
	import type { ProviderOptionsInput } from '../resolve-provider-options';
	import type { SessionStore, SvelteConsentSession } from '../session-binding';
	import { createDynamicSessionStore } from '../session.svelte';

	const SESSION_SETTLE_MS = 5000;

	const sessionSettled = (runtime: ConsentRuntime): Promise<void> => {
		const settled = () => {
			const snapshot = runtime.kernel.getSnapshot();
			if (snapshot.policyPending) {
				return false;
			}
			// Wait for a parked reload tap to finish replaying before attaching
			// so subscribers never observe an intermediate `explicitChoice: null`.
			if (snapshot.explicitChoice === null && readPendingStaticTap()) {
				return false;
			}
			return (
				snapshot.externalPermissions !== undefined ||
				(snapshot.session !== null &&
					snapshot.session !== undefined &&
					snapshot.session.status !== 'pending')
			);
		};
		if (settled()) {
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			const wait: {
				timer?: ReturnType<typeof setTimeout>;
				stopKernel?: () => void;
				stopRuntime?: () => void;
			} = {};
			const done = () => {
				clearTimeout(wait.timer);
				wait.stopKernel?.();
				wait.stopRuntime?.();
				resolve();
			};
			const check = () => {
				if (settled()) {
					done();
				}
			};
			const watchKernel = () => {
				wait.stopKernel?.();
				wait.stopKernel = runtime.kernel.subscribe(check);
			};
			wait.timer = setTimeout(done, SESSION_SETTLE_MS);
			wait.stopRuntime = runtime.subscribe(() => {
				watchKernel();
				check();
			});
			watchKernel();
		});
	};

	let {
		externalRuntime,
		getPendingTap,
		onBeforeStart,
		onReady,
		onReducedMotionChange,
		onRuntimeSwap,
		onThemeChange,
		options,
		standInKernel,
	}: {
		externalRuntime?: ConsentRuntime;
		standInKernel: ConsentKernel;
		getPendingTap: () => ReturnType<typeof readPendingStaticTap>;
		options: ProviderOptionsInput;
		onBeforeStart?: (runtime: ConsentRuntime) => void;
		onReady: (payload: {
			runtime: ConsentRuntime;
			owned?: ConsentProviderRuntime;
			store: SessionStore;
			state: ConsentManagerState;
			replayedDecisive: boolean;
		}) => void;
		onRuntimeSwap: (kernel: ConsentKernel) => void;
		onReducedMotionChange: (reduced: boolean) => void;
		onThemeChange: (theme: Theme | undefined) => void;
	} = $props();

	let attached = $state(false);

	// The loader waits until a static-banner tap has replayed into the
	// session. Its first pass then sees the visitor's choice and adopts the
	// scripts the tap started, rather than removing them and inserting them
	// again once the choice arrives.
	let releaseScriptLoader: () => void = () => undefined;
	const scriptLoaderHold = new Promise<void>((resolve) => {
		releaseScriptLoader = resolve;
	});
	const ownedRuntime: ConsentProviderRuntime | undefined =
		untrack(() => externalRuntime) === undefined
			? untrack(() =>
					createOwnedRuntime(runtimeOptionsFor(options), scriptLoaderHold)
				)
			: undefined;
	const runtime: ConsentRuntime =
		untrack(() => externalRuntime) ?? (ownedRuntime as ConsentProviderRuntime);
	const initialSession = untrack(() =>
		options.firstPaint ? createFirstPaintSession(options.firstPaint) : null
	);

	const initialKernel = runtime.kernel;
	let currentKernel = $state.raw<ConsentKernel>(initialKernel);
	let currentSnapshot = $state(initialKernel.getSnapshot());
	let iabHandle = $state.raw<IABHandle | null>(
		(runtime.iab as IABHandle | null) ?? null
	);
	let iabTab = $state<'purposes' | 'vendors' | null>(null);
	let iabStoreRevision = $state(0);
	let unsubIABStore: (() => void) | null = null;

	const followIABStore = (next: IABHandle | null) => {
		unsubIABStore?.();
		unsubIABStore =
			next?.subscribe?.(() => {
				iabStoreRevision += 1;
			}) ?? null;
		iabStoreRevision += 1;
	};
	followIABStore(untrack(() => iabHandle));

	const getIABState = (): SvelteIABState | null => {
		void iabStoreRevision;
		const iab = iabHandle?.getState?.() ?? null;
		if (!iab) {
			return null;
		}
		return {
			...iab,
			...iabSurfaceActions(iabHandle),
			config: { cmpId: iab.cmpId, enabled: iab.enabled },
			isLoadingGVL: iab.enabled && !iab.gvl,
			nonIABVendors: iab.customVendors,
			preferenceCenterTab: iabTab ?? 'purposes',
			setPreferenceCenterTab(tab) {
				iabTab = tab;
			},
		};
	};

	const ownedSession = createDynamicSessionStore(initialSession, (target) =>
		contractTwoHas(currentSnapshot, target as never)
	);

	const fullState = createConsentState(() => standInKernel, {
		clearRecords: () => runtime.clearRecords(),
		getConsentCategories: () => {
			void currentSnapshot;
			return runtime.consentCategories;
		},
		getExperiment: () => runtime.experiment,
		getExplicitIABTab: () => iabTab,
		getIAB: getIABState,
		getLegalLinks: () => options.legalLinks,
		getPresentation: () => options.presentation,
		getSessionStore: () => ownedSession.store,
		getSnapshot: () => currentSnapshot,
		getTheme: () => options.theme,
		runtime,
		setLanguage: (code) => runtime.setLanguage(code),
	});

	let unsubKernelSession: (() => void) | null = null;
	const followKernelSession = (targetKernel: ConsentKernel) => {
		unsubKernelSession?.();
		unsubKernelSession = onKernelSession(targetKernel, (liveSession) => {
			if (
				typeof (liveSession as { slotText?: unknown }).slotText === 'function'
			) {
				ownedSession.attach(liveSession as unknown as SvelteConsentSession);
			}
		});
	};
	followKernelSession(initialKernel);

	let unsubSnapshot = initialKernel.subscribe((next) => {
		currentSnapshot = next;
	});

	const unsubIAB = runtime.subscribe(() => {
		iabHandle = (runtime.iab as IABHandle | null) ?? null;
		followIABStore(iabHandle);
	});
	const unsubRuntime = ownedRuntime?.subscribe(() => {
		if (ownedRuntime.kernel === currentKernel) {
			return;
		}
		unsubSnapshot();
		currentKernel = ownedRuntime.kernel;
		currentSnapshot = currentKernel.getSnapshot();
		ownedSession.attach(null);
		followKernelSession(currentKernel);
		unsubSnapshot = currentKernel.subscribe((next) => {
			currentSnapshot = next;
		});
		onRuntimeSwap(currentKernel);
	});

	onMount(() => {
		let active = true;
		onReducedMotionChange(prefersReducedMotion());
		const stopMotion = subscribeReducedMotion((reduced) => {
			onReducedMotionChange(reduced);
		});
		onBeforeStart?.(runtime);
		if (ownedRuntime) {
			ownedRuntime.start();
		}
		void (async () => {
			try {
				await sessionSettled(runtime);
				await whenNotPressingStaticBanner();
				if (!active) {
					return;
				}
				iabHandle = (runtime.iab as IABHandle | null) ?? null;
				followIABStore(iabHandle);
				// Attaching drains queued settings requests. Record the earlier
				// choice first so it cannot dismiss the visitor's newer dialog.
				const replayedDecisive = await replayStaticBannerTap(
					runtime.kernel,
					ownedSession.store.controller,
					getPendingTap()
				);
				if (!active) {
					return;
				}
				onReady({
					owned: ownedRuntime,
					replayedDecisive,
					runtime,
					state: fullState,
					store: ownedSession.store,
				});
				attached = true;
			} finally {
				releaseScriptLoader();
			}
		})();
		return () => {
			active = false;
			stopMotion();
			releaseScriptLoader();
			ownedRuntime?.dispose();
		};
	});

	$effect(() => {
		const nextOptions = runtimeOptionsFor(options);
		if (!ownedRuntime) {
			return;
		}
		void (async () => {
			try {
				await ownedRuntime.update(nextOptions as never);
			} catch {
				// Option updates report their own failure.
			}
		})();
	});

	$effect(() => setupColorScheme(options.colorScheme));

	const iabUnavailable = $derived(
		ownedRuntime !== undefined &&
			!isIABConfigured(options.iab) &&
			currentSnapshot.externalPermissions === undefined &&
			isSessionIAB(currentSnapshot)
	);
	const throwIABUnavailable = (): never => {
		throw new IABUnavailableError(
			'`iab` is not set',
			'Set `iab` on <InthProvider> and render <IABConsentBanner>'
		);
	};

	const policyAppearance = $derived<PolicyAppearance | undefined>(
		ownedSession.store.state.appearance ??
			(currentSnapshot.policy?.appearance as PolicyAppearance | undefined)
	);
	const userTheme = $derived(
		applyExperimentTheme(
			options.theme,
			runtime.experiment,
			currentSnapshot.experiment
		)
	);
	const effectiveTheme = $derived(
		mergePolicyAppearanceTheme(userTheme, policyAppearance)
	);
	$effect(() => {
		onThemeChange(effectiveTheme);
	});

	const policyAppearanceStyle = $derived.by(() => {
		if (options.noStyle) {
			return '';
		}
		const css = generatePolicyAppearanceCSS(
			policyAppearance,
			options.colorScheme
		);
		if (!css) {
			return '';
		}
		const nonceAttr = options.nonce
			? ` nonce="${options.nonce.replaceAll('"', '&quot;')}"`
			: '';
		return `<style id="${POLICY_APPEARANCE_STYLE_ID}"${nonceAttr}>${css}</${'style'}>`;
	});

	onDestroy(() => {
		unsubSnapshot();
		unsubIAB();
		unsubIABStore?.();
		unsubKernelSession?.();
		unsubRuntime?.();
		ownedSession.dispose();
	});
</script>

<svelte:head>
	{#if policyAppearanceStyle}
		{@html policyAppearanceStyle}
	{/if}
</svelte:head>

{#if iabUnavailable}
	{throwIABUnavailable()}
{/if}
<!-- The automatic banner follower must see the live surface. Running it
     against the stand-in queues a banner after an explicit settings click. -->
{#if attached}
	<ownedSession.store.parts.RequiredLinks store={ownedSession.store} />
{/if}
