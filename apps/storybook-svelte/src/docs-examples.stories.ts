import { ConsentBanner } from '@inth/svelte';
import type { Meta, StoryObj } from '@storybook/svelte-vite';
import type { PlayFunction } from 'storybook/internal/types';
import { expect, spyOn, userEvent, waitFor, within } from 'storybook/test';

import DocsExampleStory from './docs-example-story.svelte';
import ConsentActions from './docs-examples/consent-actions.svelte';
import { callbacks } from './docs-examples/consent-callbacks';
import ConsentEvents from './docs-examples/consent-events.svelte';
import ConsentStatus from './docs-examples/consent-status.svelte';
import FloatingTrigger from './docs-examples/floating-trigger.svelte';
import IABSurfaces from './docs-examples/iab-surfaces.svelte';
import { networkBlocker } from './docs-examples/network-blocker';
import OwnPreferences from './docs-examples/own-preferences.svelte';
import PrivacyControls from './docs-examples/privacy-controls.svelte';
import PrivacySettingsPage from './docs-examples/privacy-settings-page.svelte';

/**
 * The component and getter examples the Svelte and SvelteKit docs publish.
 * Each story renders one file from `docs-examples/` with an in-memory policy
 * and no analytics, and checks the behavior the docs describe.
 */
const meta = {
	component: DocsExampleStory,
	parameters: { layout: 'fullscreen' },
	title: 'Docs/Svelte examples',
} satisfies Meta<DocsExampleStory>;

export default meta;
type Story = StoryObj<typeof meta>;

const body = () => within(document.body);

const measurementSwitch = () =>
	// The measurement category is titled Analytics.
	body().findByRole('switch', { name: /analytics/iu });

const acceptBanner: PlayFunction = async () => {
	await userEvent.click(
		await body().findByRole('button', { name: /^accept all$/iu })
	);
	await waitFor(() => {
		expect(body().queryByRole('button', { name: /^accept all$/iu })).toBeNull();
	});
};

/** The trigger reopens the banner with its settings. */
export const FloatingTriggerExample: Story = {
	args: { example: FloatingTrigger },
	play: async () => {
		await userEvent.click(await body().findByTestId('consent-dialog-trigger'));
		const root = await body().findByTestId('consent-banner-root');
		await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
	},
};

/** The widget renders category switches inline. */
export const PrivacySettingsPageExample: Story = {
	args: { example: PrivacySettingsPage },
	play: async () => {
		await expect(await measurementSwitch()).toBeInTheDocument();
		expect(body().getByTestId('consent-widget-root')).toBeInTheDocument();
	},
};

/** Reject records every optional category as denied. */
export const ConsentActionsExample: Story = {
	args: { example: ConsentActions },
	play: async () => {
		await userEvent.click(
			await body().findByRole('button', { name: 'Reject optional' })
		);
		await userEvent.click(
			body().getByRole('button', { name: 'Choose cookies' })
		);
		const measurement = await measurementSwitch();
		await waitFor(() => {
			expect(measurement).toHaveAttribute('aria-checked', 'false');
		});
	},
};

/** A permission and a recorded choice read differently before a choice. */
export const ConsentStatusExample: Story = {
	args: { example: ConsentStatus },
	play: async () => {
		await expect(
			await body().findByTestId('measurement-permission')
		).toHaveTextContent('No');
		expect(body().getByTestId('measurement-choice')).toHaveTextContent(
			'Not chosen'
		);
	},
};

/** Allow analytics records measurement; preferences show it granted. */
export const PrivacyControlsExample: Story = {
	args: { example: PrivacyControls },
	play: async () => {
		await userEvent.click(
			await body().findByRole('button', { name: 'Allow analytics' })
		);
		await userEvent.click(
			body().getByRole('button', { name: 'Privacy settings' })
		);
		const measurement = await measurementSwitch();
		await waitFor(() => {
			expect(measurement).toHaveAttribute('aria-checked', 'true');
		});
	},
};

/** Own markup edits the draft and saves it. */
export const OwnPreferencesExample: Story = {
	args: { example: OwnPreferences },
	play: async () => {
		const marketing = await body().findByRole('checkbox', {
			name: /marketing/iu,
		});
		expect(marketing).not.toBeChecked();
		await userEvent.click(marketing);
		await userEvent.click(
			body().getByRole('button', { name: 'Save preferences' })
		);
		await waitFor(() => {
			expect(
				body().getByRole('checkbox', { name: /marketing/iu })
			).toBeChecked();
		});
	},
};

/** The IAB banner renders for an IAB policy. */
export const IABSurfacesExample: Story = {
	args: { example: IABSurfaces, iab: true },
	play: async () => {
		await expect(
			await body().findByTestId('iab-consent-banner-customize-button')
		).toBeInTheDocument();
	},
};

/** A kernel listener sees the recorded choice. */
export const ConsentEventsExample: Story = {
	args: { example: ConsentEvents, withBanner: true },
	play: async (context) => {
		await acceptBanner(context);
		await waitFor(() => {
			expect(body().getByTestId('last-recorded')).toHaveTextContent(
				'measurement allowed'
			);
		});
	},
};

/** onPermissionsChanged runs for an explicit accept. */
export const CallbacksExample: Story = {
	args: { example: ConsentBanner, options: { callbacks } },
	play: async (context) => {
		const info = spyOn(console, 'info');
		try {
			await acceptBanner(context);
			await waitFor(() => {
				expect(info).toHaveBeenCalledWith(
					'Permissions',
					expect.anything(),
					'->',
					expect.anything()
				);
			});
		} finally {
			info.mockRestore();
		}
	},
};

/** A matching fetch fails with 451 while its category is denied. */
export const NetworkBlockerExample: Story = {
	args: { example: ConsentBanner, options: { networkBlocker } },
	play: async () => {
		await body().findByRole('button', { name: /^accept all$/iu });
		const response = await fetch('https://www.google-analytics.com/g/collect');
		expect(response.status).toBe(451);
	},
};
