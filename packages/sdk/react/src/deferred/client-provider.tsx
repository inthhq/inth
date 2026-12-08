'use client';

/**
 * `InthProvider` for client-rendered apps (`#consent-provider` browser
 * condition). Loads `./client-engine` dynamically through a lean client
 * deferred shell so the page mounts without pulling SSR commit, plain-script,
 * or first-paint-projection modules into the first-load bundle.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	AllConsentNames,
	ConsentKernel,
	ConsentSnapshot,
	Script,
} from '@inth/sdk/engine';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import {
	EARLY_TAP_HOLD_PRESSES_KEY,
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
	earlyTapQueue,
	PREFETCH_WINDOW_KEY,
	STARTED_KEY,
	STATIC_BANNER_ATTR,
	STATIC_BANNER_STATE_KEY,
} from '@inth/sdk/runtime/page-globals';
import type { StartedElement } from '@inth/sdk/runtime/page-globals';
import type { FirstPaint, FirstPaintPayload } from '@inth/sdk/session';
import type { ComponentType, ReactNode } from 'react';
import {
	createElement,
	Suspense,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';

import type { PrivacyChoicesLinkProjection } from '../components/privacy-choices-link/session-privacy-choices-link.model';
import {
	KernelContext,
	ProviderServicesContext,
	StreamedFirstPaintContext,
	StreamedPrefetchContext,
} from '../context';
import { SessionSurfaceContext } from '../context/session-surface-context';
import type { SessionSurface } from '../context/session-surface-context';
import { useColorScheme } from '../hooks/use-color-scheme';
import { useIsHydrated } from '../hooks/use-is-hydrated';
import type {
	InthProviderOptions,
	InthProviderProps,
	OwnedRuntimeProviderProps,
} from '../provider';
import { V3ThemeProvider } from '../theme-provider';
import type { ReactComponentSlots } from '../types/react-slots.model';
import type { V3UIConfigValue } from '../use-ui-config';
import { createBannerHold } from './banner-hold';
import type { BannerHold } from './banner-hold';
import type * as ClientEngine from './client-engine';
import { createDeferredKernel } from './create-deferred-kernel';
import type { DeferredKernelHandle } from './create-deferred-kernel';
import { deferredEntryOf, deferredScripts } from './deferred-registry.model';
import { DeferredSessionContext } from './deferred-session-context';
import type {
	DeferredSession,
	DeferredSessionStyle,
	SessionTapRecord,
} from './deferred-session-context';
import { iabProviderLoaded, whenIABProviderLoads } from './iab-loaded';
import {
	isScriptRunnableNow,
	scriptObservesConsent,
} from './immediate-script.model';
import { liveRootKey } from './live-root-key';
import { read } from './read';
import { record, recordOnce } from './recorded-promise.model';
import type { Recorded } from './recorded-promise.model';
import { watchForInput } from './visitor-input';

type EngineModule = typeof ClientEngine;

type DeferMode = 'none' | 'priority-images' | 'static-banner';

interface StaticBannerSignal {
	s?: 'matched' | 'rejected';
	i?: unknown;
}

type StaticBannerListener = (
	status: 'matched' | 'rejected',
	init?: unknown
) => void;

type StaticBannerMode =
	| { kind: 'matched'; init?: unknown }
	| { kind: 'pending' }
	| { kind: 'rejected' }
	| { kind: 'legacy' };

interface ClientShellSession extends DeferredSession {
	links: Recorded<ComponentType | undefined>;
	publishSurface: (
		surface: SessionSurface | null,
		links: ComponentType | undefined,
		firstPaintSurface?: SessionSurface | null
	) => void;
	applyStaticBannerTap: () => void;
	staticBannerMatched: boolean;
	staticBannerPolicy: string | undefined;
	dispose: () => void;
	resume: () => void;
}

const subscribeHydrated = (onStoreChange: () => void) => {
	onStoreChange();
	return () => undefined;
};
const hydratedOnClient = () => true;
const notHydratedOnServer = () => false;
const EMPTY_HTML = { __html: '' };

const OPTIONAL_PURPOSES = [
	'analytics',
	'experience',
	'functionality',
	'marketing',
] as const;

const STATIC_BANNER_OPERATIONS = [
	'purpose:necessary',
	'purpose:functionality',
	'purpose:experience',
	'purpose:analytics',
	'purpose:marketing',
] as const;

const CONSENT_SURFACE_SELECTOR = `${EARLY_TAP_ROOT},[data-inth-action],[data-inth-surface="trigger"],[data-inth-privacy-choices-link]`;

const loadPriorityImageScheduler = () =>
	import('@inth/sdk/ui/utils/schedule-deferred-engine');

const UNCONFIGURED = Object.freeze({
	policy: null,
	status: 'unconfigured',
}) as ConsentSnapshot['resolution'];

const clientPendingSnapshot = (input: {
	branding?: ConsentSnapshot['branding'];
	consentCategories?: readonly AllConsentNames[];
	gpc?: boolean;
	overrides?: InthProviderOptions['overrides'];
}): ConsentSnapshot => {
	const consentCategories = input.consentCategories?.length
		? [...new Set(input.consentCategories)].sort()
		: null;
	const override = input.overrides?.gpc;
	const detected = input.gpc === true;
	return Object.freeze({
		activeUI: 'none',
		branding: input.branding ?? 'inth',
		consentCategories,
		effectivePermissions: Object.freeze({
			analytics: false,
			experience: false,
			functionality: false,
			marketing: false,
			necessary: true,
		}),
		evaluatedAt: 0,
		evaluationPolicy: Object.freeze({
			choiceScope: consentCategories
				? OPTIONAL_PURPOSES.filter((c) => consentCategories.includes(c))
				: [...OPTIONAL_PURPOSES],
			gpcDenyCategories: [],
			model: 'opt-in',
			prompt: 'choice',
			scope: [...OPTIONAL_PURPOSES],
			scopeMode: 'strict',
		}),
		experiment: null,
		experimentPending: false,
		explicitChoice: null,
		externalPermissions: undefined,
		hosting: null,
		iab: null,
		location: null,
		model: 'opt-in',
		nextDeadline: null,
		noticeDismissal: null,
		optOut: null,
		overrides: Object.freeze({ ...input.overrides }),
		policy: null,
		policyPending: true,
		policyRule: Object.freeze({
			id: 'inth_fallback',
			model: 'opt-in',
			prompt: 'choice',
			rights: ['disclosure', 'preferences'],
			scope: [...OPTIONAL_PURPOSES],
			scopeMode: 'strict',
		}),
		policySnapshotToken: null,
		privacySignals: Object.freeze({
			gpc: Object.freeze({ active: override ?? detected, detected, override }),
		}),
		promptRequirement: Object.freeze({ kind: 'choice', reason: 'missing' }),
		resolution: UNCONFIGURED,
		restrictions: Object.freeze({}),
		revision: 0,
		scriptRegistry: null,
		subject: null,
		surfaceShownAt: Object.freeze({ banner: null, dialog: null }),
		translations: null,
		unclaimed: null,
		user: null,
		userConsentPending: false,
		vendorChoice: null,
		vendors: null,
		wording: null,
	}) as unknown as ConsentSnapshot;
};

const staticBannerGates = (
	granted: ReadonlySet<string> = new Set(['necessary'])
): ConsentSnapshot['gates'] =>
	new Map(
		STATIC_BANNER_OPERATIONS.map((key) => [
			key,
			{
				nextChangeAt: null,
				open: granted.has(key.slice(8)),
				reasons: [],
			},
		])
	);

const buildOptimisticTapSnapshot = (
	current: ConsentSnapshot,
	consentCategories: readonly AllConsentNames[] | undefined,
	granted: boolean,
	decidedAt: number
): ConsentSnapshot => {
	const configured = new Set<string>(
		consentCategories?.length
			? consentCategories
			: ['necessary', ...OPTIONAL_PURPOSES]
	);
	const openPurposes = new Set<string>(['necessary']);
	const categories: Partial<Record<AllConsentNames, { value: boolean }>> = {};
	for (const purpose of OPTIONAL_PURPOSES) {
		if (configured.has(purpose)) {
			categories[purpose] = { value: granted };
			if (granted) {
				openPurposes.add(purpose);
			}
		}
	}
	return Object.freeze({
		...current,
		activeUI: 'none',
		effectivePermissions: Object.freeze({
			analytics: openPurposes.has('analytics'),
			experience: openPurposes.has('experience'),
			functionality: openPurposes.has('functionality'),
			marketing: openPurposes.has('marketing'),
			necessary: true,
		}),
		explicitChoice: Object.freeze({
			categories: Object.freeze(categories),
			decidedAt,
		}),
		gates: staticBannerGates(openPurposes),
	}) as unknown as ConsentSnapshot;
};

const extractPolicyHash = (init: unknown): string | undefined => {
	const hash = (init as { policy?: { hash?: unknown } } | undefined)?.policy
		?.hash;
	return typeof hash === 'string' && hash.length > 0 ? hash : undefined;
};

const resolvedStaticSnapshot = (
	base: ConsentSnapshot,
	init?: unknown
): ConsentSnapshot => {
	const raw = init as
		| {
				branding?: ConsentSnapshot['branding'];
				policy?: ConsentSnapshot['policy'];
				wording?: ConsentSnapshot['wording'];
		  }
		| undefined;
	return Object.freeze({
		...base,
		activeUI: 'banner',
		branding: raw?.branding ?? base.branding,
		explicitChoice: null,
		firstLayer: 'choice',
		gates: staticBannerGates(),
		model: 'policies',
		policy: raw?.policy ?? base.policy,
		policyPending: false,
		resolution: Object.freeze({
			policy: raw?.policy ?? null,
			status: 'matched',
		}),
		wording: raw?.wording ?? null,
	}) as unknown as ConsentSnapshot;
};

const NON_PLAIN_SCRIPT_KEYS =
	'callbackOnly,textContent,onBeforeLoad,onLoad,onError,onDispose,onConsentChange,observeConsentBeforeLoad,persistAfterConsentRevoked,persistAfterDispose,anonymizeId,integration,integrationOptions,service,operation,vendor,vendorId,vendorDetails,iab,iabPurposes,iabLegIntPurposes,iabSpecialFeatures,validate,serverStart'.split(
		','
	);

const canStartAcceptedScript = (script: Script): boolean =>
	typeof script.src === 'string' &&
	script.src !== '' &&
	NON_PLAIN_SCRIPT_KEYS.every(
		(key) => (script as unknown as Record<string, unknown>)[key] === undefined
	);

const startAcceptedScripts = (
	scripts: readonly Script[],
	snapshot: ConsentSnapshot,
	nonce: string | undefined
): void => {
	if (scripts.length === 0 || typeof document === 'undefined') {
		return;
	}
	const host = window as unknown as Record<string, unknown>;
	host[STARTED_KEY] ??= {};
	const started = host[STARTED_KEY] as Record<string, StartedElement>;
	for (const script of scripts) {
		const key = script.resourceKey ?? script.id;
		const allowed = script.purpose
			? snapshot.effectivePermissions[script.purpose] === true
			: isScriptRunnableNow(script, snapshot);
		if (started[key] || !canStartAcceptedScript(script) || !allowed) {
			continue;
		}
		const element: StartedElement = document.createElement('script');
		element.src = script.src as string;
		element.__inthScript = script.id;
		element.__inthConsent = true;
		element.__inthEarly = true;
		if (script.async !== undefined) {
			element.async = script.async;
		}
		if (script.defer !== undefined) {
			element.defer = script.defer;
		}
		const scriptNonce = script.nonce ?? nonce;
		if (scriptNonce) {
			element.nonce = scriptNonce;
		}
		if (script.fetchPriority) {
			element.setAttribute('fetchpriority', script.fetchPriority);
		}
		for (const [name, value] of Object.entries(script.attributes ?? {})) {
			element.setAttribute(name, String(value));
		}
		const done = (event: Event) => {
			element.__inthDone = event.type === 'load' ? 'load' : 'error';
		};
		element.addEventListener('load', done);
		element.addEventListener('error', done);
		started[key] = element;
		(script.target === 'body'
			? (document.body ?? document.head)
			: document.head
		).append(element);
	}
};

const claimAcceptedScripts = (kernel: ConsentKernel): void => {
	if (typeof window === 'undefined') {
		return;
	}
	const entry = deferredEntryOf(kernel);
	if (!entry?.sources) {
		return;
	}
	const host = window as unknown as Record<string, unknown>;
	const started = host[STARTED_KEY] as
		| Record<string, StartedElement>
		| undefined;
	if (!started) {
		return;
	}
	const claim = (
		scripts: readonly Script[],
		owned: Map<string, string>
	): readonly string[] => {
		const mismatched: string[] = [];
		for (const script of scripts) {
			const key = script.resourceKey ?? script.id;
			const element = started[key];
			if (!element || !element.__inthEarly) {
				continue;
			}
			if (
				typeof script.src === 'string' &&
				element.getAttribute('src') === script.src
			) {
				if (!owned.has(key)) {
					owned.set(key, script.src);
					element.__inthOwners = (element.__inthOwners ?? 0) + 1;
				}
			} else {
				mismatched.push(key);
			}
		}
		return mismatched;
	};
	entry.plainOps ??= {
		changed: (scripts, owned) => {
			const nextByKey = new Map<string, string>();
			for (const script of scripts) {
				if (typeof script.src === 'string') {
					nextByKey.set(script.resourceKey ?? script.id, script.src);
				}
			}
			const gone: string[] = [];
			for (const [key, src] of owned) {
				if (nextByKey.get(key) !== src) {
					gone.push(key);
				}
			}
			return gone;
		},
		claim,
		isPlain: canStartAcceptedScript,
		release: (keys) => {
			for (const key of keys) {
				const element = started[key];
				if (!element?.__inthEarly) {
					continue;
				}
				element.__inthOwners = (element.__inthOwners ?? 1) - 1;
				if (element.__inthOwners <= 0 && !element.__inthAdopted) {
					element.remove();
					Reflect.deleteProperty(started, key);
				}
			}
		},
	};
	for (const [getScripts, owned] of entry.sources) {
		if (owned) {
			claim(getScripts(), owned);
		}
	}
};

const startAndClaimAcceptedScripts = (
	kernel: ConsentKernel,
	options: InthProviderOptions,
	snapshot: ConsentSnapshot
): void => {
	const sources = (options as { scriptLoader?: { sources?: unknown } })
		.scriptLoader?.sources;
	if (sources) {
		return;
	}
	startAcceptedScripts(
		[...deferredScripts(kernel), ...(options.scripts ?? [])],
		snapshot,
		options.nonce
	);
	claimAcceptedScripts(kernel);
};

const hasPrefetchEntry = (): boolean => {
	if (typeof window === 'undefined') {
		return false;
	}
	const map = (window as unknown as Record<string, unknown>)[
		PREFETCH_WINDOW_KEY
	];
	if (!map || typeof map !== 'object') {
		return false;
	}
	return Object.keys(map).length > 0;
};

const readStaticBannerMode = (): StaticBannerMode => {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return { kind: 'rejected' };
	}
	const host = window as unknown as Record<string, unknown>;
	const existing = host[STATIC_BANNER_STATE_KEY] as
		| StaticBannerSignal
		| StaticBannerListener
		| undefined;
	if (existing && typeof existing === 'object') {
		if (existing.s === 'matched') {
			return { init: existing.i, kind: 'matched' };
		}
		if (existing.s === 'rejected') {
			return { kind: 'rejected' };
		}
	}
	const wrapper = document.querySelector(`[${STATIC_BANNER_ATTR}]`);
	if (!wrapper) {
		return { kind: 'rejected' };
	}
	if (
		wrapper.hasAttribute('hidden') ||
		wrapper.getAttribute('data-inth-visible') === 'true' ||
		hasPrefetchEntry()
	) {
		return { kind: 'pending' };
	}
	return { kind: 'legacy' };
};

const scheduleStaticBannerEngine = function scheduleStaticBannerEngine(
	start: () => void
): () => void {
	const cleanups: (() => void)[] = [];
	let done = false;
	const fire = (): void => {
		if (done) {
			return;
		}
		done = true;
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
		start();
	};
	const listen = (
		target: EventTarget,
		type: string,
		handler: (event: Event) => void
	): void => {
		target.addEventListener(type, handler, true);
		cleanups.push(() => target.removeEventListener(type, handler, true));
	};
	const onIntent = (event: Event): void => {
		const target = event.target as Element | null;
		if (!target?.closest?.(CONSENT_SURFACE_SELECTOR)) {
			return;
		}
		fire();
	};
	const onHover = (event: Event): void => {
		const target = event.target as Element | null;
		if (!target?.closest?.(`${EARLY_TAP_ROOT} [data-action]`)) {
			return;
		}
		fire();
	};
	listen(document, 'pointerdown', onIntent);
	listen(document, 'keydown', onIntent);
	listen(document, 'focusin', onIntent);
	listen(document, 'click', onIntent);
	listen(document, 'pointerover', onHover);
	return () => {
		done = true;
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
	};
};

const AfterHydration = ({ children }: { children: ReactNode }): ReactNode =>
	useSyncExternalStore(subscribeHydrated, hydratedOnClient, notHydratedOnServer)
		? children
		: null;

const RequiredLinksSlot = ({
	links,
}: {
	links: Recorded<ComponentType | undefined>;
}): ReactNode => {
	const Links = read(links);
	return Links ? createElement(Links) : null;
};

const holdPresses = (hold: boolean): void => {
	const queue = earlyTapQueue();
	if (queue) {
		queue[EARLY_TAP_HOLD_PRESSES_KEY] = hold ? 1 : 0;
	}
};

const clientRootNeedsEngine = (options: InthProviderOptions): boolean =>
	Boolean(
		options.experiment ||
		options.enabled === false ||
		(options as { userConsent?: unknown }).userConsent !== undefined ||
		(options.networkBlocker && options.networkBlocker.enabled !== false)
	);

const isFirstPaintPayload = (
	value: FirstPaint | FirstPaintPayload | undefined
): value is FirstPaintPayload =>
	Boolean(value && !('gates' in value && 'init' in value));

const hasImmediateStaticScript = (
	scripts: readonly Script[] | undefined,
	snapshot: ConsentSnapshot
): boolean =>
	Boolean(
		scripts?.some(
			(script) =>
				script.alwaysLoad === true ||
				script.purpose === 'necessary' ||
				isScriptRunnableNow(script, snapshot) ||
				scriptObservesConsent(script)
		)
	);

const hasImmediateFirstPaintScript = (
	scripts: readonly Script[] | undefined,
	firstPaint: FirstPaintPayload
): boolean => {
	if (!scripts?.length) {
		return false;
	}
	const open = new Set(firstPaint.open);
	const permissionsSnapshot = {
		effectivePermissions: {
			analytics: open.has('purpose:analytics'),
			experience: open.has('purpose:experience'),
			functionality: open.has('purpose:functionality'),
			marketing: open.has('purpose:marketing'),
			necessary: open.has('purpose:necessary'),
		},
	};
	return scripts.some((script) => {
		if (script.alwaysLoad === true || scriptObservesConsent(script)) {
			return true;
		}
		if (script.service) {
			const key = script.operation
				? `${script.service}:${script.operation}`
				: script.service;
			if (open.has(key) || open.has(`service:${script.service}`)) {
				return true;
			}
		}
		if (
			typeof script.purpose === 'string' &&
			(open.has(`purpose:${script.purpose}`) ||
				open.has(`site-${script.purpose}`))
		) {
			return true;
		}
		return isScriptRunnableNow(script, permissionsSnapshot);
	});
};

const canDeferWithFirstPaint = (
	options: InthProviderOptions,
	firstPaint: FirstPaintPayload
): boolean =>
	!clientRootNeedsEngine(options) &&
	!options.theme?.slots &&
	options.remoteScripts !== true &&
	!options.consentSource &&
	!hasImmediateFirstPaintScript(options.scripts, firstPaint);

const canDeferStaticBanner = (
	options: InthProviderOptions,
	pending: ConsentSnapshot
): boolean => {
	if (
		typeof document === 'undefined' ||
		clientRootNeedsEngine(options) ||
		options.remoteScripts === true ||
		options.consentSource ||
		options.contract ||
		(options as { session?: unknown }).session ||
		(options as { iab?: unknown }).iab ||
		iabProviderLoaded() ||
		hasImmediateStaticScript(options.scripts, pending)
	) {
		return false;
	}
	return (
		document.querySelector(`[${STATIC_BANNER_ATTR}]`) !== null &&
		!document.querySelector('[data-blocking="true"]') &&
		!document.querySelector(`${EARLY_TAP_ROOT}[data-flow="all-in-one"]`) &&
		!document.querySelector(
			'script[data-inth-category="necessary"], script[data-inth-purpose="necessary"]'
		) &&
		document.querySelectorAll(EARLY_TAP_ROOT).length === 1 &&
		window.location.hash !== '#inth-preferences' &&
		!earlyTapQueue()?.taps?.length
	);
};

const createClientSession = (
	snapshot: ConsentSnapshot,
	options: InthProviderOptions,
	loadEngine: () => Promise<EngineModule>,
	holdBannerPresses: boolean,
	initialStaticBannerMatched: boolean,
	initialStaticBannerPolicy: string | undefined
): ClientShellSession => {
	let start: () => void = () => undefined;
	let releasingTools: ReturnType<typeof setTimeout> | undefined;
	let disposed = false;
	const started = new Promise<void>((resolve) => {
		start = resolve;
	});
	let requestEngine: () => void = () => start();
	const handle = createDeferredKernel({
		consentCategories: options.consentCategories,
		localSurfaces: false,
		presentation: options.presentation,
		requestEngine: () => requestEngine(),
		serverSnapshot: snapshot,
		snapshot,
		webMCP: options.webMCP,
	});
	const surfaces = new Map<string, Recorded<unknown>>();
	let publishedSurface: SessionSurface | null = null;
	let requiredLinks: ComponentType | undefined;
	let publishedFirstPaintSurface: SessionSurface | null = null;
	let tapped: SessionTapRecord | undefined;
	/** A right pressed before the engine, until the engine takes it. */
	let pressedRight: string | undefined;
	const bannerHold: BannerHold | undefined = holdBannerPresses
		? createBannerHold({
				activeUI: () => handle.kernel.getSnapshot().activeUI,
				claimTaps: () => {
					const queue = earlyTapQueue();
					queue?.taps?.splice(0);
					queue?.stop?.();
					if (queue) {
						queue[EARLY_TAP_HOLD_PRESSES_KEY] = 0;
					}
					(window as unknown as Record<string, unknown>)[
						EARLY_TAPS_WINDOW_KEY
					] = {};
				},
				hiddenStyleIds: [EARLY_TAP_STYLE_ID],
				ready: handle.ready,
				subscribe: (listener) => handle.kernel.subscribe(listener),
				surface: () => publishedSurface,
			})
		: undefined;
	let disposingHold: ReturnType<typeof setTimeout> | undefined;
	// oxlint-disable-next-line promise/prefer-await-to-then -- Resolves once the engine attaches.
	const links = record(handle.ready.then(() => requiredLinks));

	if (holdBannerPresses && typeof document !== 'undefined') {
		holdPresses(true);
	}

	let engineAttempt: Promise<EngineModule> | undefined;
	let engineLoad: Recorded<EngineModule> | undefined;
	const engine = (): Recorded<EngineModule> => {
		if (
			!engineLoad ||
			(engineLoad.status === 'rejected' && loadEngine() !== engineAttempt)
		) {
			engineLoad = record(
				(async () => {
					await started;
					engineAttempt = loadEngine();
					return await engineAttempt;
				})()
			);
			const load = engineLoad;
			void (async () => {
				try {
					await load;
				} catch (error) {
					if (!disposed && typeof document !== 'undefined') {
						holdPresses(false);
						document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
					}
					handle.fail(error);
				}
			})();
		}
		return engineLoad;
	};
	engine();
	requestEngine = () => {
		start();
		const load = engine();
		if (load.status === 'rejected') {
			handle.fail(load.reason);
		}
	};

	const session: ClientShellSession = {
		applyStaticBannerTap: () => {
			if (session.staticBannerMatched && !handle.attached() && !tapped) {
				const queue = earlyTapQueue();
				const taps = queue?.taps ?? [];
				const tap = [...taps]
					.reverse()
					.find(
						(entry) => entry.action === 'accept' || entry.action === 'reject'
					);
				const policy = session.staticBannerPolicy ?? tap?.prompt ?? undefined;
				if (tap && policy) {
					const granted = tap.action === 'accept';
					const next = buildOptimisticTapSnapshot(
						handle.kernel.getSnapshot(),
						options.consentCategories,
						granted,
						tap.at
					);
					if (handle.commit(next, [])) {
						tapped = {
							actionAt: tap.at,
							choice: granted ? 'all' : 'none',
							policy,
							uiSource: 'banner',
						};
						queue?.taps?.splice(0);
						queue?.stop?.();
						if (granted) {
							startAndClaimAcceptedScripts(handle.kernel, options, next);
						}
					}
				}
			}
			start();
		},
		bannerHold,
		dispose: () => {
			disposed = true;
			if (holdBannerPresses) {
				holdPresses(false);
			}
			if (bannerHold) {
				disposingHold = setTimeout(bannerHold.dispose, 0);
			}
			releasingTools = setTimeout(handle.releaseTools, 0);
		},
		engine,
		getFirstPaintSurface: () => publishedFirstPaintSurface,
		getSurface: () => publishedSurface,
		handle,
		links,
		pressRight: (right) => {
			// The engine's surface may be published before the link re-renders
			// with it: press there, as nothing would take the press later.
			if (publishedSurface?.envelope) {
				publishedSurface.persistent.actions.pressRight(
					right,
					publishedSurface.host
				);
				return;
			}
			pressedRight = right;
			requestEngine();
		},
		publishSurface: (nextSurface, nextLinks, nextFirstPaintSurface) => {
			publishedSurface = nextSurface;
			requiredLinks = nextLinks;
			publishedFirstPaintSurface = nextFirstPaintSurface ?? null;
			bannerHold?.check();
		},
		resume: () => {
			disposed = false;
			clearTimeout(disposingHold);
			clearTimeout(releasingTools);
		},
		start,
		staticBannerMatched: initialStaticBannerMatched,
		staticBannerPolicy: initialStaticBannerPolicy,
		surface<Value>(
			key: string,
			pick: (loaded: unknown) => Value | PromiseLike<Value>
		) {
			let value = surfaces.get(key) as Recorded<Value> | undefined;
			if (!value) {
				value = record(
					// oxlint-disable-next-line promise/prefer-await-to-then -- Resolves once the engine attaches.
					handle.ready.then(async () => {
						const picked = await pick(await engine());
						if (key === 'ConsentBanner' && bannerHold) {
							await bannerHold.released();
						}
						return picked;
					})
				);
				surfaces.set(key, value);
			}
			return value;
		},
		takeRightPress: () => {
			const taken = pressedRight;
			pressedRight = undefined;
			return taken;
		},
		takeTap: () => {
			const taken = tapped;
			tapped = undefined;
			return taken;
		},
	};
	return session;
};

