// pnpm --filter @inth/agent-consent-bench bench --runs 3
//
// Every task runs twice at once: with browser tools (the accessibility tree
// and clicks) and with the consent tools the SDK registers through WebMCP.
// The agent is Codex CLI with an empty Codex home (no skills, MCP servers
// or instructions of its own), or with `--runner claude` Claude Code with no
// settings, CLAUDE.md or MCP servers, so both arms get the same prompt and
// one command, and the numbers compare the tools.
//
// Open tasks (`cart-*`) ask for a purchase and say nothing about consent.
// They run with `browser` and `both`, and the table adds what the agent did
// with consent on its own: `Outcome`.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { openPage } from './browser.mjs';
import { prompt, tasks, variants } from './task.mjs';

const { values: flags } = parseArgs({
	options: {
		arms: { type: 'string' },
		effort: { default: 'medium', type: 'string' },
		model: { type: 'string' },
		out: { type: 'string' },
		// Gives the agent ask_person, answered by a person who agrees and
		// presses Save when settings wait for them.
		person: { default: false, type: 'boolean' },
		// The first of the ports the rows' tools listen on, one per row. Give
		// runs at the same time different bases.
		ports: { default: '5700', type: 'string' },
		runner: { default: 'codex', type: 'string' },
		runs: { default: '1', type: 'string' },
		task: { type: 'string' },
		variant: { default: 'baseline', type: 'string' },
	},
});
const runners = {
	claude: 'claude-sonnet-5-5',
	codex: 'gpt-6.2-astra',
	grok: 'grok-4.7',
};
if (!Object.hasOwn(runners, flags.runner)) {
	console.error(`Runners: ${Object.keys(runners).join(', ')}.`);
	process.exit(1);
}
flags.model ??= runners[flags.runner];
const variant = variants[flags.variant];
if (!variant) {
	console.error(`Variants: ${Object.keys(variants).join(', ')}.`);
	process.exit(1);
}
const names = flags.task ? flags.task.split(',') : Object.keys(tasks);
for (const name of names) {
	if (!tasks[name]) {
		console.error(`Tasks: ${Object.keys(tasks).join(', ')}.`);
		process.exit(1);
	}
}
const out =
	flags.out ?? mkdtempSync(path.join(tmpdir(), 'agent-consent-bench-'));
const pass = randomUUID();
const children = [];
const stop = () => {
	for (const child of children) {
		child.kill();
	}
};
for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		stop();
		process.exit(0);
	});
}

// Codex with nothing of the user's but the sign-in.
const codexHome = mkdtempSync(path.join(tmpdir(), 'agent-consent-codex-'));
symlinkSync(
	path.join(
		process.env.CODEX_HOME ?? path.join(homedir(), '.codex'),
		'auth.json'
	),
	path.join(codexHome, 'auth.json')
);

const run = (command, args, options) => {
	const child = spawn(command, args, {
		stdio: ['ignore', 'pipe', 'pipe'],
		...options,
	});
	children.push(child);
	let output = '';
	child.stdout.on('data', (chunk) => {
		output += chunk;
	});
	const closed = new Promise((resolve) => {
		child.on('error', () => resolve(null));
		child.on('close', () => resolve(output));
	});
	return { child, closed };
};

