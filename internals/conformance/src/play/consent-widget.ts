import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { PlayFunction } from 'storybook/internal/types';

/**
 * Turns one policy-declared service switch under Marketing off in the draft.
 * The category is granted in these stories, so the nested service switches
 * start on.
 */
export const expandedVendors: PlayFunction = async ({ canvasElement }) => {
	const canvas = within(canvasElement);
	await canvas.findByTestId('consent-widget-accordion');

	const legacyTrigger = canvas.queryByTestId(
		'consent-widget-accordion-trigger-marketing'
	);
	if (legacyTrigger) {
		await userEvent.click(legacyTrigger);
	}

	const serviceSwitch = await waitFor(() => {
		const container =
			canvas.queryByTestId('consent-widget-nested-purpose:marketing') ??
			canvas.queryByTestId('consent-widget-accordion-content-marketing') ??
			canvasElement;
		const el = (container as HTMLElement).querySelector<HTMLElement>(
			'[role="switch"][data-inth-control^="op:"], [data-testid^="consent-widget-switch-op:"]'
		);
		expect(el).not.toBeNull();
		return el as HTMLElement;
	});
	await waitFor(() => {
		expect(serviceSwitch).toHaveAttribute('aria-checked', 'true');
	});
	await userEvent.click(serviceSwitch);
	await waitFor(() => {
		expect(serviceSwitch).toHaveAttribute('aria-checked', 'false');
	});
};

/**
 * Verifies the preference widget renders category rows and stages toggles
 * cleanly in the draft.
 */
export const expandedCategories: PlayFunction = async ({ canvasElement }) => {
	const canvas = within(canvasElement);
	await canvas.findByTestId('consent-widget-accordion');

	const legacyTrigger = canvas.queryByTestId(
		'consent-widget-accordion-trigger-functionality'
	);
	if (legacyTrigger) {
		const analyticsTrigger = await canvas.findByTestId(
			'consent-widget-accordion-trigger-measurement'
		);
		const functionalityContent = await canvas.findByTestId(
			'consent-widget-accordion-content-functionality'
		);
		const analyticsContent = await canvas.findByTestId(
			'consent-widget-accordion-content-measurement'
		);
		await userEvent.click(legacyTrigger);
		await waitFor(() => {
			expect(functionalityContent).toHaveAttribute('data-state', 'open');
			expect(analyticsContent).toHaveAttribute('data-state', 'closed');
		});
		await userEvent.click(analyticsTrigger);
		await waitFor(() => {
			expect(functionalityContent).toHaveAttribute('data-state', 'closed');
			expect(analyticsContent).toHaveAttribute('data-state', 'open');
		});
		return;
	}

	const measurementSwitch = await canvas.findByTestId(
		'consent-widget-switch-purpose:measurement'
	);
	const before = measurementSwitch.getAttribute('aria-checked');
	await userEvent.click(measurementSwitch);
	await waitFor(() => {
		expect(measurementSwitch.getAttribute('aria-checked')).not.toBe(before);
	});
};