/**
 * Mounts `DeferredEngineHost` via state/effect on client-only SPAs so React 19
 * never applies its 300ms Suspense commit throttle, while propagating terminal
 * chunk-load errors to an enclosing error boundary after all retries exhaust.
 */
const ClientEngineSlot = ({
	attach,
	engine,
	options,
}: {
	attach: DeferredKernelHandle['attach'];
	engine: () => Recorded<EngineModule>;
	options: InthProviderOptions;
}): ReactNode => {
	const [loaded, setLoaded] = useState<EngineModule | null>(() => {
		const initial = engine();
		return initial.status === 'fulfilled'
			? (initial.value as EngineModule)
			: null;
	});
	const [terminalError, setTerminalError] = useState<unknown>(null);
	useEffect(() => {
		let active = true;
		const attachLoad = () => {
			const load = engine();
			if (load.status === 'fulfilled') {
				setLoaded(load.value as EngineModule);
				return;
			}
			const wait = async (): Promise<void> => {
				try {
					const module = await load;
					if (active) {
						setLoaded(module as EngineModule);
					}
				} catch (error) {
					if (!active) {
						return;
					}
					const next = engine();
					if (next === load) {
						setTerminalError(error);
					} else {
						attachLoad();
					}
				}
			};
			void wait();
		};
		attachLoad();
		return () => {
			active = false;
		};
	}, [engine]);
	if (terminalError !== null) {
		throw terminalError;
	}
	if (!loaded) {
		return null;
	}
	return (
		<loaded.DeferredEngineHost
			attach={attach}
			committed={undefined}
			options={options}
		/>
	);
};

