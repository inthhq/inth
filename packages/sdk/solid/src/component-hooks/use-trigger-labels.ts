import { resolveTriggerLabels } from '@inth/sdk/engine';
import type { TriggerTranslations } from '@inth/sdk/engine';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useSessionSurface } from '../hooks';
import { useTranslations } from './use-translations';

/**
 * Accessible names for the trigger, its toolbar and the DevTools item, in
 * the active language. Under a session the trigger and its toolbar take
 * the policy's `trigger.label`; the DevTools item, a development tool,
 * keeps the SDK's.
 *
 * @returns An accessor of the `trigger` translations, each missing key in
 * English.
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useTriggerLabels =
	function useTriggerLabels(): Accessor<TriggerTranslations> {
		const translations = useTranslations();
		const surface = useSessionSurface();
		return createMemo(() => {
			const labels = resolveTriggerLabels(translations());
			const packLabel = surface()?.slots['trigger.label'];
			return packLabel === undefined
				? labels
				: { ...labels, label: packLabel, toolbarLabel: packLabel };
		});
	};
