'use client';

import { resolveTriggerLabels } from '@inth/sdk/engine';
import type { TriggerTranslations } from '@inth/sdk/engine';
import { useMemo } from 'react';

import { useSessionSurface } from '../context/session-surface-context';
import { useTranslations } from './use-translations';

/**
 * Accessible names for the trigger, its toolbar and the DevTools item, in
 * the active language. Under a contract-2 session the trigger and its
 * toolbar take the pack's `trigger.label`; the DevTools item, a
 * development tool, keeps the SDK's.
 *
 * @returns The `trigger` translations, each missing key in English.
 * @internal
 */
export const useTriggerLabels =
	function useTriggerLabels(): TriggerTranslations {
		const translations = useTranslations();
		const packLabel = useSessionSurface()?.slots['trigger.label'];
		return useMemo(() => {
			const labels = resolveTriggerLabels(translations);
			return packLabel === undefined
				? labels
				: { ...labels, label: packLabel, toolbarLabel: packLabel };
		}, [translations, packLabel]);
	};
