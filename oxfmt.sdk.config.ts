import ultracite from 'ultracite/oxfmt';
import { defineConfig } from 'vite-plus';
import type { FormatConfig } from 'vite-plus/fmt';

export const fmtConfig: FormatConfig = {
	...ultracite,
	ignorePatterns: [
		...ultracite.ignorePatterns,
		'.codex/**',
		'.repos/**',
		'.tmp-bun/**',
		// CookieBench, copied from its own repository, keeps its own format config.
		'benchmarks/cookiebench/**',
		'**/*.md',
		'**/*.mdx',
		// Registry sources and vendored shadcn ui keep upstream shadcn formatting.
		'apps/shadcn-registry/registry/**',
		'apps/shadcn-registry/vendor/**',
		// A copy of XState's compact FSM, kept as upstream wrote it.
		'packages/sdk/core/src/vendor/**',
		'packages/sdk/ui/types/**',
		// A copy of the backend's document, replaced whole when it changes.
		'packages/sdk/schema/vendor/backend-openapi/openapi.json',
		// Generated; a test compares it byte for byte with the generator's output.
		'packages/native-protocol/gpp/session-cases.json',
		'packages/native-protocol/iab/core-save-cases.json',
		'packages/native-protocol/policy-gate/cases.json',
		// The platform's files, copied whole; `source.json` records their hashes.
		'internals/fixtures/platform-default-project/**',
		'packages/native-protocol/session/cases.json',
		'packages/native-protocol/session/gate-state.json',
		'packages/native-protocol/session/parity.json',
		'packages/native-protocol/session/screens.json',
		// Carries a minified bundle that scripts/generate-webview-consent-scripts.ts
		// writes; every platform embeds the file byte for byte.
		'packages/native-protocol/webview/document-start.js',
	],
	jsxSingleQuote: false,
	printWidth: 80,
	semi: true,
	singleAttributePerLine: true,
	singleQuote: true,
	sortImports: {
		ignoreCase: true,
		newlinesBetween: true,
		order: 'asc',
	},
	sortPackageJson: {
		sortScripts: true,
	},
	sortTailwindcss: {
		functions: ['clsx', 'cva', 'tw', 'twMerge', 'cn', 'twJoin', 'tv'],
	},
	svelte: true,
	tabWidth: 2,
	trailingComma: 'es5',
	useTabs: true,
};

export default defineConfig({
	fmt: fmtConfig,
});
