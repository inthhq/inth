/**
 * The components the Nuxt module registers globally, by name and file
 * under `runtime/components/`. A page can render any of them before a tap,
 * so the banner preload keeps their chunks at their priority
 * (`bannerOnlyFiles` in `./prefetch`).
 *
 * @internal
 */
export const GLOBAL_COMPONENTS = [
	['InthProvider', 'nuxt-inth-provider'],
	['ConsentWidget', 'preferences'],
	['ConsentDialogLink', 'consent-dialog-link'],
	['ConsentDialogTrigger', 'panel-trigger'],
	['ConsentGate', 'consent-gate'],
	['PrivacyChoicesLink', 'privacy-choices-link'],
] as const;
