import type { ConsentKernel } from '../../consent-kernel.model';
/**
 * Contract 2: an iframe's tag gate decides (impl/sdk.md §3.9). Reached
 * through `session/has`, so a contract-1 page carries none
 * of it.
 */
import type { TagSnapshot } from '../../libs/page-globals';
import { IFRAME_ALIASES } from '../tag-attributes';
import {
	readTagAttributes,
	tagVerdict,
	warnUnknownOperation,
} from '../tag-gate';
import type { TagVerdict } from '../tag-gate';
import type { FrameWatch } from './gates';
import { guardFrames, PAUSED_SRCDOC_ATTRIBUTE, passThrough } from './guard';
import { PAUSED_ATTRIBUTE, restoreSource } from './iframe-dom';

/** Whether an iframe carries no gate attribute or its gate is open. */
export const frameOpen = function frameOpen(
	iframe: Element,
	snapshot: TagSnapshot
): boolean {
	const attributes = readTagAttributes(iframe, IFRAME_ALIASES);
	return attributes === null || tagVerdict(attributes, snapshot) === 'open';
};

/**
 * Restore a paused source when `allowed`, else pause the live one. A
 * paused frame on the page also leaves the document it loaded: removing
 * `src` alone keeps that document running.
 */
const applySourceGate = function applySourceGate(
	iframe: HTMLIFrameElement,
	allowed: boolean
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
	iframe.setAttribute(PAUSED_ATTRIBUTE, '');
	if (iframe.isConnected) {
		passThrough(() => {
			iframe.setAttribute('src', 'about:blank');
			iframe.removeAttribute('src');
		});
	}
};

/**
 * Hold a frame's `srcdoc` in `data-srcdoc` while its gate is closed, and
 * give it back once open. The document it writes runs the same
 * third-party code a source would load.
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
		iframe.getAttribute('data-category') ??
		iframe.getAttribute('data-inth-operation');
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

/**
 * Apply an iframe's tag gate. One with no gate attribute left that the
 * blocker paused is given its source back.
 */
export const reconcileFrame = function reconcileFrame(
	iframe: HTMLIFrameElement,
	snapshot: TagSnapshot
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
	warnUnknownOperation(attributes, snapshot, '[inth] iframe-blocker');
	reportVerdict(iframe, verdict);
	applyDocumentGate(iframe, verdict === 'open');
	applySourceGate(iframe, verdict === 'open');
};

/**
 * Holds a gated frame's source before it loads while the snapshot is
 * contract 2, and keeps the shadow roots the page attaches meanwhile, which
 * the blocker's observer and document queries don't reach.
 */
export const watchFrames = function watchFrames(
	kernel: Pick<ConsentKernel, 'getSnapshot'>,
	observe: (root: ShadowRoot) => void,
	register: (iframes: Iterable<HTMLIFrameElement>) => void
): FrameWatch {
	const shadowRoots = new Set<ShadowRoot>();
	const stop = guardFrames(
		(iframe) => {
			const current = kernel.getSnapshot();
			return current.contract === 2 && !frameOpen(iframe, current);
		},
		(root) => {
			shadowRoots.add(root);
			observe(root);
		}
	);
	return {
		processShadowRoots() {
			const iframes: HTMLIFrameElement[] = [];
			for (const root of shadowRoots) {
				if (root.host.isConnected) {
					iframes.push(...root.querySelectorAll('iframe'));
				} else {
					shadowRoots.delete(root);
				}
			}
			if (iframes.length === 0) {
				return;
			}
			register(iframes);
			const snapshot = kernel.getSnapshot();
			for (const iframe of iframes) {
				try {
					reconcileFrame(iframe, snapshot);
				} catch {
					// Unreadable iframe: page script can't gate it either.
				}
			}
		},
		stop() {
			stop();
			shadowRoots.clear();
		},
	};
};
