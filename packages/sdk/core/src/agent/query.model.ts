/**
 * `consent_query`: find the site's vendors by name, 50 at most. Never
 * opens anything. IAB purposes and vendors join it with the IAB tools.
 *
 * @packageDocumentation
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import { extractConsentNamesFromCondition } from '../libs/has';
import { listedVendors } from '../libs/vendor-listing';
import { isVendorDenied } from '../modules/vendor-denial';
import { cap, ERRORS, LABEL_LIMIT } from './errors.model';
import { iabTargets, iabValue, isIABPolicy } from './iab';
import { CATEGORY_ALIASES, fold, resolveName } from './resolve.model';
import { agentCategoryNames, categoryLabel } from './snapshot.model';
import type {
	ConsentAgentIABItem,
	ConsentAgentQueryInput,
	ConsentAgentQueryResult,
	ConsentAgentVendor,
} from './types';

/** Most vendors one query returns. */
export const QUERY_LIMIT = 50;

const IAB_KINDS = {
	features: 'feature',
	purposes: 'purpose',
	vendors: 'iab-vendor',
} as const;

/** Purposes, special features or IAB vendors whose name holds `input.text`. */
const queryIAB = function queryIAB(
	snapshot: ConsentSnapshot,
	input: ConsentAgentQueryInput
): ConsentAgentQueryResult {
	const kind = IAB_KINDS[input.within ?? 'vendors'] ?? 'iab-vendor';
	const wanted = typeof input.text === 'string' ? fold(input.text) : '';
	const matches = iabTargets(snapshot).filter(
		(target) =>
			target.kind === kind &&
			(wanted === '' || fold(`${target.label} ${target.id}`).includes(wanted))
	);
	const items: ConsentAgentIABItem[] = matches
		.slice(0, QUERY_LIMIT)
		.map((target) => ({
			id: target.id,
			kind: target.kind === 'iab-vendor' ? 'vendor' : target.kind,
			name: target.label,
			value: iabValue(snapshot, target),
			...(target.legitimateInterest && { legitimateInterest: true as const }),
		}));
	return matches.length > items.length
		? { iab: items, more: matches.length - items.length, vendors: [] }
		: { iab: items, vendors: [] };
};

/** Find vendors whose name or id holds `input.text`, under `input.category`. */
// oxlint-disable-next-line max-statements -- Filter, page and shape in one pass.
export const queryConsentVendors = function queryConsentVendors(
	snapshot: ConsentSnapshot,
	input: ConsentAgentQueryInput = {}
): ConsentAgentQueryResult {
	if (isIABPolicy(snapshot)) {
		return queryIAB(snapshot, input);
	}
	let category: string | undefined;
	if (typeof input.category === 'string' && input.category !== '') {
		const names = agentCategoryNames(snapshot);
		const found = resolveName(
			names.map((name) => ({
				aliases: CATEGORY_ALIASES[name],
				key: name,
				kind: 'category',
				label: categoryLabel(snapshot, name),
			})),
			input.category
		);
		if (!('found' in found)) {
			return {
				error: ERRORS.unknownTarget(
					input.category,
					names.map((name) => categoryLabel(snapshot, name))
				),
				vendors: [],
			};
		}
		category = found.found.key;
	}
	const wanted = typeof input.text === 'string' ? fold(input.text) : '';
	const matches: ConsentAgentVendor[] = [];
	let total = 0;
	for (const vendor of listedVendors(snapshot.vendors?.declared ?? [])) {
		const categories = extractConsentNamesFromCondition(vendor.category);
		const name = vendor.name ?? vendor.id;
		if (
			(category !== undefined &&
				!(categories as readonly string[]).includes(category)) ||
			(wanted !== '' && !fold(`${name} ${vendor.id}`).includes(wanted))
		) {
			continue;
		}
		total += 1;
		if (matches.length >= QUERY_LIMIT) {
			continue;
		}
		const item: {
			-readonly [Key in keyof ConsentAgentVendor]: ConsentAgentVendor[Key];
		} = {
			categories,
			id: vendor.id,
			name: cap(name, LABEL_LIMIT),
			value: !isVendorDenied(snapshot, vendor.id),
		};
		if (vendor.disabled === true) {
			item.fixed = true;
		}
		matches.push(item);
	}
	return total > matches.length
		? { more: total - matches.length, vendors: matches }
		: { vendors: matches };
};
