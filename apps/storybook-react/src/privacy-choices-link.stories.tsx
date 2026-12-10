import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import { policies } from '@inth/sdk/session';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import {
	ConsentBanner,
	InthProvider,
	NoticeAtCollectionLink,
	PrivacyChoicesLink,
} from '../../../packages/sdk/react/src/index';
import { storybookPolicy } from '../../storybook-consent-policy';
import {
	editableConsentOptions,
	StorybookConsentProvider,
	storybookMode,
} from './storybook-consent-fixtures';

const FooterLayout = ({ children }: { children: React.ReactNode }) => (
	<footer
		style={{
			alignItems: 'center',
			display: 'flex',
			gap: '1rem',
			padding: '1.5rem',
		}}
	>
		<a href="#privacy">Privacy policy</a>
		<a href="#terms">Terms</a>
		{children}
	</footer>
);

const meta = {
	component: PrivacyChoicesLink,
	parameters: {
		layout: 'centered',
	},
	title: 'COMPONENTS - REACT/Core/Privacy Choices Link',
} satisfies Meta<typeof PrivacyChoicesLink>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * California: the policy titles the link after its opt-out right and
 * carries the opt-out icon (`ca-privacy-options`). A click exercises the
 * right, as the persistent link does, and shows its status.
 */
export const YourPrivacyChoices: Story = {
	play: async () => {
		const body = within(document.body);
		const link = await body.findByTestId('privacy-choices-link');
		expect(link.lastChild).toBe(link.querySelector('svg[viewBox="0 0 30 14"]'));
		expect(
			link.querySelector('[data-testid="privacy-choices-icon"]')
		).toBeNull();
		const notice = await body.findByTestId(
			'consent-control-notice-at-collection'
		);
		expect(notice).toHaveTextContent('Notice at Collection');
		expect(notice).toHaveAttribute('data-inth-carrier', 'noticeAtCollection');
		await userEvent.click(link);
		await waitFor(() =>
			expect(body.getByTestId('privacy-choices-link-status')).toHaveTextContent(
				'Request honored'
			)
		);
		// The settings stay closed.
		expect(
			body.queryByTestId('consent-banner-root')?.getAttribute('data-reopened')
		).not.toBe('true');
	},
	render: () => (
		<InthProvider
			options={{
				...editableConsentOptions,
				contract: policies({
					cookie: null,
					indexedDB: null,
					locks: null,
					setTimer: null,
					storage: null,
					transport: createMockV2Transport('US-CA'),
				}),
				persistence: false,
			}}
		>
			<FooterLayout>
				<PrivacyChoicesLink />
			</FooterLayout>
			<ConsentBanner disableAnimation />
		</InthProvider>
	),
};

/**
 * California with Global Privacy Control active (`Sec-GPC: 1`): renders the
 * opt-out link, the Notice at Collection anchor, and the "Opt-Out Request
 * Honored" signal-status output beside them.
 */
export const CaliforniaWithGPC: Story = {
	play: async () => {
		const body = within(document.body);
		await body.findByTestId('privacy-choices-link');
		const notice = await body.findByTestId(
			'consent-control-notice-at-collection'
		);
		expect(notice).toHaveTextContent('Notice at Collection');
		expect(notice).toHaveAttribute('data-inth-carrier', 'noticeAtCollection');
		const signal = await body.findByTestId('consent-control-signal-status');
		expect(signal).toHaveTextContent('Opt-Out Request Honored');
	},
	render: () => (
		<InthProvider
			options={{
				...editableConsentOptions,
				contract: policies({
					cookie: null,
					indexedDB: null,
					locks: null,
					readGpc: () => true,
					setTimer: null,
					storage: null,
					transport: createMockV2Transport('US-CA'),
				}),
				persistence: false,
			}}
		>
			<FooterLayout>
				<PrivacyChoicesLink />
			</FooterLayout>
			<ConsentBanner disableAnimation />
		</InthProvider>
	),
};

/**
 * Standalone `NoticeAtCollectionLink`: mounts the Notice at Collection anchor
 * independently when placed outside `PrivacyChoicesLink`.
 */
export const StandaloneNoticeAtCollection: Story = {
	play: async () => {
		const body = within(document.body);
		const notice = await body.findByTestId(
			'consent-control-notice-at-collection'
		);
		expect(notice).toHaveTextContent('Notice at Collection');
		expect(notice).toHaveAttribute('href', '/privacy#notice');
		expect(notice).toHaveAttribute('data-inth-carrier', 'noticeAtCollection');
	},
	render: () => (
		<InthProvider
			options={{
				...editableConsentOptions,
				contract: policies({
					cookie: null,
					indexedDB: null,
					locks: null,
					setTimer: null,
					storage: null,
					transport: createMockV2Transport('US-CA'),
				}),
				persistence: false,
			}}
		>
			<FooterLayout>
				<NoticeAtCollectionLink href="/privacy#notice" />
			</FooterLayout>
			<ConsentBanner disableAnimation />
		</InthProvider>
	),
};

/**
 * Outside California (`DE`): no right asks for the opt-out icon, so the
 * choicemark leads the link's label instead.
 */
export const OutsideCalifornia: Story = {
	play: async () => {
		const link = await within(document.body).findByTestId(
			'privacy-choices-link'
		);
		expect(link.querySelectorAll('svg')).toHaveLength(1);
		expect(link.firstChild).toBe(
			link.querySelector('[data-testid="privacy-choices-icon"]')
		);
		await userEvent.click(link);
		// The banner reopens with its settings: there is no separate dialog.
		await waitFor(() =>
			expect(
				within(document.body).queryByTestId('consent-banner-root')
			).toHaveAttribute('data-reopened', 'true')
		);
		expect(
			within(document.body).queryByTestId('opt-out-confirmation-root')
		).toBeNull();
	},
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				mode: storybookMode([storybookPolicy]),
				overrides: { country: 'DE' },
			}}
		>
			<FooterLayout>
				<PrivacyChoicesLink />
			</FooterLayout>
			<ConsentBanner disableAnimation />
		</StorybookConsentProvider>
	),
};

/** Exempt policy (`JP`): no settings or rights are owed, so the link stays hidden. */
export const HiddenWhenPolicyOwesNothing: Story = {
	play: async () => {
		await new Promise((resolve) => {
			setTimeout(resolve, 150);
		});
		expect(
			within(document.body).queryByTestId('privacy-choices-link')
		).toBeNull();
	},
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				overrides: { country: 'JP' },
			}}
		>
			<FooterLayout>
				<PrivacyChoicesLink />
			</FooterLayout>
			<ConsentBanner disableAnimation />
		</StorybookConsentProvider>
	),
};