const SuspenseEngineSlot = ({
	options,
	session,
}: {
	options: InthProviderOptions;
	session: ClientShellSession;
}): ReactNode => {
	const loaded = read(session.engine()) as EngineModule;
	return (
		<loaded.DeferredEngineHost
			attach={session.handle.attach}
			committed={undefined}
			options={options}
		/>
	);
};

interface ClientDeferredShellProps {
	children?: ReactNode;
	deferMode: DeferMode;
	live: string;
	loadEngine: () => Promise<EngineModule>;
	options: InthProviderOptions;
	privacyChoicesLink?: PrivacyChoicesLinkProjection;
	slotAfterMount: boolean;
	snapshot: ConsentSnapshot;
	staticBannerMatched: boolean;
	staticBannerPolicy: string | undefined;
	useClientSlot: boolean;
}

const ClientDeferredShell = ({
	children,
	deferMode,
	live,
	loadEngine,
	options,
	privacyChoicesLink,
	slotAfterMount,
	snapshot,
	staticBannerMatched,
	staticBannerPolicy,
	useClientSlot,
}: ClientDeferredShellProps): ReactNode => {
	// oxlint-disable-next-line react/hook-use-state -- Created once, at mount.
	const [session] = useState(() => {
		const created = createClientSession(
			snapshot,
			options,
			loadEngine,
			slotAfterMount,
			staticBannerMatched,
			staticBannerPolicy
		);
		if (deferMode === 'none') {
			created.start();
		}
		return created;
	});

	useEffect(() => {
		if (deferMode === 'none') {
			return undefined;
		}
		watchForInput();
		if (deferMode === 'priority-images') {
			let cancelled = false;
			let stop: (() => void) | undefined;
			void (async () => {
				const { scheduleDeferredEngine } = await loadPriorityImageScheduler();
				if (!cancelled) {
					stop = scheduleDeferredEngine(session.start, {
						listenServerStartFailed: false,
						onTap: session.start,
					});
				}
			})();
			return () => {
				cancelled = true;
				stop?.();
			};
		}
		let active = true;
		const stopIntent = scheduleStaticBannerEngine(session.start);
		const queue = earlyTapQueue();
		if (queue?.taps) {
			queue[EARLY_TAP_NOTIFY_KEY] = session.applyStaticBannerTap;
			if (queue.taps.length > 0) {
				session.applyStaticBannerTap();
			}
		}
		whenIABProviderLoads(() => {
			if (active) {
				session.start();
			}
		});
		const host = window as unknown as Record<string, unknown>;
		let onStaticSignal: StaticBannerListener | undefined;
		const stopStaticListener = (): void => {
			if (
				onStaticSignal !== undefined &&
				host[STATIC_BANNER_STATE_KEY] === onStaticSignal
			) {
				Reflect.deleteProperty(host, STATIC_BANNER_STATE_KEY);
			}
		};
		if (!session.staticBannerMatched) {
			onStaticSignal = (status, init) => {
				if (!active || session.handle.attached()) {
					return;
				}
				stopStaticListener();
				if (status === 'matched') {
					session.staticBannerMatched = true;
					session.staticBannerPolicy = extractPolicyHash(init);
					session.handle.setSnapshot(resolvedStaticSnapshot(snapshot, init));
				} else {
					session.start();
				}
			};
			const existingSignal = host[STATIC_BANNER_STATE_KEY] as
				| StaticBannerSignal
				| StaticBannerListener
				| undefined;
			if (
				existingSignal &&
				typeof existingSignal === 'object' &&
				(existingSignal.s === 'matched' || existingSignal.s === 'rejected')
			) {
				onStaticSignal(existingSignal.s, existingSignal.i);
			} else if (document.querySelector(`[${STATIC_BANNER_ATTR}]`) === null) {
				session.start();
			} else {
				host[STATIC_BANNER_STATE_KEY] = onStaticSignal;
			}
		}
		return () => {
			active = false;
			stopStaticListener();
			stopIntent();
			if (
				queue &&
				queue[EARLY_TAP_NOTIFY_KEY] === session.applyStaticBannerTap
			) {
				Reflect.deleteProperty(queue, EARLY_TAP_NOTIFY_KEY);
			}
		};
	}, [deferMode, session, snapshot]);

	useEffect(() => {
		session.resume();
		return session.dispose;
	}, [session]);

	// oxlint-disable-next-line react/hook-use-state -- The live options at mount.
	const [liveAtMount] = useState(live);
	useEffect(() => {
		if (live !== liveAtMount) {
			session.start();
		}
	}, [live, liveAtMount, session]);

	useColorScheme(options.colorScheme);

	const [attached, setAttached] = useState<{
		components?: ReactComponentSlots;
		links?: ComponentType;
		surface: SessionSurface | null;
		theme?: InthProviderOptions['theme'];
	}>({ surface: null });
	const [engineAttached, setEngineAttached] = useState(false);
	useEffect(() => {
		let active = true;
		// oxlint-disable-next-line promise/prefer-await-to-then -- Clears boot fallback once the engine attaches.
		void session.handle.ready.then(() => {
			if (active) {
				setEngineAttached(true);
				if (
					typeof document !== 'undefined' &&
					session.handle.kernel.getSnapshot().activeUI !== 'banner'
				) {
					for (const shell of document.querySelectorAll(
						`[${STATIC_BANNER_ATTR}]`
					)) {
						shell.remove();
					}
					document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
				}
			}
		});
		return () => {
			active = false;
		};
	}, [session]);

	const [attachedStyle, setAttachedStyle] = useState<
		DeferredSessionStyle | null | undefined
	>(undefined);
	const effectiveTheme = attached.theme ?? options.theme;

	const themeConfig = useMemo(
		() => ({
			colorScheme: options.colorScheme,
			disableAnimation: options.disableAnimation,
			noStyle: options.noStyle,
			scrollLock: options.scrollLock,
			theme: effectiveTheme,
			trapFocus: options.trapFocus,
		}),
		[
			effectiveTheme,
			options.colorScheme,
			options.disableAnimation,
			options.noStyle,
			options.scrollLock,
			options.trapFocus,
		]
	);
	const uiConfig = useMemo<V3UIConfigValue>(
		() => ({
			components: attached.components ?? options.components,
			legalLinks: options.legalLinks,
			nonce: options.nonce,
			preloadDialog: options.preloadDialog,
			presentation: options.presentation,
			styles: options.styles,
			theme: effectiveTheme,
		}),
		[
			attached.components,
			effectiveTheme,
			options.components,
			options.legalLinks,
			options.nonce,
			options.preloadDialog,
			options.presentation,
			options.styles,
		]
	);

	const requiredLinksSlot = useMemo(
		() => (
			<Suspense fallback={null}>
				<RequiredLinksSlot links={session.links} />
			</Suspense>
		),
		[session.links]
	);
	const deferredSession = useMemo(
		() => ({
			...session,
			attached: engineAttached,
			privacyChoicesLink: engineAttached ? undefined : privacyChoicesLink,
			setStyle: setAttachedStyle,
			setSurface: (
				surface: SessionSurface | null,
				theme?: InthProviderOptions['theme'],
				links?: ComponentType,
				firstPaintSurface?: SessionSurface | null,
				components?: ReactComponentSlots
			) => {
				session.publishSurface(surface, links, firstPaintSurface);
				setAttached({ components, links, surface, theme });
			},
		}),
		[engineAttached, privacyChoicesLink, session]
	);

	const slot = useClientSlot ? (
		<ClientEngineSlot
			attach={session.handle.attach}
			engine={() => session.engine() as Recorded<EngineModule>}
			options={options}
		/>
	) : (
		<Suspense fallback={null}>
			<SuspenseEngineSlot
				options={options}
				session={session}
			/>
		</Suspense>
	);

	const hasFirstPaintSurface = Boolean(
		options.firstPaint &&
		'surface' in options.firstPaint &&
		options.firstPaint.surface
	);
	let sessionStyleNode: ReactNode = null;
	if (attachedStyle === undefined) {
		if (hasFirstPaintSurface) {
			sessionStyleNode = (
				<style
					// oxlint-disable-next-line react/no-danger -- Empty: keeps the server's `<style>` across hydration.
					dangerouslySetInnerHTML={EMPTY_HTML}
					nonce={options.nonce}
					suppressHydrationWarning
				/>
			);
		}
	} else if (attachedStyle !== null) {
		sessionStyleNode = (
			<style
				id={attachedStyle.id}
				nonce={options.nonce}
				// oxlint-disable-next-line react/no-danger -- generatePolicyAppearanceCSS escapes `<`.
				dangerouslySetInnerHTML={{ __html: attachedStyle.css }}
			/>
		);
	}

	return (
		<DeferredSessionContext.Provider value={deferredSession}>
			<KernelContext.Provider value={session.handle.kernel}>
				<ProviderServicesContext.Provider value={session.handle.services}>
					<V3ThemeProvider
						themeConfig={themeConfig}
						uiConfig={uiConfig}
					>
						<SessionSurfaceContext.Provider value={attached.surface}>
							<StreamedPrefetchContext.Provider value={undefined}>
								<StreamedFirstPaintContext.Provider value={undefined}>
									{sessionStyleNode}
									{children}
								</StreamedFirstPaintContext.Provider>
							</StreamedPrefetchContext.Provider>
							{slotAfterMount ? <AfterHydration>{slot}</AfterHydration> : slot}
							{hasFirstPaintSurface ? (
								requiredLinksSlot
							) : (
								<Suspense fallback={null}>
									{attached.links ? createElement(attached.links) : null}
								</Suspense>
							)}
						</SessionSurfaceContext.Provider>
					</V3ThemeProvider>
				</ProviderServicesContext.Provider>
			</KernelContext.Provider>
		</DeferredSessionContext.Provider>
	);
};

