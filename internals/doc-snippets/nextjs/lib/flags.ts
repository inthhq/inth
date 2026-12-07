/** Stands in for the Vercel Flags SDK flag in the banner experiments guide. */
export const bannerExperimentFlag = (): Promise<'off' | 'control' | 'bold'> =>
	Promise.resolve('control');
