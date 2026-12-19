/**
 * Browser-side helpers for client-rendered SPAs (Vue, Svelte) whose
 * `index.html` carries a build-time static banner (`[data-inth-static-banner]`).
 *
 * Kept dependency-free outside `page-globals` so first-load deferred shells
 * stay tiny while handling early taps, `/v1/consent/init` match/mismatch
 * signals, instant optimistic commit + early plain-script start on verified
 * choice taps, consent-surface intent, and safe DOM handoff without losing clicks.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot, ConsentState } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import {
	EARLY_TAP_NOTIFY_KEY,
	PENDING_TAP_KEY,
	EARLY_TAP_ROOT,
	earlyTapQueue,
	STARTED_KEY,
	STATIC_BANNER_ATTR,
	STATIC_BANNER_STATE_KEY,
} from '../libs/page-globals';
import type { StartedElement } from '../libs/page-globals';
import type { Script } from '../libs/script-loader/script.model';
import {
	C15T_STORAGE_KEY,
	OUTBOX_V2_KEY,
	RECORD_V4_KEY,
	STORAGE_KEY,
	STORAGE_KEY_V2,
	TEST_OUTBOX_V2_KEY,
	TEST_RECORD_V4_KEY,
} from '../libs/storage-keys';
import { guardFrames } from '../modules/iframe-blocker/guard';
import { IFRAME_GATE_ATTRIBUTES } from '../modules/tag-attributes';
import {
	canonicalChoicePurposes,
	declaredConsentCategories,
} from '../session/choice-purposes.model';
import type { DeclaredCategoriesInput } from '../session/choice-purposes.model';

interface StaticBannerSignal {
	s?: 'matched' | 'rejected';
	i?: unknown;
}

type StaticBannerListener = (
	status: 'matched' | 'rejected',
	init?: unknown
) => void;

const OPEN_GATE = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([] as readonly string[]),
});

const CLOSED_GATE = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([] as readonly string[]),
});

const OPTIONAL_PURPOSES = [
	'functionality',
	'experience',
	'analytics',
	'marketing',
] as const;

const OPT_IN_PERMISSIONS: Readonly<ConsentState> = Object.freeze({
	analytics: false,
	experience: false,
	functionality: false,
	marketing: false,
	necessary: true,
});

const MATCHED_RESOLUTION = Object.freeze({
	policy: null,
	status: 'matched',
}) as unknown as ConsentSnapshot['resolution'];

const CONSENT_SURFACE_SELECTOR = `${EARLY_TAP_ROOT},[data-inth-action],[data-inth-surface="trigger"],[data-inth-privacy-choices-link]`;

let pressingStaticBanner = false;
const pressReleaseWaiters = new Set<() => void>();

const releasePressWaiters = function releasePressWaiters(): void {
	pressingStaticBanner = false;
	for (const waiter of pressReleaseWaiters) {
		waiter();
	}
	pressReleaseWaiters.clear();
};

/**
 * Whether the page currently holds a build-time static banner that has not
 * already been rejected by its inline reveal script.
 *
 * @internal
 */
export const hasStaticBannerInDom = function hasStaticBannerInDom(): boolean {
	if (typeof document === 'undefined' || typeof window === 'undefined') {
		return false;
	}
	const signal = (window as unknown as Record<string, unknown>)[
		STATIC_BANNER_STATE_KEY
	] as StaticBannerSignal | StaticBannerListener | undefined;
	if (signal && typeof signal === 'object' && signal.s === 'rejected') {
		return false;
	}
	return document.querySelector(`[${STATIC_BANNER_ATTR}]`) !== null;
};

/**
 * Whether a build-time static banner is currently visible in the page.
 *
 * @internal
 */
export const isStaticBannerShownInDom =
	function isStaticBannerShownInDom(): boolean {
		return (
			typeof document !== 'undefined' &&
			document.querySelector(`[${STATIC_BANNER_ATTR}]:not([hidden])`) !== null
		);
	};

/**
 * Removes all build-time static banner wrappers from the document.
 *
 * @internal
 */
export const removeStaticBannerFromDom =
	function removeStaticBannerFromDom(): void {
		if (typeof document === 'undefined') {
			return;
		}
		for (const shell of document.querySelectorAll(`[${STATIC_BANNER_ATTR}]`)) {
			shell.remove();
		}
	};

