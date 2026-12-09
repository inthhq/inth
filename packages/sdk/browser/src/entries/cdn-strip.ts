/**
 * `dist/inth.strip.js`: first-layer Banner container stylesheet + class map,
 * prepended by `project-gateway` into `/inth.js` or loaded on demand on static hosts.
 * Named `strip` (not `banner`) so content blockers do not filter the URL.
 */

import { classes, css } from '../generated/thin-containers/banner';
import { CONTAINER_KEY } from '../thin/load-engine-file';
import { version } from '../version';

const registry = ((window as unknown as Record<string, unknown>)[
	CONTAINER_KEY
] ??= {}) as Record<string, unknown>;
registry.banner = { classes, css, version };
