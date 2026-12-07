/**
 * `url` without one trailing `/`.
 *
 * @internal
 */
export const trimSlash = function trimSlash(url: string): string {
	return url.endsWith('/') ? url.slice(0, -1) : url;
};

/**
 * `url` without any trailing `/` characters.
 *
 * @internal
 */
export const trimTrailingSlash = function trimTrailingSlash(
	url: string
): string {
	return url.replace(/\/+$/u, '');
};
