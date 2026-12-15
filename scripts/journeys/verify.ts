import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { chromium } from 'playwright';
import type { Locator, Page } from 'playwright';

import type { Journey } from './report.ts';

// Observe a full idle-loader cycle (up to 1s) before claiming a tag stayed blocked.
const observationMs = 1250;

export const verify = async function verify(
	url: string,
	projectUrl: string,
	journey: Pick<Journey, 'step' | 'screenshots' | 'decisions'>,
	dir: string
) {
	const { step, screenshots } = journey;
	const origins = await step('isolation', () => {
		const allowed = new Set<string>();
		for (const value of [url, projectUrl]) {
			const target = new URL(value);
			assert.ok(
				target.protocol === 'http:' &&
					target.hostname === '127.0.0.1' &&
					target.port &&
					!target.username &&
					!target.password,
				'Expected local journey endpoints'
			);
			allowed.add(target.origin);
		}
		return allowed;
	});
	const browser = await step('browser', () => chromium.launch());
	let page: Page | undefined;
	const capture = async (name: string) => {
		if (!page) {
			return;
		}
		await page.screenshot({ path: join(dir, name), timeout: 5000 });
		screenshots.push(name);
	};
	const unexpected = new Set<string>();
	const fresh = async () => {
		const context = await browser.newContext({
			extraHTTPHeaders: { 'x-vercel-ip-country': 'DE' },
			serviceWorkers: 'block',
		});
		context.setDefaultTimeout(8000);
		let requests = 0;
		await context.route('**/*', (route) => {
			const target = new URL(route.request().url());
			if (origins.has(target.origin)) {
				return route.continue();
			}
			if (
				target.hostname.endsWith('.posthog.com') &&
				target.pathname.endsWith('/array.js')
			) {
				requests += 1;
				return route.fulfill({
					body: 'window.journeyTag = true;',
					contentType: 'application/javascript',
				});
			}
			unexpected.add(target.origin);
			return route.abort();
		});
		const tab = await context.newPage();
		page = tab;
		const accept = tab.getByRole('button', { name: /^accept all$/iu });
		const reject = tab.getByRole('button', {
			name: /^reject (?:all|optional)$/iu,
		});
		const privacy = tab
			.getByText(/^(?:privacy settings|your privacy choices)$/iu)
			.first();
		const analytics = tab
			.getByRole('switch', { name: /analytics|measurement/iu })
			.or(tab.getByRole('checkbox', { name: /analytics|measurement/iu }))
			.first();
		const checkGate = async (allowed: boolean) => {
			if (allowed) {
				await tab.waitForFunction(
					() =>
						(window as Window & { journeyTag?: boolean }).journeyTag === true
				);
			}
			assert.equal(
				requests > 0,
				allowed,
				`Unexpected analytics script request count: ${requests}`
			);
			assert.deepEqual([...unexpected], [], 'Unexpected external requests');
		};
		const choose = async (control: Locator, allowed: boolean) => {
			await checkGate(false);
			const [response] = await Promise.all([
				tab.waitForResponse(
					(r) =>
						r.url().split('?')[0] === `${projectUrl}/v1/consent/commands` &&
						r.request().method() === 'POST'
				),
				control.click(),
			]);
			assert.equal(response.status(), 200, 'Local consent command failed');
			const { results, state } = await response.json();
			assert.ok(
				results.length &&
					results.every((r: { status: string }) => r.status === 'recorded'),
				'Decision was not recorded'
			);
			assert.equal(
				state.grants.some(
					(g: { purpose: string }) => g.purpose === 'analytics'
				),
				allowed,
				'Wrong recorded analytics choice'
			);
			await control.waitFor({ state: 'hidden' });
			if (!allowed) {
				await delay(observationMs);
			}
			await checkGate(allowed);
		};
		const reload = async (choice: string, allowed: boolean) => {
			requests = 0;
			await tab.reload();
			await privacy.waitFor();
			await delay(observationMs);
			assert.equal(
				await accept.isVisible(),
				false,
				'Banner returned after reload'
			);
			await privacy.click();
			await analytics.waitFor();
			assert.equal(
				await analytics.isChecked(),
				allowed,
				'Analytics preference changed on reload'
			);
			await checkGate(allowed);
			journey.decisions.push({
				analytics: allowed,
				choice,
				tagRequests: requests,
			});
		};
		await tab.goto(url);
		await accept.waitFor();
		await reject.waitFor();
		await delay(observationMs);
		await checkGate(false);
		return { accept, analytics, choose, reject, reload, tab };
	};
	try {
		const first = await step('banner', async () => {
			const visitor = await fresh();
			await capture('banner.png');
			return visitor;
		});
		await step('accept', async () => {
			await first.choose(first.accept, true);
			await first.reload('accept', true);
			await capture('accepted.png');
			await first.tab.context().close();
			page = undefined;
		});
		const second = await step('reject', async () => {
			const visitor = await fresh();
			await visitor.choose(visitor.reject, false);
			await visitor.reload('reject', false);
			await capture('rejected.png');
			return visitor;
		});
		await step('preferences', async () => {
			await second.analytics.click();
			await second.choose(
				second.tab.getByRole('button', {
					name: /^save(?: choices| preferences)?$/iu,
				}),
				true
			);
			await second.reload('preferences', true);
			await capture('preferences.png');
			await second.tab.context().close();
			page = undefined;
			assert.deepEqual([...unexpected], [], 'Unexpected external requests');
		});
	} catch (error) {
		await capture('failure.png').catch(() => undefined);
		throw error;
	} finally {
		await browser.close();
	}
};
