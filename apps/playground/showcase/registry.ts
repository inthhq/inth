/**
 * The examples on /showcase. Each one renders in its own iframe at
 * /showcase/frame/<id>, so its theme, CSS and stored choice stay out of the
 * other examples. The code panel shows `files`, read from
 * `showcase/examples/`, without the lines that follow a `// @hide-next-line` comment.
 *
 * To add an example, add its file here and a route at
 * `app/(showcase)/showcase/frame/<id>/page.tsx` that passes it to
 * `framePage()`.
 */
export interface ShowcaseExample {
	id: string;
	title: string;
	/** The customization step the example uses. */
	layer: string;
	summary: string;
	files: string[];
	/** Iframe height in pixels. */
	height?: number;
}

export const showcaseExamples: ShowcaseExample[] = [
	{
		files: ['stock.tsx'],
		id: 'stock',
		layer: 'No config',
		summary:
			'The stock Card in the start corner. The policy decides the buttons: Reject and Accept at equal weight, then Customize, which opens the choices inside the card.',
		title: 'Out of the box',
	},
	{
		files: ['zed-style.tsx'],
		id: 'zed-style',
		layer: 'Props + Tailwind',
		summary:
			'A compact mono corner card in the style of zed.dev: no title, Customize first, and text-only Reject and Accept, from tokens on the root and Tailwind parts. Stock component, no headless code.',
		title: 'Zed-style corner card',
	},
	{
		files: ['editorial.tsx', 'editorial-theme.ts'],
		id: 'editorial',
		layer: 'Theme tokens',
		summary:
			'defineTheme() sets colors, a separate dark palette, serif type, radius, spacing, shadows and motion. consentActions fills Reject and Accept alike and leaves Customize as a ghost button.',
		title: 'Editorial theme',
	},
	{
		files: ['brutalist.tsx'],
		id: 'brutalist',
		layer: 'Tokens + slots',
		summary:
			'Zero radius and offset shadows from tokens, then theme.slots adds inline styles to the card, title and buttons.',
		title: 'Brutalist',
	},
	{
		files: ['tailwind.tsx'],
		id: 'tailwind',
		layer: 'Tailwind',
		summary:
			'Tailwind 4 utilities on component parts, dark: variants included. Inth keeps its rules in @layer components, so utilities win without !important.',
		title: 'Tailwind parts',
	},
	{
		files: ['css-modules.tsx', 'banner.module.css'],
		id: 'css-modules',
		layer: 'Class names',
		summary:
			'A CSS Module class on each part. Any unlayered class beats the stock rule for the same property, whatever the load order.',
		title: 'CSS Modules',
	},
	{
		files: ['css-variables.tsx', 'css-variables.css'],
		id: 'css-variables',
		layer: 'CSS variables',
		summary:
			'No theme object at all: --inth-* variables in a stylesheet, scoped to the choice banner with data-variant, and Reject and Accept styled through data-action.',
		title: 'Plain CSS variables',
	},
	{
		files: ['dialog.tsx'],
		height: 680,
		id: 'dialog',
		layer: 'Reopen',
		summary:
			'There is no separate dialog. The footer link, the trigger, a ConsentGate or openDialog() reopen the banner in its own container with the choices open. This one opens on load; the footer link does the same on every example.',
		title: 'Reopened from a link',
	},
	{
		files: ['notice.tsx'],
		id: 'notice',
		layer: 'Policy + props',
		summary:
			"A US state's opt-out policy owes no prompt. The footer link opens the banner along the top edge with the sale-and-sharing row and Done.",
		title: 'US opt-out choices',
	},
	{
		files: ['headless.tsx'],
		id: 'headless',
		layer: 'Headless',
		summary:
			'Your own markup on useHeadlessConsentUI(). The policy still decides which actions render and in what order. Preferences reopens the stock banner, mounted with showPrompt={false} so it never shows its own prompt.',
		title: 'Headless pill',
	},
];

export const findShowcaseExample = (id: string) =>
	showcaseExamples.find((example) => example.id === id);
