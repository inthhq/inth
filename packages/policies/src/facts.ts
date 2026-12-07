/**
 * Three-valued fact evaluation (D3, D4). Facts come in two layers that are
 * never merged: trusted values (catalogue, enforced options, approved
 * attestations) and untrusted ones (purpose defaults, declared options,
 * service and operation facts). Untrusted values are one-sided: they may
 * make an interpretation hold, never stop one or satisfy an exception.
 */

import { atMostHolds, isPeriod } from './period';
import type { Clause, DataCategory, Facts, Purpose, When } from './types';

export type Truth = 'true' | 'false' | 'unknown';

/**
 * An operation's own untrusted layers, in the order they are laid over
 * its purpose defaults to form the cumulative overlays (spec §3).
 */
export const DECLARED_LAYERS = [
	'declaredOptions',
	'serviceFacts',
	'operationFacts',
] as const;

/** Later layers override earlier ones field by field. */
export const layerFacts = function layerFacts(
	...layers: readonly (Facts | undefined)[]
): Facts {
	const out: Record<string, unknown> = {};
	for (const layer of layers) {
		for (const [key, value] of Object.entries(layer ?? {})) {
			if (value !== undefined) {
				out[key] = value;
			}
		}
	}
	return out as Facts;
};

const fromBoolean = (value: boolean): Truth => (value ? 'true' : 'false');

/** One clause against one layer; a missing fact is unknown. */
export const evalClause = function evalClause(
	clause: Clause,
	facts: Facts,
	purpose: Purpose
): Truth {
	if (clause.fact === 'purpose') {
		return fromBoolean(clause.in.includes(purpose));
	}
	const value = facts[clause.fact];
	if (value === undefined) {
		return 'unknown';
	}
	if ('is' in clause) {
		return fromBoolean(value === clause.is);
	}
	if ('intersects' in clause) {
		const categories = value as readonly string[];
		return fromBoolean(
			clause.intersects.some((category) => categories.includes(category))
		);
	}
	if ('gte' in clause) {
		return fromBoolean((value as number) >= clause.gte);
	}
	if ('atMost' in clause) {
		// A value or bound that is not a period has no calendar order (D7).
		return typeof value === 'string' &&
			isPeriod(value) &&
			isPeriod(clause.atMost)
			? fromBoolean(atMostHolds(value, clause.atMost))
			: 'unknown';
	}
	return fromBoolean((clause.in as readonly unknown[]).includes(value));
};

/** Three-valued AND. */
export const allOf = function allOf(values: readonly Truth[]): Truth {
	if (values.includes('false')) {
		return 'false';
	}
	return values.includes('unknown') ? 'unknown' : 'true';
};

/**
 * The cumulative untrusted overlays `U_1..U_k` (spec §3): each overlay is
 * every earlier layer with the next one laid over it.
 */
export const cumulativeOverlays = function cumulativeOverlays(
	...layers: readonly (Facts | undefined)[]
): Facts[] {
	return layers.map((_, index) => layerFacts(...layers.slice(0, index + 1)));
};

/**
 * Interpretation clause against one overlay `U_k`: TRUE if the trusted layer
 * or that overlay makes it TRUE, else the trusted value (unknown stays
 * unknown).
 */
export const evalInterpretationClause = function evalInterpretationClause(
	clause: Clause,
	trusted: Facts,
	overlay: Facts,
	purpose: Purpose
): Truth {
	const t = evalClause(clause, trusted, purpose);
	if (t === 'true' || evalClause(clause, overlay, purpose) === 'true') {
		return 'true';
	}
	return t;
};

/**
 * Interpretation (spec §3): for each cumulative overlay `U_k` the clauses
 * form one three-valued conjunction, never mixing overlays. The result is
 * TRUE if some overlay gives TRUE, else UNKNOWN if some gives UNKNOWN, else
 * FALSE; the interpretation counts when TRUE, or UNKNOWN and its `onUnknown`
 * is not `ignore`. A later overlay never removes what an earlier one added.
 * With no overlay the trusted layer alone decides.
 */
export const evalInterpretation = function evalInterpretation(
	when: When,
	trusted: Facts,
	overlays: readonly Facts[],
	purpose: Purpose
): Truth {
	const perOverlay = (overlays.length === 0 ? [{}] : overlays).map((overlay) =>
		allOf(
			when.map((clause) =>
				evalInterpretationClause(clause, trusted, overlay, purpose)
			)
		)
	);
	if (perOverlay.includes('true')) {
		return 'true';
	}
	return perOverlay.includes('unknown') ? 'unknown' : 'false';
};

/**
 * A raise's `dataCategories` selector (§2 Raise): unknown trusted
 * categories select it, as does a hit in the trusted layer or any overlay.
 */
export const raiseSelects = function raiseSelects(
	wanted: readonly DataCategory[],
	trusted: Facts,
	overlays: readonly Facts[]
): boolean {
	if (trusted.dataCategories === undefined) {
		return true;
	}
	const hit = (list: Facts['dataCategories']) =>
		(list ?? []).some((c) => wanted.includes(c));
	return (
		hit(trusted.dataCategories) ||
		overlays.some((overlay) => hit(overlay.dataCategories))
	);
};

/** Exception: trusted values only; returns the indices of clauses that aren't TRUE. */
export const evalException = function evalException(
	when: When,
	trusted: Facts,
	purpose: Purpose
): { matches: boolean; failing: number[] } {
	const failing: number[] = [];
	when.forEach((clause, index) => {
		if (evalClause(clause, trusted, purpose) !== 'true') {
			failing.push(index);
		}
	});
	return { failing, matches: failing.length === 0 };
};
