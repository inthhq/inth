import { fileURLToPath } from 'node:url';

import { baselineServerOutputDir } from '@inth/benchmarking/nuxt-baseline';

const getBenchManifestUrl = function getBenchManifestUrl() {
	const token = process.env.INTH_BENCH_COLD_MANIFEST_TOKEN;
	const base =
		process.env.INTH_BENCH_MANIFEST_URL ??
		'http://127.0.0.1:4313/api/bench-consent/v1/consent/manifest';
	return token
		? `${base}${base.includes('?') ? '&' : '?'}cold=${encodeURIComponent(token)}`
		: base;
};

/**
 * Zero-consent baseline build: INTH_BENCH_BASELINE=1 omits the @inth/nuxt
 * module (and its config) entirely so the /baseline scenario measures the
 * page's own floor. Two-build pattern, same as the CSS experiment.
 */
const baselineBuild = process.env.INTH_BENCH_BASELINE === '1';
const config = {
	...(baselineBuild && {
		// Own asset prefix, so the consent gate can route the control page's
		// assets to this build while the full build serves `/_nuxt/`.
		app: { buildAssetsDir: '/_nuxt-baseline/' },
		buildDir: '.nuxt-baseline',
		nitro: { output: { dir: baselineServerOutputDir } },
	}),
	compatibilityDate: '2026-07-04' as const,
	modules: baselineBuild ? [] : ['@inth/nuxt'],
	routeRules: {
		'/baseline-client': { ssr: false },
		'/client': { ssr: false },
		// The route plugin switches this page to browser resolution, which
		// the server cannot see in an `ssr: false` shell, so its HTML must
		// not start the hosted `/init` request.
		'/client-manifest': { inth: { initPrefetch: false }, ssr: false },
	},
	runtimeConfig: {
		public: {
			benchBaseline: baselineBuild,
		},
	},
	typescript: {
		strict: true,
	},
	vite: {
		resolve: {
			alias: {
				/**
				 * Static consent mount per build (see app/consent-mount.vue).
				 * Baseline builds get an empty stub so they never reference
				 * `@inth/nuxt`; full builds get a static `<InthProvider />` —
				 * dynamic-by-name global resolution costs +82ms banner-visible
				 * on client-manifest (mobile + 200ms).
				 */
				'#bench-consent-mount': fileURLToPath(
					new URL(
						baselineBuild
							? './app/consent-mount-baseline.vue'
							: './app/consent-mount.vue',
						import.meta.url
					)
				),
			},
		},
	},
};

if (baselineBuild) {
	Object.assign(config, {
		ignore: [
			'app/pages/ssr.vue',
			'app/pages/ssr-manifest.vue',
			'app/pages/client.vue',
			'app/pages/client-manifest.vue',
			'app/pages/repeat-visitor.vue',
			'app/pages/gate/index.vue',
			'app/components/**',
			'app/plugins/**',
		],
	});
} else {
	Object.assign(config, {
		inth: {
			consentCategories: [
				'necessary',
				'functionality',
				'experience',
				'measurement',
				'marketing',
			],
			disableAnimation: true,
			// The fixture backend is this app, which isn't running during the
			// build, so the server reads the manifest at runtime. The route
			// plugin switches the other routes to `hosted()`.
			mode: {
				manifestUrl: getBenchManifestUrl(),
				source: 'runtime',
				type: 'manifest',
			},
			projectUrl: '/api/bench-consent',
			trapFocus: false,
		},
	});
}

export default defineNuxtConfig(config);