/**
 * Resolves immediately unless a pointer press (`pointerdown`) is currently
 * active inside `[data-inth-static-banner]`, in which case it waits until
 * `pointerup`/`pointercancel` and the synthetic `click` finish so the DOM
 * handoff never drops an in-progress click.
 *
 * @internal
 */
export const whenNotPressingStaticBanner =
	function whenNotPressingStaticBanner(): Promise<void> {
		if (!pressingStaticBanner) {
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			pressReleaseWaiters.add(resolve);
		});
	};

/**
 * Contract-2 gate map for a fresh opt-in choice banner (only `necessary`
 * open, optional purposes closed).
 *
 * @internal
 */
export const staticBannerInitialGates = function staticBannerInitialGates() {
	return new Map<
		string,
		{ nextChangeAt: null; open: boolean; reasons: readonly string[] }
	>([
		['purpose:necessary', OPEN_GATE],
		['purpose:functionality', CLOSED_GATE],
		['purpose:experience', CLOSED_GATE],
		['purpose:analytics', CLOSED_GATE],
		['purpose:marketing', CLOSED_GATE],
	]);
};

/**
 * Builds the resolved stand-in snapshot after `buildV3StaticBannerScript`
 * confirms that `/v1/consent/init` matched the build-time static banner.
 *
 * @internal
 */
export const resolvedStaticBannerSnapshot =
	function resolvedStaticBannerSnapshot(
		base: ConsentSnapshot,
		init?: unknown
	): ConsentSnapshot {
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
			contract: 2,
			effectivePermissions: OPT_IN_PERMISSIONS,
			explicitChoice: null,
			firstLayer: 'choice',
			gates: staticBannerInitialGates(),
			model: 'policies',
			policy: raw?.policy ?? base.policy,
			policyPending: false,
			resolution: MATCHED_RESOLUTION,
			wording: raw?.wording ?? null,
		}) as unknown as ConsentSnapshot;
	};

/**
 * Computes the immediate optimistic snapshot for an `accept` or `reject` tap
 * on a matched build-time static choice banner while the real consent engine
 * downloads in parallel to persist record v4 and send `/v1/consent/commands`.
 *
 * @internal
 */
export const applyStaticBannerChoice = function applyStaticBannerChoice(
	current: ConsentSnapshot,
	action: 'accept' | 'reject',
	actionAt: number,
	configuredCategories?: readonly AllConsentNames[]
): ConsentSnapshot {
	const granted = action === 'accept';
	const scope = configuredCategories?.length
		? OPTIONAL_PURPOSES.filter((purpose) =>
				configuredCategories.includes(purpose)
			)
		: [...OPTIONAL_PURPOSES];
	const scopeSet = new Set<string>(scope);
	const permissions: Record<string, boolean> = { necessary: true };
	const gates = new Map<
		string,
		{ nextChangeAt: null; open: boolean; reasons: readonly string[] }
	>([['purpose:necessary', OPEN_GATE]]);
	const categories: Record<
		string,
		{
			basis: { fingerprint: string; kind: 'choice-v1' };
			confirmedAt: number;
			value: boolean;
		}
	> = {};
	const policyHash =
		(current.policy as { hash?: string } | null)?.hash ?? 'static-banner';
	const basis = Object.freeze({
		fingerprint: policyHash,
		kind: 'choice-v1' as const,
	});
	for (const purpose of OPTIONAL_PURPOSES) {
		const inScope = scopeSet.has(purpose);
		const allowed = inScope && granted;
		permissions[purpose] = allowed;
		gates.set(`purpose:${purpose}`, allowed ? OPEN_GATE : CLOSED_GATE);
		if (inScope) {
			categories[purpose] = Object.freeze({
				basis,
				confirmedAt: actionAt,
				value: granted,
			});
		}
	}
	return Object.freeze({
		...current,
		activeUI: 'none',
		effectivePermissions: Object.freeze(permissions) as unknown as ConsentState,
		evaluatedAt: actionAt,
		explicitChoice: Object.freeze({
			categories: Object.freeze(categories),
			version: 3,
		}),
		firstLayer: 'none',
		gates,
		promptRequirement: Object.freeze({ kind: 'none' }),
		revision: current.revision + 1,
	}) as unknown as ConsentSnapshot;
};

