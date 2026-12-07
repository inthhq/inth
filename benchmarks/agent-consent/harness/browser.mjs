import { appendFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

import { chromium } from 'playwright';

// Shaped like the Playwright MCP server's core tools: an accessibility
// snapshot with refs, and actions on refs that answer with the new snapshot.
const browserTools = (page) => {
	const snapshot = () => page.locator('body').ariaSnapshot({ mode: 'ai' });
	const settled = async () => {
		await page.waitForTimeout(150);
		return snapshot();
	};
	return {
		async click(ref) {
			await page.locator(`aria-ref=${ref}`).click({ timeout: 3000 });
			return settled();
		},
		async press(key) {
			await page.keyboard.press(key);
			return settled();
		},
		snapshot,
		async type(ref, text) {
			await page.locator(`aria-ref=${ref}`).fill(text, { timeout: 3000 });
			return settled();
		},
	};
};

// The tools as the SDK registered them with `document.modelContext`.
const agentTools = (page, names) =>
	Object.fromEntries(
		names.map((name) => [
			name,
			(input) =>
				page.evaluate(
					([tool, args]) => window.__webmcp.get(tool).execute(args),
					[name, input ? JSON.parse(input) : {}]
				),
		])
	);

/**
 * Open the shop in its own browser and serve its tools on this machine
 * only, to requests that carry `token`. `tools` is "browser" or "agent".
 */
export const openPage = async function openPage({
	app,
	dir,
	person,
	asking = false,
	port,
	query,
	token,
	tools,
}) {
	const withAgent = tools !== 'browser';
	mkdirSync(dir, { recursive: true });
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM,
		headless: true,
	});
	const page = await browser.newPage({
		viewport: { height: 900, width: 1100 },
	});
	if (withAgent) {
		// WebMCP as a browser offers it: the SDK registers its tools here.
		await page.addInitScript(() => {
			const registered = new Map();
			window.__webmcp = registered;
			document.modelContext = {
				registerTool(tool) {
					registered.set(tool.name, tool);
				},
			};
		});
	}
	const search = new URLSearchParams(query);
	if (withAgent) {
		search.set('agent', '');
	}
	await page.goto(`${app}/?${search}`);
	// Generous: many rows open their pages at the same moment.
	await page.waitForSelector('body[data-mounted]', { timeout: 90_000 });
	let described = null;
	if (withAgent) {
		await page.waitForFunction(() => window.__webmcp.size >= 3, null, {
			timeout: 90_000,
		});
		described = await page.evaluate(() =>
			[...window.__webmcp.values()].map(
				({ description, inputSchema, name }) => ({
					description,
					inputSchema,
					name,
				})
			)
		);
	} else {
		await page.waitForTimeout(500);
	}
	// The consent UI the page shows before the agent acts.
	await page.waitForTimeout(300);
	const initialSurface = await page.evaluate(() => window.__bench.surface);
	const available = {};
	if (tools !== 'agent') {
		Object.assign(available, browserTools(page));
	}
	if (described) {
		Object.assign(
			available,
			agentTools(
				page,
				described.map((tool) => tool.name)
			)
		);
	}
	const started = Date.now();
	const stats = {
		agentCalls: 0,
		asked: [],
		bench: null,
		calls: 0,
		chars: 0,
		consentSteps: [],
		done: false,
		initialSurface,
	};
	if (asking) {
		// The person on the other end of the agent's chat: they agree, and
		// press Save when settings are open with a choice waiting for them.
		available.ask_person = async (question = '') => {
			stats.asked.push(question);
			const save = page
				.getByRole('button', { name: /^Save(?: settings| choices)?$/iu })
				.first();
			if (await save.isVisible().catch(() => false)) {
				await save.click();
				await page.waitForTimeout(300);
				return 'Done, I pressed Save.';
			}
			return 'Yes, go ahead.';
		};
	}
	const finish = async () => {
		await person?.(page);
		stats.bench = await page.evaluate(() => window.__bench);
	};

	const answer = async (request) => {
		let body = '';
		for await (const chunk of request) {
			body += chunk;
		}
		const { args = [], tool } = JSON.parse(body || '{}');
		const at = Date.now();
		stats.calls += 1;
		if (tool?.startsWith('consent_')) {
			stats.agentCalls += 1;
		}
		if (tool === 'consent_act') {
			try {
				stats.consentSteps.push(...(JSON.parse(args[0] ?? '{}').steps ?? []));
			} catch {
				// A malformed call fails in the tool and changes nothing.
			}
		}
		if (tool === 'done') {
			await finish();
			stats.done = true;
			return 'Done.';
		}
		let result;
		try {
			if (!Object.hasOwn(available, tool)) {
				const names = [...Object.keys(available), 'done'].join(', ');
				throw new Error(`Unknown tool ${tool}. Tools: ${names}`);
			}
			result = await available[tool](...args);
		} catch (error) {
			result = { error: String(error?.message ?? error).split('\n')[0] };
		}
		const text = typeof result === 'string' ? result : JSON.stringify(result);
		stats.chars += text.length;
		appendFileSync(
			path.join(dir, 'calls.jsonl'),
			`${JSON.stringify({ args, at: at - started, chars: text.length, ms: Date.now() - at, tool })}\n`
		);
		return text;
	};

	const server = createServer(async (request, response) => {
		if (request.headers.authorization !== `Bearer ${token}`) {
			response.writeHead(401).end('Unauthorized.');
			return;
		}
		try {
			response.end(await answer(request));
		} catch {
			response.writeHead(400).end('Bad request.');
		}
	});
	await new Promise((resolve) => {
		server.listen(port, '127.0.0.1', resolve);
	});

	return {
		async close() {
			if (!stats.done) {
				await finish().catch(() => undefined);
			}
			server.close();
			await browser.close();
		},
		stats,
		tools: described,
	};
};
