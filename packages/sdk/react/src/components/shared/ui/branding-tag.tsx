import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import {
	brandingTagHiddenText,
	OPENS_IN_NEW_TAB,
	resolveBrandingTag,
} from '@inth/sdk/ui/utils';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import { useTranslations } from '~/component-hooks/use-translations';
import { useBranding, useTranslations as useKernelTranslations } from '~/hooks';
import { useIsHydrated } from '~/hooks/use-is-hydrated';

import { BrandMarkIcon } from './brand-mark-icon';

interface BrandingTagProps {
	/** The surface's own class, which places the tag. */
	className?: string;
}

/**
 * The floating "Consent by [INTH]" tag, with the prompt's markup and
 * classes. Only the Inth backend hides it.
 */
export const BrandingTag = ({ className }: BrandingTagProps) => {
	const branding = useBranding();
	const kernelTranslations = useKernelTranslations();
	const { common } = useTranslations();
	const rawSecuredBy = (
		kernelTranslations?.translations as
			| { common?: { securedBy?: string } }
			| undefined
	)?.common?.securedBy;
	const tagDir = rawSecuredBy
		? getTextDirection(kernelTranslations?.language)
		: 'ltr';
	// The referral hostname only exists in the browser. Reading `window` during
	// the hydration render would make the client href differ from the
	// server-rendered one and trip React's attribute-mismatch check, so the
	// parameter is added after hydration instead.
	const isHydrated = useIsHydrated();
	const tag = resolveBrandingTag({
		branding,
		hostname: isHydrated ? window.location.hostname : undefined,
	});

	if (!tag) {
		return null;
	}

	return (
		<a
			className={[surfaceStyles.tag, className].filter(Boolean).join(' ')}
			dir={tagDir}
			href={tag.href}
			rel="noreferrer"
			target="_blank"
		>
			<span>{common.securedBy}</span>
			<BrandMarkIcon
				className={surfaceStyles.tagMark}
				mark={tag.brand}
			/>
			<span className={surfaceStyles.visuallyHidden}>
				{brandingTagHiddenText(
					tag.brand,
					common.opensInNewTab ?? OPENS_IN_NEW_TAB
				)}
			</span>
		</a>
	);
};
