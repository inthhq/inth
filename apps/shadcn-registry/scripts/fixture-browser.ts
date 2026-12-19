/**
 * Builds a fixture project for production, serves it and clicks through
 * the installed items in Chromium. Start with Inth’s folding banner,
 * then exercise the optional shadcn dialog and sheet on their own.
 *
 * Each build targets the local acceptance project, including its path
 * prefix. Verify the project's response as well as the rendered controls.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { V3CommandsResponse } from '@inth/sdk/schema/v3';
import type { Browser, BrowserContext, Locator, Page } from 'playwright';
import { expect } from 'playwright/test';

import type { Framework } from '../src/items';
import { freePort, run, start } from './fixture-process';
import { edit } from './fixture-template';

export interface BrowserFixture {
	dir: string;
	framework: Framework;
	/** The installed `inth-provider.tsx`. */
	provider: string;
	projectUrl: string;
	log: string;
	/** Prefix for failure screenshots. */
	screenshots: string;
}

// English copy from the acceptance project's policy.
export const copy = {
	acceptAll: 'Accept all',
	allowVendor: 'X Pixel',
	bannerTitle: 'Your privacy choices',
	branding: /^Consent by\s*Inth\b/iu,
	close: 'Close',
	customize: 'Customize',
	embed: 'Marketing embed',
	enableMarketing: 'Enable Marketing consent',
	marketing: 'Marketing',
	preferences: 'Privacy settings',
	rejectAll: 'Reject all',
	save: 'Save choices',
	vendors: /View 2 vendors for Marketing/u,
} as const;

const timeout = 15_000;

const step = async (name: string, action: () => Promise<void>) => {
	try {
		await action();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`${name}: ${message}`, { cause: error });
	}
};

const waitForChecked = async (
	name: string,
	control: Locator,
	checked: boolean
) => {
	const deadline = Date.now() + timeout;
	// oxlint-disable-next-line no-await-in-loop -- Polls the switch state.
	while ((await control.isChecked()) !== checked) {
		if (Date.now() > deadline) {
			throw new Error(
				`${name} stayed ${checked ? 'unchecked' : 'checked'} for ${timeout}ms`
			);
		}
		// oxlint-disable-next-line no-await-in-loop -- Polls the switch state.
		await sleep(100);
	}
};

/**
 * Clicks a switch. React Aria puts its input inside a label that takes the
 * pointer, so a visitor clicks the label.
 */
const toggle = async (control: Locator) => {
	const isInput = await control.evaluate(
		(element) => element.tagName === 'INPUT'
	);
	await (
		isInput ? control.locator('xpath=ancestor::label[1]') : control
	).click();
};

/** Waits for the consent cookie, which the server reads on the next request. */
export const waitForConsentCookie = async (context: BrowserContext) => {
	const deadline = Date.now() + timeout;
	// oxlint-disable-next-line no-await-in-loop -- Polls the cookie jar.
	while (!(await context.cookies()).some((cookie) => cookie.name === 'inth')) {
		if (Date.now() > deadline) {
			throw new Error(`no inth cookie after ${timeout}ms`);
		}
		// oxlint-disable-next-line no-await-in-loop -- Polls the cookie jar.
		await sleep(100);
	}
};

/**
 * Whether the server rendered the banner, for a request with the context's
 * cookies. Next.js also serializes the translations into the page, so the
 * title only counts as element text.
 */
const serverRendersBanner = async (context: BrowserContext, url: string) => {
	const response = await context.request.get(url);
	return (await response.text()).includes(`>${copy.bannerTitle}<`);
};

export const elements = (page: Page) => {
	const main = page.getByRole('main');
	const banner = page.getByRole('region', { name: copy.bannerTitle });
	const settings = page.getByRole('region', { name: copy.preferences });
	const panel = banner.or(settings);
	return {
		banner,
		branding: page.getByRole('link', { name: copy.branding }),
		embed: main.getByText(copy.embed),
		gateButton: main.getByRole('button', { name: copy.enableMarketing }),
		marketing: panel.getByRole('switch', { exact: true, name: copy.marketing }),
		settings,
		trigger: page
			.getByRole('toolbar')
			.getByRole('button', { name: 'Open privacy settings' }),
		vendorSwitch: panel.getByRole('switch', { name: copy.allowVendor }),
		vendors: panel.getByRole('button', { name: copy.vendors }),
	};
};

/**
 * The branding link points at the brand it names and the page it was on.
 * The static first paint has no `ref`. Check it after the first interaction.
 */
