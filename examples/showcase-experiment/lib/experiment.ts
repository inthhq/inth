import type { ExperimentArmName } from '@inth/nextjs';
import { defineExperiment } from '@inth/nextjs/engine';

/**
 * Does a higher-contrast primary button get as many opt-ins as the default
 * theme?
 *
 * `control` is the stock banner in Northwind's theme. The `bar` arm varies
 * only theme tokens. The policy, the copy and the buttons stay the same, so
 * both arms record choices under the same policy.
 */
export const bannerExperiment = defineExperiment({
	arms: {
		bar: { theme: { colors: { primary: '#1e3a5f' } } },
	},
	id: 'banner-layout',
	// Used only when the flag lookup returns nothing and Inth picks the arm.
	split: { bar: 50, control: 50 },
});

export type BannerArm = ExperimentArmName<typeof bannerExperiment>;

/**
 * Stands in for your feature-flag client. Here the flag comes from
 * `NEXT_PUBLIC_BANNER_LAYOUT`, which Next.js inlines at build time. Swap the
 * body for your provider's lookup:
 *
 *   growthbook.getFeatureValue('banner-layout', undefined)
 *   ldClient.stringVariation('banner-layout', undefined)
 *
 * PostHog resolves flags asynchronously, so wait for them before mounting
 * the provider: https://c15t.com/docs/guides/banner-experiments#posthog
 */
const readFlag = (): string | undefined =>
	process.env.NEXT_PUBLIC_BANNER_LAYOUT;

/**
 * The arm the flag assigned, or `undefined` to let Inth pick one by
 * `split`. Inth records who assigned the arm (`host` or `inth`) with every
 * impression and choice.
 */
export const bannerArmFromFlag = (): BannerArm | undefined => {
	const value = readFlag();
	return value === 'control' || value === 'bar' ? value : undefined;
};
