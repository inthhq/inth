/**
 * The stock `<inth-iab-consent-banner>` under an IAB TCF policy.
 */
import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { DestroyRef, inject } from '@angular/core';
import type { FactoryProvider } from '@angular/core';
import type { InthOptions } from '@inth/angular';
import { ɵIAB_CONSENT_FOLDING_BODY, IABConsentBanner } from '@inth/angular/iab';
import { customizeFlow } from '@inth/conformance/play/iab-consent-banner';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';
import { storybookIABPresentation } from '../../storybook-consent-policy';
import { consentApplication } from './storybook-consent-fixtures';

/** `provideInth()` under the IAB policy, with the vendor list inline. */
const iabApplication = () =>
	consentApplication({
		options: {
			iab: { cmpId: 160, gvl: mockGVL },
			presentation: storybookIABPresentation,
		} as Partial<InthOptions>,
		sessionOptions: { iab: true, territory: 'DE' },
	});

/**
 * A panel chunk that fails to load until the visitor presses Retry, as a
 * connection that came back would.
 */
const panelLoadsOnRetry: FactoryProvider = {
	provide: ɵIAB_CONSENT_FOLDING_BODY,
	useFactory: () => {
		let online = false;
		const onClick = (event: Event) => {
			if (
				event.target instanceof Element &&
				event.target.closest('[data-testid="iab-folding-panel-retry"]')
			) {
				online = true;
			}
		};
		// Capturing, so it runs before the button starts the load.
		document.addEventListener('click', onClick, true);
		inject(DestroyRef).onDestroy(() =>
			document.removeEventListener('click', onClick, true)
		);
		return async () => {
			if (!online) {
				throw new Error('The chunk did not load');
			}
			const { IABFoldingBody } =
				await import('../../../packages/sdk/angular/iab/src/iab-dialog-body');
			return IABFoldingBody;
		};
	},
};

/** Customize, with the panel's chunk unreachable: the message and Retry show. */
const panelLoadError: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(
		await body.findByTestId('iab-consent-banner-customize-button')
	);
	await expect(
		await body.findByTestId('iab-folding-panel-error')
	).toHaveAttribute('role', 'alert');
	await expect(
		await body.findByTestId('iab-folding-panel-retry')
	).toBeInTheDocument();
};

/**
 * Customize, then the Vendors tab with Index Exchange folded open, so one
 * row is compared open and the others closed.
 */
const vendorsTab: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(
		await body.findByTestId('iab-consent-banner-customize-button')
	);
	await userEvent.click(await body.findByTestId('iab-folding-tab-vendors'));
	const row = await body.findByTestId('iab-vendor-10');
	const trigger = within(row).getByRole('button', { expanded: false });
	await userEvent.click(trigger);
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	// Clicking a row near the bottom of the viewport scrolls the panel by an
	// amount that differs between frameworks. Compare it from the top.
	const scrollArea = body.getByRole('tabpanel').parentElement;
	scrollArea?.scrollTo({ top: 0 });
	await waitFor(() => expect(scrollArea).not.toHaveAttribute('data-fade-top'));
};

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	render: () => ({
		applicationConfig: iabApplication(),
		moduleMetadata: {
			imports: [IABConsentBanner],
		},
		template: `<inth-iab-consent-banner />`,
	}),
	title: 'COMPONENTS - ANGULAR/IAB/IAB Consent Banner',
} satisfies Meta;

export default meta;

type Story = StoryObj;

export const Default: Story = {};

export const CustomizeFlow: Story = {
	play: customizeFlow,
};

export const VendorsTab: Story = {
	play: vendorsTab,
};

export const PanelLoadError: Story = {
	play: panelLoadError,
	render: () => {
		const { providers } = iabApplication();
		return {
			applicationConfig: {
				providers: [...providers, panelLoadsOnRetry],
			},
			moduleMetadata: {
				imports: [IABConsentBanner],
			},
			template: `<inth-iab-consent-banner />`,
		};
	},
};
