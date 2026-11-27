import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import type { CompleteTranslations, Translations } from '@inth/sdk/translations';
import { computed } from 'vue';
import type { ComputedRef } from 'vue';

import { useConsentConfig } from './config';
import { useConsentInit } from './use-consent-init';

interface ConfigWithI18n {
	i18n?: {
		locale?: string;
		messages?: Record<string, Partial<Translations>>;
	};
}

const pickMessageOverride = (
	config: ConfigWithI18n | undefined,
	language: string | undefined
): Partial<Translations> | undefined => {
	const messages = config?.i18n?.messages;
	if (!messages) {
		return undefined;
	}
	const active = language ?? config.i18n?.locale ?? 'en';
	const [base] = active.split('-');
	return (
		messages[active] ??
		(base ? messages[base] : undefined) ??
		(config.i18n?.locale ? messages[config.i18n.locale] : undefined) ??
		messages.en
	);
};

/**
 * The copy a consent surface renders: the init translations for the
 * active language (with any `i18n.messages` override merged over them) and
 * English filling every key they leave out, so a surface has text before
 * init has delivered any.
 *
 * @internal
 */
export const useSurfaceTranslations =
	function useSurfaceTranslations(): ComputedRef<CompleteTranslations> {
		const init = useConsentInit();
		const config = useConsentConfig();
		return computed(() => {
			const current = init.value;
			const override = pickMessageOverride(
				config.value as ConfigWithI18n,
				current?.translations?.language
			);
			if (!override) {
				return resolveSurfaceTranslations(current);
			}
			const base = resolveSurfaceTranslations(current);
			return resolveSurfaceTranslations({
				translations: {
					language: current?.translations?.language ?? 'en',
					translations: {
						...base,
						...override,
						common: { ...base.common, ...override.common },
						consentGate: { ...base.consentGate, ...override.consentGate },
						consentManagerDialog: {
							...base.consentManagerDialog,
							...override.consentManagerDialog,
						},
						consentTypes: { ...base.consentTypes, ...override.consentTypes },
						cookieBanner: { ...base.cookieBanner, ...override.cookieBanner },
						legalLinks: { ...base.legalLinks, ...override.legalLinks },
						trigger: { ...base.trigger, ...override.trigger },
					},
				},
			});
		});
	};
