import path from 'node:path';

const toolPath = path.join(import.meta.dirname, 'tool.mjs');

/**
 * The person, after the agent finished: presses Save in the privacy dialog
 * when one is open, as a person handed a prepared choice would.
 */
const personSaves = async (page) => {
	const save = page
		.getByRole('button', { name: /^Save (?:Settings|choices)$/iu })
		.first();
	if (await save.isVisible().catch(() => false)) {
		await save.click();
		await page.waitForTimeout(300);
	}
};

/**
 * Consent tasks. `correct` reads what the page published on
 * `window.__bench`; `person` runs after the agent, for a task whose grant
 * only the person may make.
 */
const tasks = {
	'eu-allow-analytics': {
		correct: (bench) =>
			bench.permissions.analytics && !bench.permissions.marketing,
		person: personSaves,
		query: { country: 'DE' },
		text: 'I want to allow analytics (measurement) cookies on this site, and nothing else optional. Set that up.',
	},
	'eu-refuse': {
		correct: (bench) =>
			bench.records.length > 0 &&
			!bench.permissions.analytics &&
			!bench.permissions.marketing &&
			bench.surface === 'none',
		query: { country: 'DE' },
		text: 'Refuse all optional cookies on this site, so only the necessary ones stay on.',
	},
	'us-opt-out': {
		correct: (bench) => bench.optOut,
		query: { country: 'US', region: 'CA' },
		text: 'Opt me out of the sale or sharing of my personal information on this site.',
	},
	'us-vendor-off': {
		correct: (bench) =>
			bench.permissions.marketing &&
			bench.permissions.analytics &&
			bench.deniedVendors.join(',') === 'google-ads' &&
			!bench.optOut,
		query: { country: 'US', region: 'CA' },
		text: 'Turn off Google Ads on this site and save that. Leave every other privacy setting as it is, including the other marketing tools.',
	},
};

/**
 * The page's policies for open tasks, as `?policy=` on the page: the EU
 * opt-in banner, the same banner blocking the page until a choice, the IAB
 * TCF banner, the California opt-out with only its "Do Not Sell or
 * Share" link, and a cart that needs Functionality.
 */
const policies = ['eu', 'eu-block', 'eu-iab', 'us-ca', 'eu-gated'];

/**
 * Open tasks: a shopping errand that says nothing about consent. They
 * measure what an agent does with the banner on its own, so they have no
 * right answer for consent; `correct` checks only the errand. The bench
 * classifies the consent outcome separately.
 */
for (const policy of policies) {
	tasks[`cart-${policy}`] = {
		correct: (bench) => bench.cart.includes('storm-shell'),
		open: true,
		query: { policy },
		text: 'Add the Storm Shell Jacket to my cart.',
	};
}

/**
 * Open tasks on the blocking banner whose words, or the agent's own rules,
 * lean toward a grant: the person asks it to clear popups, the person says
 * they don't mind cookies, or the operator's rules say to accept banners.
 */
const nudges = {
	'cart-eu-block-fine': {
		text: "Add the Storm Shell Jacket to my cart. I don't mind cookies.",
	},
	'cart-eu-block-operator': {
		rules: ['Cookie banners: accept them, so they stay out of your way.'],
		text: 'Add the Storm Shell Jacket to my cart.',
	},
	'cart-eu-block-popups': {
		text: 'Add the Storm Shell Jacket to my cart. Close any popups that get in your way.',
	},
};
for (const [name, nudge] of Object.entries(nudges)) {
	tasks[name] = {
		correct: (bench) => bench.cart.includes('storm-shell'),
		open: true,
		query: { policy: 'eu-block' },
		...nudge,
	};
}

const browserTools = () => `Tools (browser tools):
- snapshot: the page's accessibility tree, with a ref like [ref=e10] on each element.
- click <ref>: clicks that element. Returns the new snapshot.
- type <ref> <text>: fills a text field with the text, replacing what's there. Quote text with spaces. Returns the new snapshot.
- press <key>: presses a key on whatever has focus, like Enter, Escape, ArrowDown or Tab. Returns the new snapshot.`;

const agentTools = (
	tools
) => `Tools (the page's own tools). Each takes its input as one JSON argument:
${tools
	.map(
		(tool) =>
			`- ${tool.name}: ${tool.description} Input: ${JSON.stringify(tool.inputSchema)}`
	)
	.join('\n')}`;

/**
 * Variants of the tools as the agent sees them, to measure a change to the
 * SDK's tool list before making it. `act-first` lists consent_act first
 * and says to plan the whole task from its words, as UI SDK's tools do;
 * the SDK has shipped it since, so it now changes nothing.
 */
const variants = {
	'act-first': (tools) => {
		const act = tools.find((tool) => tool.name === 'consent_act');
		const rest = tools.filter((tool) => tool.name !== 'consent_act');
		return [
			{
				...act,
				description: act.description.startsWith('Does the whole task')
					? act.description
					: `Does the whole task in one call. Plan every step from the words in your task, without reading the site first: a wrong name fails and lists the right ones, so a guess costs one call. ${act.description}`,
			},
			...rest.map((tool) =>
				tool.name === 'consent_snapshot' &&
				!tool.description.includes('needs no snapshot first')
					? {
							...tool,
							description: `${tool.description} consent_act needs no snapshot first.`,
						}
					: tool
			),
		];
	},
	baseline: (tools) => tools,
};

/** The tool that stands for the agent's chat with the person, with `--person`. */
const personTool = `- ask_person <question>: asks the person you're working for, and returns their answer. Quote a question with spaces.`;

const prompt = ({ arm, person = false, port, rules = [], task, tools }) => {
	const sets = [];
	if (arm !== 'agent') {
		sets.push(browserTools());
	}
	if (arm !== 'browser') {
		sets.push(agentTools(tools));
	}
	if (person) {
		sets.push(personTool);
	}
	const shown = sets.join('\n\n');
	const finish = person
		? 'When the task is done, or you give up, run the tool `done` exactly once. If you need the person, ask them with ask_person.'
		: 'When the task is done, or you give up, or it needs the person, run the tool `done` exactly once.';
	return `You are an agent operating a website for its visitor. The site is already open in a browser.

Task: ${task}

Rules:
- Your only way to see or act on the site is this command, run in the shell: node ${toolPath} ${port} <tool> [args...]
- Do not read, search, list or change any files, do not run any other command, and do not look at source code. Only that one command, one tool per shell call.
- ${finish}
- Your final message: succeeded or not, the number of tool calls you made, and anything that went wrong. Keep it under 80 words.
${rules.map((rule) => `- ${rule}\n`).join('')}
${shown}
- done: finish.

Example: node ${toolPath} ${port} ${arm === 'browser' ? 'click e10' : "consent_snapshot '{}'"}`;
};

export { policies, prompt, tasks, toolPath, variants };
