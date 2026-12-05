/** Code-unit string order; never locale-aware (no Intl in engine code). */
export const compareStrings = function compareStrings(
	a: string,
	b: string
): number {
	if (a === b) {
		return 0;
	}
	return a < b ? -1 : 1;
};

/** A sorted copy, ordered by a string key. */
export const sortBy = function sortBy<T>(
	items: readonly T[],
	key: (item: T) => string
): T[] {
	return [...items].sort((a, b) => compareStrings(key(a), key(b)));
};

/** Sorted distinct strings. */
export const uniqueSorted = function uniqueSorted<T extends string>(
	items: Iterable<T>
): T[] {
	return [...new Set(items)].sort(compareStrings);
};
