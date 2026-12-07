import { allConsentNames } from '@inth/sdk-core';
import type { AllConsentNames, ConsentSnapshot } from '@inth/sdk-core';
import {
	isTagAllowedUnderPolicy,
	OPERATION_ATTRIBUTE,
	PURPOSE_ATTRIBUTE,
	SCRIPT_TAG_GATE_ATTRIBUTES,
	SERVICE_ATTRIBUTE,
} from '@inth/sdk-core/surface-actions/plain-scripts';

/** Attribute that names the category an inert `<script>` waits on. */
export const CATEGORY_ATTRIBUTE = 'data-inth-category';

/**
 * Attribute that names the vendor an inert `<script>` belongs to.
 */
export const VENDOR_ATTRIBUTE = 'data-inth-vendor';

/**
 * Set once a gated script has been activated (`true`), rejected for an
 * unknown category or a purpose its service does not serve (`invalid`),
 * refused for lacking the page nonce (`untrusted`), or refused for naming a
 * service the policy does not (`unknown-service`).
 */
export const ACTIVATED_ATTRIBUTE = 'data-inth-activated';

const isTrusted = function isTrusted(
	element: HTMLScriptElement,
	nonce: string | undefined
): boolean {
	if (!nonce || element.nonce === nonce) {
		return true;
	}
	// oxlint-disable-next-line no-console -- Security diagnostic for the page author.
	console.warn(
		`@inth/sdk: skipped a ${CATEGORY_ATTRIBUTE} script without the configured nonce. Add nonce="..." to your own gated tags.`,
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

const createReplacement = function createReplacement(
	element: HTMLScriptElement
): HTMLScriptElement {
	const replacement = element.ownerDocument.createElement('script');
	for (const name of COPIED_ATTRIBUTES) {
		const value = element.getAttribute(name);
		if (value !== null) {
			replacement.setAttribute(name, value);
		}
	}
	replacement.async = element.hasAttribute('async');
	replacement.nonce = element.nonce;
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
	return replacement;
};

const INERT_SELECTOR = SCRIPT_TAG_GATE_ATTRIBUTES.map(
	(name) => `script[type="text/plain"][${name}]:not([${ACTIVATED_ATTRIBUTE}])`
).join(', ');

const isAllowed = function isAllowed(
	element: HTMLScriptElement,
	snapshot: ConsentSnapshot
): boolean {
	return isTagAllowedUnderPolicy(element, snapshot, '@inth/sdk');
};

interface PendingScript {
	/** The blocking script that later tags wait on. */
	script: HTMLScriptElement;
	subscribers: Set<() => void>;
	/** Stops the wait and resumes the tags waiting on it. */
	settle: () => void;
}

const pendingScripts = new WeakMap<Document, PendingScript>();

const trackPendingScript = (script: HTMLScriptElement): PendingScript => {
	const { ownerDocument } = script;
	const pending: PendingScript = {
		script,
		settle() {
			script.removeEventListener('load', pending.settle);
			script.removeEventListener('error', pending.settle);
			if (pendingScripts.get(ownerDocument) === pending) {
				pendingScripts.delete(ownerDocument);
			}
			const subscribers = Array.from(pending.subscribers);
			pending.subscribers.clear();
			for (const resume of subscribers) {
				resume();
			}
		},
		subscribers: new Set(),
	};
	pendingScripts.set(ownerDocument, pending);
	script.addEventListener('load', pending.settle);
	script.addEventListener('error', pending.settle);
	return pending;
};

/**
 * The blocking script `document`'s later tags wait on, if any. One removed
 * before it loaded or failed will fire neither event, so it stops the wait.
 */
const currentPendingScript = (
	document: Document
): PendingScript | undefined => {
	const pending = pendingScripts.get(document);
	if (pending && !pending.script.isConnected) {
		pending.settle();
		return undefined;
	}
	return pending;
};

const offeredCategories = function offeredCategories(
	root: ParentNode,
	elements: readonly HTMLScriptElement[]
): AllConsentNames[] {
	const ran = root.querySelectorAll<HTMLScriptElement>(
		`script[${CATEGORY_ATTRIBUTE}][${ACTIVATED_ATTRIBUTE}="true"]`
	);
	return [...ran, ...elements].flatMap((element) => {
		const category = element.getAttribute(
			CATEGORY_ATTRIBUTE
		) as AllConsentNames;
		return allConsentNames.includes(category) ? [category] : [];
	});
};

interface GatedScriptOwner {
	category?: AllConsentNames;
	operation?: string;
	purpose?: AllConsentNames;
	service?: string;
	vendor?: string;
}

const offeredOwners = function offeredOwners(
	root: ParentNode,
	elements: readonly HTMLScriptElement[]
): GatedScriptOwner[] {
	const ran = root.querySelectorAll<HTMLScriptElement>(
		`script[${ACTIVATED_ATTRIBUTE}="true"]`
	);
	const seen = new Set<HTMLScriptElement>();
	const owners: GatedScriptOwner[] = [];
	for (const element of [...ran, ...elements]) {
		if (seen.has(element)) {
			continue;
		}
		seen.add(element);
		const service = element.getAttribute(SERVICE_ATTRIBUTE) ?? undefined;
		const vendor = element.getAttribute(VENDOR_ATTRIBUTE) ?? undefined;
		if (!service && !vendor) {
			continue;
		}
		const rawPurpose = element.getAttribute(PURPOSE_ATTRIBUTE);
		const rawCategory = element.getAttribute(CATEGORY_ATTRIBUTE);
		const purpose =
			rawPurpose && allConsentNames.includes(rawPurpose as AllConsentNames)
				? (rawPurpose as AllConsentNames)
				: undefined;
		const category =
			rawCategory && allConsentNames.includes(rawCategory as AllConsentNames)
				? (rawCategory as AllConsentNames)
				: undefined;
		if (!purpose && !category) {
			continue;
		}
		const operation = element.getAttribute(OPERATION_ATTRIBUTE) ?? undefined;
		owners.push({ category, operation, purpose, service, vendor });
	}
	return owners;
};

interface GatedScriptActivator {
	scan: () => number;
	dispose: () => void;
}

interface GatedScriptActivatorOptions {
	root?: ParentNode;
	registerCategories?: (categories: AllConsentNames[]) => void;
	declareOwners?: (owners: readonly GatedScriptOwner[]) => void;
	nonce?: string;
}

/**
 * Own activation ordering without retaining a client outside its lifecycle.
 *
 * @internal
 */
export const createGatedScriptActivator = function createGatedScriptActivator(
	getSnapshot: () => ConsentSnapshot,
	options: GatedScriptActivatorOptions = {}
): GatedScriptActivator {
	const { root, registerCategories, declareOwners, nonce } = options;
	let disposed = false;
	let scanning = false;
	/** A scan asked for while one ran; it runs once that one ends. */
	let rescan = false;
	let waiting: PendingScript | null = null;
	let stopWaiting: (() => void) | null = null;

	const scanOnce = (): number => {
		const waitFor = (pending: PendingScript) => {
			if (waiting === pending) {
				return;
			}
			stopWaiting?.();
			waiting = pending;
			const resume = () => {
				if (waiting !== pending) {
					return;
				}
				waiting = null;
				stopWaiting = null;
				// oxlint-disable-next-line no-use-before-define -- Resumes after the scan exists.
				scan();
			};
			pending.subscribers.add(resume);
			stopWaiting = () => pending.subscribers.delete(resume);
		};
		let activated = 0;
		const scope = root ?? document;
		const elements = Array.from(
			scope.querySelectorAll<HTMLScriptElement>(INERT_SELECTOR)
		).filter((element) => isTrusted(element, nonce));
		registerCategories?.(offeredCategories(scope, elements));
		declareOwners?.(offeredOwners(scope, elements));
		for (const element of elements) {
			if (disposed) {
				break;
			}
			if (!element.isConnected || !isAllowed(element, getSnapshot())) {
				continue;
			}
			const external = element.hasAttribute('src');
			const asynchronous = external && element.hasAttribute('async');
			const pending = currentPendingScript(element.ownerDocument);
			if (pending && !asynchronous) {
				waitFor(pending);
				continue;
			}
			const replacement = createReplacement(element);
			if (external && !asynchronous) {
				waitFor(trackPendingScript(replacement));
			}
			element.setAttribute(ACTIVATED_ATTRIBUTE, 'true');
			element.replaceWith(replacement);
			activated += 1;
		}
		return activated;
	};

	const scan = (): number => {
		if (disposed) {
			return 0;
		}
		if (scanning) {
			rescan = true;
			return 0;
		}
		scanning = true;
		let activated = 0;
		try {
			// A tag that ran, or a listener, can ask for a scan meanwhile.
			do {
				rescan = false;
				activated += scanOnce();
			} while (rescan);
		} finally {
			scanning = false;
			rescan = false;
		}
		return activated;
	};

	return {
		dispose() {
			disposed = true;
			stopWaiting?.();
			stopWaiting = null;
			waiting = null;
		},
		scan,
	};
};

const standaloneActivators = new WeakMap<
	ParentNode,
	{
		snapshot: ConsentSnapshot;
		activator: GatedScriptActivator;
		nonce: string | undefined;
	}
>();

/**
 * Run inert `<script type="text/plain" data-inth-purpose|data-inth-service|data-inth-category>`
 * tags allowed by the active policies snapshot.
 */
export const activateGatedScripts = function activateGatedScripts(
	snapshot: ConsentSnapshot,
	root: ParentNode = document,
	options: { nonce?: string } = {}
): number {
	let state = standaloneActivators.get(root);
	if (state && options.nonce !== undefined && options.nonce !== state.nonce) {
		state.activator.dispose();
		state = undefined;
	}
	if (!state) {
		const { nonce } = options;
		const current: {
			snapshot: ConsentSnapshot;
			activator: GatedScriptActivator;
			nonce: string | undefined;
		} = {
			activator: createGatedScriptActivator(() => current.snapshot, {
				nonce,
				root,
			}),
			nonce,
			snapshot,
		};
		state = current;
		standaloneActivators.set(root, state);
	}
	state.snapshot = snapshot;
	return state.activator.scan();
};
