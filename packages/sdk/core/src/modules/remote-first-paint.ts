/**
 * Whether a script the Inth server lists runs at first paint, read from
 * the first paint alone. Imports nothing at run time, so the session entry
 * and a first-load chunk can both carry it.
 *
 * @packageDocumentation
 * @internal
 */

import type { FirstPaintPayload } from '../consent-kernel.model';
import { isCategoryCondition } from './script-loader/category-condition';

/**
 * Whether a script the Inth server lists for the page
 * (`scriptRegistry.load`, which `remoteScripts` turns on) runs at first
 * paint: one that sets `alwaysLoad`, or one whose gate the first paint
 * already opens. Only the engine's loader runs these scripts, so such a
 * script needs the engine at once. The others wait for the choice that
 * allows them, and that choice loads the engine. A registry the backend
 * could not read (`unavailable`, with no list) counts as one that runs:
 * the browser loads the last list it kept, which the server cannot see.
 *
 * Reads the first paint's open keys as `firstPaintGateView` builds its
 * gates, without the gate evaluator, so a first-load chunk can carry it:
 * each purpose in the category's condition (a name, or an `and`, `or` or
 * `not` of them) reads its `site-${purpose}` key once the policy declares
 * it, else `purpose:${purpose}`. An operation the policy declares for the
 * vendor (the entry's `id`) wins over the category, as in the loader: then
 * the script runs when one of the vendor's operations is open. A category
 * the manifest runtime would refuse reads as closed. A returning
 * visitor's opens that only an unsigned cookie claims (`claimedOpen`)
 * count too: they open no gate on the server, but the engine reads the
 * choice in the browser and its loader runs the script at once.
 *
 * @internal
 */
export const isFirstPaintRemoteScriptOpen =
	function isFirstPaintRemoteScriptOpen(
		paint: Pick<
			FirstPaintPayload,
			'claimedOpen' | 'open' | 'operations' | 'scriptRegistry'
		>
	): boolean {
		const registry = paint.scriptRegistry;
		if (!registry) {
			return false;
		}
		if (registry.load === undefined) {
			return registry.unavailable === true;
		}
		const open = new Set([...paint.open, ...(paint.claimedOpen ?? [])]);
		const holds = (condition: unknown): boolean => {
			if (typeof condition === 'string') {
				const site = `site-${condition}`;
				return open.has(
					paint.operations.includes(site) ? site : `purpose:${condition}`
				);
			}
			const record = condition as Record<string, unknown>;
			if (Object.hasOwn(record, 'not')) {
				return !holds(record.not);
			}
			return Object.hasOwn(record, 'and')
				? (record.and as unknown[]).every(holds)
				: (record.or as unknown[]).some(holds);
		};
		// The shape is checked first, as the manifest runtime checks it.
		const categoryOpen = (category: unknown): boolean =>
			isCategoryCondition(category) && holds(category);
		const gateOpen = (id: string, category: unknown): boolean => {
			const vendorKeys = paint.operations.filter(
				(key) => key === id || key.startsWith(`${id}/`)
			);
			return vendorKeys.length > 0
				? vendorKeys.some((key) => open.has(key))
				: categoryOpen(category);
		};
		return registry.load.some(
			({ id, manifest }) =>
				manifest.alwaysLoad === true || gateOpen(id, manifest.category)
		);
	};
