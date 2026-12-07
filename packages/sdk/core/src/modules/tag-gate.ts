/**
 * Contract-2 gates for tags the page writes itself: inert
 * `<script type="text/plain">` tags and `<iframe>`s (impl/sdk.md §3.9).
 *
 * | Attributes | Gate |
 * | --- | --- |
 * | `data-inth-service` (+ `data-inth-operation`) | that operation (base by default) |
 * | `data-inth-service` + `data-inth-purpose` | the same, if the purpose is one the operation serves; else `invalid` |
 * | `data-inth-service` or `data-inth-vendor` not in policy + `data-inth-purpose`/`data-inth-category` | falls back to that purpose or category |
 * | `data-inth-service` or `data-inth-vendor` not in policy, with no purpose/category | none: `unknown-service` |
 * | `data-inth-purpose` only | `site-${purpose}` once declared, else `purpose:${purpose}` |
 *
 * Nothing is declared from a tag: an unknown service with no purpose or
 * category stays closed (`unknown-service`).
 *
 * @packageDocumentation
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import { warnInDevelopment } from '../libs/is-production';
import {
	codeDeclaredTarget,
	codeVendorsOf,
	ID_PATTERN,
	isRefusedOnDevice,
} from '../session/gate-has';
import { purposeKey } from './gate-key';
import {
	ACTIVATED_ATTRIBUTE,
	OPERATION_ATTRIBUTE,
	PURPOSE_ATTRIBUTE,
	SCRIPT_TAG_ALIASES,
	SERVICE_ATTRIBUTE,
} from './tag-attributes';
import type { TagAliases } from './tag-attributes';

/** A tag's gate attributes, aliases already read. */
export interface TagAttributes {
	service?: string;
	/** Legacy vendor alias (`data-inth-vendor` / `data-vendor`). */
	vendor?: string;
	operation?: string;
	purpose?: string;
}

/** Snapshot slice read by tag and iframe gates. */
export type TagGateSnapshot = Pick<ConsentSnapshot, 'gates' | 'policy'> &
	Partial<
		Pick<ConsentSnapshot, 'codeServices' | 'refusedServices' | 'registration'>
	>;

/**
 * - `open` / `closed`: the gate's state;
 * - `invalid`: the purpose is not one the service's operation serves, or
 *   names no purpose;
 * - `unknown-service`: neither the policy nor code declares the service.
 */
export type TagVerdict = 'open' | 'closed' | 'invalid' | 'unknown-service';

const first = function first(
	element: Element,
	names: readonly string[]
): string | undefined {
	for (const name of names) {
		const value = element.getAttribute(name);
		if (value !== null) {
			return value;
		}
	}
	return undefined;
};

/**
 * Whether a tag naming a service or vendor not in the policy may gate on a
 * code-declared purpose or category. Kept in separate branches so making
 * `data-inth-service` strict again later is a one-line change here.
 */
const allowsTagCodeDeclaration = (
	attributes: TagAttributes,
	snapshot: TagGateSnapshot
): boolean => {
	if (snapshot.registration === 'known') {
		return false;
	}
	if (attributes.service !== undefined) {
		return true;
	}
	if (attributes.vendor !== undefined) {
		return true;
	}
	return false;
};

const evaluateTagTree = function evaluateTagTree(
	condition: HasCondition<AllConsentNames>,
	snapshot: Pick<ConsentSnapshot, 'gates' | 'policy'>
): boolean {
	if (typeof condition === 'string') {
		const key = purposeKey(condition, snapshot);
		return key !== null && snapshot.gates?.get(key)?.open === true;
	}
	if ('and' in condition) {
		const parts = [condition.and].flat();
		return parts.length > 0 && parts.every((c) => evaluateTagTree(c, snapshot));
	}
	if ('or' in condition) {
		return [condition.or].flat().some((c) => evaluateTagTree(c, snapshot));
	}
	return 'not' in condition && !evaluateTagTree(condition.not, snapshot);
};

const registeredTagTarget = (
	name: string,
	operation: string | undefined,
	snapshot: TagGateSnapshot
): HasCondition<AllConsentNames> | null => {
	const codeServices = snapshot.codeServices ?? undefined;
	if (codeServices === undefined) {
		return null;
	}
	const source = {
		codeServices,
		codeVendors: codeVendorsOf(codeServices),
		registration: snapshot.registration ?? undefined,
	};
	const targetKey = operation === undefined ? name : `${name}/${operation}`;
	return (
		codeDeclaredTarget(source, targetKey) ?? codeDeclaredTarget(source, name)
	);
};

/**
 * Reads a tag's gate attributes, or `null` when it carries none. An
 * operation alone is read too: it names no gate, so it never opens.
 *
 * @param aliases - Older names, read after the v2 ones.
 */
