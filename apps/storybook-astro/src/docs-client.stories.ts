import type { Meta, StoryObj } from '@storybook/html-vite';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { callbacks } from './docs-recipes/consent-callbacks';
import ConsentStatus from './docs-recipes/consent-status';
import { renderAstroStory, whenPromptReady } from './render-astro-story';

/**
 * The client API recipes the Astro docs publish: callbacks from a client
 * entrypoint, and a React island that reads consent from the page runtime.
 */
const meta = {
	parameters: { layout: 'fullscreen' },
	title: 'Docs/Client API',
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** Accepting fires `onPermissionsChanged` with updated measurement permission. */
export const Callbacks: Story = {
	play: async () => {
		const changes: CustomEvent[] = [];
		const onChange = (event: Event) => changes.push(event as CustomEvent);
		document.addEventListener('consent:permissions', onChange);
		try {
			await whenPromptReady();
			const body = within(document.body);
			await userEvent.click(
				await body.findByRole('button', { name: /^accept all$/iu })
			);
			await waitFor(() => {
				expect(changes.length).toBeGreaterThan(0);
				expect(changes.at(-1)?.detail.current.measurement).toBe(true);
			});
			const last = changes.at(-1)?.detail;
			expect(last.previous.measurement).toBe(false);
			expect(last.current.measurement).toBe(true);
		} finally {
			document.removeEventListener('consent:permissions', onChange);
		}
	},
	render: () => renderAstroStory('consent-banner--default', { callbacks }),
};

/** A React island follows the page runtime and opens its dialog. */
export const ReactIsland: Story = {
	play: async () => {
		const body = within(document.body);
		const status = await body.findByTestId('measurement-status');
		expect(status).toHaveTextContent('Measurement is not allowed.');
		// The island can render before the prompt takes over the server
		// markup, whose tap replay the story drops with its inline scripts.
		await whenPromptReady();
		await userEvent.click(
			await body.findByRole('button', { name: /^accept all$/iu })
		);
		await waitFor(() => {
			expect(status).toHaveTextContent('Measurement is allowed.');
		});
		await userEvent.click(
			body.getByRole('button', { name: /^change cookie settings$/iu })
		);
		const root = await body.findByTestId('consent-banner-root');
		await waitFor(() => {
			expect(root).toBeVisible();
			expect(root).toHaveAttribute('data-reopened', 'true');
		});
	},
	render: () => {
		const host = renderAstroStory('consent-banner--default');
		const island = document.createElement('div');
		host.append(island);
		// After the page runtime boots, as an Astro island hydrates.
		setTimeout(() => {
			createRoot(island).render(createElement(ConsentStatus));
		}, 0);
		return host;
	},
};
