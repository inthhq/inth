import type { NuxtMode } from './nuxt-mode';

/**
 * Attaches request consent headers (for `hosted()`) to the browser mode
 * descriptor. Manifests stay strictly on the server and never ship to the
 * browser.
 *
 * @internal
 */
export const withClientData = function withClientData(
	mode: NuxtMode,
	headers: Record<string, string>
): NuxtMode {
	if (mode.type === 'hosted' && Object.keys(headers).length > 0) {
		return {
			...mode,
			headers: {
				...headers,
				...((mode as { headers?: Record<string, string> }).headers ?? {}),
			},
		};
	}
	return mode;
};
