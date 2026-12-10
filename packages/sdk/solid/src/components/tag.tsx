import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import {
	brandingTagHiddenText,
	OPENS_IN_NEW_TAB,
	resolveBrandingTag,
} from '@inth/sdk/ui/utils';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onSettled, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../component-hooks/use-translations';
import { useConsentContext } from '../context';
import { useBranding } from '../hooks';
import { ConsentBrandingIcon } from './branding-icon';

/** Props for {@link ConsentTag}. */
export interface ConsentTagProps {
	/** The surface's own class, which places the tag. */
	class?: JSX.ClassValue;
}

/**
 * The floating "Consent by [INTH]" tag, with the prompt's markup and
 * classes. Only the Inth backend hides it.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentTag class="my-tag-position" />
 * ```
 */
export const ConsentTag: Component<ConsentTagProps> = (props) => {
	const context = useConsentContext();
	const branding = useBranding();
	const translations = useTranslations();
	// The referral hostname only exists in the browser, so it is added
	// after the first render: server HTML and hydration then agree.
	const [hostname, setHostname] = createSignal<string | undefined>(undefined);
	onSettled(() => {
		setHostname(window.location.hostname);
	});
	const tag = createMemo(() =>
		resolveBrandingTag({ branding: branding(), hostname: hostname() })
	);
	// The default wording is English; a bundle's own wording follows its
	// language.
	const dir = createMemo(() => {
		const bundle = context.snapshot().translations;
		const securedBy = (
			bundle?.translations as { common?: { securedBy?: string } } | undefined
		)?.common?.securedBy;
		return securedBy ? getTextDirection(bundle?.language) : 'ltr';
	});

	return (
		<Show when={tag()}>
			{(resolved) => (
				<a
					class={[surfaceStyles.tag, props.class]}
					dir={dir()}
					href={resolved().href}
					rel="noreferrer"
					target="_blank"
				>
					<span>{translations().common.securedBy}</span>
					<ConsentBrandingIcon
						class={surfaceStyles.tagMark}
						mark={resolved().brand}
					/>
					<span class={surfaceStyles.visuallyHidden}>
						{brandingTagHiddenText(
							resolved().brand,
							translations().common.opensInNewTab ?? OPENS_IN_NEW_TAB
						)}
					</span>
				</a>
			)}
		</Show>
	);
};
