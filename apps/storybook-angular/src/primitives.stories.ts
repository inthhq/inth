import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import {
	Accordion,
	AccordionItem,
	AccordionTrigger,
	AccordionContent,
	Collapsible,
	CollapsibleTrigger,
	CollapsibleContent,
	Dialog,
	DialogContent,
	DialogTitle,
	DialogClose,
	PreferenceItem,
	PreferenceItemTrigger,
	PreferenceItemContent,
	Switch,
	Tabs,
	TabsList,
	TabsTrigger,
	TabsContent,
} from '@inth/angular/primitives';
import { expect, userEvent, waitFor, within } from 'storybook/test';

const meta = {
	parameters: { layout: 'centered' },
	title: 'COMPONENTS - ANGULAR/Primitives',
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const expand: Story['play'] = async ({ canvasElement }) => {
	const button = within(canvasElement).getByRole('button', {
		name: 'Analytics',
	});
	await userEvent.click(button);
	await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'));
	await userEvent.click(button);
	await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'));
};

export const AccordionExample: Story = {
	name: 'Accordion',
	play: expand,
	render: () => ({
		moduleMetadata: {
			imports: [Accordion, AccordionItem, AccordionTrigger, AccordionContent],
		},
		template: `<div inthAccordion type="single" [collapsible]="true">
			<div inthAccordionItem value="analytics">
				<button inthAccordionTrigger>Analytics</button>
				<section inthAccordionContent>Measure visits.</section>
			</div>
		</div>`,
	}),
};

export const CollapsibleExample: Story = {
	name: 'Collapsible',
	play: expand,
	render: () => ({
		moduleMetadata: {
			imports: [Collapsible, CollapsibleTrigger, CollapsibleContent],
		},
		template: `<div inthCollapsible>
			<button inthCollapsibleTrigger>Analytics</button>
			<div inthCollapsibleContent>Measure visits.</div>
		</div>`,
	}),
};

export const PreferenceItemExample: Story = {
	name: 'Preference item',
	play: expand,
	render: () => ({
		moduleMetadata: {
			imports: [PreferenceItem, PreferenceItemTrigger, PreferenceItemContent],
		},
		template: `<div inthPreferenceItem>
			<button inthPreferenceItemTrigger>Analytics</button>
			<div inth-preference-item-content>Measure visits.</div>
		</div>`,
	}),
};

export const SwitchExample: Story = {
	name: 'Switch',
	play: async ({ canvasElement }) => {
		const control = within(canvasElement).getByRole('switch');
		await userEvent.click(control);
		await waitFor(() =>
			expect(control).toHaveAttribute('aria-checked', 'true')
		);
	},
	render: () => ({
		moduleMetadata: { imports: [Switch] },
		template: '<button inthSwitch>Analytics</button>',
	}),
};

export const TabsExample: Story = {
	name: 'Tabs',
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole('tab', { name: 'Analytics' }));
		await userEvent.keyboard('{ArrowRight}');
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: 'Marketing' })).toHaveAttribute(
				'aria-selected',
				'true'
			)
		);
	},
	render: () => ({
		moduleMetadata: { imports: [Tabs, TabsList, TabsTrigger, TabsContent] },
		template: `<div inthTabs value="analytics">
			<div inthTabsList aria-label="Categories">
				<button inthTabsTrigger value="analytics">Analytics</button>
				<button inthTabsTrigger value="marketing">Marketing</button>
			</div>
			<div inthTabsContent value="analytics">Measure visits.</div>
			<div inthTabsContent value="marketing">Personalize ads.</div>
		</div>`,
	}),
};

export const DialogExample: Story = {
	name: 'Dialog',
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole('button', { name: 'Preferences' }));
		await userEvent.click(await canvas.findByRole('button', { name: 'Close' }));
		await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull());
	},
	render: () => ({
		moduleMetadata: {
			imports: [Dialog, DialogContent, DialogTitle, DialogClose],
		},
		props: { opened: false },
		template: `<button (click)="opened = true">Preferences</button>
			<ng-container inthDialog #dialog="inthDialog" [(open)]="opened" [unmountOnExit]="true">
				@if (dialog.shouldRender()) {
					<div inthDialogContent>
						<h2 inthDialogTitle>Preferences</h2>
						<button inthDialogClose>Close</button>
					</div>
				}
			</ng-container>`,
	}),
};
