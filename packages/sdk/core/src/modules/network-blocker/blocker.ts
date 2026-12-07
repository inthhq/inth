/**
 * `@inth/sdk/modules/network-blocker`
 *
 * Kernel-consuming network blocker. Patches `window.fetch` and
 * `XMLHttpRequest.prototype.{open, send}` to intercept requests and
 * block ones whose consent condition isn't satisfied.
 *
 * Written against {@link NetworkBlockerTools}: it imports nothing the
 * first-load graph has, so it can load on demand as one chunk. `index.ts`
 * is the public entry and passes the shared implementations.
 *
 * Invariants:
 * - Idempotent init: safe to call twice; the second instance shares the
 *   teardown lock with the first.
 * - `dispose` restores the original `fetch` and XHR prototypes — if no
 *   other consumer has installed on top. Subsequent installs chain via
 *   the existing patched function, so disposing in reverse install order
 *   is the safe path (matching v2's behavior).
 * - Blocked fetch → 451 `Response`. Blocked XHR → `abort()` + synthetic
 *   `ProgressEvent('error')`.
 * - Does NOT patch `sendBeacon`, `WebSocket`, `EventSource` (v2 parity;
 *   future opt-in).
 * - While consent is unknown (the policy is still pending and has not
 *   failed), a request that would be blocked waits instead, then is
 *   evaluated again. A failed policy load settles it as blocked, and so
 *   does a wait of {@link CONSENT_WAIT_LIMIT_MS}: until consent is known,
 *   later requests are then answered at once.
 * - Takes over from `holdNetworkRequests()`: requests held before the
 *   blocker loaded are replayed through its patches.
 * - The blocker holds onto the last snapshot it saw so each fetch / XHR
 *   evaluates against the freshest consent state without round-tripping
 *   to the kernel. The snapshot reference is swapped on every kernel
 *   subscribe tick.
 */
import type { ConsentSnapshot } from '../../consent-kernel.model';
import { installFetchPatch } from './install-fetch-patch';
import { installXhrPatch } from './install-xhr-patch';
import type {
	BlockedRequestInfo,
	NetworkBlockerHandle,
	NetworkBlockerOptions,
	NetworkBlockerRule,
	NetworkBlockerTools,
} from './network-blocker.model';

/**
 * How long a request that would be blocked waits for consent to be known
 * before it is answered as blocked: as long as a deferred root waits for
 * the consent engine (`ENGINE_TIMEOUT_MS`), so a policy load that hangs
 * cannot hold the page's requests for good.
 */
const CONSENT_WAIT_LIMIT_MS = 10_000;

/**
 * The wait for consent: none, requests waiting on `settled`, or given up
 * after {@link CONSENT_WAIT_LIMIT_MS} until consent is known.
 */
type ConsentWait =
	| { phase: 'idle' }
	| { phase: 'waiting'; settled: Promise<void>; end: () => void }
	| { phase: 'gaveUp' };

/**
 * Create a network blocker from the tools it calls.
 *
 * @internal
 */
