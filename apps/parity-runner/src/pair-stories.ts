/**
 * Story pairing.
 *
 * React titles live under `COMPONENTS - REACT/...`; Svelte under
 * `COMPONENTS - SVELTE/...`; Vue under `COMPONENTS - VUE/...`; Solid
 * under `COMPONENTS - SOLID/...`; Astro under `COMPONENTS - ASTRO/...`;
 * Angular under `COMPONENTS - ANGULAR/...`.
 * Pairing strips the `{FRAMEWORK}` segment so `COMPONENTS - REACT/Button`
 * pairs with `COMPONENTS - SVELTE/Button`, `COMPONENTS - VUE/Button`, etc.
 */

export interface StoryEntry {
	/** Full Storybook id (e.g. `components-react-button--primary`). */
	id: string;
	/** Human title (e.g. `COMPONENTS - REACT/Button`). */
	title: string;
	/** Story name (e.g. `Primary`). */
	name: string;
}

export interface PairedStory {
	/** Framework-neutral key (e.g. `Button/Primary`). */
	key: string;
	/** Story metadata per framework, keyed by framework code. */
	entries: Readonly<Record<string, StoryEntry>>;
}

const FRAMEWORK_SEGMENT =
	/^components\s*-\s*(?<capture1>react|svelte|vue|solid|astro|angular)\//iu;

/**
 * Extract the framework code from a Storybook title, or null if the title
 * does not match the expected `COMPONENTS - {FRAMEWORK}/...` pattern.
 */
export const frameworkOf = function frameworkOf(title: string): string | null {
	const match = FRAMEWORK_SEGMENT.exec(title);
	return match?.[1]?.toLowerCase() ?? null;
};

export const storyKey = function storyKey(entry: StoryEntry): string {
	const stripped = entry.title.replace(FRAMEWORK_SEGMENT, '').trim();
	return `${stripped}/${entry.name}`;
};

/**
 * The order a pair lists its frameworks in. The first one present is the
 * baseline the others are compared against, so a pair without React has
 * the same baseline (and its allowlist entries the same keys) whatever
 * order a run enables the frameworks in.
 */
const BASELINE_ORDER = ['react', 'svelte', 'vue', 'astro', 'angular', 'solid'];

const baselineRank = (framework: string): number => {
	const rank = BASELINE_ORDER.indexOf(framework);
	return rank === -1 ? BASELINE_ORDER.length : rank;
};

export const pairStories = function pairStories(
	entriesByFramework: Readonly<Record<string, readonly StoryEntry[]>>
): PairedStory[] {
	const byKey = new Map<string, Record<string, StoryEntry>>();
	const frameworks = Object.keys(entriesByFramework).sort(
		(a, b) => baselineRank(a) - baselineRank(b)
	);
	for (const framework of frameworks) {
		const entries = entriesByFramework[framework] ?? [];
		for (const entry of entries) {
			const key = storyKey(entry);
			const existing = byKey.get(key) ?? {};
			existing[framework] = entry;
			byKey.set(key, existing);
		}
	}
	return Array.from(byKey.entries())
		.map(([key, entries]) => ({ entries, key }))
		.sort((a, b) => a.key.localeCompare(b.key));
};

/**
 * Frameworks that were compared and that a pair is missing.
 *
 * A pair with fewer entries than the run enables is not automatically
 * wrong: the Storybook apps do not carry the same catalogue (React ships
 * 17 story files, Solid 5, Astro 4), so most pairs are legitimately
 * partial. What matters is that the gap is visible in the report rather
 * than silently absent, and that both comparisons compute it the same way.
 */
export const missingFrameworks = function missingFrameworks(
	pair: PairedStory,
	frameworks: readonly string[]
): string[] {
	return frameworks.filter((framework) => !pair.entries[framework]);
};

/**
 * Story-key prefixes no comparison pairs.
 *
 * `Docs/` stories are the docs' design recipes and examples. Each renders
 * the snippet the docs publish for that adapter, and the adapters customize
 * differently (React compound parts, Vue and Svelte slot classes, Astro's
 * server-rendered components), so a shared title does not promise shared
 * markup. The shared conformance plays (`@inth/conformance/play`) check
 * their behavior in each Storybook's `test-storybook` run instead; parity
 * stays on the component stories.
 */
export const NEVER_PAIRED_KEY_PREFIXES = ['Docs/'] as const;

/** A pair the gate will compare, plus the frameworks it does not cover. */
export interface ComparablePair extends PairedStory {
	/** Enabled frameworks that ship no equivalent of this story. */
	missing: string[];
}

/** How a caller narrows the paired set it will compare. */
export interface ComparablePairOptions {
	/** The frameworks this run was told to check. */
	frameworks: readonly string[];
	/**
	 * A framework every pair must include, when the comparison measures
	 * against one. The visual gate needs React; the descriptive checks
	 * compare whatever pair they are given.
	 */
	baseline?: string;
	/** Story-key prefixes this comparison owns elsewhere. */
	excludeKeyPrefixes?: readonly string[];
}

/**
 * The one place a paired story is judged comparable.
 *
 * Both gates used to filter their own way — one required two entries and
 * dropped DevTools, the other required React — so a change to one silently
 * changed what the other compared. They call this instead.
 */
export const selectComparablePairs = function selectComparablePairs(
	entriesByFramework: Readonly<Record<string, readonly StoryEntry[]>>,
	options: ComparablePairOptions
): ComparablePair[] {
	const excluded = [
		...NEVER_PAIRED_KEY_PREFIXES,
		...(options.excludeKeyPrefixes ?? []),
	];
	return pairStories(entriesByFramework)
		.filter((pair) => Object.keys(pair.entries).length >= 2)
		.filter((pair) => !options.baseline || pair.entries[options.baseline])
		.filter((pair) => !excluded.some((prefix) => pair.key.startsWith(prefix)))
		.map((pair) => ({
			...pair,
			missing: missingFrameworks(pair, options.frameworks),
		}));
};

