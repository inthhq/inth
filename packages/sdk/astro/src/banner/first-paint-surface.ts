/**
 * What `prompt.astro` paints a contract-2 banner from on the server: the
 * envelope and the `/init` view it was built from, the session's
 * `envelope` and `view` or their server-side first paint. The shared
 * controller's `projectFirstPaint` turns it into the same state the
 * browser later renders from the live session.
 */

import type { FirstPaintInput } from '@inth/sdk/ui/utils/envelope-controller';

export type AstroFirstPaint = FirstPaintInput;