export const createNetworkBlockerWith = function createNetworkBlockerWith(
	options: NetworkBlockerOptions,
	tools: NetworkBlockerTools
): NetworkBlockerHandle {
	const { categoriesOf, declareOwners, forgetOwners, releaseHolds } = tools;
	const { kernel, onRequestBlocked } = options;
	const logBlocked = options.logBlockedRequests ?? true;
	let rules: NetworkBlockerRule[] = [...(options.rules ?? [])];
	const ownerSource = Symbol('network-blocker');
	const registerCategories = () => {
		kernel.set.registerConsentCategories(
			rules.flatMap((rule) => categoriesOf(rule.category))
		);
		declareOwners(kernel, rules, ownerSource);
	};
	registerCategories();
	let enabled = options.enabled !== false;
	let disposed = false;
	let snapshot: ConsentSnapshot = kernel.getSnapshot();

	// Consent is unknown until the policy resolves: stored records may not be
	// hydrated yet and the fallback policy denies everything optional.
	// Requests that would be blocked wait for this instead of failing.
	let wait: ConsentWait = { phase: 'idle' };
	const consentPending = (): boolean =>
		!disposed &&
		enabled &&
		((snapshot.policyPending && snapshot.resolution.status !== 'failed') ||
			snapshot.userConsentPending === true);
	const whenSettled = (): Promise<void> | null => {
		if (wait.phase === 'gaveUp' || !consentPending()) {
			return null;
		}
		if (wait.phase === 'idle') {
			let settle: () => void = () => undefined;
			const settled = new Promise<void>((resolve) => {
				settle = resolve;
			});
			const timer = setTimeout(() => {
				wait = { phase: 'gaveUp' };
				settle();
			}, CONSENT_WAIT_LIMIT_MS);
			wait = {
				end: () => {
					clearTimeout(timer);
					settle();
				},
				phase: 'waiting',
				settled,
			};
		}
		return wait.settled;
	};
	const releaseWaiting = (): void => {
		if (consentPending()) {
			return;
		}
		if (wait.phase === 'waiting') {
			wait.end();
		}
		wait = { phase: 'idle' };
	};

	// Another source can sweep these rules' slugs out of the declared set: a
	// provider replacing its own rule entries, or a backend init dropping a
	// vendor a rule here still names. Mounted rules own their slugs for as
	// long as they are configured, so put them back as soon as the set
	// changes; a stored denial for one of them would otherwise be ignored.
	// Idempotent: nothing missing means no commit.
	let lastVendors: unknown = snapshot.vendors;
	const declareMissingVendors = (next: ConsentSnapshot): void => {
		const declared = new Set(
			next.contract === 2
				? Object.keys(next.codeServices ?? {})
				: (next.vendors?.declared.map((vendor) => vendor.id) ?? [])
		);
		if (
			rules.some((rule) => {
				const id =
					next.contract === 2 ? (rule.service ?? rule.vendor) : rule.vendor;
				return Boolean(id && !declared.has(id));
			})
		) {
			declareOwners(kernel, rules, ownerSource);
		}
	};

	const unsubscribe = kernel.subscribe((next) => {
		snapshot = next;
		releaseWaiting();
		if (next.vendors !== lastVendors) {
			lastVendors = next.vendors;
			declareMissingVendors(next);
		}
	});

	// In non-browser (Node/RSC) environments there is nothing to patch;
	// the handle is a no-op that only subscribes for parity.
	const hasBrowserAPIs =
		typeof window !== 'undefined' &&
		typeof XMLHttpRequest !== 'undefined' &&
		typeof window.fetch === 'function';

	if (!hasBrowserAPIs) {
		return {
			dispose() {
				unsubscribe();
				forgetOwners(kernel, ownerSource);
			},
			setEnabled(v) {
				enabled = v;
			},
			updateRules(next) {
				rules = [...next];
				registerCategories();
			},
		};
	}

	const notifyBlocked = function notifyBlocked(info: BlockedRequestInfo): void {
		if (logBlocked) {
			// oxlint-disable-next-line no-console -- user-configurable warning
			console.warn(
				`[inth] blocked ${info.method} ${info.url}${
					info.rule?.id ? ` (rule: ${info.rule.id})` : ''
				}`
			);
		}
		if (onRequestBlocked) {
			try {
				onRequestBlocked(info);
			} catch {
				// Swallow — v2 parity.
			}
		}
	};

	const patchDeps = {
		getRules: () => rules,
		getSnapshot: () => snapshot,
		isEnabled: () => enabled,
		notifyBlocked,
		tools,
		whenSettled,
	};

	const replayHeld = options.hold ? options.hold.release() : releaseHolds();
	const uninstallFetch = installFetchPatch(patchDeps);
	const uninstallXhr = installXhrPatch(patchDeps);
	replayHeld();

	return {
		dispose() {
			disposed = true;
			releaseWaiting();
			unsubscribe();
			uninstallFetch();
			uninstallXhr();
			forgetOwners(kernel, ownerSource);
		},
		setEnabled(v) {
			enabled = v;
			releaseWaiting();
		},
		updateRules(next, hold) {
			rules = [...next];
			registerCategories();
			hold?.release()();
		},
	};
};
