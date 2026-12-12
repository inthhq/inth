import { resolveIABCopy } from '@inth/sdk/engine';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import { useMemo } from 'react';

import { useTranslations } from '~/component-hooks/use-translations';

/**
 * The IAB copy for the active language, each missing key filled from
 * English.
 */
export const useIABTranslations =
	function useIABTranslations(): ResolvedIABCopy {
		const translations = useTranslations();
		return useMemo(() => resolveIABCopy(translations), [translations]);
	};