const checkBranding = async (name: string, link: Locator) => {
	const site = 'https://inth.com';
	const { hostname } = new URL(link.page().url());
	const deadline = Date.now() + timeout;
	for (;;) {
		// oxlint-disable-next-line no-await-in-loop -- Polls the link's href.
		const href = new URL((await link.getAttribute('href')) ?? '');
		if (href.origin === site && href.searchParams.get('ref') === hostname) {
			return;
		}
		if (Date.now() > deadline) {
			throw new Error(`the ${name} branding links to ${href.toString()}`);
		}
		// oxlint-disable-next-line no-await-in-loop -- Polls the link's href.
		await sleep(100);
	}
};

/** Check the viewport and the scrollable preference lists. React Aria's
 * inner dialog lets its footer extend into the modal padding. */
const checkWidth = async (surface: Locator) => {
	const overflow = await surface.evaluate((root) => {
		const scrollers = [root, ...root.querySelectorAll('*')].filter((element) =>
			['auto', 'scroll'].includes(getComputedStyle(element).overflowX)
		);
		return Math.max(
			...[document.documentElement, ...scrollers].map(
				(element) => element.scrollWidth - element.clientWidth
			)
		);
	});
	expect(overflow).toBe(0);
};

/**
 * Presses Escape with focus inside the preferences. Base UI stops the key
 * from propagating there, unlike a press after an outside click.
 */
const pressEscapeInside = async (surface: Locator) => {
	await surface.focus();
	await surface.press('Escape');
	await surface.waitFor({ state: 'hidden' });
};

/** Collects uncaught errors and console errors from every page in the context. */
const watchErrors = (context: BrowserContext): string[] => {
	const errors: string[] = [];
	context.on('page', (page) => {
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('console', (message) => {
			if (message.type() === 'error') {
				errors.push(message.text());
			}
		});
	});
	return errors;
};

type Journey = (
	page: Page,
	url: string,
	fixture: BrowserFixture
) => Promise<void>;

/** A change on screen alone does not prove the intended project recorded it. */
const choose = async (
	fixture: BrowserFixture,
	control: Locator,
	grant: boolean
) => {
	const [response] = await Promise.all([
		control
			.page()
			.waitForResponse(
				(result) =>
					result.request().method() === 'POST' &&
					result.url().split('?')[0] ===
						`${fixture.projectUrl}/v1/consent/commands`
			),
		control.click(),
	]);
	expect(response.status()).toBe(200);
	const { results, state } = (await response.json()) as V3CommandsResponse;
	expect(results.length).toBeGreaterThan(0);
	for (const result of results) {
		expect(result.status).toBe('recorded');
	}
	expect(state.grants.some(({ purpose }) => purpose === 'marketing')).toBe(
		grant
	);
	appendFileSync(fixture.log, `\nTest project recorded Marketing: ${grant}\n`);
};

/** The first HTML has the banner, and once the visitor chooses it doesn't. */
const serverRenderJourney: Journey = async (page, url, fixture) => {
	const context = page.context();
	const ui = elements(page);
	await step('first visit', async () => {
		if (!(await serverRendersBanner(context, url))) {
			throw new Error('the HTML has no banner');
		}
	});
	await step('return visit', async () => {
		await page.goto(url);
		await choose(
			fixture,
			ui.banner.getByRole('button', { name: copy.acceptAll }),
			true
		);
		await ui.banner.waitFor({ state: 'hidden' });
		await waitForConsentCookie(context);
		if (await serverRendersBanner(context, url)) {
			throw new Error('the HTML still has the banner');
		}
	});
};

