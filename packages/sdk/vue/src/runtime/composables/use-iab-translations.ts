import { resolveIABCopy } from '@inth/sdk/surface-state';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import type { Translations } from '@inth/sdk/translations';
import { computed, toValue } from 'vue';
import type { ComputedRef } from 'vue';

import { useConsentConfig } from './config';
import { useConsentInit } from './use-consent-init';

interface ConfigWithI18n {
	i18n?: {
		locale?: string;
		messages?: Record<string, Partial<Translations>>;
	};
}

/**
 * The IAB copy for the active language, each key the bundle leaves out
 * filled from English, with any configured `i18n.messages` override merged.
 */
export const useIabTranslations =
	function useIabTranslations(): ComputedRef<ResolvedIABCopy> {
		const init = useConsentInit();
		const config = useConsentConfig();
		return computed(() => {
			const current = toValue(init);
			const base = current?.translations?.translations as
				| Partial<Translations>
				| undefined;
			const i18n = (config.value as ConfigWithI18n).i18n;
			const lang = current?.translations?.language ?? i18n?.locale ?? 'en';
			const [short] = lang.split('-');
			const override =
				i18n?.messages?.[lang] ??
				(short ? i18n?.messages?.[short] : undefined) ??
				(i18n?.locale ? i18n?.messages?.[i18n.locale] : undefined) ??
				i18n?.messages?.en;
			if (!override) {
				return resolveIABCopy(base);
			}
			return resolveIABCopy({
				...base,
				...override,
				common: { ...base?.common, ...override.common },
				iab: {
					...base?.iab,
					...override.iab,
					banner: { ...base?.iab?.banner, ...override.iab?.banner },
					common: { ...base?.iab?.common, ...override.iab?.common },
					preferenceCenter: {
						...base?.iab?.preferenceCenter,
						...override.iab?.preferenceCenter,
					},
				},
			} as Partial<Translations>);
		});
	};
