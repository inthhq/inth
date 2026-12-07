/**
 * `XMLHttpRequest.prototype.{open, send, abort}` patch installer.
 *
 * `open` runs first and stashes the (method, url) pair on the XHR
 * instance via Symbol-keyed properties (so we don't collide with
 * userland keys). `send` reads them back and runs the gate. `abort`
 * drops a request that waits for consent, so it is never sent.
 *
 * Blocked XHR is signaled via `abort()` plus a synthetic
 * `ProgressEvent('error')` to match what consumers see when the
 * network actually fails — v2 parity.
 */
import type { ConsentSnapshot } from '../../consent-kernel.model';
import { evaluateBlock } from './evaluate-block';
import type { XHR_REQUEST, XhrStash } from './hold';
import type {
	BlockedRequestInfo,
	NetworkBlockerRule,
	NetworkBlockerTools,
} from './network-blocker.model';
import { parseUrl } from './parse-url';

export interface XhrPatchDeps {
	getRules: () => NetworkBlockerRule[];
	getSnapshot: () => ConsentSnapshot;
	isEnabled: () => boolean;
	notifyBlocked: (info: BlockedRequestInfo) => void;
	tools: Pick<
		NetworkBlockerTools,
		| 'evaluate'
		| 'failBlockedXhr'
		| 'gate'
		| 'ruleMatches'
		| 'stashXhr'
		| 'xhrRequest'
	>;
	/**
	 * Promise that settles once consent is known, or `null` when it already
	 * is. An async XHR that would be blocked waits for it and is evaluated
	 * again. A synchronous XHR cannot wait and is blocked.
	 */
	whenSettled?: () => Promise<void> | null;
}

/**
 * Install the XHR `open` + `send` patches. Returns a teardown fn that
 * restores the original prototype methods when the patches are still
 * the active wrappers.
 */
export const installXhrPatch = function installXhrPatch(
	deps: XhrPatchDeps
): () => void {
	const { failBlockedXhr, stashXhr, xhrRequest } = deps.tools;
	const originalAbort = XMLHttpRequest.prototype.abort;
	const originalOpen = XMLHttpRequest.prototype.open;
	const originalSend = XMLHttpRequest.prototype.send;
	// XHRs waiting for consent. Aborting one whose native `send()` has not
	// run fires nothing, so `abort()` takes it out here and it is not sent.
	const waiting = new WeakSet<XMLHttpRequest>();

	const patchedOpen = function patchedOpen(
		this: XMLHttpRequest,
		method: string,
		url: string | URL,
		...rest: unknown[]
	) {
		stashXhr(this, method, url, rest[0]);
		// oxlint-disable-next-line typescript/no-explicit-any -- pass-through to native impl
		return (originalOpen as any).call(this, method, url, ...rest);
	} as typeof XMLHttpRequest.prototype.open;

	const patchedSend = function patchedSend(
		this: XMLHttpRequest & XhrStash,
		body?: Document | XMLHttpRequestBodyInit | null
	) {
		if (!deps.isEnabled()) {
			return originalSend.call(this, body as never);
		}
		const request = this[xhrRequest as typeof XHR_REQUEST];
		const method = request?.method ?? 'GET';
		const url = parseUrl(request?.url ?? '');
		if (!url) {
			return originalSend.call(this, body as never);
		}

		const decision = evaluateBlock(
			url,
			method,
			deps.getRules(),
			deps.getSnapshot(),
			deps.tools
		);
		if (!decision.shouldBlock) {
			return originalSend.call(this, body as never);
		}
		const settled = request?.sync ? null : deps.whenSettled?.();
		if (settled) {
			waiting.add(this);
			void (async () => {
				await settled;
				if (waiting.delete(this)) {
					patchedSend.call(this, body);
				}
			})();
			return;
		}

		deps.notifyBlocked({
			method,
			rule: decision.rule,
			url: url.toString(),
		});
		failBlockedXhr(this);
	} as typeof XMLHttpRequest.prototype.send;

	const patchedAbort = function patchedAbort(this: XMLHttpRequest) {
		waiting.delete(this);
		return originalAbort.call(this);
	} as typeof XMLHttpRequest.prototype.abort;

	XMLHttpRequest.prototype.abort = patchedAbort;
	XMLHttpRequest.prototype.open = patchedOpen;
	XMLHttpRequest.prototype.send = patchedSend;

	return () => {
		if (XMLHttpRequest.prototype.abort === patchedAbort) {
			XMLHttpRequest.prototype.abort = originalAbort;
		}
		if (XMLHttpRequest.prototype.open === patchedOpen) {
			XMLHttpRequest.prototype.open = originalOpen;
		}
		if (XMLHttpRequest.prototype.send === patchedSend) {
			XMLHttpRequest.prototype.send = originalSend;
		}
	};
};
