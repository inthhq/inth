'use client';

// The engine and #consent-banner load the underlying banner here.
// Re-exporting the public wrapper here would make it render itself.
// oxlint-disable-next-line oxc/no-barrel-file -- The banner chunk entry.
export {
	ConsentBanner,
	type ConsentBannerButton,
	type ConsentBannerLayout,
	type ConsentBannerProps,
	preloadContainers,
	preloadServerContainer,
} from './prompt';
export { useBannerCopy } from './use-banner-copy';
