import type { ConsentSnapshot, ConsentState } from '../../consent-kernel.model';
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
import { consentPending } from '../../consent-pending';
import type { AllConsentNames } from '../../consent/consent-types';
import { allConsentNames } from '../../consent/consent-types';
import { CONTRACT_TWO_BUILD } from '../../libs/contract-two-build';
import { vendorAxisActive } from '../../libs/vendors';
import { getEffectiveGateState, has } from '../has';
import { deniedVendorIds } from '../vendor-denial';
import { frameGates } from './gates';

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
	contractTwo?: ConsentSnapshot;
	/** Consent outcomes are waiting on policy or userConsent. */
	pending: boolean;
}

/**
 * Whether frames wait for policy or `userConsent`. An external CMP owns the
 * outcome, so its permissions decide at once, as the category gate does.
 */
export const framesPending = function framesPending(
	snapshot: ConsentSnapshot
): boolean {
	return !snapshot.externalPermissions && consentPending(snapshot);
};

/**
 * Build a `ReconcilePass` from the current snapshot. Pure.
 */
export const buildReconcilePass = function buildReconcilePass(
	snapshot: ConsentSnapshot
): ReconcilePass {
	const stored = snapshot.vendorChoice?.denied;
	const pass: ReconcilePass = {
		consents: getEffectiveGateState(snapshot).effectivePermissions,
		declared: new Set(snapshot.vendors?.declared.map((vendor) => vendor.id)),
		isIabMode: !vendorAxisActive(snapshot),
		pending: framesPending(snapshot),
		storedDenied: stored && stored.length > 0 ? new Set(stored) : null,
		vendorDenied: deniedVendorIds(snapshot),
	};
	if (CONTRACT_TWO_BUILD && snapshot.contract === 2) {
		pass.contractTwo = snapshot;
	}
	return pass;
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

/**
 * Marks an iframe the blocker paused, as opposed to one whose author uses
 * `data-src` for their own lazy loading. Only a marked iframe is restored
 * when its last gate attribute is removed.
 */
export const PAUSED_ATTRIBUTE = 'data-inth-paused';

/** Move a paused `data-src` back to `src` when it is a web URL. */
export const restoreSource = function restoreSource(
	iframe: HTMLIFrameElement
): void {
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
 * Apply the consent gate to a single iframe. Mutates the iframe's
 * `src` / `data-src` attributes. No-op for iframes without a
 * `data-category` or `data-vendor` attribute. An iframe with only
 * `data-vendor` is gated on the vendor alone, against every stored denial:
 * with no category to follow, an undeclared slug the visitor turned off
 * stays off rather than loading in the window before the backend declares
 * it. An iframe whose `data-category` names no known category stays
 * blocked, as the on-demand hook in `@inth/react` holds it. Under
 * contract 2 the iframe's tag gate decides instead.
 */
// oxlint-disable-next-line complexity -- `CONTRACT_TWO_BUILD` branches, which the script-tag builds drop.
export const reconcileIframe = function reconcileIframe(
	iframe: HTMLIFrameElement,
	pass: ReconcilePass
): void {
	if (CONTRACT_TWO_BUILD && pass.contractTwo) {
		frameGates()?.reconcileFrame(iframe, pass.contractTwo);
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

	const isAllowed = (
		frameCategory: AllConsentNames | null | undefined,
		frameVendor: string | undefined
	): boolean => {
		if (
			pass.pending &&
			(frameCategory !== 'necessary' || frameVendor !== undefined)
		) {
			return false;
		}
		if (frameCategory === null) {
			// oxlint-disable-next-line no-console -- config bug the site owner must fix
			console.warn(
				`[inth] iframe-blocker: invalid data-category "${iframe.getAttribute(
					'data-category'
				)}". Must be one of: ${allConsentNames.join(', ')}. The iframe stays blocked.`
			);
			return false;
		}
		if (frameCategory && !has(frameCategory, pass.consents)) {
			return false;
		}
		// A vendor-only frame holds against every stored denial only while its
		// slug is undeclared. Once declared, the gate's own filtered set decides,
		// so a `disabled` declaration lifts a stale denial here as everywhere.
		const denied =
			frameCategory !== undefined ||
			(frameVendor !== undefined && pass.declared.has(frameVendor))
				? pass.vendorDenied
				: pass.storedDenied;
		return (
			frameVendor === undefined ||
			pass.isIabMode ||
			denied === null ||
			!denied.has(frameVendor)
		);
	};

	const allowed = isAllowed(category, vendor);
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
 * Walk every iframe in the document and apply the consent gate. Builds
 * the `ReconcilePass` once and reuses it across iframes — O(n) work.
 */
export const reconcileAllIframes = function reconcileAllIframes(
	snapshot: ConsentSnapshot
): void {
	const iframes = document.querySelectorAll('iframe');
	const pass = buildReconcilePass(snapshot);
	for (const iframe of Array.from(iframes) as HTMLIFrameElement[]) {
		reconcileIframeSafely(iframe, pass);
	}
};
