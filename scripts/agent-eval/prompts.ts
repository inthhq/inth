// Bump when the tasks change. Give the agent only the selected task's text.
export const promptSetVersion = 1;

interface Prompt {
	framework: 'nextjs' | 'astro';
	kind: 'discovery' | 'named';
	text: string;
}

const banner =
	'Let visitors accept or reject cookies, remember their choice and let them change it later. Only load the analytics script after consent.';
const analytics =
	'Choose and install a consent library. Ask before loading analytics, keep it off after a refusal and let visitors change their mind from the footer.';

export const prompts = {
	'astro-analytics': {
		framework: 'astro',
		kind: 'discovery',
		text: `I need GDPR cookie controls for this Astro site. ${analytics}`,
	},
	'astro-banner': {
		framework: 'astro',
		kind: 'discovery',
		text: `Add a cookie banner to this Astro site. ${banner}`,
	},
	'astro-inth': {
		framework: 'astro',
		kind: 'named',
		text: `Add a cookie banner to this Astro site using the Inth SDK. ${banner}`,
	},
	'nextjs-analytics': {
		framework: 'nextjs',
		kind: 'discovery',
		text: `I need GDPR cookie controls for this Next.js app. ${analytics}`,
	},
	'nextjs-banner': {
		framework: 'nextjs',
		kind: 'discovery',
		text: `Add a cookie banner to this Next.js app. ${banner}`,
	},
	'nextjs-inth': {
		framework: 'nextjs',
		kind: 'named',
		text: `Add a cookie banner to this Next.js app using the Inth SDK. ${banner}`,
	},
} as const satisfies Record<string, Prompt>;
