/**
 * The browser side that reads back the first-paint boot data the SvelteKit
 * `InthProvider` left in the server HTML.
 *
 * @packageDocumentation
 * @internal
 */
import { bootMarkup, CONSENT_BOOT_ATTRIBUTE } from './consent-boot.model';
import type { RootBoot } from './consent-boot.model';

/** A boot read from the page, with the markup to hydrate it with. @internal */
export interface ReadBoot {
	boot: RootBoot;
	/** The element's markup, as the server rendered it. */
	html: string;
}

/** Elements a root already read, so a second root does not take them. */
const taken = new WeakSet<Element>();

/**
 * Reads the boot a server render left for this root, once.
 *
 * @returns The boot, or `null` without an unread, parseable element.
 * @internal
 */
export const readConsentBoot = function readConsentBoot(): ReadBoot | null {
	if (typeof document === 'undefined') {
		return null;
	}
	const element = [
		...document.querySelectorAll(`script[${CONSENT_BOOT_ATTRIBUTE}]`),
	].find((candidate) => !taken.has(candidate));
	const text = element?.textContent;
	if (!(element && text)) {
		return null;
	}
	taken.add(element);
	try {
		const boot = JSON.parse(text) as RootBoot;
		if (!boot?.f?.init || !boot.f.envelope) {
			return null;
		}
		return { boot, html: bootMarkup(text) };
	} catch {
		return null;
	}
};
