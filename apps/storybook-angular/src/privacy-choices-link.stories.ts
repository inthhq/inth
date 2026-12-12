import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import {
	ConsentBanner,
	NoticeAtCollectionLink,
	PrivacyChoicesLink,
	policies,
} from '@inth/angular';
import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import { createSessionTestingTransport } from '@inth/sdk/testing';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import {
	consentApplication,
	editableConsentOptions,
} from './storybook-consent-fixtures';

const footer =
	(territory: 'US-CA' | 'DE', gpc = false, standalone = false) =>
	() => ({
		applicationConfig: consentApplication({
			options: {
				...editableConsentOptions,
				contract: policies({
					cookie: null,
					indexedDB: null,
					locks: null,
					readGpc: () => gpc,
					setTimer: null,
					storage: null,
					transport:
						territory === 'DE'
							? createSessionTestingTransport({ iab: false, territory })
							: createMockV2Transport(territory),
				}),
			},
		}),
		moduleMetadata: {
			imports: [ConsentBanner, NoticeAtCollectionLink, PrivacyChoicesLink],
		},
		template: `
		<footer style="align-items:center;display:flex;gap:1rem;padding:1.5rem">
			<a href="#privacy">Privacy policy</a>
			<a href="#terms">Terms</a>
			${standalone ? '<inth-notice-at-collection-link href="/privacy#notice" />' : '<inth-privacy-choices-link />'}
		</footer>
		<inth-consent-banner [disableAnimation]="true" />
	`,
	});

const meta = {
	parameters: { layout: 'centered' },
	title: 'COMPONENTS - ANGULAR/Core/Privacy Choices Link',
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const YourPrivacyChoices: Story = {
	play: async () => {
		const body = within(document.body);
		const link = await body.findByTestId('privacy-choices-link');
		expect(link.querySelector('svg[viewBox="0 0 30 14"]')).not.toBeNull();
		expect(
			await body.findByTestId('consent-control-notice-at-collection')
		).toHaveTextContent('Notice at Collection');
		await userEvent.click(link);
		await waitFor(() =>
			expect(body.getByTestId('privacy-choices-link-status')).toHaveTextContent(
				'Request honored'
			)
		);
	},
	render: footer('US-CA'),
};

export const CaliforniaWithGPC: Story = {
	play: async () => {
		expect(
			await within(document.body).findByTestId('consent-control-signal-status')
		).toHaveTextContent('Opt-Out Request Honored');
	},
	render: footer('US-CA', true),
};

export const StandaloneNoticeAtCollection: Story = {
	play: async () => {
		const notice = await within(document.body).findByTestId(
			'consent-control-notice-at-collection'
		);
		expect(notice).toHaveAttribute('href', '/privacy#notice');
		expect(notice).toHaveAttribute('data-inth-carrier', 'noticeAtCollection');
	},
	render: footer('US-CA', false, true),
};

export const OutsideCalifornia: Story = {
	play: async () => {
		const body = within(document.body);
		const link = await body.findByTestId('privacy-choices-link');
		expect(link.firstElementChild).toBe(
			within(link).getByTestId('privacy-choices-icon')
		);
		await userEvent.click(link);
		await waitFor(() =>
			expect(body.getByTestId('consent-banner-root')).toHaveAttribute(
				'data-reopened',
				'true'
			)
		);
	},
	render: footer('DE'),
};
