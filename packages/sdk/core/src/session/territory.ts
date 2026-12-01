/**
 * The territory helper shared by browser sessions, server first paint and
 * `testing()`. It lives here, not in `session-testing.ts`, so importing it
 * never pulls the testing transport into a browser bundle.
 */

/** Combine country and optional region into an ISO territory code. */
export const territoryOf = (
	country?: string | null,
	region?: string | null
): string | null => {
	if (!country) {
		return null;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};