/** One slice of the paired stories, such as the 2nd of 6. */
export interface StoryShard {
	/** 1-based. */
	index: number;
	total: number;
}

/**
 * Read a story shard such as `2/6` (from `PARITY_STORY_SHARD`). Each long
 * comparison opens every paired story in one Playwright test, so
 * Playwright's own `--shard` cannot split it; CI splits the stories instead.
 *
 * @returns `undefined` when `value` is unset or empty: compare every pair.
 */
export const parseStoryShard = function parseStoryShard(
	value: string | undefined
): StoryShard | undefined {
	if (!value) {
		return undefined;
	}
	const match = /^(?<index>\d+)\/(?<total>\d+)$/u.exec(value);
	const index = Number(match?.groups?.index);
	const total = Number(match?.groups?.total);
	if (!match || index < 1 || index > total) {
		throw new Error(
			`PARITY_STORY_SHARD must be i/n with 1 <= i <= n: ${value}`
		);
	}
	return { index, total };
};

/**
 * The pairs in `shard`: every `total`-th pair, starting at `index`. Pairs
 * are sorted by key, so every shard of a run agrees on the split, and
 * interleaving keeps slow titles from landing in one shard.
 */
export const shardPairs = function shardPairs<T>(
	pairs: readonly T[],
	shard: StoryShard | undefined
): T[] {
	if (!shard) {
		return [...pairs];
	}
	return pairs.filter(
		(_, position) => position % shard.total === shard.index - 1
	);
};

/** The longest one story may take to reach network idle. */
export const STORY_LOAD_TIMEOUT_MS = 30_000;

/**
 * Time budget per story a test opens: navigation to network idle, fonts,
 * the settle wait and the capture. A DOM capture takes about 1 s on a
 * developer machine and a full-page screenshot about 3.5 s, since
 * Playwright waits for two matching frames; the budget leaves room for
 * slower CI runners.
 */
export const STORY_VISIT_BUDGET_MS = 5000;

/**
 * The timeout for a test that opens every story of `pairs` once per
 * framework. Such a test grows with the catalogue, so a fixed timeout
 * fails on whichever story is open when the catalogue outgrows it.
 *
 * @param floorMs - The configured timeout, kept for a small catalogue.
 * @returns The test's timeout, in ms.
 */
export const storyVisitTimeout = function storyVisitTimeout(
	pairs: readonly PairedStory[],
	floorMs: number
): number {
	const visits = pairs.reduce(
		(total, pair) => total + Object.keys(pair.entries).length,
		0
	);
	return Math.max(floorMs, visits * STORY_VISIT_BUDGET_MS);
};

/**
 * The required stories each adapter in `adapters` does not ship.
 *
 * Read from every story an index lists, not from the compared pairs: a pair
 * needs two frameworks, so a run of React against an adapter that never
 * ships a story (Astro has no Consent Widget or Consent Gate component)
 * would drop the pair and report React as the one missing it.
 *
 * @param entriesByFramework - Each enabled framework's index.
 * @param required - Story keys every listed adapter must ship.
 * @param adapters - The enabled frameworks held to `required`.
 * @returns `key: framework, …` for each required story an adapter lacks.
 */
export const missingRequiredStories = function missingRequiredStories(
	entriesByFramework: Readonly<Record<string, readonly StoryEntry[]>>,
	required: readonly string[],
	adapters: readonly string[]
): string[] {
	const shipped = new Map(
		pairStories(entriesByFramework).map((pair) => [pair.key, pair.entries])
	);
	return required.flatMap((key) => {
		const entries = shipped.get(key) ?? {};
		const missing = adapters.filter((framework) => !entries[framework]);
		return missing.length > 0 ? [`${key}: ${missing.join(', ')}`] : [];
	});
};

/**
 * The stories of a fully paired title that some framework shipping that
 * title lacks.
 *
 * A title listed here promises the same story set in every framework that
 * ships it: each story pairs by `title/name`, so a story one framework
 * names differently (a display `name:` the others lack) or never ships
 * pairs with nothing and the comparison silently skips it. Unlike
 * {@link missingRequiredStories}, the set is read from the indexes, so a
 * story added to React alone fails the run until every other framework
 * with the title ships it too. A framework without the title (Astro keeps
 * its contract-2 stories under their own title) is not held to it.
 *
 * @param entriesByFramework - Each enabled framework's index.
 * @param titles - Framework-neutral titles (e.g. `Core/Consent Session
 *   (contract 2)`) whose stories must pair across every framework shipping
 *   them.
 * @returns `key: framework, …` for each story a framework with the title
 *   lacks.
 */
export const unpairedTitleStories = function unpairedTitleStories(
	entriesByFramework: Readonly<Record<string, readonly StoryEntry[]>>,
	titles: readonly string[]
): string[] {
	const pairs = pairStories(entriesByFramework);
	return titles.flatMap((title) => {
		const titled = pairs.filter((pair) => pair.key.startsWith(`${title}/`));
		const shipping = Object.keys(entriesByFramework).filter((framework) =>
			titled.some((pair) => pair.entries[framework])
		);
		return titled.flatMap((pair) => {
			const missing = shipping.filter((framework) => !pair.entries[framework]);
			return missing.length > 0 ? [`${pair.key}: ${missing.join(', ')}`] : [];
		});
	});
};
