/**
 * The boot a server render leaves for the browser: the serialized policies
 * first paint (`SessionFirstPaintBoot`), so the browser hydrates against it
 * before the consent engine chunk loads.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentExperiment } from '@inth/sdk/engine';

import type { SessionFirstPaintBoot } from '../session-first-paint';

/** What the server leaves in `TransferState`. Short keys: it travels in every page. @internal */
export interface ConsentBoot {
	/** Server-resolved policies first paint, when available. */
	fp?: SessionFirstPaintBoot;
	/** `1` when the engine chunk may wait for priority images before loading. */
	d?: 1;
	/** The experiment the server's runtime assigned from, when there is one. */
	x?: ConsentExperiment;
}
