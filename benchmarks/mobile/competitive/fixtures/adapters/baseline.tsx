import type { PropsWithChildren } from 'react';

export const ConsentBoundary = ({ children }: PropsWithChildren) => children;
export const useSizeConsent = () => ({
	analytics: false,
	open: undefined,
	ready: true,
});
