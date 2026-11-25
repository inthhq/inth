/**
 * Per-iframe reconciliation.
 *
 * Pure-ish: `reconcileIframe` reads attributes from the iframe and
 * mutates `src` / `data-src` based on consent. No closure capture, no
 * kernel access — the snapshot-derived `ReconcilePass` is built once
 * by `buildReconcilePass` and shared across every iframe in the pass.
 *
 * Semantics:
 * - iframes WITHOUT `data-category` or `data-vendor` are untouched.
 * - iframes WITH `data-category` and/or `data-vendor`:
 *   - consent granted + HTTP(S) `data-src` but no `src` → set resolved src
 *   - consent NOT granted + has `src`              → removeAttribute('src')
 *   Outside IAB mode a `data-vendor` the subject turned off denies the
 *   iframe even when its category passes.
 */
import type { AllConsentNames } from '../../consent/consent-types';
import { allConsentNames } from '../../consent/consent-types';
import { vendorAxisActive } from '../../libs/vendors';
import type { ConsentSnapshot, ConsentState } from '../../types';
import { getEffectiveGateState, has } from '../has';
import { readTagAttributes, tagVerdict } from '../tag-gate';
import type { TagVerdict } from '../tag-gate';
import { deniedVendorIds } from '../vendor-denial';
import {
	PAUSED_ATTRIBUTE,
	PAUSED_SRCDOC_ATTRIBUTE,
	passThrough,
} from './guard';

export { PAUSED_ATTRIBUTE } from './guard';

/**
 * Per-pass eligibility context. Built once per kernel tick / DOM scan
 * and reused for every iframe in that pass.
 */
export interface ReconcilePass {
	consents: ConsentState;
	/**
	 * Vendors the subject turned off that the gate honors: declared and not
	 * `disabled`. `null` when none is denied.
	 */
	vendorDenied: ReadonlySet<string> | null;
	/**
	 * Every stored denial, declared or not. A frame with only `data-vendor`
	 * has no category to fall back to, so a denial recorded for its slug
	 * holds before the backend declares the vendor and after that
	 * declaration is gone. `null` when nothing is stored.
	 */
	storedDenied: ReadonlySet<string> | null;
	/** Ids with a current declaration, so `vendorDenied` speaks for them. */
	declared: ReadonlySet<string>;
	/** Vendor denials are inert in IAB mode. */
	isIabMode: boolean;
	/** Contract 2: the snapshot whose gates decide (impl/sdk.md §3.9). */
	contractTwo: ConsentSnapshot | null;
}

/** The v2 attributes' older names on an iframe, read after them. */
export const IFRAME_ALIASES = {
	purpose: ['data-category'],
	service: ['data-vendor'],
} as const;

/** Attributes the blocker reacts to, v2 names and aliases. */
export const IFRAME_GATE_ATTRIBUTES = [
	'data-category',
	'data-inth-operation',
	'data-inth-purpose',
	'data-inth-service',
	'data-vendor',
] as const;

/**
 * Build a `ReconcilePass` from the current snapshot. Pure.
 */
export const buildReconcilePass = function buildReconcilePass(
	snapshot: ConsentSnapshot
): ReconcilePass {
	const stored = snapshot.vendorChoice?.denied;
	return {
		consents: getEffectiveGateState(snapshot).effectivePermissions,
		contractTwo: snapshot.contract === 2 ? snapshot : null,
		declared: new Set(snapshot.vendors?.declared.map((vendor) => vendor.id)),
		isIabMode: !vendorAxisActive(snapshot),
		storedDenied: stored && stored.length > 0 ? new Set(stored) : null,
		vendorDenied: deniedVendorIds(snapshot),
	};
};

/**
 * Read the `data-vendor` attribute. Unknown ids are not an error: a vendor
 * the subject never saw cannot have been turned off, so it is granted.
 */
export const determineVendor = function determineVendor(
	iframe: HTMLIFrameElement
): string | undefined {
	const raw = iframe.getAttribute('data-vendor');
	return raw ? raw : undefined;
};

/**
 * Read the `data-category` attribute and validate it as a known consent
 * category name. Returns `undefined` when the attribute is absent and
 * `null` when it names no known category, including an empty value.
 *
 * An invalid value is a config bug, but throwing here stopped every other
 * iframe in the pass from being gated. `reconcileIframe` keeps an iframe
 * with an invalid category blocked and warns about it instead.
 */
