import { useSessionSurface } from '../context/session-surface-context';
import { useKernelSelector } from '../use-kernel-selector';

/**
 * `defaultTranslationConfig.defaultLanguage`, without importing the
 * English bundle that config carries into every chunk that reads it.
 */
const DEFAULT_LANGUAGE = 'en';

/**
 * Language of the active wording or translation bundle.
 *
 * @returns The active language, or the default language before one loads.
 * @internal
 */
export const useTranslationLanguage =
	function useTranslationLanguage(): string {
		const sessionLang = useSessionSurface()?.text.language;
		const kernelLang = useKernelSelector(
			(snap) =>
				(snap.wording as { language?: string } | null | undefined)?.language ??
				snap.translations?.language ??
				snap.overrides.language ??
				DEFAULT_LANGUAGE
		);
		return sessionLang ?? kernelLang;
	};
