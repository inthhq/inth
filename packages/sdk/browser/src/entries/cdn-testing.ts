/**
 * `dist/inth.testing.js`, the script tag for tests: the policies session and
 * stock UI resolved in memory with no backend.
 */

import { publishDevToolsLauncher } from '@inth/sdk-ui/utils/devtools-launcher';

import { autoInit, installGlobal } from '../create-global-with';
import { createTestingGlobal } from '../testing-global';
import { mountSessionUI } from '../ui/session-ui';

const api = installGlobal(
	createTestingGlobal({
		loadSessionUI: () => Promise.resolve({ mountSessionUI }),
		publishDevToolsLauncher,
	})
);
autoInit(api);
