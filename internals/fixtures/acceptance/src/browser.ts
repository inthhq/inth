import type {
	Browser,
	BrowserContext,
	BrowserContextOptions,
	Page,
} from 'playwright';
import { expect } from 'vite-plus/test';

export interface Requests {
	posthog: number;
	xPixel: number;
	youtube: number;
	initFailures: number;
	unexpected: string[];
}

// Retain the SDK call record across the reload triggered by consent revocation.
const posthogStub = `
window.posthog = {
  __loaded: true,
  init() {}, capture() {}, identify() {}, reset() {},
  opt_in_capturing() { sessionStorage.setItem('__examplePosthogConsent', 'granted'); },
  opt_out_capturing() { sessionStorage.setItem('__examplePosthogConsent', 'denied'); },
  get_explicit_consent_status() { return sessionStorage.getItem('__examplePosthogConsent'); }
};`;

export const openBrowserContext = async function openBrowserContext(
	browser: Browser,
	baseURL: string,
	projectUrl: string,
	failInit = false,
	options: BrowserContextOptions = {}
): Promise<{
	context: BrowserContext;
	page: Page;
	pageErrors: string[];
	requests: Requests;
}> {
	const context = await browser.newContext({
		...options,
		baseURL,
		extraHTTPHeaders: {
			'x-vercel-ip-country': 'DE',
			...options.extraHTTPHeaders,
		},
	});
	context.setDefaultTimeout(10_000);
	await context.tracing.start({
		screenshots: true,
		snapshots: true,
		sources: true,
	});
	const requests: Requests = {
		initFailures: 0,
		posthog: 0,
		unexpected: [],
		xPixel: 0,
		youtube: 0,
	};
	const localOrigins = new Set([
		new URL(baseURL).origin,
		new URL(projectUrl).origin,
	]);
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (failInit && /\/(?:init|manifest)$/u.test(url.pathname)) {
			requests.initFailures += 1;
			await route.fulfill({
				body: '{"error":"Fixture unavailable"}',
				contentType: 'application/json',
				status: 503,
			});
			return;
		}
		if (localOrigins.has(url.origin)) {
			await route.continue();
			return;
		}
		if (
			url.hostname === 'posthog.com' ||
			(!url.hostname.startsWith('.') && url.hostname.endsWith('.posthog.com'))
		) {
			if (url.pathname.endsWith('/array.js')) {
				requests.posthog += 1;
			}
			await route.fulfill({
				body: posthogStub,
				contentType: 'application/javascript',
			});
			return;
		}
		if (url.hostname === 'static.ads-twitter.com') {
			requests.xPixel += 1;
			await route.fulfill({
				body: 'window.twq = window.twq || function() {};',
				contentType: 'application/javascript',
			});
			return;
		}
		if (url.hostname === 'www.youtube-nocookie.com') {
			requests.youtube += 1;
			await route.fulfill({
				body: '<!doctype html><title>Local video fixture</title><p>Video fixture</p>',
				contentType: 'text/html',
			});
			return;
		}
		if (url.hostname === 'cdn.shopify.com') {
			// The Shopify starter's scripts and product images. Empty scripts
			// keep Shopify's analytics from loading.
			await route.fulfill(
				url.pathname.endsWith('.js')
					? { body: '', contentType: 'application/javascript' }
					: { status: 204 }
			);
			return;
		}
		// No vendor collection endpoint or remote font escapes the harness.
		requests.unexpected.push(url.toString());
		await route.abort();
	});
	const page = await context.newPage();
	const pageErrors: string[] = [];
	page.on('pageerror', (error) => {
		pageErrors.push(error.message);
	});
	return { context, page, pageErrors, requests };
};

/**
 * Hold every script the app serves until `release()`, as a slow phone
 * would before its bundles arrive. Inline scripts in the HTML still run.
 */
export const holdAppScripts = async function holdAppScripts(
	context: BrowserContext,
	baseURL: string
): Promise<{ held: () => number; release: () => void }> {
	const { origin } = new URL(baseURL);
	let release: () => void = () => undefined;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let held = 0;
	await context.route('**/*', async (route) => {
		const request = route.request();
		if (
			request.resourceType() === 'script' &&
			new URL(request.url()).origin === origin
		) {
			held += 1;
			await gate;
		}
		await route.fallback();
	});
	return { held: () => held, release: () => release() };
};

