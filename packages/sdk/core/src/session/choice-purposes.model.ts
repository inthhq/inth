import type { ScriptRegistryWire } from '@inth/sdk-schema/types';

import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import { categoryConditionNames } from '../modules/script-loader/category-condition';

const PURPOSE_SET: ReadonlySet<string> = new Set<AllConsentNames>([
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
]);

const isConsentPurpose = (value: string): value is AllConsentNames =>
	PURPOSE_SET.has(value);

const collectPurposes = (
	value: unknown,
	out: Set<AllConsentNames>,
	seen = new WeakSet<object>()
): void => {
	if (value === null || value === undefined) {
		return;
	}
	if (typeof value === 'string') {
		if (isConsentPurpose(value)) {
			out.add(value);
		}
		return;
	}
	if (typeof value !== 'object') {
		return;
	}
	if (seen.has(value)) {
		return;
	}
	seen.add(value);
	if (Array.isArray(value)) {
		for (const item of value) {
			collectPurposes(item, out, seen);
		}
		return;
	}
	const record = value as Record<string, unknown>;
	if ('and' in record) {
		collectPurposes(record.and, out, seen);
	} else if ('or' in record) {
		collectPurposes(record.or, out, seen);
	} else if ('not' in record) {
		collectPurposes(record.not, out, seen);
	}
};

const collectManifestPurposes = (
	manifest: unknown,
	set: Set<AllConsentNames>
): void => {
	if (manifest === null || typeof manifest !== 'object') {
		return;
	}
	const { category, consentMapping } = manifest as {
		readonly category?: unknown;
		readonly consentMapping?: unknown;
	};
	const names = categoryConditionNames(category);
	let hasOptionalCategory = false;
	if (names !== null) {
		for (const name of names) {
			set.add(name);
			if (name !== 'necessary') {
				hasOptionalCategory = true;
			}
		}
	}
	// Only fall back to consentMapping keys for necessary-only scripts (such as a
	// tag manager container in `always` mode) so built-in signal tables do not
	// pull unused toggles into the banner when the script already declares its
	// own optional category.
	if (
		!hasOptionalCategory &&
		consentMapping !== null &&
		typeof consentMapping === 'object' &&
		!Array.isArray(consentMapping)
	) {
		for (const key of Object.keys(consentMapping)) {
			if (isConsentPurpose(key)) {
				set.add(key);
			}
		}
	}
};

/**
 * Canonical sorted list of consent-choice purposes for category-only policies.
 * Always includes `'necessary'` so an empty declaration resolves to necessary-only.
 */
export const canonicalChoicePurposes = function canonicalChoicePurposes(
	categories: readonly string[] | null | undefined,
	registry?: Readonly<ScriptRegistryWire> | null
): readonly AllConsentNames[] {
	const set = new Set<AllConsentNames>(['necessary']);
	for (const value of categories ?? []) {
		if (isConsentPurpose(value)) {
			set.add(value);
		}
	}
	if (
		registry !== null &&
		registry !== undefined &&
		Array.isArray(registry.load)
	) {
		for (const entry of registry.load) {
			if (entry !== null && typeof entry === 'object') {
				collectManifestPurposes(
					(entry as { readonly manifest?: unknown }).manifest,
					set
				);
			}
		}
	}
	return Object.freeze([...set].sort());
};

/** Structural input accepted by {@link declaredConsentCategories}. */
export interface DeclaredCategoriesInput {
	readonly consentCategories?: readonly string[] | null;
	readonly networkBlocker?:
		| false
		| {
				readonly rules?: readonly {
					readonly category?: HasCondition<AllConsentNames>;
					readonly purpose?: AllConsentNames;
				}[];
		  }
		| null;
	readonly scripts?: readonly {
		readonly category?: HasCondition<AllConsentNames>;
		readonly consentCategories?: readonly AllConsentNames[];
		readonly purpose?: AllConsentNames;
	}[];
	readonly vendors?: readonly {
		readonly category?: HasCondition<AllConsentNames>;
	}[];
}

/**
 * Extracts consent categories from static configuration (`consentCategories`,
 * `scripts`, `vendors`, and `networkBlocker.rules`).
 */
export const declaredConsentCategories = function declaredConsentCategories(
	input: DeclaredCategoriesInput
): AllConsentNames[] {
	const set = new Set<AllConsentNames>();
	for (const value of input.consentCategories ?? []) {
		if (isConsentPurpose(value)) {
			set.add(value);
		}
	}
	for (const script of input.scripts ?? []) {
		collectPurposes(script.purpose ?? script.category, set);
		for (const value of script.consentCategories ?? []) {
			if (isConsentPurpose(value)) {
				set.add(value);
			}
		}
	}
	for (const vendor of input.vendors ?? []) {
		collectPurposes(vendor.category, set);
	}
	if (input.networkBlocker && typeof input.networkBlocker === 'object') {
		for (const rule of input.networkBlocker.rules ?? []) {
			collectPurposes(rule.purpose ?? rule.category, set);
		}
	}
	return [...set].sort();
};

/** Whether two canonical `choicePurposes` lists hold the same values in order. */
export const sameChoicePurposes = function sameChoicePurposes(
	left: readonly string[] | null | undefined,
	right: readonly string[] | null | undefined
): boolean {
	if (left === right) {
		return true;
	}
	if (!left || !right || left.length !== right.length) {
		return false;
	}
	return left.every((value, index) => value === right[index]);
};