const EARLY_SCRIPT_DISALLOWED_FIELDS = [
	'alwaysLoad',
	'anonymizeId',
	'callbackOnly',
	'waitForFormId',
	'iab',
	'iabLegIntPurposes',
	'iabPurposes',
	'iabSpecialFeatures',
	'integration',
	'integrationOptions',
	'observeConsentBeforeLoad',
	'onBeforeLoad',
	'onConsentChange',
	'onDispose',
	'onError',
	'onLoad',
	'operation',
	'persistAfterConsentRevoked',
	'persistAfterDispose',
	'serverStart',
	'service',
	'textContent',
	'validate',
	'vendor',
	'vendorDetails',
	'vendorId',
] as const;

const isEarlyStaticScript = (script: Script): boolean => {
	if (typeof script.src !== 'string' || script.src === '') {
		return false;
	}
	for (const field of EARLY_SCRIPT_DISALLOWED_FIELDS) {
		if ((script as unknown as Record<string, unknown>)[field] !== undefined) {
			return false;
		}
	}
	return true;
};

const scriptAllowedBySnapshot = (
	script: Script,
	snapshot: ConsentSnapshot
): boolean => {
	const permissions = snapshot.effectivePermissions as Record<
		string,
		boolean | undefined
	>;
	let raw: string | undefined;
	if (typeof script.purpose === 'string') {
		raw = script.purpose;
	} else if (typeof script.category === 'string') {
		raw = script.category;
	}
	if (!raw) {
		return false;
	}
	const key = (raw as string) === 'measurement' ? 'analytics' : raw;
	return permissions[key] === true;
};

/**
 * Starts plain external scripts granted by an immediate `accept` tap on a
 * matched static banner and registers them in `window.__inthStarted` so the
 * real `script-loader` adopts them without duplicating execution once the
 * engine finishes loading.
 *
 * @internal
 */
const hasScriptSourceOverrides = (sources: unknown): boolean => {
	if (typeof sources === 'function') {
		return true;
	}
	if (sources && typeof sources === 'object') {
		return Object.keys(sources as Record<string, unknown>).length > 0;
	}
	return false;
};

const GATED_IFRAME_SELECTOR = IFRAME_GATE_ATTRIBUTES.map(
	(attr) => `iframe[${attr}]`
).join(', ');

const isGatedIframe = (iframe: HTMLIFrameElement): boolean =>
	IFRAME_GATE_ATTRIBUTES.some((attr) => iframe.hasAttribute(attr));

const policyHasRestrictedOperations = (policy: unknown): boolean => {
	if (!policy || typeof policy !== 'object') {
		return false;
	}
	const record = policy as {
		constraints?: readonly { requirement?: unknown; separate?: unknown }[];
	};
	return (
		Array.isArray(record.constraints) &&
		record.constraints.some(
			(c) => c && (c.requirement === 'prohibit' || c.separate === true)
		)
	);
};

const canStartEarlyBatch = (
	scripts: readonly Script[],
	snapshot: ConsentSnapshot,
	scriptLoaderSources: unknown
): boolean =>
	typeof window !== 'undefined' &&
	typeof document !== 'undefined' &&
	scripts.length > 0 &&
	!hasScriptSourceOverrides(scriptLoaderSources) &&
	!policyHasRestrictedOperations(snapshot.policy);