export const acceptButton = (page: Page) =>
	page.getByRole('button', { name: /^accept all$/iu }).first();
export const rejectButton = (page: Page) =>
	page
		.getByRole('button', { name: /^(?:reject all|reject optional)$/iu })
		.first();
export const saveButton = (page: Page) =>
	page
		.getByTestId('consent-banner-save-button')
		.or(page.getByTestId('consent-dialog-save-button'))
		.or(
			page.getByRole('button', {
				name: /^(?:save|save preferences|save choices)$/iu,
			})
		)
		.first();
// An iframe that has a `src`. Plain HTML keeps the element in the page and
// gives it a `src` only once the category is allowed.
export const video = (page: Page) =>
	page.locator('iframe[title="YouTube video"][src]');

/** The persistent control that reopens the preference dialog. */
export const privacySettings = (page: Page) =>
	page
		.getByRole('button', {
			name: /^(?:privacy settings|your privacy choices)$/iu,
		})
		.or(
			page.getByRole('link', {
				name: /^(?:privacy settings|your privacy choices)$/iu,
			})
		)
		.first();

/**
 * Waits until Inth has started in the page. Server HTML shows controls such
 * as Privacy settings before the framework hydrates, and a click on one
 * then does nothing. Every framework adapter starts its runtime after
 * mount, and starting installs the `window.__inthDebug` object. The
 * script-tag build replaces the array a page may queue calls on with its
 * API at `window.inth`.
 * `@inth/sdk` from npm installs no global; its pages are not hydrated,
 * so callers skip this wait there.
 */
export const waitForConsentRuntime = async function waitForConsentRuntime(
	page: Page
): Promise<void> {
	await page.waitForFunction(() => {
		const globals = window as { __inthDebug?: unknown; inth?: unknown };
		return [globals.__inthDebug, globals.inth].some(
			(value) =>
				typeof value === 'object' && value !== null && !Array.isArray(value)
		);
	});
};

/**
 * Opens the preference dialog from the Privacy settings control.
 *
 * @param waitForRuntime - Wait for {@link waitForConsentRuntime} first.
 * Pass `false` for `@inth/sdk` from npm, which installs no global.
 */
export const openPreferences = async function openPreferences(
	page: Page,
	waitForRuntime = true
): Promise<void> {
	if (waitForRuntime) {
		await waitForConsentRuntime(page);
	}
	await privacySettings(page).click();
	await expect.poll(() => saveButton(page).isVisible()).toBe(true);
};

/**
 * Leaves the preference surface without changing anything. The stock surface
 * keeps Save disabled until a switch moves (EU-01), so close or Escape closes
 * it there. A custom dialog on the headless runtime may keep Save enabled;
 * saving it unchanged records the same choice.
 */
export const closePreferences = async function closePreferences(
	page: Page
): Promise<void> {
	const save = saveButton(page);
	const reopened = page.locator(
		'[data-testid="consent-banner-root"][data-reopened="true"]'
	);
	const close = page.getByTestId('consent-banner-close').first();
	if (await save.isEnabled()) {
		await save.click();
	} else if (await close.isVisible()) {
		await close.click();
	} else {
		await page.keyboard.press('Escape');
	}
	await expect
		.poll(async () => (await save.isVisible()) || (await reopened.isVisible()))
		.toBe(false);
};

const categoryLabelPattern = (category: string): RegExp =>
	category.toLowerCase() === 'measurement'
		? /(?:measurement|analytics)/iu
		: new RegExp(category, 'iu');

export const categoryControl = (page: Page, category: string) => {
	const id = category.toLowerCase();
	const name = categoryLabelPattern(category);
	return page
		.getByTestId(`consent-dialog-category-switch-${id}`)
		.or(page.getByTestId(`consent-banner-category-switch-${id}`))
		.or(page.getByTestId(`consent-widget-switch-purpose:${id}`))
		.or(page.getByRole('checkbox', { name }))
		.or(page.getByRole('switch', { name }))
		.first();
};

