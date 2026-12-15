'use client';

// oxlint-disable-next-line oxc/no-barrel-file -- Both public banner subpaths share this entry.
export { ConsentBanner } from './index-parts/consent-banner';
export {
	type ConsentBannerButton,
	type ConsentBannerLayout,
	type ConsentBannerProps,
	preloadContainers,
	preloadServerContainer,
	useBannerCopy,
} from './components/prompt';
