/**
 * When a deferred root loads the consent engine for a visitor who still
 * has to choose.
 *
 * @packageDocumentation
 * @internal
 */

import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { scheduleDeferredEngine as scheduleDeferredEngineBase } from '@inth/sdk/ui/utils/schedule-deferred-engine';

import { pageRender } from './boot';
import type * as DialogModule from './dialog';

/**
 * Imports the stock dialog's chunk group (`./dialog`). Shared by the deferred
 * root's early dialog and the aggregate `ConsentDialog`'s warmers so bundlers
 * produce one chunk group.
 *
 * @returns The dialog wrapper and the dialog's own module.
 * @internal
 */
export const importDialog = (): Promise<typeof DialogModule> =>
	importChunk(
		() => import('./dialog'),
		(module) =>
			typeof module.ConsentDialog === 'function' &&
			typeof module.dialog === 'object' &&
			typeof module.dialog.ConsentDialogBody === 'function'
				? module
				: undefined
	);

/**
 * Calls `start` once when the first deferred-engine wake condition fires.
 *
 * @internal
 */
export const scheduleDeferredEngine = function scheduleDeferredEngine(
	start: () => void,
	onTap?: () => void,
	renderId?: string
): () => void {
	return scheduleDeferredEngineBase(start, {
		listenServerStartFailed: true,
		onTap,
		wakeImmediately: Boolean(pageRender(renderId)?.failed),
	});
};