/**
 * Builds `InthProvider` around the engine import it loads.
 *
 * @internal
 */
export const createConsentProvider = function createConsentProvider(
	importEngine: () => Promise<EngineModule> = () => import('./client-engine')
): (props: InthProviderProps) => ReactNode {
	const loadEngine = recordOnce(() =>
		importChunk(importEngine, (module) =>
			typeof module.InthProvider === 'function' &&
			typeof module.DeferredEngineHost === 'function'
				? module
				: undefined
		)
	);

	const EngineProvider = (props: InthProviderProps): ReactNode => {
		const loaded = read(loadEngine());
		return <loaded.InthProvider {...props} />;
	};

	const Provider = (props: InthProviderProps): ReactNode => {
		const clientRender = useIsHydrated();
		// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
		const [deferPlan] = useState(() => {
			if (props.runtime || !props.options) {
				return null;
			}
			const { options } = props as OwnedRuntimeProviderProps;
			if (options.firstPaint) {
				if (
					!isFirstPaintPayload(options.firstPaint) ||
					!canDeferWithFirstPaint(options, options.firstPaint)
				) {
					return null;
				}
				const fp = options.firstPaint;
				return {
					deferMode: (!clientRender && fp.firstLayer !== 'none'
						? 'priority-images'
						: 'none') as DeferMode,
					firstPaint: fp,
					hydrating: !clientRender,
					pending: clientPendingSnapshot({
						branding: fp.branding,
						consentCategories: options.consentCategories,
						gpc: fp.gpc,
						overrides: options.overrides,
					}),
					staticBannerMatched: false,
					staticBannerPolicy: undefined as string | undefined,
				};
			}
			// Client-rendered SPAs without server `firstPaint` still render their
			// page immediately through `ClientDeferredShell` so `<Suspense>`
			// never hides the page or triggers React 19's 300ms Suspense commit
			// throttle. When `consentManifest()` placed a schema-3 static banner
			// in `index.html`, keep the consent engine unloaded until the visitor
			// interacts with a consent surface, calls a consent action, or
			// `/v1/consent/init` signals a mismatch or stored choice.
			if (clientRootNeedsEngine(options) || options.consentSource) {
				return null;
			}
			const pending = clientPendingSnapshot({
				consentCategories: options.consentCategories,
				overrides: options.overrides,
			});
			let deferMode: DeferMode = 'none';
			let snapshot = pending;
			let staticBannerMatched = false;
			let staticBannerPolicy: string | undefined;
			if (canDeferStaticBanner(options, pending)) {
				const mode = readStaticBannerMode();
				if (mode.kind === 'matched') {
					deferMode = 'static-banner';
					snapshot = resolvedStaticSnapshot(pending, mode.init);
					staticBannerMatched = true;
					staticBannerPolicy = extractPolicyHash(mode.init);
				} else if (mode.kind === 'pending') {
					deferMode = 'static-banner';
				} else if (mode.kind === 'legacy') {
					deferMode = 'priority-images';
				}
			}
			return {
				deferMode,
				firstPaint: undefined,
				hydrating: false,
				pending: snapshot,
				staticBannerMatched,
				staticBannerPolicy,
			};
		});

		if (!deferPlan) {
			return (
				<Suspense fallback={null}>
					<EngineProvider {...props} />
				</Suspense>
			);
		}
		const { children } = props;
		const { options } = props as OwnedRuntimeProviderProps;
		const engineOptions = deferPlan.firstPaint
			? { ...options, firstPaint: deferPlan.firstPaint }
			: options;
		return (
			<ClientDeferredShell
				deferMode={deferPlan.deferMode}
				live={liveRootKey({ options })}
				loadEngine={loadEngine}
				options={engineOptions}
				privacyChoicesLink={deferPlan.firstPaint?.privacyChoicesLink}
				slotAfterMount={deferPlan.hydrating}
				snapshot={deferPlan.pending}
				staticBannerMatched={deferPlan.staticBannerMatched}
				staticBannerPolicy={deferPlan.staticBannerPolicy}
				useClientSlot={!deferPlan.firstPaint}
			>
				{children}
			</ClientDeferredShell>
		);
	};
	return Provider;
};

/**
 * Provides the policies consent session to the tree under it.
 */
export const InthProvider = createConsentProvider();
