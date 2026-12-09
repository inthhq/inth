import type { Rspack } from '@rslib/core';

interface BundledModule {
	identifier?: string;
	nameForCondition?: string | null;
	modules?: BundledModule[];
}

/**
 * Legacy contract-1 engine, transports, and page-side policy rule evaluator
 * that must never enter any policies-session browser bundle.
 */
const CONTRACT_ONE_EXCLUSIONS = [
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/kernel\/index\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/transports\/v1\/(?:hosted|records|manifest)\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/transports\/(?:offline|manifest-browser)\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/modules\/persistence\/mount\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/(?:sdk\/)?schema|@inth\/sdk-schema)\/(?:src|dist)\/shared\/policy\/(?:policy-rule-presets|policy-resolution\.model|policy-rule\.model)\.[jt]s(?:$|[?|])/u,
];

/** The policies stock UI (`ui/session-ui.ts`, `ui/session/`) lives in `inth.session.js` and `inth.testing.js`. */
const SESSION_UI = [
	/\/(?:packages\/(?:sdk\/)?browser|@inth\/sdk-browser)\/(?:src|dist)\/ui\/session(?:-ui\.[jt]s(?:$|[?|])|\/)/u,
	/\/(?:packages\/(?:sdk\/)?ui|@inth\/sdk-ui)\/(?:src|dist)\/utils\/envelope-[^/]+\.[jt]s(?:$|[?|])/u,
];

/** Testing transport must never enter production bundles. */
const TESTING_ONLY = [
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/(?:session-testing|transports\/testing|testing)\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/(?:sdk\/)?browser|@inth\/sdk-browser)\/(?:src|dist)\/(?:testing|testing-global)\.[jt]s(?:$|[?|])/u,
];

const HOSTED_EXCLUSIONS = [
	...CONTRACT_ONE_EXCLUSIONS,
	...TESTING_ONLY,
	...SESSION_UI,
	/\/(?:packages\/(?:sdk\/)?browser|@inth\/sdk-browser)\/(?:src|dist)\/(?:client|global|transports\/manifest)\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/session\/(?:manifest|save-iab)\.[jt]s(?:$|[?|])/u,
];

const PRODUCTION_EXCLUSIONS = [
	...CONTRACT_ONE_EXCLUSIONS,
	...TESTING_ONLY,
	...SESSION_UI,
];

const SESSION_EXCLUSIONS = [
	...CONTRACT_ONE_EXCLUSIONS,
	...TESTING_ONLY,
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/(?:kernel|transports|runtime\/session-runtime)\//u,
];

const THIN_EXCLUSIONS = [
	...HOSTED_EXCLUSIONS,
	/\/(?:packages\/(?:sdk\/)?core|@inth\/sdk-core)\/(?:src|dist)\/(?:kernel\/session-kernel|session\/session|modules\/script-loader|session\/legacy-read\/record-storage)\.[jt]s(?:$|[?|])/u,
	/\/(?:packages\/policies|@inth\/policies)\//u,
	/\/(?:packages\/(?:sdk\/)?translations|@inth\/sdk-translations)\//u,
	/\/valibot\//u,
];

const TESTING_EXCLUSIONS = [...CONTRACT_ONE_EXCLUSIONS];

type BoundaryMode = 'hosted' | 'production' | 'session' | 'testing' | 'thin';

const EXCLUSIONS: Record<BoundaryMode, RegExp[]> = {
	hosted: HOSTED_EXCLUSIONS,
	production: PRODUCTION_EXCLUSIONS,
	session: SESSION_EXCLUSIONS,
	testing: TESTING_EXCLUSIONS,
	thin: THIN_EXCLUSIONS,
};

const assertModules = function assertModules(
	mode: BoundaryMode,
	modules: readonly BundledModule[],
	exclusions: readonly RegExp[] = EXCLUSIONS[mode]
): void {
	for (const module of modules) {
		const id = (module.nameForCondition ?? module.identifier ?? '').replaceAll(
			'\\',
			'/'
		);
		if (exclusions.some((pattern) => pattern.test(id))) {
			throw new Error(
				`Unexpected implementation in ${mode} browser bundle: ${id}`
			);
		}
		if (module.modules) {
			assertModules(mode, module.modules, exclusions);
		}
	}
};

/**
 * Check emitted chunks after tree shaking, including concatenated modules.
 */
export const modeBundleBoundary = (
	mode: BoundaryMode
): Rspack.RspackPluginInstance => ({
	apply(compiler) {
		compiler.hooks.done.tap('BrowserModeBundleBoundary', (stats) => {
			const output = stats.toJson({
				all: false,
				cachedModules: true,
				chunkModules: true,
				chunkModulesSpace: Number.POSITIVE_INFINITY,
				chunks: true,
				dependentModules: true,
				groupModulesByAttributes: false,
				groupModulesByCacheStatus: false,
				groupModulesByExtension: false,
				groupModulesByLayer: false,
				groupModulesByPath: false,
				groupModulesByType: false,
				nestedModules: true,
				nestedModulesSpace: Number.POSITIVE_INFINITY,
				orphanModules: true,
			});
			for (const chunk of output.chunks ?? []) {
				assertModules(mode, chunk.modules ?? [], EXCLUSIONS[mode]);
			}
		});
	},
});
