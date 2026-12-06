/**
 * The examples payload gate: which starters it measures, how each one is
 * classified, and the budgets a head run must meet against its base.
 *
 * The runner lives in `benchmarks/examples-payload`. It builds every starter
 * in `examples/` against a fixture backend and records first-load client
 * bytes per example. This module holds the parts the comparison gate also
 * needs, so `expected-results.ts` and the runner agree on names and budgets.
 */
import type { BenchmarkFramework, MetricBudget } from './schema';

export const EXAMPLES_PAYLOAD_PACKAGE = '@inth/examples-payload-bench';

/**
 * - `server`: a server-framework client (Next, Nuxt server output, TanStack
 *   Start, SvelteKit, Astro). Consent resolves on the server or through a
 *   hosted backend, so first-load JS must not carry the manifest resolver,
 *   the snapshot, offline policy data or other languages.
 * - `spa`: a single-page app or script tag that resolves in the browser. It
 *   may carry the resolver and snapshot, but not offline policy data or
 *   other languages.
 */
export type ExampleKind = 'server' | 'spa';

export interface ExamplesPayloadExample {
	/** Directory under `examples/`, also the result scenario. */
	name: string;
	kind: ExampleKind;
	framework: BenchmarkFramework;
	/**
	 * `2` for a starter that opts into the policy-packs session. Its first
	 * load must not carry the contract-1 rule evaluator (impl/sdk.md §2.5).
	 */
	contract?: 2;
}

/**
 * PP-21 is partial: a contract-2 first load still carries the contract-1
 * evaluator through the runtime and `has()` (impl/sdk.md §2.5 rule 1).
 */
export const CONTRACT_TWO_V1_FOLLOW_UP =
	'PP-21 follow-up: move policy.ts, category-gate and vendor resolution behind the contract-1 chunk, and make contract 2 the default before 4.0';

export const examplesPayloadExamples: readonly ExamplesPayloadExample[] = [
	{ framework: 'nextjs', kind: 'server', name: 'nextjs' },
	{ framework: 'nextjs', kind: 'server', name: 'nextjs-pages-router' },
	{ framework: 'vue', kind: 'server', name: 'nuxt' },
	// `manifest: 'client'` resolves in the browser.
	{ framework: 'vue', kind: 'spa', name: 'nuxt-static' },
	{ framework: 'tanstack-start', kind: 'server', name: 'tanstack-start' },
	{ framework: 'astro', kind: 'server', name: 'astro' },
	// Static output, but the Astro boot script in hosted mode.
	{ framework: 'astro', kind: 'server', name: 'astro-static' },
	{ framework: 'react', kind: 'spa', name: 'react' },
	{ framework: 'core', kind: 'spa', name: 'javascript' },
	{ framework: 'core', kind: 'spa', name: 'html' },
	{
		contract: 2,
		framework: 'core',
		kind: 'spa',
		name: 'javascript-policies',
	},
	{ framework: 'vue', kind: 'spa', name: 'vue' },
	{ framework: 'svelte', kind: 'spa', name: 'svelte' },
	{ framework: 'svelte', kind: 'server', name: 'sveltekit' },
];

/**
 * Boundary metrics: gzip bytes of first-load JS assets that contain a
 * marker string for that boundary.
 */
export const EXAMPLES_PAYLOAD_BOUNDARY_METRICS = [
	'snapshotBytes',
	'resolverBytes',
	'offlinePolicyBytes',
	'nonEnLocaleBytes',
	'iabBytes',
	'devtoolsBytes',
	'policyResolverBytes',
	'policyCompileBytes',
	'policyV1Bytes',
	'policyPacksBytes',
	'wordingFormatterBytes',
	'agentBytes',
] as const;

export type ExamplesPayloadBoundaryMetric =
	(typeof EXAMPLES_PAYLOAD_BOUNDARY_METRICS)[number];

const absent = function absent(
	metric: string,
	description: string
): MetricBudget {
	return { comparator: 'absolute-lte', description, metric, threshold: 0 };
};

/**
 * Budgets for one example. First-load JS may not grow at all (0-byte
 * tolerance), a first visit may not add cross-origin requests and makes
 * at most one policy request, the policy-packs resolver, compiler and
 * wording formatter never load first, and the boundaries for the
 * example's kind must stay out of first-load JS.
 *
 * @param kind - How the example resolves consent.
 * @param contract - `2` when the example runs the policy-packs session.
 * @returns The budget definitions its result must carry.
 */
export const examplesPayloadBudgetsFor = function examplesPayloadBudgetsFor(
	kind: ExampleKind,
	contract: 1 | 2 = 1
): MetricBudget[] {
	const budgets: MetricBudget[] = [
		{
			comparator: 'delta-bytes-lte',
			description: 'First-load JavaScript may not grow (gzip, 0 B tolerance).',
			metric: 'initialJsGzip',
			threshold: 0,
		},
		{
			comparator: 'delta-bytes-lte',
			description:
				'First-load JavaScript may not grow (brotli, 0 B tolerance).',
			metric: 'initialJsBrotli',
			threshold: 0,
		},
		{
			comparator: 'delta-bytes-lte',
			description: 'A first visit may not add cross-origin requests.',
			metric: 'crossOriginRequests',
			threshold: 0,
		},
		absent(
			'offlinePolicyBytes',
			'Offline fallback policy data stays out of first-load JavaScript.'
		),
		absent(
			'nonEnLocaleBytes',
			'Languages other than English stay out of first-load JavaScript.'
		),
		{
			comparator: 'absolute-lte',
			description:
				'A first visit makes at most one policy request (/init; /state and /commands only after an act).',
			metric: 'policyRequests',
			threshold: 1,
		},
		absent(
			'policyResolverBytes',
			'The policy-packs resolver stays out of first-load JavaScript.'
		),
		absent(
			'policyCompileBytes',
			'The policy-packs compiler stays out of first-load JavaScript.'
		),
		absent(
			'wordingFormatterBytes',
			'The wording formatter loads with the dialog, not first.'
		),
		absent(
			'agentBytes',
			'The consent tools for agents load only when a site turns them on.'
		),
	];
	budgets.push(
		contract === 2
			? {
					...absent(
						'policyV1Bytes',
						'Under contract 2 the first-load bundle carries none of the contract-1 rule evaluator.'
					),
					knownFailure: CONTRACT_TWO_V1_FOLLOW_UP,
				}
			: absent(
					'policyPacksBytes',
					'A contract-1 first load carries none of the policy-packs engine.'
				)
	);
	if (kind === 'server') {
		budgets.push(
			absent(
				'snapshotBytes',
				'The server manifest snapshot stays out of first-load JavaScript.'
			),
			absent(
				'resolverBytes',
				'The browser manifest resolver stays out of first-load JavaScript.'
			),
			absent(
				'manifestRequests',
				'The browser does not fetch the manifest on a server-resolved page.'
			)
		);
	}
	return budgets;
};