const bannerJourney: Journey = async (page, url, fixture) => {
	const context = page.context();
	const ui = elements(page);
	const customize = ui.banner.getByRole('button', { name: copy.customize });
	await step('banner shows', async () => {
		await page.goto(url);
		await ui.banner.waitFor();
		await ui.gateButton.waitFor();
		await expect(ui.embed).toHaveCount(0);
		await expect(ui.branding).toHaveAttribute(
			'href',
			/^https:\/\/inth\.com(?:\?|$)/u
		);
		await expect(ui.trigger).toHaveCount(0);
	});
	await step('Customize unfolds choices inside the same banner', async () => {
		await customize.click();
		await ui.marketing.waitFor();
		await checkBranding('banner', ui.branding);
		await checkWidth(ui.banner);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(
			ui.banner.getByText('Always on', { exact: true })
		).toBeVisible();
		await ui.marketing.press('Escape');
		await customize.waitFor();
		await expect(ui.marketing).toBeHidden();
		await customize.click();
		await ui.marketing.waitFor();
	});
	await step('vendor choices open inside the banner', async () => {
		await ui.vendors.click();
		await expect(
			ui.banner.getByRole('link', { name: 'X Pixel privacy policy' })
		).toHaveAttribute('href', 'https://x.com/privacy');
		await waitForChecked('Marketing', ui.marketing, false);
		await waitForChecked('X Pixel', ui.vendorSwitch, false);
		// A single vendor can be allowed while the rest stay off.
		await toggle(ui.vendorSwitch);
		await waitForChecked('X Pixel', ui.vendorSwitch, true);
		await toggle(ui.vendorSwitch);
		await waitForChecked('Marketing', ui.marketing, false);
		await toggle(ui.marketing);
		await waitForChecked('Marketing', ui.marketing, true);
		await waitForChecked('X Pixel', ui.vendorSwitch, true);
		await toggle(ui.vendorSwitch);
		await waitForChecked('X Pixel', ui.vendorSwitch, false);
	});
	await step('banner saves a category and a vendor', async () => {
		await choose(
			fixture,
			ui.banner.getByRole('button', { name: copy.save }),
			true
		);
		await ui.banner.waitFor({ state: 'hidden' });
		await ui.embed.waitFor();
		await waitForConsentCookie(context);
	});
	await step('the toolbar reopens the saved choices after reload', async () => {
		await page.reload();
		await ui.embed.waitFor();
		await ui.trigger.click();
		await ui.settings.waitFor();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await waitForChecked('Marketing', ui.marketing, true);
		await ui.vendors.click();
		await waitForChecked('X Pixel', ui.vendorSwitch, false);
	});
	await step('close discards unsaved changes', async () => {
		await toggle(ui.marketing);
		await waitForChecked('Marketing', ui.marketing, false);
		await ui.settings.getByRole('button', { name: copy.close }).click();
		await ui.settings.waitFor({ state: 'hidden' });
	});
	await step('Escape closes the reopened banner', async () => {
		await ui.trigger.click();
		await ui.settings.waitFor();
		await waitForChecked('Marketing', ui.marketing, true);
		await pressEscapeInside(ui.settings);
	});
	await step('withdrawal reloads the page', async () => {
		await ui.trigger.click();
		await ui.settings.waitFor();
		await waitForChecked('Marketing', ui.marketing, true);
		await toggle(ui.marketing);
		await waitForChecked('Marketing', ui.marketing, false);
		// Wait for reloadOnConsentRevoked before clicking the gate.
		const reloaded = page.waitForEvent('load');
		await choose(
			fixture,
			ui.settings.getByRole('button', { name: copy.save }),
			false
		);
		await reloaded;
		await ui.gateButton.waitFor();
		await ui.embed.waitFor({ state: 'hidden' });
	});
	await step('gate grants Marketing consent', async () => {
		await choose(fixture, ui.gateButton, true);
		await ui.embed.waitFor();
	});
	await step('return visit keeps consent', async () => {
		await page.reload();
		await ui.embed.waitFor();
		if (await ui.banner.isVisible()) {
			throw new Error('the banner showed again');
		}
	});
};

/** First visit: reject from the banner, and the gate stays closed after a reload. */
const rejectJourney: Journey = async (page, url, fixture) => {
	const ui = elements(page);
	await step('banner rejects', async () => {
		await page.goto(url);
		await choose(
			fixture,
			ui.banner.getByRole('button', { name: copy.rejectAll }),
			false
		);
		await ui.banner.waitFor({ state: 'hidden' });
		await ui.gateButton.waitFor();
	});
	await step('return visit keeps the rejection', async () => {
		await page.reload();
		await ui.gateButton.waitFor();
		if (await ui.banner.isVisible()) {
			throw new Error('the banner showed again');
		}
	});
};

/** Optional shadcn containers are for apps with a custom first layer. */
const customJourney: Journey = async (page, url, fixture) => {
	const ui = elements(page);
	const dialog = page.getByRole('dialog', { name: copy.preferences });
	const marketing = dialog.getByRole('switch', { name: copy.marketing });
	await step('the toolbar opens custom settings', async () => {
		await page.setViewportSize({ height: 568, width: 320 });
		await page.goto(url);
		await ui.trigger.click();
		await dialog.waitFor();
		await expect(dialog).toHaveAccessibleDescription(/\S/u, { timeout });
		await expect(dialog.getByText('Always on', { exact: true })).toBeVisible();
		await dialog.getByRole('button', { name: copy.vendors }).click();
		const vendor = dialog.getByRole('switch', { name: copy.allowVendor });
		await toggle(vendor);
		await waitForChecked('X Pixel', vendor, true);
		await checkWidth(dialog);
		await expect(
			dialog.getByRole('button', { name: copy.save })
		).toBeInViewport({ ratio: 1 });
		await toggle(vendor);
		await waitForChecked('Marketing', marketing, false);
		await checkBranding(
			'custom settings',
			dialog.getByRole('link', { name: copy.branding })
		);
	});
	await step('custom settings save a switch', async () => {
		await toggle(marketing);
		await waitForChecked('Marketing', marketing, true);
		await choose(
			fixture,
			dialog.getByRole('button', { name: copy.save }),
			true
		);
		await dialog.waitFor({ state: 'hidden' });
		await ui.embed.waitFor();
	});
	await step('closing settings discards edits', async () => {
		await ui.trigger.click();
		await dialog.waitFor();
		await toggle(marketing);
		await waitForChecked('Marketing', marketing, false);
		await dialog.getByRole('button', { name: copy.close }).click();
		await dialog.waitFor({ state: 'hidden' });
		await ui.trigger.click();
		await dialog.waitFor();
		await waitForChecked('Marketing', marketing, true);
		await pressEscapeInside(dialog);
	});
	await step('outside click closes non-blocking settings', async () => {
		await ui.trigger.click();
		await dialog.waitFor();
		await dialog
			.getByRole('button', { name: copy.close })
			.click({ trial: true });
		await page.mouse.click(5, 5);
		await dialog.waitFor({ state: 'hidden' });
	});
};

