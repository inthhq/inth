/**
 * The variable that carries the backend URL. Builds also read its c15t
 * name, through `legacyEnvName` from `@inth/sdk/build`.
 *
 * @internal
 */

/** Read by `consentManifest()` from `@inth/vue/vite`. */
export const VITE_PROJECT_URL_ENV = 'VITE_INTH_PROJECT_URL';
