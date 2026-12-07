// Keep this filename neutral: Vite names the lazy chunk after it.
/**
 * The stylesheet of the contract-2 session parts: the right links on the
 * banner, in settings and in the region of links required on every page.
 * `provideConsentSession` loads it on demand, so it reaches only pages
 * with a session; a contract-1 page, banner or not, never downloads it
 * through the session parts.
 *
 * @internal
 */
import '@inth/sdk/ui/styles/components/consent-surface.css';

/** Present so the chunk loader has an export to resolve. */
export const sessionSheet = true;
