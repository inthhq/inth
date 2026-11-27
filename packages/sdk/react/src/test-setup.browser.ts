import type * as Core from '@inth/sdk/engine';
import type { RevocationReloadOptions } from '@inth/sdk/engine';
import { installBrowserTestIsolation } from '@inth/vitest-config/browser-isolation';
import { vi } from 'vite-plus/test';

import { mockGVL } from './components/iab/__tests__/fixtures/mock-consent-state';

// Revoking consent reloads the page by default. A real reload restarts the
// test iframe, so tests get a no-op reload instead.
// oxlint-disable-next-line anti-slop/no-module-mocking -- `window.location.reload` cannot be replaced in a real browser. The factory returns the real module with only the reload swapped.
vi.mock('@inth/sdk/engine', async (importOriginal) => {
	const actual = await importOriginal<typeof Core>();
	return {
		...actual,
		watchRevocationReload: (options: RevocationReloadOptions) =>
			actual.watchRevocationReload({ reload: () => undefined, ...options }),
	};
});

// Every test file and test starts with the storage, cookies, IndexedDB,
// globals, channels, and DOM a fresh browser has. Files run in one browser
// context, so what one leaves behind would otherwise be visible to the next.
await installBrowserTestIsolation({
	preserveGlobals: ['__inth_mock_gvl'],
	resetBody: false,
});

// Core's fetchGVL reads this mock, so it is set before any other code runs.
if (typeof window !== 'undefined') {
	(window as unknown as { __inth_mock_gvl?: typeof mockGVL }).__inth_mock_gvl =
		mockGVL;

	console.log('[test-setup.browser] Mock GVL set on window');
}

// Fetch persistence's write code into the module cache once per test file.
// A save still waits for its dynamic import, but no longer for the dev
// server to transform the module graph on first use, which under a loaded
// run took longer than the tests' one-second waits for a stored choice.
// The loader is left untouched, so saves keep their lazy path.
await import('../../core/src/modules/persistence/writer/writer');