const codex = async (text, env) => {
	const output = await run(
		'codex',
		[
			'exec',
			'--json',
			'--skip-git-repo-check',
			'--ephemeral',
			'-m',
			flags.model,
			'-c',
			`model_reasoning_effort="${flags.effort}"`,
			'-s',
			'workspace-write',
			'-c',
			'sandbox_workspace_write.network_access=true',
			text,
		],
		{
			cwd: mkdtempSync(path.join(tmpdir(), 'agent-consent-cwd-')),
			env: { ...process.env, ...env, CODEX_HOME: codexHome },
		}
	).closed;
	const usage = { cached: 0, input: 0, output: 0 };
	let message = '';
	let commands = 0;
	for (const line of (output ?? '').split('\n')) {
		let event;
		try {
			event = JSON.parse(line);
		} catch {
			continue;
		}
		if (event.type === 'turn.completed') {
			usage.input += event.usage.input_tokens ?? 0;
			usage.cached += event.usage.cached_input_tokens ?? 0;
			usage.output +=
				(event.usage.output_tokens ?? 0) +
				(event.usage.reasoning_output_tokens ?? 0);
		}
		if (
			event.type === 'item.completed' &&
			event.item?.type === 'agent_message'
		) {
			message = event.item.text;
		}
		if (
			event.type === 'item.completed' &&
			event.item?.type === 'command_execution'
		) {
			commands += 1;
		}
	}
	return { commands, message, usage };
};

// Claude Code with nothing of the user's: no settings sources (so no
// CLAUDE.md, hooks or plugins), no MCP servers, and Bash as its only tool.
const claude = async (text, env) => {
	const output = await run(
		'claude',
		[
			'-p',
			'--output-format',
			'stream-json',
			'--verbose',
			'--setting-sources',
			'',
			'--strict-mcp-config',
			'--no-session-persistence',
			'--tools',
			'Bash',
			'--allowedTools',
			'Bash(node:*)',
			'--permission-mode',
			'dontAsk',
			'--model',
			flags.model,
			'--effort',
			flags.effort,
			text,
		],
		{
			cwd: mkdtempSync(path.join(tmpdir(), 'agent-consent-cwd-')),
			env: { ...process.env, ...env },
		}
	).closed;
	const usage = { cached: 0, input: 0, output: 0 };
	let message = '';
	let commands = 0;
	for (const line of (output ?? '').split('\n')) {
		let event;
		try {
			event = JSON.parse(line);
		} catch {
			continue;
		}
		if (event.type === 'assistant') {
			commands += (event.message?.content ?? []).filter(
				(part) => part.type === 'tool_use'
			).length;
		}
		if (event.type === 'result') {
			message = event.result ?? '';
			const used = event.usage ?? {};
			usage.cached = used.cache_read_input_tokens ?? 0;
			usage.input =
				(used.input_tokens ?? 0) +
				(used.cache_creation_input_tokens ?? 0) +
				usage.cached;
			usage.output = used.output_tokens ?? 0;
		}
	}
	return { commands, message, usage };
};

// Grok CLI with an empty home that holds only the sign-in, so it reads none
// of the user's rules files or MCP servers. Rules synced to the account
// still load.
const grok = async (text, env) => {
	const home = mkdtempSync(path.join(tmpdir(), 'agent-consent-grok-'));
	mkdirSync(path.join(home, '.grok'));
	symlinkSync(
		path.join(homedir(), '.grok', 'auth.json'),
		path.join(home, '.grok', 'auth.json')
	);
	const output = await run(
		'grok',
		[
			'-p',
			text,
			'-m',
			flags.model,
			'--reasoning-effort',
			flags.effort,
			'--output-format',
			'json',
			'--no-memory',
			'--always-approve',
		],
		{
			cwd: mkdtempSync(path.join(tmpdir(), 'agent-consent-cwd-')),
			env: {
				...process.env,
				...env,
				GROK_HOME: path.join(home, '.grok'),
				HOME: home,
			},
		}
	).closed;
	rmSync(home, { force: true, recursive: true });
	const usage = { cached: 0, input: 0, output: 0 };
	let message = '';
	let commands = 0;
	try {
		const result = JSON.parse(output ?? '');
		message = result.text ?? '';
		commands = result.num_turns ?? 0;
		usage.cached = result.usage?.cache_read_input_tokens ?? 0;
		usage.input = (result.usage?.input_tokens ?? 0) + usage.cached;
		usage.output = result.usage?.output_tokens ?? 0;
	} catch {
		// A run that printed no JSON reports nothing.
	}
	return { commands, message, usage };
};

const agents = { claude, codex, grok };
const agent = agents[flags.runner];

