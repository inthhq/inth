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

const pickIabOverride = (
	i18n: ConfigWithI18n['i18n'],
	language: string | undefined
): Partial<Translations> | undefined => {
	const messages = i18n?.messages;
	if (!messages) {
		return undefined;
	}
	const lang = language ?? i18n.locale ?? 'en';
	const [short] = lang.split('-');
	return (
		messages[lang] ??
		(short ? messages[short] : undefined) ??
		(i18n.locale ? messages[i18n.locale] : undefined) ??
		messages.en
	);
};

const mergeIabTranslations = (
	base: Partial<Translations> | undefined,
	override: Partial<Translations>
): Partial<Translations> =>
	({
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
	}) as Partial<Translations>;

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
			const { i18n } = config.value as ConfigWithI18n;
			const override = pickIabOverride(i18n, current?.translations?.language);
			return resolveIABCopy(
				override ? mergeIabTranslations(base, override) : base
			);
		});
	};