export const setCategory = async function setCategory(
	page: Page,
	category: string,
	checked: boolean
): Promise<void> {
	const control = categoryControl(page, category);
	await expect.poll(() => control.isVisible()).toBe(true);
	if ((await control.isChecked()) !== checked) {
		await control.click();
	}
	await expect.poll(() => control.isChecked()).toBe(checked);
};

/** One vendor's switch under a category in the preference surface. */
export const vendorSwitch = (page: Page, category: string, vendor: string) =>
	page
		.getByTestId(`consent-banner-vendor-switch-${category}-${vendor}`)
		.or(page.getByTestId(`consent-dialog-vendor-switch-${category}-${vendor}`))
		.first();

/**
 * Open one category's vendor table in the preference surface, where its
 * vendor switches sit.
 */
export const expandCategory = async function expandCategory(
	page: Page,
	category: string
): Promise<void> {
	const trigger = page
		.getByTestId(`consent-banner-vendor-trigger-${category}`)
		.or(page.getByTestId(`consent-dialog-vendor-trigger-${category}`))
		.first();
	const table = page
		.getByTestId(`consent-banner-vendor-table-${category}`)
		.or(page.getByTestId(`consent-dialog-vendor-table-${category}`))
		.first();
	await expect.poll(() => trigger.isVisible()).toBe(true);
	if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
		await trigger.click();
	}
	await expect.poll(() => table.isVisible()).toBe(true);
};

/** Turn one vendor on or off in the preference dialog's draft. */
export const setVendor = async function setVendor(
	page: Page,
	category: string,
	vendor: string,
	checked: boolean
): Promise<void> {
	await expandCategory(page, category);
	const control = vendorSwitch(page, category, vendor);
	await expect.poll(() => control.isEnabled()).toBe(true);
	if ((await control.getAttribute('aria-checked')) !== String(checked)) {
		await control.click();
	}
	await expect
		.poll(() => control.getAttribute('aria-checked'))
		.toBe(String(checked));
};

export const expectNoTracking = async function expectNoTracking(
	page: Page,
	requests: Requests
): Promise<void> {
	// Observe a short settled interval as well as the DOM. A visible banner alone
	// cannot detect an SDK inserted unconditionally by an example's bootstrap.
	await page.waitForTimeout(300);
	expect(requests.posthog).toBe(0);
	expect(requests.xPixel).toBe(0);
	expect(requests.youtube).toBe(0);
	expect(await video(page).count()).toBe(0);
	expect(requests.unexpected).toEqual([]);
};

/**
 * Page init script: record every transition and animation that runs on the
 * consent banner or dialog, including inside a shadow root.
 *
 * Runs in the page, so it takes nothing from this module's scope.
 */
export const recordConsentMotion = function recordConsentMotion(): void {
	const parts =
		'[data-testid^="consent-banner"], [data-testid^="consent-dialog"]:not([data-testid^="consent-dialog-trigger"])';
	const record: string[] = [];
	const seen = new WeakSet<Animation>();
	Object.assign(window, { __inthMotion: record });
	const scan = () => {
		for (const animation of document.getAnimations()) {
			if (seen.has(animation)) {
				continue;
			}
			seen.add(animation);
			const target =
				animation.effect instanceof KeyframeEffect
					? animation.effect.target
					: null;
			if (!(target && (target.closest(parts) ?? target.querySelector(parts)))) {
				continue;
			}
			const name =
				'transitionProperty' in animation
					? String(animation.transitionProperty)
					: String((animation as CSSAnimation).animationName);
			const part =
				target.closest('[data-testid]')?.getAttribute('data-testid') ??
				target.className.toString();
			record.push(`${part}: ${name}`);
		}
		requestAnimationFrame(scan);
	};
	requestAnimationFrame(scan);
};

/** What {@link recordConsentMotion} recorded so far. */
export const readConsentMotion = (page: Page): Promise<string[]> =>
	page.evaluate(
		() => (window as unknown as { __inthMotion?: string[] }).__inthMotion ?? []
	);