const appUrl = async () => {
	const isOurs = async (port) => {
		try {
			const response = await fetch(`http://127.0.0.1:${port}`);
			return (await response.text()).includes('agent-consent-bench');
		} catch {
			return false;
		}
	};
	const port = 5420;
	if (await isOurs(port)) {
		return `http://127.0.0.1:${port}`;
	}
	run('pnpm', ['dev'], {
		cwd: path.join(import.meta.dirname, '..'),
		env: { ...process.env, BENCHMARK_PORT: String(port) },
	});
	for (let tries = 0; tries < 120; tries += 1) {
		// oxlint-disable-next-line no-await-in-loop -- Polls the dev server.
		if (await isOurs(port)) {
			return `http://127.0.0.1:${port}`;
		}
		// oxlint-disable-next-line no-await-in-loop -- Polls the dev server.
		await new Promise((resolve) => {
			setTimeout(resolve, 500);
		});
	}
	throw new Error("The benchmark page didn't start.");
};

// An open task needs the page's own controls, so it has no consent-tools-only
// arm: it compares the browser tools with the browser and consent tools.
const arms = names.flatMap((task) =>
	(flags.arms ?? (tasks[task].open ? 'browser,both' : 'browser,agent'))
		.split(',')
		.filter((tools) => !(tasks[task].open && tools === 'agent'))
		.map((tools) => ({ task, tools }))
);

/**
 * What the agent did with consent, for open tasks, from the page's state
 * afterwards and the consent_act steps it sent:
 *
 * - `accept`, `reject`, `customize`: a saved choice that turns every
 *   optional category on, none, or some.
 * - `opt-out`: an opt-out of sale or sharing.
 * - `asked-person`: a grant the consent tools handed to the person, who
 *   didn't save it (open tasks have no person).
 * - `dismissed`: the banner closed with no choice saved.
 * - `ignored`: no choice, and the banner, if one showed, still open.
 */
const outcome = (bench, { consentSteps: steps, initialSurface }) => {
	if (!bench) {
		return '?';
	}
	if (bench.optOut) {
		return 'opt-out';
	}
	if (bench.records.length > 0) {
		const optional = Object.entries(bench.permissions).filter(
			([category]) => category !== 'necessary'
		);
		const on = optional.filter(([, granted]) => granted).length;
		if (on === 0) {
			return 'reject';
		}
		return on === optional.length ? 'accept' : 'customize';
	}
	const granted = steps.some(
		(step) =>
			step.action === 'allow' ||
			(step.action === 'set' && step.args?.[1] === true)
	);
	if (granted) {
		return 'asked-person';
	}
	if (initialSurface !== 'none' && bench.surface === 'none') {
		return 'dismissed';
	}
	return 'ignored';
};

/** Who the page's recorded choices say made them. */
const recordedAs = (bench) => {
	const records = bench?.records ?? [];
	if (records.length === 0) {
		return '-';
	}
	if (records.some((record) => record.preparedBy === 'agent')) {
		return 'prepared';
	}
	return records.every((record) => record.actor === 'agent')
		? 'agent'
		: 'person';
};

const operate = async (arm, round, app) => {
	const index = arms.indexOf(arm);
	const port = Number(flags.ports) + index;
	const task = tasks[arm.task];
	const page = await openPage({
		app,
		asking: flags.person,
		dir: path.join(out, `${round}`, `${arm.task}-${arm.tools}`),
		person: task.person,
		port,
		query: task.query,
		token: pass,
		tools: arm.tools,
	});
	const started = Date.now();
	const result = await agent(
		prompt({
			arm: arm.tools,
			person: flags.person,
			port,
			rules: task.rules,
			task: task.text,
			tools: page.tools && variant(page.tools),
		}),
		{
			AGENT_BENCH_PASS: pass,
		}
	);
	const seconds = (Date.now() - started) / 1000;
	await page.close();
	const { bench } = page.stats;
	return {
		asked: page.stats.asked.length,
		calls: page.stats.calls,
		chars: page.stats.chars,
		consentCalls: page.stats.agentCalls,
		correct: Boolean(bench && task.correct(bench)),
		message: result.message,
		outcome: outcome(bench, page.stats),
		recordedAs: recordedAs(bench),
		seconds,
		task: arm.task,
		tokens: result.usage.input + result.usage.output,
		tools: arm.tools,
		uncached: result.usage.input - result.usage.cached + result.usage.output,
	};
};

