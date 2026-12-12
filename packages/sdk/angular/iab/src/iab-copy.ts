import type { ResolvedIABCopy } from '@inth/sdk/surface-state';

/**
 * A stack row's subtitle: how many purposes it covers and how many partners
 * use them, `3 purposes · 4 partners`.
 *
 * @internal
 */
export const formatIABStackSubtitle = function formatIABStackSubtitle(
	iabT: ResolvedIABCopy,
	purposes: number,
	partners: number
): string {
	const { vendorList } = iabT.preferenceCenter;
	const noun =
		partners === 1 ? vendorList.partnerSingular : vendorList.partnerPlural;
	const purposeCount = vendorList.purposeCount.replace(
		'{count}',
		String(purposes)
	);
	return `${purposeCount} · ${partners} ${noun}`;
};
