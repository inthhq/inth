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
		clearPendingStaticTap,
		pendingStaticTapMatchesScope,
		readPendingStaticTap,
		whenNotPressingStaticBanner,
	} from '@inth/sdk/runtime/deferred-boot';
	import { earlyTapQueue } from '@inth/sdk/runtime/page-globals';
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
	import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
	import { NO_SURFACE_HOST } from '@inth/sdk/ui/utils/surface-parts';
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
		options: ProviderOptionsInput;
		onBeforeStart?: (runtime: ConsentRuntime) => void;
		onReady: (payload: {
			runtime: ConsentRuntime;
			owned?: ConsentProviderRuntime;
			store: SessionStore;
			state: ConsentManagerState;
			replayDecisiveTap: () => boolean;
		}) => void;
		onRuntimeSwap: (kernel: ConsentKernel) => void;
		onReducedMotionChange: (reduced: boolean) => void;
		onThemeChange: (theme: Theme | undefined) => void;
	} = $props();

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

	const clearPendingOncePersisted = (): void => {
		if (runtime.kernel.getSnapshot().explicitChoice !== null) {
			clearPendingStaticTap();
			return;
		}
		const stop = runtime.kernel.subscribe((next) => {
			if (next.explicitChoice !== null) {
				clearPendingStaticTap();
				stop();
			}
		});
	};

	const replayDecisiveTap = (): boolean => {
		const taps = earlyTapQueue()?.taps ?? [];
		const hasDecisive = taps.some((tap) => tap.action !== 'customize');
		if (hasDecisive) {
			replayEarlyTaps(ownedSession.store.controller, NO_SURFACE_HOST);
			clearPendingOncePersisted();
			return true;
		}
		const pending = readPendingStaticTap();
		if (pending) {
			const livePurposes = runtime.kernel.getSnapshot().session?.choicePurposes;
			if (!pendingStaticTapMatchesScope(pending, livePurposes)) {
				clearPendingStaticTap();
				return false;
			}
			ownedSession.store.controller.replayTap(
				{ action: pending.action, at: pending.at, prompt: pending.policy },
				NO_SURFACE_HOST
			);
			clearPendingOncePersisted();
			return true;
		}
		return false;
	};

	/**
	 * Lets the script loader start once a replayed tap's choice is in the
	 * session, or after 500 ms, as the Vue shell waits for it.
	 */
	const releaseAfterReplay = async (replayed: boolean): Promise<void> => {
		if (replayed && runtime.kernel.getSnapshot().explicitChoice === null) {
			await new Promise<void>((resolve) => {
				let stop = (): void => undefined;
				const timer = setTimeout(() => {
					stop();
					resolve();
				}, 500);
				stop = runtime.kernel.subscribe((next) => {
					if (next.explicitChoice !== null) {
						clearTimeout(timer);
						stop();
						resolve();
					}
				});
			});
		}
		releaseScriptLoader();
	};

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
			let replayed = false;
			try {
				await sessionSettled(runtime);
				await whenNotPressingStaticBanner();
				if (!active) {
					return;
				}
				iabHandle = (runtime.iab as IABHandle | null) ?? null;
				followIABStore(iabHandle);
				onReady({
					owned: ownedRuntime,
					replayDecisiveTap: () => {
						replayed = replayDecisiveTap();
						return replayed;
					},
					runtime,
					state: fullState,
					store: ownedSession.store,
				});
			} finally {
				await releaseAfterReplay(replayed);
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
<ownedSession.store.parts.RequiredLinks store={ownedSession.store} />