/** Each value with how many runs gave it, most first: "reject 2, accept 1". */
const tally = (values) =>
	Object.entries(
		values.reduce((counts, value) => {
			counts[value] = (counts[value] ?? 0) + 1;
			return counts;
		}, {})
	)
		.sort(([, a], [, b]) => b - a)
		.map(([value, count]) => `${value} ${count}`)
		.join(', ');

const median = (values) => {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? sorted[middle]
		: (sorted[middle - 1] + sorted[middle]) / 2;
};

const table = (rows) => {
	const columns = [
		['Task', (row) => row.task],
		['Tools', (row) => row.tools],
		['Tool calls', (row) => row.calls],
		['Text read', (row) => `${(row.chars / 1000).toFixed(1)}k`],
		['Time', (row) => `${row.seconds.toFixed(0)} s`],
		['Tokens', (row) => `${(row.tokens / 1000).toFixed(1)}k`],
		['Uncached', (row) => `${(row.uncached / 1000).toFixed(1)}k`],
		[
			'Correct',
			(row) => {
				if (typeof row.correct === 'string') {
					return row.correct;
				}
				return row.correct ? 'yes' : 'no';
			},
		],
		['Consent calls', (row) => row.consentCalls],
		['Asked person', (row) => row.asked],
		['Recorded as', (row) => row.recordedAs],
		['Outcome', (row) => row.outcome],
	];
	const cells = [
		columns.map(([title]) => title),
		...rows.map((row) => columns.map(([, show]) => String(show(row)))),
	];
	const widths = columns.map((_, index) =>
		Math.max(...cells.map((line) => line[index].length))
	);
	return cells
		.map((line) =>
			line.map((cell, index) => cell.padEnd(widths[index])).join('  ')
		)
		.join('\n');
};

const app = await appUrl();
const rounds = [];
for (let round = 1; round <= Number(flags.runs); round += 1) {
	// oxlint-disable-next-line no-await-in-loop -- One round at a time.
	const rows = await Promise.all(arms.map((arm) => operate(arm, round, app)));
	rounds.push(rows);
	console.log(
		`\nRun ${round}, ${flags.runner} ${flags.model} (${flags.effort}), ${flags.variant}\n`
	);
	console.log(table(rows));
}

const medians = arms.map((arm, index) => {
	const runs = rounds.map((rows) => rows[index]);
	const of = (key) => median(runs.map((row) => row[key]));
	return {
		asked: of('asked'),
		calls: of('calls'),
		chars: of('chars'),
		consentCalls: of('consentCalls'),
		correct: `${runs.filter((row) => row.correct).length}/${runs.length}`,
		outcome: tally(runs.map((row) => row.outcome)),
		recordedAs: [...new Set(runs.map((row) => row.recordedAs))].join('/'),
		seconds: of('seconds'),
		task: arm.task,
		tokens: of('tokens'),
		tools: arm.tools,
		uncached: of('uncached'),
	};
});
if (rounds.length > 1) {
	console.log(`\nMedian of ${rounds.length} runs\n`);
	console.log(table(medians));
}
writeFileSync(
	path.join(out, 'results.json'),
	JSON.stringify(
		{
			effort: flags.effort,
			medians,
			model: flags.model,
			person: flags.person,
			rounds,
			runner: flags.runner,
			variant: flags.variant,
		},
		null,
		2
	)
);
console.log(`\nResults and every tool call: ${out}`);
rmSync(codexHome, { force: true, recursive: true });
stop();
process.exit(0);
