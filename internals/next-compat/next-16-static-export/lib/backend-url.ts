/**
 * Absolute backend URL for the static export.
 *
 * @remarks
 * A static export has no server to proxy `/api/inth`, so the browser calls
 * the backend directly and the URL has to be absolute. The compat suite's
 * global setup starts the stub on its own port and hands it to `next build`
 * through this public variable, which Next inlines into the bundle. Outside
 * the suite (for example, whole-workspace `build` or `check-types:test`)
 * a placeholder URL lets `next build` succeed; `global-setup.ts` checks its
 * recorded marker and rebuilds with the live stub URL when `test:compat` runs.
 */
const PLACEHOLDER_BACKEND_URL = 'http://127.0.0.1/api/inth';

export const COMPAT_STATIC_BACKEND_URL: string =
	process.env.NEXT_PUBLIC_COMPAT_BACKEND_URL || PLACEHOLDER_BACKEND_URL;
