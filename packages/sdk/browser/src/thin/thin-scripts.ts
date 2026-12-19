/**
 * Minimal script and iframe helpers for the thin `inth.js` boot shell.
 *
 * Detects when a page needs the full engine immediately (necessary/alwaysLoad
 * scripts, scripts with callbacks, or gated iframes) and starts plain allowed
 * scripts synchronously on an optimistic Accept while registering them in
 * `window.__inthStarted` so `script-loader` adopts them without re-running.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot, Script } from '@inth/sdk-core';
import { STARTED_KEY } from '@inth/sdk-core/runtime/page-globals';
import type { StartedElement } from '@inth/sdk-core/runtime/page-globals';

import { thinHas } from './thin-init.model';

const GATED_IFRAME_SELECTOR =
	'iframe[data-inth-purpose], iframe[data-purpose], iframe[data-inth-category], iframe[data-category], iframe[data-inth-service]';

const EARLY_SCRIPT_DISALLOWED_FIELDS = [
	'alwaysLoad',
	'anonymizeId',
	'callbackOnly',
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
	'waitForFormId',
] as const;

const isPlainExternalScript = (script: Script): boolean => {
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

const scriptNeedsEngineImmediately = (script: Script): boolean => {
	const meta = script as Script & {
		load?: unknown;
		operation?: unknown;
		service?: unknown;
	};
	return (
		script.alwaysLoad === true ||
		script.observeConsentBeforeLoad === true ||
		script.purpose === 'necessary' ||
		script.category === 'necessary' ||
		meta.service !== undefined ||
		meta.operation !== undefined ||
		meta.load !== undefined ||
		(typeof script.category === 'object' && script.category !== null)
	);
};

/**
 * Returns `true` when configured scripts or existing DOM elements require the
 * full engine right away (necessary/alwaysLoad scripts or gated iframes).
 */
export const hasImmediateScriptsOrIframes =
	function hasImmediateScriptsOrIframes(
		scripts: readonly Script[] | undefined,
		iframeBlocker: unknown
	): boolean {
		if (scripts?.some(scriptNeedsEngineImmediately)) {
			return true;
		}
		if (typeof document === 'undefined') {
			return false;
		}
		if (
			iframeBlocker !== false &&
			document.querySelector(GATED_IFRAME_SELECTOR) !== null
		) {
			return true;
		}
		return (
			document.querySelector(
				'script[type="text/plain"][data-inth-purpose="necessary"], script[type="text/plain"][data-inth-category="necessary"]'
			) !== null
		);
	};

const scriptTargetOf = (script: Script): string | undefined => {
	if (typeof script.purpose === 'string') {
		return script.purpose;
	}
	return typeof script.category === 'string' ? script.category : undefined;
};

const createEarlyScriptElement = (
	script: Script,
	nonce: string | undefined
): StartedElement => {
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
	return element;
};

/**
 * Start plain external scripts from `options.scripts` allowed by `snapshot`,
 * registering each element in `window.__inthStarted` so the full script-loader
 * adopts it without executing it a second time.
 */
export const startThinConfigScripts = function startThinConfigScripts(
	scripts: readonly Script[] | undefined,
	snapshot: ConsentSnapshot,
	nonce: string | undefined
): void {
	if (
		!scripts?.length ||
		typeof window === 'undefined' ||
		typeof document === 'undefined'
	) {
		return;
	}
	const host = window as unknown as Record<string, unknown>;
	host[STARTED_KEY] ??= {};
	const started = host[STARTED_KEY] as Record<string, StartedElement>;
	for (const script of scripts) {
		const key = script.resourceKey ?? script.id;
		const target = scriptTargetOf(script);
		if (
			started[key] ||
			!isPlainExternalScript(script) ||
			!target ||
			!thinHas(snapshot, target as never)
		) {
			continue;
		}
		const element = createEarlyScriptElement(script, nonce);
		started[key] = element;
		const parent =
			script.target === 'body'
				? (document.body ?? document.head)
				: document.head;
		parent.append(element);
	}
};

const isGatedTagAllowed = (
	original: HTMLScriptElement,
	snapshot: ConsentSnapshot
): boolean => {
	const service = original.getAttribute('data-inth-service')?.trim();
	if (service) {
		return thinHas(snapshot, { service });
	}
	const purpose = (
		original.getAttribute('data-inth-purpose') ??
		original.getAttribute('data-inth-category')
	)?.trim();
	return purpose ? thinHas(snapshot, purpose as never) : false;
};

/**
 * Activate `<script type="text/plain" data-inth-purpose|data-inth-category|data-inth-service>`
 * tags in the document once `snapshot` allows them. Marks originals with
 * `data-inth-activated="true"` so `activate-gated-scripts` skips them on upgrade.
 */
export const activateThinGatedScripts = function activateThinGatedScripts(
	snapshot: ConsentSnapshot,
	nonce: string | undefined
): void {
	if (typeof document === 'undefined') {
		return;
	}
	const tags = document.querySelectorAll<HTMLScriptElement>(
		'script[type="text/plain"][data-inth-purpose], script[type="text/plain"][data-inth-category], script[type="text/plain"][data-inth-service]'
	);
	for (const original of tags) {
		if (
			original.getAttribute('data-inth-activated') === 'true' ||
			!isGatedTagAllowed(original, snapshot)
		) {
			continue;
		}
		original.setAttribute('data-inth-activated', 'true');
		const active = document.createElement('script');
		for (const attr of [...original.attributes]) {
			if (attr.name === 'type') {
				continue;
			}
			active.setAttribute(attr.name, attr.value);
		}
		const resolvedNonce =
			original.getAttribute('data-nonce') ||
			(original as Partial<HTMLOrSVGElement>).nonce ||
			nonce;
		if (resolvedNonce) {
			active.nonce = resolvedNonce;
		}
		if (!original.hasAttribute('src') && original.textContent) {
			active.textContent = original.textContent;
		}
		original.replaceWith(active);
	}
};

/** Watch DOM mutations for newly inserted gated iframes and wake the engine if one appears. */
export const watchGatedIframes = function watchGatedIframes(
	iframeBlocker: unknown,
	onGatedIframe: () => void
): () => void {
	if (
		iframeBlocker === false ||
		typeof MutationObserver === 'undefined' ||
		typeof document === 'undefined' ||
		!document.documentElement
	) {
		return () => undefined;
	}
	const observer = new MutationObserver((records) => {
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (node.nodeType !== 1) {
					continue;
				}
				const element = node as Element;
				if (
					(element.tagName === 'IFRAME' &&
						element.matches(GATED_IFRAME_SELECTOR)) ||
					element.querySelector(GATED_IFRAME_SELECTOR) !== null
				) {
					observer.disconnect();
					onGatedIframe();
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
