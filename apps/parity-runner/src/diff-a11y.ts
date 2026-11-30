/**
 * Accessibility-tree capture.
 *
 * Playwright 1.59 removed `page.accessibility.snapshot`; the replacement is
 * `locator.ariaSnapshot()`, which returns a YAML-like textual representation
 * of the accessibility tree. Cross-framework equivalence shows up as string
 * equality on that representation — same roles, names, and structure produce
 * identical output.
 *
 * Scoped the same way the DOM and computed-style captures are: one snapshot
 * per surface on the page, joined in document order. Snapshotting `body`
 * would drag in each Storybook's own chrome, and snapshotting
 * `#storybook-root` would miss the surfaces that portal out of it.
 */

import type { Page } from '@playwright/test';

const sortTopLevelBlocks = function sortTopLevelBlocks(yaml: string): string {
	const trimmed = yaml.trim();
	if (!trimmed.startsWith('- ')) {
		return yaml;
	}
	return trimmed
		.split(/\n(?=- )/u)
		.sort()
		.join('\n');
};

export const captureA11yTree = async function captureA11yTree(
	page: Page,
	selector: string
): Promise<string> {
	const roots = await page.locator(selector).all();
	const snapshots: string[] = [];
	for (const root of roots) {
		// oxlint-disable-next-line no-await-in-loop -- Preserve sequential execution and callback compatibility.
		const snap = await root.ariaSnapshot();
		// Portal append order under `<body>` is framework-specific, just as
		// `captureDomSnapshot` sorts top-level tagged roots. Sort only top-level
		// ARIA blocks under `body` while keeping every descendant's order exact.
		snapshots.push(selector === 'body' ? sortTopLevelBlocks(snap) : snap);
	}
	// The branding link attributes the referral to the page's host, which
	// is whatever port a Storybook happens to be served on. Opt-out
	// confirmations also render per-run UUID references and live timestamps
	// when triggered by a click.
	return snapshots
		.join('\n---\n')
		.replace(/(?<prefix>[?&]ref=)[^&\s]*/gu, '$<prefix>__HOST__')
		.replace(
			/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu,
			'__OPT_OUT_REF__'
		)
		.replace(
			/(?<prefix>- term: Recorded\n\s+- definition:\n\s+- time: )[^\n]+/gu,
			'$<prefix>__OPT_OUT_AT__'
		);
};
