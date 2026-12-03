import { ComponentHarness, HarnessPredicate } from '@angular/cdk/testing';
import type { BaseHarnessFilters } from '@angular/cdk/testing';

import { clickAction } from './click-action';
import { SwitchHarness } from './switch-harness';
import type { SwitchHarnessFilters } from './switch-harness';

/** A tab of the folding IAB preference centre. */
export type IABConsentBannerTab = 'purposes' | 'vendors';

/** Filters for {@link IABConsentBannerHarness} instances. */
export interface IABConsentBannerHarnessFilters extends BaseHarnessFilters {
	/** Only a banner whose heading matches. */
	title?: string | RegExp;
}

/** The tab panel that shows. */
const VISIBLE_PANEL = '[role="tabpanel"]:not([hidden])';

/**
 * Drives `<inth-iab-consent-banner>`, the folding IAB TCF 2.4 consent surface.
 *
 * The banner renders in place as a Card, Banner or Drawer, so both
 * `TestbedHarnessEnvironment.loader(fixture)` and
 * `TestbedHarnessEnvironment.documentRootLoader(fixture)` find it. It renders
 * once the Global Vendor List is loaded and the resolved policy uses the `iab`
 * model (or when reopened via `setActiveUI('dialog')`), and exists only while
 * it shows. The IAB code and the vendor list load in the background, and
 * `fixture.whenStable()` does not wait for them: poll `getHarnessOrNull` until
 * the banner appears, for example with Vitest's `vi.waitFor`.
 *
 * Customize expands the Purposes and Vendors preference centre in place:
 * `openPreferences()` expands to the Purposes tab, `openVendors()` expands to
 * the Vendors tab, `selectTab()` switches tabs, `getSwitches()` queries
 * switches on the visible tab, `save()` records custom choices, and `close()`
 * dismisses reopened preferences without saving.
 *
 * @example
 * ```ts
 * const loader = TestbedHarnessEnvironment.documentRootLoader(fixture);
 * const banner = await vi.waitFor(async () => {
 *   const found = await loader.getHarnessOrNull(IABConsentBannerHarness);
 *   expect(found).not.toBeNull();
 *   return found!;
 * });
 * await banner.openPreferences();
 * const [storage] = await banner.getSwitches({
 *   label: 'Store and/or access information on a device',
 * });
 * await storage.check();
 * await banner.save();
 * ```
 */
export class IABConsentBannerHarness extends ComponentHarness {
	/** Matches the banner's root. */
	static hostSelector = '[data-testid="iab-consent-banner-root"]';

	/** A predicate for a banner that matches `options`. */
	static with(
		options: IABConsentBannerHarnessFilters = {}
	): HarnessPredicate<IABConsentBannerHarness> {
		return new HarnessPredicate(IABConsentBannerHarness, options).addOption(
			'title',
			options.title,
			(harness, title) =>
				HarnessPredicate.stringMatches(harness.getTitle(), title)
		);
	}