export const startEarlyStaticBannerScripts =
	function startEarlyStaticBannerScripts(
		scripts: readonly Script[],
		snapshot: ConsentSnapshot,
		nonce: string | undefined,
		scriptLoaderSources?: unknown
	): string[] {
		if (!canStartEarlyBatch(scripts, snapshot, scriptLoaderSources)) {
			return [];
		}
		const host = window as unknown as Record<string, unknown>;
		host[STARTED_KEY] ??= {};
		const started = host[STARTED_KEY] as Record<string, StartedElement>;
		const inserted: string[] = [];
		for (const script of scripts) {
			const key = script.resourceKey ?? script.id;
			if (
				started[key] ||
				!isEarlyStaticScript(script) ||
				!scriptAllowedBySnapshot(script, snapshot)
			) {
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
			inserted.push(key);
		}
		return inserted;
	};

/**
 * Returns `true` when any script must execute immediately under a fresh
 * opt-in choice banner (`alwaysLoad: true` or `necessary` category/purpose).
 * Consent-gated scripts waiting on optional purposes return `false`.
 *
 * @internal
 */
const conditionOpenWithoutOptionalConsent = (condition: unknown): boolean => {
	if (typeof condition === 'string') {
		return condition === 'necessary';
	}
	if (!condition || typeof condition !== 'object') {
		return false;
	}
	const record = condition as Record<string, unknown>;
	if ('and' in record && record.and !== undefined) {
		const list = Array.isArray(record.and) ? record.and : [record.and];
		return list.every(conditionOpenWithoutOptionalConsent);
	}
	if ('or' in record && record.or !== undefined) {
		const list = Array.isArray(record.or) ? record.or : [record.or];
		return list.some(conditionOpenWithoutOptionalConsent);
	}
	if ('not' in record) {
		return !conditionOpenWithoutOptionalConsent(record.not);
	}
	// Unknown object shape: conservatively require the live engine.
	return true;
};

const scriptNeedsLiveEngine = (script: Script): boolean => {
	const meta = script as Script & {
		load?: unknown;
		operation?: unknown;
		service?: unknown;
	};
	return (
		script.alwaysLoad === true ||
		script.observeConsentBeforeLoad === true ||
		script.purpose === 'necessary' ||
		meta.service !== undefined ||
		meta.operation !== undefined ||
		meta.load !== undefined ||
		(script.purpose === undefined &&
			conditionOpenWithoutOptionalConsent(script.category))
	);
};

export const hasImmediateStaticBannerScript =
	function hasImmediateStaticBannerScript(
		scripts: readonly Script[] | undefined
	): boolean {
		if (!scripts || scripts.length === 0) {
			return false;
		}
		return scripts.some(scriptNeedsLiveEngine);
	};

/** Options for {@link watchStaticBannerWake}. @internal */
export interface WatchStaticBannerWakeOptions {
	/** Called when `/v1/consent/init` matches the build-time static banner. */
	onMatched: (init?: unknown) => void;
	/** Called once when the consent engine must download and attach. */
	onWake: () => void;
	/** Optional callback when the visitor interacts with a banner action button. */
	onBannerIntent?: (action: string) => void;
	/**
	 * Called immediately when an `accept` or `reject` tap is captured on a
	 * matched static banner before the engine finishes attaching.
	 */
	onDecisiveTap?: (action: 'accept' | 'reject', at: number) => void;
	/** Keep DOM iframe blocking guards active while deferred (default `true`). */
	iframeBlocker?: boolean;
	/** Custom consent storage key to watch for cross-tab updates. */
	storageKey?: string;
}

/**
 * Subscribes to the static banner's reveal signal, early-tap queue, and
 * consent-surface interaction events. Keeps the consent engine unloaded until
 * consent interaction, an early tap, a policy/stored-choice mismatch, or
 * `#inth-preferences`. Keeps the early-tap notification hook armed until the
 * returned cleanup function is called (once the engine attaches) so a click
 * right after hover still triggers `onDecisiveTap`.
 *
 * @returns Cleanup function removing all listeners and restoring globals.
 * @internal
 */
const nodeHasGatedIframe = (node: Node): boolean => {
	if (node.nodeType !== 1) {
		return false;
	}
	const element = node as Element;
	return (
		(element.tagName === 'IFRAME' &&
			isGatedIframe(element as HTMLIFrameElement)) ||
		element.querySelector(GATED_IFRAME_SELECTOR) !== null
	);
};

const observeGatedIframeInsertion = (
	onMatch: () => void
): (() => void) | undefined => {
	if (typeof MutationObserver === 'undefined' || !document.documentElement) {
		return undefined;
	}
	const observer = new MutationObserver((records) => {
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (nodeHasGatedIframe(node)) {
					onMatch();
					return;
				}
			}
		}
	});
	observer.observe(document.documentElement, {
		childList: true,
		subtree: true,
	});
	return () => observer.disconnect();
};

