/**
 * Consent gating for scripts already present in the HTML.
 *
 * Mark an inline script tag as inert (`type="text/plain"`) and label it with
 * `data-inth-service` (and optionally `data-inth-operation`),
 * `data-inth-purpose`, or the legacy `data-inth-category` / `data-inth-vendor`
 * attributes. It runs as soon as the policies session opens its gate.
 *
 * Under a nonce-based Content Security Policy, put the page's nonce on the
 * tag (`nonce={Astro.locals.inth.nonce}`). With a page nonce, tags without it
 * are skipped and marked `untrusted`.
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import {
	isTagAllowedUnderPolicy,
	SCRIPT_TAG_GATE_ATTRIBUTES,
} from '@inth/sdk/surface-actions/plain-scripts';

/** Legacy category attribute alias for `data-inth-purpose`. */
export const CATEGORY_ATTRIBUTE = 'data-inth-category';

/** Legacy vendor attribute alias for `data-inth-service`. */
export const VENDOR_ATTRIBUTE = 'data-inth-vendor';

/**
 * Set once a gated script has been activated (`true`) or refused for lacking
 * the page nonce (`untrusted`).
 */
export const ACTIVATED_ATTRIBUTE = 'data-inth-activated';

const isTrusted = function isTrusted(
	element: HTMLScriptElement,
	nonce: string | undefined
): boolean {
	if (!nonce || element.nonce === nonce) {
		return true;
	}
	console.warn(
		`@inth/astro: skipped a gated script without the page's CSP nonce. Add nonce={Astro.locals.inth.nonce} to your own gated tags.`,
		element
	);
	element.setAttribute(ACTIVATED_ATTRIBUTE, 'untrusted');
	return false;
};

const COPIED_ATTRIBUTES = [
	'src',
	'async',
	'defer',
	'crossorigin',
	'integrity',
	'referrerpolicy',
	'id',
];

const activate = function activate(
	element: HTMLScriptElement,
	pageNonce: string | undefined
): void {
	const replacement = document.createElement('script');
	for (const name of COPIED_ATTRIBUTES) {
		const value = element.getAttribute(name);
		if (value !== null) {
			replacement.setAttribute(name, value);
		}
	}
	const nonce = pageNonce ?? (element.nonce || element.getAttribute('nonce'));
	if (nonce) {
		replacement.nonce = nonce;
	}
	for (const attribute of Array.from(element.attributes)) {
		if (
			attribute.name.startsWith('data-') &&
			attribute.name !== ACTIVATED_ATTRIBUTE
		) {
			replacement.setAttribute(attribute.name, attribute.value);
		}
	}
	replacement.setAttribute(ACTIVATED_ATTRIBUTE, 'true');
	if (!element.hasAttribute('src')) {
		replacement.textContent = element.textContent;
	}
	element.setAttribute(ACTIVATED_ATTRIBUTE, 'true');
	element.parentNode?.insertBefore(replacement, element.nextSibling);
	element.remove();
};

const GATE_SELECTOR = SCRIPT_TAG_GATE_ATTRIBUTES.map(
	(name) => `script[${name}]:not([${ACTIVATED_ATTRIBUTE}])`
).join(', ');

/**
 * Activate every gated script the current session gates allow.
 *
 * Safe to call repeatedly — activated scripts are stamped and skipped, so
 * re-running after a ClientRouter navigation only picks up new tags.
 *
 * @returns The number of scripts activated by this pass.
 */
export const activateGatedScripts = function activateGatedScripts(
	snapshot: ConsentSnapshot,
	root: ParentNode = document,
	nonce?: string
): number {
	const elements = Array.from(
		root.querySelectorAll<HTMLScriptElement>(GATE_SELECTOR)
	);
	let activated = 0;
	for (const element of elements) {
		if (!isTrusted(element, nonce)) {
			continue;
		}
		if (isTagAllowedUnderPolicy(element, snapshot, '@inth/astro')) {
			activate(element, nonce);
			activated += 1;
		}
	}
	return activated;
};
