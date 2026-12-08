import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext } from '../context';

/**
 * `defaultTranslationConfig.defaultLanguage`, without importing the
 * English bundle that config carries into every chunk that reads it.
 */
const DEFAULT_LANGUAGE = 'en';

/**
 * The language of the active wording or translation bundle.
 *
 * @returns An accessor of the language; the default language before one
 * loads.
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useTranslationLanguage =
	function useTranslationLanguage(): Accessor<string> {
		const context = useConsentContext();
		return createMemo(() => {
			const sessionLanguage = context.sessionSurface()?.text.language;
			if (sessionLanguage) {
				return sessionLanguage;
			}
			const snapshot = context.snapshot();
			return (
				(snapshot.wording as { language?: string } | null | undefined)
					?.language ??
				snapshot.overrides.language ??
				snapshot.translations?.language ??
				DEFAULT_LANGUAGE
			);
		});
	};
