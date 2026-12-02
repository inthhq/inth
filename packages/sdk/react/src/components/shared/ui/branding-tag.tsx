import styles from '@inth/sdk/ui/styles/components/branding';
import { resolveBrandingTag } from '@inth/sdk/ui/utils';
import type { BrandingSurface } from '@inth/sdk/ui/utils';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import { useTranslations } from '~/component-hooks/use-translations';
import { useBranding, useTranslations as useKernelTranslations } from '~/hooks';
import { useIsHydrated } from '~/hooks/use-is-hydrated';

import { BrandMarkIcon } from './brand-mark-icon';

interface BrandingTagProps {
	/** The surface the tag sits on. */
	surface: BrandingSurface;
}

/** The "Consent by" tag on a stock surface. Only the Inth backend hides it. */
export const BrandingTag = ({ surface }: BrandingTagProps) => {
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
		styles,
		surface,
	});

	if (!tag) {
		return null;
	}

	return (
		<a
			aria-label={`${common.securedBy} ${tag.brand === 'inth' ? 'Inth' : 'c15t'}`}
			className={tag.classes.root || undefined}
			href={tag.href}
			dir={tagDir}
		>
			<span className={tag.classes.content || undefined}>
				<span className={tag.classes.copy || undefined}>
					<span className={tag.classes.text || undefined}>
						{common.securedBy}
					</span>
				</span>
				<span
					dir="ltr"
					className={tag.classes.wordmark || undefined}
				>
					{tag.brand === 'inth' ? (
						<BrandMarkIcon mark="inth" />
					) : (
						<>
							<span className={tag.classes.mark || undefined}>
								<BrandMarkIcon mark="c15t" />
							</span>
							<span className={tag.classes.label || undefined}>c15t</span>
						</>
					)}
				</span>
			</span>
		</a>
	);
};
