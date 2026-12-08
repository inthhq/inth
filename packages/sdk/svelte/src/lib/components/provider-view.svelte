<!--
	@component
	The provider's state, context and markup, around a policies session runtime
	it is handed. `InthProvider` from `@inth/svelte` hands it the session
	runtime it creates (or a borrowed runtime); `InthProvider` from
	`@inth/svelte/kit` hands it the server's first-paint state and, in the
	browser, the deferred session runtime until the engine loads.

	@internal
-->
<script lang="ts">
	import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk/engine';
	import {
		applyExperimentTheme,
		contractTwoHas,
		IABUnavailableError,
	} from '@inth/sdk/engine';
	import type { IABHandle } from '@inth/sdk/iab';
	import type {
		ConsentProviderRuntime,
		ConsentRuntime,
	} from '@inth/sdk/runtime';
	import { onKernelSession, wakeKernelSession } from '@inth/sdk/session';
	import { iabSurfaceActions } from '@inth/sdk/surface-state';
	import {
		generatePolicyAppearanceCSS,
		mergePolicyAppearanceTheme,
		POLICY_APPEARANCE_STYLE_ID,
		warnOnUnappliedThemeTokens,
	} from '@inth/sdk/ui/theme';
	import type { PolicyAppearance } from '@inth/sdk/ui/theme';
	import {
		prefersReducedMotion,
		setupColorScheme,
		subscribeReducedMotion,
	} from '@inth/sdk/ui/utils';
	import { BROWSER, DEV } from 'esm-env';
	import type { Snippet } from 'svelte';
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { SvelteIABState } from '../consent-context.model';
	import {
		isSessionIAB,
		setConsentContext,
	} from '../get-consent-context.svelte';
	import { setThemeContext } from '../get-theme-context';
	import { isIABConfigured } from '../lazy-create-iab';
	import { startOnServer } from '../register-server-script-start';
	import { runtimeOptionsFor } from '../resolve-provider-options';
	import type { ProviderOptionsInput } from '../resolve-provider-options';
	import {
		getSessionStore,
		setSessionHostRegistry,
		setSessionStore,
	} from '../session-binding';
	import type { SessionStore, SvelteConsentSession } from '../session-binding';
	import { createDynamicSessionStore } from '../session.svelte';

	interface ProviderViewProps {
		children?: Snippet;
		/** The provider's resolved options. */
		options: ProviderOptionsInput;
		runtime: ConsentRuntime;
		/**
		 * The same runtime when the provider owns it: this component starts,
		 * updates and disposes it. Absent for a borrowed runtime.
		 */
		owned?: ConsentProviderRuntime;
		/** Optional read-only first-paint session used during SSR / hydration. */
		initialSession?: SvelteConsentSession | null;
		/** `<meta name="inth-modulepreload">` content, or `''`. */
		preloadMarker: string;
		/**
		 * HTML rendered after the children: the boot data the SvelteKit
		 * `InthProvider` leaves for the browser, else `''`.
		 */
		boot?: string;
	}

	let props: ProviderViewProps = $props();

	const children = $derived(props.children);
	const options = $derived(props.options);
	const runtimeOptions = () => runtimeOptionsFor(options);

	const runtime = untrack(() => props.runtime);
	const ownedRuntime = untrack(() => props.owned);
	const ownsRuntime = ownedRuntime !== undefined;
	const preloadMarker = untrack(() => props.preloadMarker);
	const boot = untrack(() => props.boot ?? '');

	// When firstPaint already opens gates for some `scripts`, the server render
	// starts them from the HTML before hydration.
	if (
		ownsRuntime &&
		!BROWSER &&
		untrack(() =>
			Boolean(
				(options.scripts?.length || options.remoteScripts === true) &&
				options.firstPaint
			)
		)
	) {
		untrack(() => {
			const fp = options.firstPaint;
			if (!fp) {
				return;
			}
			startOnServer({
				...(options as unknown as Parameters<typeof startOnServer>[0]),
				prefetch: {
					initialFirstPaint: fp.payload,
					initialPolicyPending: false,
					initialScriptRegistry:
						(fp.init.scriptRegistry as
							| NonNullable<ConsentSnapshot['scriptRegistry']>
							| undefined) ?? undefined,
					now: fp.now,
				},
			});
		});
	}

	const { experiment } = runtime;

	// The rendered kernel. An owned runtime swaps it when `enabled` toggles.
	const initialKernel = runtime.kernel;
	let kernel = $state.raw<ConsentKernel>(initialKernel);
	let snapshot = $state<ConsentSnapshot>(initialKernel.getSnapshot());
	let iabHandle = $state.raw<IABHandle | null>(
		untrack(() => runtime.iab as IABHandle | null)
	);
	let iabTab = $state<'purposes' | 'vendors' | null>(null);

	let iabStoreRevision = $state(0);
	let unsubscribeIABStore: (() => void) | null = null;
	const followIABStore = (next: IABHandle | null) => {
		unsubscribeIABStore?.();
		unsubscribeIABStore =
			next?.subscribe?.(() => {
				iabStoreRevision += 1;
			}) ?? null;
		iabStoreRevision += 1;
	};

	const getIABState = function getIABState(): SvelteIABState | null {
		void iabStoreRevision;
		const iab = iabHandle?.getState?.() ?? null;
		if (iab) {
			return {
				...iab,
				...iabSurfaceActions(iabHandle),
				config: {
					cmpId: iab.cmpId,
					enabled: iab.enabled,
				},
				isLoadingGVL: iab.enabled && !iab.gvl,
				nonIABVendors: iab.customVendors,
				preferenceCenterTab: iabTab ?? 'purposes',
				setPreferenceCenterTab(tab) {
					iabTab = tab;
				},
			};
		}
		if (
			!BROWSER &&
			isIABConfigured(options.iab) &&
			options.firstPaint?.init.policy.adapters.some(
				(adapter) => adapter.kind === 'iab-tcf'
			) === true
		) {
			const iabOpts =
				typeof options.iab === 'object' && options.iab !== null
					? options.iab
					: {};
			const noop = () => undefined;
			const gvl = iabOpts.gvl ?? null;
			return {
				acceptAll: noop,
				adTechProviderConsents: {},
				adTechProviders: [],
				authority: null,
				cmpId: iabOpts.cmpId ?? null,
				config: {
					cmpId: iabOpts.cmpId ?? null,
					enabled: true,
				},
				customVendors: iabOpts.customVendors ?? [],
				enabled: true,
				gvl,
				isLoadingGVL: !gvl,
				nonIABVendors: iabOpts.customVendors ?? [],
				preferenceCenterTab: iabTab ?? 'purposes',
				publisherRestrictions: iabOpts.publisherRestrictions ?? [],
				purposeConsents: {},
				purposeLegitimateInterests: {},
				rejectAll: noop,
				save: () => Promise.resolve(),
				setAdTechProviderConsent: noop,
				setPreferenceCenterTab(tab) {
					iabTab = tab;
				},
				setPurposeConsent: noop,
				setPurposeLegitimateInterest: noop,
				setPurposeObjection: noop,
				setSpecialFeatureOptIn: noop,
				setVendorConsent: noop,
				setVendorLegitimateInterest: noop,
				specialFeatureOptIns: {},
				tcString: null,
				vendorConsents: {},
				vendorLegitimateInterests: {},
			};
		}
		return null;
	};

	// Policies session store: if a parent called `setConsentSession()` around
	// this provider, use it; otherwise create one driven by the kernel's live
	// `ConsentSession` (seeded on SSR/hydration from `initialSession`).
	const parentSessionStore = getSessionStore();
	const ownedSession = parentSessionStore
		? null
		: createDynamicSessionStore(
				untrack(() => props.initialSession ?? null),
				(target) => contractTwoHas(snapshot, target as never),
				() => {
					void wakeKernelSession(kernel);
				}
			);
	if (ownedSession) {
		setSessionStore(ownedSession.store);
	}
	let childSessionStore = $state.raw<SessionStore | null>(null);
	setSessionHostRegistry({
		attach(store) {
			childSessionStore = store;
			return () => {
				if (childSessionStore === store) {
					childSessionStore = null;
				}
			};
		},
	});
	const activeSessionStore = $derived(
		childSessionStore ?? parentSessionStore ?? ownedSession?.store ?? null
	);

	let unsubscribeKernelSession: (() => void) | null = null;
	const followKernelSession = (targetKernel: ConsentKernel) => {
		unsubscribeKernelSession?.();
		unsubscribeKernelSession = null;
		if (!ownedSession) {
			return;
		}
		unsubscribeKernelSession = onKernelSession(targetKernel, (liveSession) => {
			if (
				typeof (liveSession as { slotText?: unknown }).slotText === 'function'
			) {
				ownedSession.attach(liveSession as unknown as SvelteConsentSession);
			}
		});
	};
	followKernelSession(initialKernel);

	setConsentContext(() => kernel, {
		clearRecords: () => runtime.clearRecords(),
		getConsentCategories: () => {
			void snapshot;
			return runtime.consentCategories;
		},
		getExperiment: () => experiment,
		getExplicitIABTab: () => iabTab,
		getIAB: getIABState,
		getLegalLinks: () => options.legalLinks,
		getPresentation: () => options.presentation,
		getSessionStore: () => activeSessionStore,
		getSnapshot: () => snapshot,
		getTheme: () => options.theme,
		runtime,
		setLanguage: (code) => runtime.setLanguage(code),
	});

	let unsubscribe = initialKernel.subscribe((next) => {
		snapshot = next;
	});

	// IAB is opt-in. When the resolved policy carries `iab-tcf` and `iab` is
	// not configured, throw so the site configures `iab` and `<IABConsentBanner>`.
	const iabUnavailable = $derived(
		ownsRuntime &&
			!isIABConfigured(options.iab) &&
			snapshot.externalPermissions === undefined &&
			(isSessionIAB(snapshot) ||
				options.firstPaint?.init.policy.adapters.some(
					(adapter) => adapter.kind === 'iab-tcf'
				) === true)
	);
	const throwIABUnavailable = function throwIABUnavailable(): never {
		throw new IABUnavailableError(
			'`iab` is not set',
			'Set `iab` on <InthProvider> and render <IABConsentBanner>'
		);
	};

	followIABStore(untrack(() => iabHandle));
	const unsubscribeIAB = runtime.subscribe(() => {
		iabHandle = runtime.iab as IABHandle | null;
		followIABStore(iabHandle);
	});
	// Turning `enabled` off renders a permissive kernel; follow it.
	const unsubscribeRuntime = ownedRuntime?.subscribe(() => {
		if (ownedRuntime.kernel === kernel) {
			return;
		}
		unsubscribe();
		({ kernel } = ownedRuntime);
		snapshot = kernel.getSnapshot();
		if (ownedSession) {
			ownedSession.attach(null);
			followKernelSession(kernel);
		}
		unsubscribe = kernel.subscribe((next) => {
			snapshot = next;
		});
	});

	onMount(() => {
		if (!ownsRuntime) {
			return;
		}
		runtime.start();
		snapshot = kernel.getSnapshot();
		return () => {
			unsubscribeIABStore?.();
			unsubscribeIABStore = null;
			unsubscribeIAB();
			runtime.dispose();
		};
	});

	$effect(() => {
		// oxlint-disable-next-line promise/prefer-await-to-then -- An effect cannot await, and it must read the options synchronously to track them.
		ownedRuntime?.update(runtimeOptions() as never).catch(() => undefined);
	});

	const consentCategoriesOption = $derived(options.consentCategories);
	$effect(() => {
		if (!ownsRuntime && consentCategoriesOption) {
			runtime.setConsentCategories(consentCategoriesOption);
		}
	});

	let reducedMotion = $state(false);

	onMount(() => {
		reducedMotion = prefersReducedMotion();
		return subscribeReducedMotion((reduced) => {
			reducedMotion = reduced;
		});
	});

	const policyAppearance = $derived<PolicyAppearance | undefined>(
		activeSessionStore?.state.appearance ??
			(snapshot.policy?.appearance as PolicyAppearance | undefined)
	);
	const userTheme = $derived(
		applyExperimentTheme(options.theme, experiment, snapshot.experiment)
	);
	const effectiveTheme = $derived(
		mergePolicyAppearanceTheme(userTheme, policyAppearance)
	);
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

	$effect(() => {
		if (DEV) {
			warnOnUnappliedThemeTokens(
				userTheme,
				document,
				'Put the --inth-* variables, or the CSS from generateThemeCSS(theme), in your stylesheet and drop the tokens from `theme`. See https://inth.com/docs/frameworks/sveltekit/quickstart'
			);
		}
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
			return effectiveTheme;
		},
		get trapFocus() {
			return options.trapFocus;
		},
	});

	$effect(() => setupColorScheme(options.colorScheme));

	onDestroy(() => {
		unsubscribe();
		unsubscribeIAB();
		unsubscribeIABStore?.();
		unsubscribeKernelSession?.();
		unsubscribeRuntime?.();
		ownedSession?.dispose();
	});
</script>

<svelte:head>
	{#if preloadMarker}
		<meta
			name="inth-modulepreload"
			content={preloadMarker}
		/>
	{/if}
	{#if policyAppearanceStyle}
		{@html policyAppearanceStyle}
	{/if}
</svelte:head>

{#if iabUnavailable}
	{throwIABUnavailable()}
{:else if children}
	{@render children()}
{/if}
{#if activeSessionStore}
	<activeSessionStore.parts.RequiredLinks store={activeSessionStore} />
{/if}
{@html boot}