const isStaticBannerStorageKey = (
	key: string | null,
	configuredKey?: string
): boolean =>
	key === null ||
	key === RECORD_V4_KEY ||
	key === TEST_RECORD_V4_KEY ||
	key === PENDING_TAP_KEY ||
	key === OUTBOX_V2_KEY ||
	key === TEST_OUTBOX_V2_KEY ||
	key === STORAGE_KEY_V2 ||
	key === STORAGE_KEY ||
	key === C15T_STORAGE_KEY ||
	key.startsWith(`${OUTBOX_V2_KEY}:`) ||
	key.startsWith(`${OUTBOX_V2_KEY}-pending:`) ||
	key.startsWith(`${TEST_OUTBOX_V2_KEY}:`) ||
	key.startsWith(`${TEST_OUTBOX_V2_KEY}-pending:`) ||
	(configuredKey !== undefined && key === configuredKey);

export const watchStaticBannerWake = function watchStaticBannerWake(
	options: WatchStaticBannerWakeOptions
): () => void {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return () => undefined;
	}
	const intentCleanups: (() => void)[] = [];
	const lifetimeCleanups: (() => void)[] = [];
	let woken = false;
	let matched = false;
	let stopped = false;
	let decisiveFired = false;

	const clearIntentListeners = (): void => {
		for (const stop of intentCleanups.splice(0)) {
			stop();
		}
	};

	const wake = (): void => {
		if (woken || stopped) {
			return;
		}
		woken = true;
		clearIntentListeners();
		options.onWake();
	};

	const checkDecisiveTap = (): void => {
		if (stopped || decisiveFired || !matched) {
			return;
		}
		const taps = earlyTapQueue()?.taps ?? [];
		const tap = [...taps]
			.reverse()
			.find((entry) => entry.action === 'accept' || entry.action === 'reject');
		if (tap && (tap.action === 'accept' || tap.action === 'reject')) {
			decisiveFired = true;
			options.onDecisiveTap?.(tap.action, tap.at);
		}
	};

	// Keep the early-tap notification hook armed until the engine attaches or
	// disposes, even if `pointerover` already woke `loadEngine()`.
	const queue = earlyTapQueue();
	if (queue?.taps) {
		const previous = queue[EARLY_TAP_NOTIFY_KEY];
		const notify = (): void => {
			previous?.();
			checkDecisiveTap();
			wake();
		};
		queue[EARLY_TAP_NOTIFY_KEY] = notify;
		lifetimeCleanups.push(() => {
			if (queue[EARLY_TAP_NOTIFY_KEY] === notify) {
				queue[EARLY_TAP_NOTIFY_KEY] = previous;
			}
		});
	}

	const host = window as unknown as Record<string, unknown>;
	const onStaticSignal: StaticBannerListener = (status, init) => {
		if (stopped) {
			return;
		}
		if (host[STATIC_BANNER_STATE_KEY] === onStaticSignal) {
			Reflect.deleteProperty(host, STATIC_BANNER_STATE_KEY);
		}
		if (status === 'matched') {
			matched = true;
			options.onMatched(init);
			checkDecisiveTap();
		} else {
			wake();
		}
	};

	const existing = host[STATIC_BANNER_STATE_KEY] as
		| StaticBannerSignal
		| StaticBannerListener
		| undefined;
	if (
		existing &&
		typeof existing === 'object' &&
		(existing.s === 'matched' || existing.s === 'rejected')
	) {
		onStaticSignal(existing.s, existing.i);
	} else {
		host[STATIC_BANNER_STATE_KEY] = onStaticSignal;
		lifetimeCleanups.push(() => {
			if (host[STATIC_BANNER_STATE_KEY] === onStaticSignal) {
				Reflect.deleteProperty(host, STATIC_BANNER_STATE_KEY);
			}
		});
	}

	if (options.iframeBlocker !== false) {
		if (document.querySelector(GATED_IFRAME_SELECTOR) !== null) {
			wake();
		}
		lifetimeCleanups.push(
			guardFrames((iframe) => {
				if (!isGatedIframe(iframe)) {
					return false;
				}
				wake();
				return true;
			})
		);
		const stopObserving = observeGatedIframeInsertion(wake);
		if (stopObserving) {
			intentCleanups.push(stopObserving);
		}
	}

	if (window.location.hash === '#inth-preferences') {
		wake();
	} else if ((queue?.taps?.length ?? 0) > 0) {
		checkDecisiveTap();
		wake();
	}

	const listen = (
		target: EventTarget,
		type: string,
		handler: (event: Event) => void,
		capture = true
	): void => {
		target.addEventListener(type, handler, capture);
		intentCleanups.push(() =>
			target.removeEventListener(type, handler, capture)
		);
	};

	let releaseTimer: ReturnType<typeof setTimeout> | undefined;
	const schedulePressRelease = (): void => {
		if (!pressingStaticBanner) {
			return;
		}
		clearTimeout(releaseTimer);
		releaseTimer = setTimeout(releasePressWaiters, 0);
	};

	// Keep static-banner pointer-press tracking active until handoff/dispose
	// even after `pointerover` wakes the engine, so a press started while the
	// engine is downloading still delays DOM teardown until pointerup.
	const onTrackPress = (event: Event): void => {
		const target = event.target as Element | null;
		if (!target?.closest?.(`[${STATIC_BANNER_ATTR}]`)) {
			return;
		}
		clearTimeout(releaseTimer);
		pressingStaticBanner = true;
		const onUp = (): void => {
			document.removeEventListener('pointerup', onUp, true);
			document.removeEventListener('pointercancel', onUp, true);
			schedulePressRelease();
		};
		document.addEventListener('pointerup', onUp, true);
		document.addEventListener('pointercancel', onUp, true);
	};
	document.addEventListener('pointerdown', onTrackPress, true);
	lifetimeCleanups.push(() => {
		document.removeEventListener('pointerdown', onTrackPress, true);
	});

	if (!woken) {
		const onPointerDown = (event: Event): void => {
			const target = event.target as Element | null;
			if (!target?.closest?.(CONSENT_SURFACE_SELECTOR)) {
				return;
			}
			const action =
				target?.closest?.('[data-action]')?.getAttribute('data-action') ??
				target
					?.closest?.('[data-inth-action]')
					?.getAttribute('data-inth-action');
			if (action) {
				options.onBannerIntent?.(action);
			}
			wake();
		};
		const onIntent = (event: Event): void => {
			const target = event.target as Element | null;
			if (!target?.closest?.(CONSENT_SURFACE_SELECTOR)) {
				return;
			}
			const action =
				target?.closest?.('[data-action]')?.getAttribute('data-action') ??
				target
					?.closest?.('[data-inth-action]')
					?.getAttribute('data-inth-action');
			if (action) {
				options.onBannerIntent?.(action);
			}
			wake();
		};
		const onHover = (event: Event): void => {
			const target = event.target as Element | null;
			const button = target?.closest?.(`${EARLY_TAP_ROOT} [data-action]`);
			if (!button) {
				return;
			}
			const action = button.getAttribute('data-action');
			if (action) {
				options.onBannerIntent?.(action);
			}
			wake();
		};

		listen(document, 'pointerdown', onPointerDown, true);
		listen(document, 'keydown', onIntent, true);
		listen(document, 'focusin', onIntent, true);
		listen(document, 'click', onIntent, true);
		listen(document, 'pointerover', onHover, true);
		listen(
			window,
			'storage',
			(event) => {
				const key = (event as StorageEvent).key ?? null;
				if (isStaticBannerStorageKey(key, options.storageKey)) {
					wake();
				}
			},
			false
		);
	}

	return () => {
		stopped = true;
		clearTimeout(releaseTimer);
		releasePressWaiters();
		clearIntentListeners();
		for (const stop of lifetimeCleanups.splice(0)) {
			stop();
		}
	};
};