export const determineCategory = function determineCategory(
	iframe: HTMLIFrameElement
): AllConsentNames | null | undefined {
	const raw = iframe.getAttribute('data-category');
	if (raw === null) {
		return undefined;
	}
	if (!allConsentNames.includes(raw as AllConsentNames)) {
		return null;
	}
	return raw as AllConsentNames;
};

/** Move a paused `data-src` back to `src` when it is a web URL. */
const restoreSource = function restoreSource(iframe: HTMLIFrameElement): void {
	const dataSrc = iframe.getAttribute('data-src');
	if (!dataSrc) {
		return;
	}
	let source: URL;
	try {
		source = new URL(dataSrc, iframe.ownerDocument.baseURI);
	} catch {
		return;
	}
	// Parse before checking the scheme: browsers normalize control characters.
	if (source.protocol !== 'http:' && source.protocol !== 'https:') {
		return;
	}
	iframe.setAttribute('src', source.href);
	iframe.removeAttribute('data-src');
	iframe.removeAttribute(PAUSED_ATTRIBUTE);
};

/**
 * Restore a paused source when `allowed`, else pause the live one. With
 * `unload`, a paused frame on the page also leaves the document it loaded:
 * removing `src` alone keeps that document running.
 */
const applyGate = function applyGate(
	iframe: HTMLIFrameElement,
	allowed: boolean,
	unload = false
): void {
	const dataSrc = iframe.getAttribute('data-src');

	if (allowed) {
		if (dataSrc && !iframe.getAttribute('src')) {
			restoreSource(iframe);
		}
		return;
	}

	const src = iframe.getAttribute('src');
	if (!src) {
		return;
	}
	if (!dataSrc) {
		iframe.setAttribute('data-src', src);
	}
	iframe.removeAttribute('src');
	// Marked only when the blocker itself moved a source: an iframe with no
	// `src`, whether bare or with an author's own lazy `data-src`, was never
	// paused and is never restored.
	iframe.setAttribute(PAUSED_ATTRIBUTE, '');
	if (unload && iframe.isConnected) {
		passThrough(() => {
			iframe.setAttribute('src', 'about:blank');
			iframe.removeAttribute('src');
		});
	}
};

/**
 * Contract 2: hold a frame's `srcdoc` in `data-srcdoc` while its gate is
 * closed, and give it back once open. The document it writes runs the
 * same third-party code a source would load.
 */
const applyDocumentGate = function applyDocumentGate(
	iframe: HTMLIFrameElement,
	allowed: boolean
): void {
	const held = iframe.getAttribute(PAUSED_SRCDOC_ATTRIBUTE);
	if (allowed) {
		if (held === null || iframe.getAttribute(PAUSED_ATTRIBUTE) === null) {
			return;
		}
		iframe.removeAttribute(PAUSED_SRCDOC_ATTRIBUTE);
		iframe.setAttribute('srcdoc', held);
		if (iframe.getAttribute('data-src') === null) {
			iframe.removeAttribute(PAUSED_ATTRIBUTE);
		}
		return;
	}
	const live = iframe.getAttribute('srcdoc');
	if (live === null) {
		return;
	}
	passThrough(() => {
		iframe.setAttribute(PAUSED_SRCDOC_ATTRIBUTE, live);
		iframe.setAttribute(PAUSED_ATTRIBUTE, '');
		iframe.removeAttribute('srcdoc');
	});
};

const warnedTags = new Set<string>();

const reportVerdict = function reportVerdict(
	iframe: HTMLIFrameElement,
	verdict: TagVerdict
): void {
	if (verdict !== 'invalid' && verdict !== 'unknown-service') {
		return;
	}
	iframe.setAttribute('data-inth-activated', verdict);
	const named =
		iframe.getAttribute('data-inth-service') ??
		iframe.getAttribute('data-vendor') ??
		iframe.getAttribute('data-inth-purpose') ??
		iframe.getAttribute('data-category');
	const message =
		verdict === 'invalid'
			? `[inth] iframe-blocker: "${named}" does not serve that purpose, or names no purpose. The iframe stays blocked.`
			: `[inth] iframe-blocker: service "${named}" is not in the policy. Declare it to gate it; the iframe stays blocked.`;
	if (!warnedTags.has(message)) {
		warnedTags.add(message);
		// oxlint-disable-next-line no-console -- config bug the site owner must fix
		console.warn(message);
	}
};