export const readTagAttributes = function readTagAttributes(
	element: Element,
	aliases: TagAliases
): TagAttributes | null {
	const service = first(element, [SERVICE_ATTRIBUTE]);
	const vendor =
		service === undefined ? first(element, aliases.service) : undefined;
	const operation = first(element, [OPERATION_ATTRIBUTE]);
	const purpose = first(element, [PURPOSE_ATTRIBUTE, ...aliases.purpose]);
	if (
		service === undefined &&
		vendor === undefined &&
		purpose === undefined &&
		operation === undefined
	) {
		return null;
	}
	return { operation, purpose, service, vendor };
};

const declaredServiceVerdict = (
	name: string,
	operation: string | undefined,
	purpose: string | undefined,
	snapshot: TagGateSnapshot
): TagVerdict => {
	const key = operation === undefined ? name : `${name}/${operation}`;
	const declared = snapshot.policy?.operations.find((op) => op.key === key);
	if (purpose !== undefined && !declared?.purposes.includes(purpose)) {
		return 'invalid';
	}
	return snapshot.gates?.get(key)?.open === true ? 'open' : 'closed';
};

const verdictForNamedTag = function verdictForNamedTag(
	attributes: TagAttributes,
	name: string,
	snapshot: TagGateSnapshot
): TagVerdict {
	const { operation, purpose } = attributes;
	if (!ID_PATTERN.test(name)) {
		return 'unknown-service';
	}
	if (operation !== undefined && !ID_PATTERN.test(operation)) {
		return 'invalid';
	}
	if (snapshot.policy?.operations.some((op) => op.service === name)) {
		return declaredServiceVerdict(name, operation, purpose, snapshot);
	}
	if (isRefusedOnDevice(snapshot, name)) {
		return 'closed';
	}
	if (!allowsTagCodeDeclaration(attributes, snapshot)) {
		return 'unknown-service';
	}
	if (purpose !== undefined) {
		const key = purposeKey(purpose, snapshot);
		if (key === null) {
			return 'invalid';
		}
		return snapshot.gates?.get(key)?.open === true ? 'open' : 'closed';
	}
	const registered = registeredTagTarget(name, operation, snapshot);
	if (registered !== null) {
		return evaluateTagTree(registered, snapshot) ? 'open' : 'closed';
	}
	return 'unknown-service';
};

/** The contract-2 verdict for a tag's attributes. */
export const tagVerdict = function tagVerdict(
	attributes: TagAttributes,
	snapshot: TagGateSnapshot
): TagVerdict {
	if (!snapshot.policy) {
		return 'closed';
	}
	const { purpose, service, vendor } = attributes;
	const name = service ?? vendor;
	if (name !== undefined) {
		return verdictForNamedTag(attributes, name, snapshot);
	}
	const key = purpose === undefined ? null : purposeKey(purpose, snapshot);
	if (key === null) {
		return 'invalid';
	}
	return snapshot.gates?.get(key)?.open === true ? 'open' : 'closed';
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
	const { operation, service, vendor } = attributes;
	const name = service ?? vendor;
	if (name === undefined || operation === undefined || !snapshot.policy) {
		return;
	}
	const key = `${name}/${operation}`;
	if (
		warnedOperations.has(key) ||
		!snapshot.policy.operations.some((op) => op.service === name) ||
		snapshot.policy.operations.some((op) => op.key === key)
	) {
		return;
	}
	warnedOperations.add(key);
	warnInDevelopment(
		`${source}: ${OPERATION_ATTRIBUTE} "${operation}" is not an operation of service "${name}" in the policy. The tag will not run.`
	);
};

/**
 * Contract 2: whether an inert `<script>` tag may run now. A tag whose
 * purpose its service does not serve, or whose service neither the policy
 * nor code declares, never runs: it is marked `invalid` or `unknown-service`
 * and a development warning names it once.
 *
 * @param source - The package that reports the warning.
 */
export const isTagAllowedUnderPolicy = function isTagAllowedUnderPolicy(
	element: Element,
	snapshot: TagGateSnapshot,
	source: string
): boolean {
	const attributes = readTagAttributes(element, SCRIPT_TAG_ALIASES);
	if (attributes === null) {
		return false;
	}
	const verdict = tagVerdict(attributes, snapshot);
	warnUnknownOperation(attributes, snapshot, source);
	if (verdict === 'invalid' || verdict === 'unknown-service') {
		const name = attributes.service ?? attributes.vendor;
		warnInDevelopment(
			verdict === 'invalid'
				? `${source}: a gated tag's ${PURPOSE_ATTRIBUTE} "${attributes.purpose}" is not a purpose its service serves. It will not run.`
				: `${source}: service "${name}" is not in the policy and names no category; it will not run. Name a category.`,
			element
		);
		element.setAttribute(ACTIVATED_ATTRIBUTE, verdict);
	}
	return verdict === 'open';
};
