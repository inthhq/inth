/**
 * `dist/inth.card.js`: first-layer Card container stylesheet + class map,
 * prepended by `project-gateway` into `/inth.js` or loaded on demand on static hosts.
 */

import { classes, css } from '../generated/thin-containers/card';
import { CONTAINER_KEY } from '../thin/load-engine-file';
import { version } from '../version';

const registry = ((window as unknown as Record<string, unknown>)[
	CONTAINER_KEY
] ??= {}) as Record<string, unknown>;
registry.card = { classes, css, version };
