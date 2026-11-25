/**
 * Contract-2 gates for tags the page writes itself: inert
 * `<script type="text/plain">` tags and `<iframe>`s (impl/sdk.md §3.9).
 *
 * | Attributes | Gate |
 * | --- | --- |
 * | `data-inth-service` (+ `data-inth-operation`) | that operation (base by default) |
 * | `data-inth-service` + `data-inth-purpose` | the same, if the purpose is one the operation serves; else `invalid` |
 * | `data-inth-service` the policy does not name | none: `unknown-service` |
 * | `data-inth-purpose` only | `site-${purpose}` once declared, else `purpose:${purpose}` |
 *
 * Nothing is declared from a tag: an unknown service never runs until the
 * project declares it and a new artifact is compiled.
 *
 * @packageDocumentation
 */

import { warnInDevelopment } from '../libs/is-production';
import type { ConsentSnapshot } from '../types';
import { purposeKey } from './gate-key';

export const SERVICE_ATTRIBUTE = 'data-inth-service';
export const OPERATION_ATTRIBUTE = 'data-inth-operation';
export const PURPOSE_ATTRIBUTE = 'data-inth-purpose';

/** A tag's gate attributes, aliases already read. */
export interface TagAttributes {
	service?: string;
	operation?: string;
	purpose?: string;
}

/** Older attribute names, read after the v2 ones, in order. */
export interface TagAliases {
	service: readonly string[];
	purpose: readonly string[];
}

/**
 * - `open` / `closed`: the gate's state;
 * - `invalid`: the purpose is not one the service's operation serves, or
 *   names no purpose;
 * - `unknown-service`: the policy names no such service.
 */
export type TagVerdict = 'open' | 'closed' | 'invalid' | 'unknown-service';

const first = function first(
	element: Element,
	names: readonly string[]
): string | undefined {
	for (const name of names) {
		const value = element.getAttribute(name);
		if (value) {
			return value;
		}
	}
	return undefined;
};

/**
 * Reads a tag's gate attributes, or `null` when it carries none.
 *
 * @param aliases - Older names, read after the v2 ones.
 */
export const readTagAttributes = function readTagAttributes(
	element: Element,
	aliases: TagAliases
): TagAttributes | null {
	const service = first(element, [SERVICE_ATTRIBUTE, ...aliases.service]);
	const operation = first(element, [OPERATION_ATTRIBUTE]);
	const purpose = first(element, [PURPOSE_ATTRIBUTE, ...aliases.purpose]);
	if (service === undefined && purpose === undefined) {
		return null;
	}
	return { operation, purpose, service };
};

/** The contract-2 verdict for a tag's attributes. */
export const tagVerdict = function tagVerdict(
	attributes: TagAttributes,
	snapshot: Pick<ConsentSnapshot, 'gates' | 'policy'>
): TagVerdict {
	const { policy } = snapshot;
	if (policy === null) {
		return 'closed';
	}
	const { operation, purpose, service } = attributes;
	let key: string | null;
	if (service === undefined) {
		key = purpose === undefined ? null : purposeKey(purpose, snapshot);
		if (key === null) {
			return 'invalid';
		}
	} else {
		if (!policy.operations.some((op) => op.service === service)) {
			return 'unknown-service';
		}
		key = operation === undefined ? service : `${service}/${operation}`;
		const declared = policy.operations.find((op) => op.key === key);
		if (purpose !== undefined && !declared?.purposes.includes(purpose)) {
			return 'invalid';
		}
	}
	return snapshot.gates.get(key)?.open === true ? 'open' : 'closed';
};

const warnedOperations = new Set<string>();

/**
 * In development, warn once about a `data-inth-operation` its service
 * declares no such operation for: the tag waits on a gate that never opens.
 *
 * @param source - The package that reports the warning.
 */
export const warnUnknownOperation = function warnUnknownOperation(
	attributes: TagAttributes,
	snapshot: Pick<ConsentSnapshot, 'policy'>,
	source: string
): void {
	const { operation, service } = attributes;
	if (
		service === undefined ||
		operation === undefined ||
		snapshot.policy === null
	) {
		return;
	}
	const key = `${service}/${operation}`;
	if (
		warnedOperations.has(key) ||
		!snapshot.policy.operations.some((op) => op.service === service) ||
		snapshot.policy.operations.some((op) => op.key === key)
	) {
		return;
	}
	warnedOperations.add(key);
	warnInDevelopment(
		`${source}: ${OPERATION_ATTRIBUTE} "${operation}" is not an operation of service "${service}" in the policy. The tag will not run.`
	);
};

/** Set once a gated tag has run or been refused; see the browser activator. */
export const ACTIVATED_ATTRIBUTE = 'data-inth-activated';

/** The v2 names' older spellings on an inert `<script>` tag. */
export const SCRIPT_TAG_ALIASES: TagAliases = {
	purpose: ['data-inth-category'],
	service: ['data-inth-vendor'],
};

/** The v2 names' older spellings on an `<iframe>`. */
export const IFRAME_ALIASES: TagAliases = {
	purpose: ['data-category'],
	service: ['data-vendor'],
};

/** Every attribute that makes an iframe gated, v2 names and aliases. */
export const IFRAME_GATE_ATTRIBUTES: readonly string[] = [
	...IFRAME_ALIASES.purpose,
	OPERATION_ATTRIBUTE,
	PURPOSE_ATTRIBUTE,
	SERVICE_ATTRIBUTE,
	...IFRAME_ALIASES.service,
];

/** Every attribute that makes an inert `<script>` tag gated. */
export const SCRIPT_TAG_GATE_ATTRIBUTES: readonly string[] = [
	SERVICE_ATTRIBUTE,
	PURPOSE_ATTRIBUTE,
	...SCRIPT_TAG_ALIASES.service,
	...SCRIPT_TAG_ALIASES.purpose,
];

/**
 * Contract 2: whether an inert `<script>` tag may run now. A tag whose
 * purpose its service does not serve, or whose service the policy does not
 * name, never runs: it is marked `invalid` or `unknown-service` and a
 * console warning names it once.
 *
 * @param source - The package that reports the warning.
 */
export const isTagAllowedUnderPolicy = function isTagAllowedUnderPolicy(
	element: Element,
	snapshot: Pick<ConsentSnapshot, 'gates' | 'policy'>,
	source: string
): boolean {
	const attributes = readTagAttributes(element, SCRIPT_TAG_ALIASES);
	if (attributes === null) {
		return false;
	}
	const verdict = tagVerdict(attributes, snapshot);
	warnUnknownOperation(attributes, snapshot, source);
	if (verdict === 'invalid' || verdict === 'unknown-service') {
		// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
		console.warn(
			verdict === 'invalid'
				? `${source}: a gated tag's ${PURPOSE_ATTRIBUTE} "${attributes.purpose}" is not a purpose its service serves. It will not run.`
				: `${source}: ${SERVICE_ATTRIBUTE} "${attributes.service}" is not in the policy. Declare the service to run this tag.`,
			element
		);
		element.setAttribute(ACTIVATED_ATTRIBUTE, verdict);
	}
	return verdict === 'open';
};
