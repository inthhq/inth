import { resolveFocusBlocking } from '@inth/sdk/ui/utils/surface-parts';
import type { FocusBlockingOptions } from '@inth/sdk/ui/utils/surface-parts';

export type FocusOptions = FocusBlockingOptions;
export const focusBlocking = resolveFocusBlocking;