/**
 * Evaluates `has(target)` directly against a deferred static-banner snapshot's
 * `gates` / `effectivePermissions` before the contract-2 session registers
 * its full gate reader.
 *
 * @internal
 */
export const staticBannerHas = function staticBannerHas(
	snapshot: ConsentSnapshot,
	target: unknown
): boolean {
	const evalOne = (value: unknown): boolean => {
		if (typeof value === 'string') {
			const purpose = value === 'measurement' ? 'analytics' : value;
			const gate = snapshot.gates?.get(`purpose:${purpose}`);
			if (gate) {
				return gate.open;
			}
			return Boolean(
				(snapshot.effectivePermissions as Record<string, boolean>)[purpose]
			);
		}
		if (typeof value === 'object' && value !== null) {
			const cond = value as {
				and?: unknown;
				not?: unknown;
				operation?: unknown;
				or?: unknown;
				service?: unknown;
			};
			if (cond.and !== undefined) {
				const list = Array.isArray(cond.and) ? cond.and : [cond.and];
				return list.every(evalOne);
			}
			if (cond.or !== undefined) {
				const list = Array.isArray(cond.or) ? cond.or : [cond.or];
				return list.some(evalOne);
			}
			if (cond.not !== undefined) {
				return !evalOne(cond.not);
			}
			if (typeof cond.service === 'string') {
				const key =
					typeof cond.operation === 'string'
						? `${cond.service}/${cond.operation}`
						: cond.service;
				return snapshot.gates?.get(key)?.open === true;
			}
		}
		return false;
	};
	return evalOne(target);
};