	readonly #title = this.locatorFor(
		'[data-testid="iab-consent-banner-header"] h2'
	);
	readonly #description = this.locatorFor(
		'[data-testid="iab-consent-banner-header"] p'
	);
	readonly #purposes = this.locatorForAll(
		'[data-testid="iab-consent-banner-header"] li'
	);
	readonly #partners = this.locatorFor(
		'[data-testid="iab-consent-banner-partners-link"]'
	);
	readonly #selectedTab = this.locatorForOptional(
		'[role="tab"][aria-selected="true"]'
	);
	readonly #save = this.locatorForOptional(
		'[data-testid="iab-consent-dialog-save-button"]'
	);
	readonly #close = this.locatorForOptional(
		'[data-testid="iab-consent-banner-close-button"]'
	);

	#action(action: string) {
		return this.locatorForOptional(
			`[data-testid="iab-consent-banner-${action}-button"]`
		)();
	}

	/** The heading text. */
	async getTitle(): Promise<string> {
		return (await this.#title()).text();
	}

	/** The description, with the partner count link in it. */
	async getDescription(): Promise<string> {
		return (await this.#description()).text();
	}

	/**
	 * The purposes and stacks the banner lists in its Layer-1 preview, in order.
	 * When the list is cut short, the last entry is the "+N more" button.
	 */
	async getPurposes(): Promise<string[]> {
		const items = await this.#purposes();
		return Promise.all(items.map((item) => item.text()));
	}

	/** Whether the banner blocks the page with a modal backdrop. */
	async isBlocking(): Promise<boolean> {
		const host = await this.host();
		return (await host.getAttribute('data-blocking')) === 'true';
	}

	/**
	 * The container and where it sits, such as `card-start`,
	 * `banner-bottom` or `drawer-end`.
	 */
	async getPlacement(): Promise<string | null> {
		const host = await this.host();
		return host.getAttribute('data-placement');
	}

	/** Whether the preference tabs are expanded inside the banner. */
	async isExpanded(): Promise<boolean> {
		const host = await this.host();
		return (await host.getAttribute('data-expanded')) === 'true';
	}

	/** Whether the banner is showing reopened preferences (`activeUI === 'dialog'`). */
	async isReopened(): Promise<boolean> {
		const host = await this.host();
		return (await host.getAttribute('data-reopened')) === 'true';
	}

	/** The tab that shows when expanded: `'purposes'` or `'vendors'`. */
	async getSelectedTab(): Promise<IABConsentBannerTab | null> {
		const tab = await this.#selectedTab();
		if (!tab) {
			return null;
		}
		const testId = await tab.getAttribute('data-testid');
		if (testId === 'iab-folding-tab-purposes') {
			return 'purposes';
		}
		if (testId === 'iab-folding-tab-vendors') {
			return 'vendors';
		}
		return (await tab.getAttribute('value')) as IABConsentBannerTab | null;
	}

	/** Switch tabs inside the expanded preference centre. */
	async selectTab(tab: IABConsentBannerTab): Promise<void> {
		const trigger = await this.locatorFor(
			`[data-testid="iab-folding-tab-${tab}"]`
		)();
		await trigger.click();
	}

	/**
	 * The switches on the tab that shows, such as one per purpose or vendor.
	 *
	 * @param filters - Label and state filters.
	 */
	getSwitches(filters: SwitchHarnessFilters = {}): Promise<SwitchHarness[]> {
		return this.locatorForAll(
			SwitchHarness.with({ ...filters, ancestor: VISIBLE_PANEL })
		)();
	}

	/** Click Accept all: consents to every purpose and vendor. */
	async acceptAll(): Promise<void> {
		await clickAction(await this.#action('accept'), 'IAB banner', 'accept');
	}

	/** Click Reject all: refuses every purpose and vendor that needs consent. */
	async rejectAll(): Promise<void> {
		await clickAction(await this.#action('reject'), 'IAB banner', 'reject');
	}

	/**
	 * Click Customize: unfolds the preference centre on the purposes tab
	 * without recording a choice. Does nothing when already expanded.
	 */
	async openPreferences(): Promise<void> {
		if (await this.isExpanded()) {
			return;
		}
		await clickAction(
			await this.#action('customize'),
			'IAB banner',
			'customize'
		);
	}

	/**
	 * Click the partner count link: unfolds the preference centre on the
	 * vendors tab without recording a choice.
	 */
	async openVendors(): Promise<void> {
		await (await this.#partners()).click();
	}

	/** Click Save in the expanded options: records the switches as they are. */
	async save(): Promise<void> {
		await clickAction(await this.#save(), 'IAB banner', 'save');
	}

	/**
	 * Close reopened preferences without recording a choice, via its × button.
	 *
	 * @throws {Error} When the banner has no close button.
	 */
	async close(): Promise<void> {
		const button = await this.#close();
		if (!button) {
			throw new Error('The IAB banner has no close button.');
		}
		await button.click();
	}
}
