#!/usr/bin/env bun
/**
 * Sync the Swift consent modules (`InthCore`, `InthApple`, `InthConsentUI`)
 * from `packages/swift/Sources/` into `packages/nitro-ui/vendor/` so the
 * SwiftPM package resolves self-contained inside a NitroUI app build.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { syncVendoredCore } from '../../../scripts/sync-vendored-core';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const check = process.argv.includes('--check');

const modules = ['InthCore', 'InthApple', 'InthConsentUI'] as const;

const drift = modules.flatMap((moduleName) =>
	syncVendoredCore({
		check,
		sourceDir: join(repoRoot, 'packages/swift/Sources', moduleName),
		targetDir: join(packageRoot, 'vendor', moduleName),
	})
);

if (drift.length > 0) {
	console.error(
		`Vendored NitroUI Swift sources differ (${drift.length} file(s)). Run bun packages/nitro-ui/scripts/sync-vendored-swift.ts.`
	);
	for (const entry of drift) {
		console.error(`  - ${entry.kind}: ${entry.relativePath}`);
	}
	process.exit(1);
}

console.log(
	check
		? 'Vendored NitroUI Swift modules match packages/swift.'
		: 'Synced InthCore, InthApple, and InthConsentUI into packages/nitro-ui/vendor/.'
);