/** Contract 2: the iframe's tag gate decides (impl/sdk.md §3.9). */
const reconcileContractTwo = function reconcileContractTwo(
	iframe: HTMLIFrameElement,
	snapshot: ConsentSnapshot
): void {
	const attributes = readTagAttributes(iframe, IFRAME_ALIASES);
	if (attributes === null) {
		if (iframe.getAttribute(PAUSED_ATTRIBUTE) !== null) {
			applyDocumentGate(iframe, true);
			restoreSource(iframe);
		}
		return;
	}
	const verdict = tagVerdict(attributes, snapshot);
	reportVerdict(iframe, verdict);
	applyDocumentGate(iframe, verdict === 'open');
	applyGate(iframe, verdict === 'open', true);
};

/**
 * Apply the consent gate to a single iframe. Mutates the iframe's
 * `src` / `data-src` attributes. No-op for iframes without a
 * `data-category` or `data-vendor` attribute. An iframe with only
 * `data-vendor` is gated on the vendor alone, against every stored denial:
 * with no category to follow, an undeclared slug the visitor turned off
 * stays off rather than loading in the window before the backend declares
 * it. An iframe whose `data-category` names no known category stays
 * blocked, as the on-demand hook in `@inth/react` holds it.
 */
export const reconcileIframe = function reconcileIframe(
	iframe: HTMLIFrameElement,
	pass: ReconcilePass
): void {
	if (pass.contractTwo) {
		reconcileContractTwo(iframe, pass.contractTwo);
		return;
	}
	const category = determineCategory(iframe);
	const vendor = determineVendor(iframe);
	// No gate left. An iframe the blocker paused earlier is restored: its
	// last attribute was removed, so nothing gates it any more. One that was
	// never gated has no `data-src` of ours and is left alone.
	if (category === undefined && vendor === undefined) {
		if (iframe.getAttribute(PAUSED_ATTRIBUTE) !== null) {
			restoreSource(iframe);
		}
		return;
	}

	let categoryAllowed = true;
	if (category === null) {
		// oxlint-disable-next-line no-console -- config bug the site owner must fix
		console.warn(
			`[inth] iframe-blocker: invalid data-category "${iframe.getAttribute(
				'data-category'
			)}". Must be one of: ${allConsentNames.join(', ')}. The iframe stays blocked.`
		);
		categoryAllowed = false;
	} else if (category) {
		categoryAllowed = has(category, pass.consents);
	}
	// A vendor-only frame holds against every stored denial only while its
	// slug is undeclared. Once declared, the gate's own filtered set decides,
	// so a `disabled` declaration lifts a stale denial here as everywhere.
	const denied =
		category !== undefined ||
		(vendor !== undefined && pass.declared.has(vendor))
			? pass.vendorDenied
			: pass.storedDenied;
	const vendorAllowed =
		vendor === undefined ||
		pass.isIabMode ||
		denied === null ||
		!denied.has(vendor);
	applyGate(iframe, categoryAllowed && vendorAllowed);
};

/**
 * `reconcileIframe` for one iframe of many. An iframe page script can't
 * read is skipped: Firefox throws "Permission denied to access property"
 * for some nodes, such as ones an extension inserted, and one such iframe
 * must not stop the rest of the pass from being gated.
 */
export const reconcileIframeSafely = function reconcileIframeSafely(
	iframe: HTMLIFrameElement,
	pass: ReconcilePass
): void {
	try {
		reconcileIframe(iframe, pass);
	} catch {
		// Unreadable iframe: page script can't gate it either.
	}
};

/**
 * Walk every iframe in the document, and in the shadow roots `roots` adds,
 * and apply the consent gate. Builds the `ReconcilePass` once and reuses
 * it across iframes — O(n) work.
 */
export const reconcileAllIframes = function reconcileAllIframes(
	snapshot: ConsentSnapshot,
	roots: Iterable<ParentNode> = [document]
): void {
	const pass = buildReconcilePass(snapshot);
	for (const root of roots) {
		for (const iframe of Array.from(root.querySelectorAll('iframe'))) {
			reconcileIframeSafely(iframe, pass);
		}
	}
};
