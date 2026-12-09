/**
 * `dist/inth.drawer.js`: first-layer Drawer container stylesheet + class map,
 * prepended by `project-gateway` into `/inth.js` or loaded on demand on static hosts.
 */

import { classes, css } from '../generated/thin-containers/drawer';
import { CONTAINER_KEY } from '../thin/load-engine-file';
import { version } from '../version';

const registry = ((window as unknown as Record<string, unknown>)[
	CONTAINER_KEY
] ??= {}) as Record<string, unknown>;
registry.drawer = { classes, css, version };