/** Runs a journey in a fresh browser context. Returns why it failed. */
const runJourney = async (
	browser: Browser,
	url: string,
	journey: Journey,
	fixture: BrowserFixture,
	label: string
): Promise<string | undefined> => {
	const context = await browser.newContext();
	context.setDefaultTimeout(timeout);
	const errors = watchErrors(context);
	const page = await context.newPage();
	try {
		await journey(page, url, fixture);
		if (errors.length > 0) {
			return `${label}: errors in the browser console:\n  ${errors.join('\n  ')}`;
		}
		return undefined;
	} catch (error) {
		const screenshot = `${fixture.screenshots}-${label}.png`;
		await page.screenshot({ fullPage: true, path: screenshot }).catch(() => {
			// The page may be gone.
		});
		const message = error instanceof Error ? error.message : String(error);
		appendFileSync(fixture.log, `\n${label} failed: ${message}\n`);
		const first = message.split('\n')[0] ?? message;
		const consoleErrors =
			errors.length > 0 ? `\n  console: ${errors.join('\n  console: ')}` : '';
		return `${label}: ${first}. Screenshot: ${screenshot}${consoleErrors}`;
	} finally {
		await context.close();
	}
};

const serve = async (
	fixture: BrowserFixture,
	variant: string,
	check: (url: string) => Promise<string[]>
): Promise<string[]> => {
	const bin = (name: string) =>
		path.join(fixture.dir, 'node_modules/.bin', name);
	const tool = fixture.framework === 'next' ? bin('next') : bin('vite');
	const env = {
		NEXT_PUBLIC_INTH_PROJECT_URL: fixture.projectUrl,
		VITE_INTH_PROJECT_URL: fixture.projectUrl,
	};
	if (!(await run(tool, ['build'], fixture.dir, fixture.log, env))) {
		return [`${variant}: production build failed`];
	}
	const port = await freePort();
	const serveArgs =
		fixture.framework === 'next'
			? ['start', '--port', String(port), '--hostname', '127.0.0.1']
			: [
					'preview',
					'--port',
					String(port),
					'--strictPort',
					'--host',
					'127.0.0.1',
				];
	const url = `http://127.0.0.1:${port}/`;
	const stop = await start(tool, serveArgs, fixture.dir, fixture.log, url, env);
	try {
		return await check(url);
	} finally {
		await stop();
	}
};

/**
 * Exercises the default install and each standalone settings container.
 *
 * @returns Why each failed journey failed. Empty when all passed.
 */
export const checkInBrowser = async (
	fixture: BrowserFixture,
	browser: Browser
): Promise<string[]> => {
	const failures = await serve(fixture, 'banner', async (url) => {
		const results = [
			await runJourney(browser, url, bannerJourney, fixture, 'banner'),
			await runJourney(browser, url, rejectJourney, fixture, 'reject'),
		];
		// The React fixture renders in the browser only.
		if (fixture.framework !== 'react') {
			results.push(
				await runJourney(
					browser,
					url,
					serverRenderJourney,
					fixture,
					'server-render'
				)
			);
		}
		return results.filter((result) => result !== undefined);
	});

	const provider = readFileSync(fixture.provider, 'utf8');
	// A custom app has its own prompt and a persistent settings button.
	for (const variant of ['dialog', 'sheet']) {
		try {
			const component = variant === 'sheet' ? 'ConsentSheet' : 'ConsentDialog';
			edit(fixture.provider, /\bConsentBanner\b/gu, component);
			edit(fixture.provider, '/consent-banner"', `/consent-${variant}"`);
			edit(fixture.provider, 'showWhen="after-consent"', 'showWhen="always"');
			// oxlint-disable-next-line no-await-in-loop -- One build at a time in the same project.
			const problems = await serve(fixture, variant, async (url) => {
				const result = await runJourney(
					browser,
					url,
					customJourney,
					fixture,
					variant
				);
				return result ? [result] : [];
			});
			failures.push(...problems);
		} finally {
			writeFileSync(fixture.provider, provider);
		}
	}
	return failures;
};