/** Pending accept/reject tap kept across a quick reload before the engine writes record v4. @internal */
export interface PendingStaticTap {
	action: 'accept' | 'reject';
	at: number;
	choicePurposes?: readonly AllConsentNames[];
	policy: string;
}

/**
 * Canonical sorted purpose scope matching the live runtime's
 * `inferConsentCategories()` + `baseChoicePurposes()`.
 *
 * @internal
 */
export const staticBannerChoicePurposes = function staticBannerChoicePurposes(
	input: DeclaredCategoriesInput
): readonly AllConsentNames[] {
	return canonicalChoicePurposes(declaredConsentCategories(input));
};

/** Whether a parked static tap matches the active consent-purpose scope. @internal */
export const pendingStaticTapMatchesScope =
	function pendingStaticTapMatchesScope(
		tap: PendingStaticTap,
		currentPurposes: readonly string[] | null | undefined
	): boolean {
		if (tap.choicePurposes === undefined || !currentPurposes) {
			return true;
		}
		return (
			tap.choicePurposes.length === currentPurposes.length &&
			tap.choicePurposes.every(
				(value, index) => value === currentPurposes[index]
			)
		);
	};

/** @internal */
export const storePendingStaticTap = function storePendingStaticTap(
	tap: PendingStaticTap
): void {
	try {
		const payload: Record<string, unknown> = {
			a: tap.action,
			p: tap.policy,
			t: tap.at,
		};
		if (tap.choicePurposes !== undefined) {
			payload.c = [...tap.choicePurposes];
		}
		window.localStorage.setItem(PENDING_TAP_KEY, JSON.stringify(payload));
	} catch {
		// Storage unavailable.
	}
};

/** @internal */
export const readPendingStaticTap = function readPendingStaticTap():
	| PendingStaticTap
	| undefined {
	if (typeof window === 'undefined') {
		return undefined;
	}
	try {
		const raw = window.localStorage.getItem(PENDING_TAP_KEY);
		if (!raw) {
			return undefined;
		}
		const parsed = JSON.parse(raw) as {
			a?: unknown;
			c?: unknown;
			p?: unknown;
			t?: unknown;
		} | null;
		if (
			!parsed ||
			(parsed.a !== 'accept' && parsed.a !== 'reject') ||
			typeof parsed.p !== 'string' ||
			typeof parsed.t !== 'number' ||
			!Number.isSafeInteger(parsed.t)
		) {
			return undefined;
		}
		if (
			parsed.c !== undefined &&
			(!Array.isArray(parsed.c) ||
				!parsed.c.every((item) => typeof item === 'string'))
		) {
			return undefined;
		}
		const tap: PendingStaticTap = {
			action: parsed.a,
			at: parsed.t,
			policy: parsed.p,
		};
		if (parsed.c !== undefined) {
			tap.choicePurposes = parsed.c as readonly AllConsentNames[];
		}
		return tap;
	} catch {
		return undefined;
	}
};

/** @internal */
export const clearPendingStaticTap = function clearPendingStaticTap(): void {
	if (typeof window === 'undefined') {
		return;
	}
	try {
		window.localStorage.removeItem(PENDING_TAP_KEY);
	} catch {
		// Storage unavailable.
	}
};
