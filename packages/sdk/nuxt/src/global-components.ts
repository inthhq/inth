/**
 * A component the Nuxt module registers globally.
 *
 * @internal
 */
export interface GlobalComponentEntry {
	/** Registered global Nuxt component name. */
	readonly name: string;
	/** Source/built file base name under `runtime/components/` for manifest matching. */
	readonly file: string;
	/** Public `@inth/vue` component export, or `undefined` when owned by `@inth/nuxt`. */
	readonly specifier?: string;
}

/**
 * The components the Nuxt module registers globally, by name and file
 * under `runtime/components/`. A page can render any of them before a tap,
 * so the banner preload keeps their chunks at their priority
 * (`bannerOnlyFiles` in `./prefetch`).
 *
 * @internal
 */
export const GLOBAL_COMPONENTS: readonly GlobalComponentEntry[] = [
	{ file: 'nuxt-inth-provider', name: 'InthProvider' },
	{
		file: 'preferences',
		name: 'ConsentWidget',
		specifier: '@inth/vue/runtime/components/consent-widget.vue',
	},
	{
		file: 'panel-trigger',
		name: 'ConsentBannerTrigger',
		specifier: '@inth/vue/runtime/components/consent-banner-trigger.vue',
	},
	{
		file: 'consent-gate',
		name: 'ConsentGate',
		specifier: '@inth/vue/runtime/components/consent-gate.vue',
	},
	{
		file: 'notice-at-collection-link',
		name: 'NoticeAtCollectionLink',
		specifier: '@inth/vue/runtime/components/notice-at-collection-link.vue',
	},
	{
		file: 'privacy-choices-link',
		name: 'PrivacyChoicesLink',
		specifier: '@inth/vue/runtime/components/privacy-choices-link.vue',
	},
];
