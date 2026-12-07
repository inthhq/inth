'use client';

import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { claimOptOutConfirmationHost } from '@inth/sdk/surface-actions';
import { useEffect } from 'react';
import type { ComponentType } from 'react';

import type {
	OptOutConfirmationCompoundComponent,
	OptOutConfirmationProps,
} from './components/opt-out-confirmation';
import type {
	ConsentWidgetCompoundComponent,
	ConsentWidgetProps,
} from './components/preferences';
import { PARTS_SHEETS } from './components/shared/parts-sheets';
import { preloadSurfaceSheets } from './components/shared/surface-styles';
import { useOptOutConfirmationOpen } from './hooks/use-opt-out';
import { useKernel } from './use-kernel';
import { createDeferredModule } from './utils/create-deferred-module';

type AnyComponent = ComponentType<Record<string, unknown>>;

// Vite derives chunk names from these paths. Keep them neutral so URL filters
// do not block the UI. Each module is shared by its default and compound exports.
const widgetModule = createDeferredModule(() =>
	importChunk(
		() => import('./components/preferences'),
		(module) =>
			typeof module.ConsentWidget === 'function' ? module : undefined
	)
);
const optOutConfirmationModule = createDeferredModule(async () => {
	void preloadSurfaceSheets(PARTS_SHEETS);
	return await importChunk(
		() => import('./components/opt-out-confirmation'),
		(module) =>
			typeof module.OptOutConfirmation === 'function' ? module : undefined
	);
});
const lazyWidgetExport = (name: string) =>
	widgetModule.component(
		(module) => (module as Record<string, unknown>)[name] as AnyComponent
	);
const lazyOptOutConfirmationExport = (name: string) =>
	optOutConfirmationModule.component(
		(module) => (module as Record<string, unknown>)[name] as AnyComponent
	);

const LazyConsentWidgetComponent = widgetModule.component(
	(module) => module.ConsentWidget
);
/** The opt-out confirmation's view, which the dialog shows embedded. @internal */
export const OptOutConfirmationView = optOutConfirmationModule.component(
	(module) => module.OptOutConfirmation
);

const LazyOptOutConfirmation = (props: OptOutConfirmationProps) => {
	const kernel = useKernel();
	const confirmationOpen = useOptOutConfirmationOpen();
	// Claim the host from the first render, not once the lazy view loads, so
	// a banner or dialog never adopts the confirmation this one shows.
	useEffect(() => {
		if (props.embedded) {
			return;
		}
		return claimOptOutConfirmationHost(kernel, Symbol('OptOutConfirmation'));
	}, [kernel, props.embedded]);
	if (props.open !== true && !confirmationOpen) {
		return null;
	}
	return <OptOutConfirmationView {...props} />;
};

const LazyConsentWidget = (props: ConsentWidgetProps) => (
	<LazyConsentWidgetComponent {...props} />
);

const withLazyProperties = function withLazyProperties<T extends AnyComponent>(
	component: T,
	names: readonly string[],
	factory: (name: string) => AnyComponent
): T {
	const cache: Record<string, AnyComponent> = {};
	for (const name of names) {
		Object.defineProperty(component, name, {
			configurable: true,
			enumerable: true,
			get() {
				cache[name] ??= factory(name);
				return cache[name];
			},
		});
	}
	return component;
};

export const ConsentWidget = withLazyProperties(
	LazyConsentWidget,
	[
		'AccordionTrigger',
		'AccordionTriggerInner',
		'AccordionContent',
		'AccordionArrow',
		'Accordion',
		'Switch',
		'AccordionItems',
		'AccordionItem',
		'VendorList',
		'Root',
		'AcceptAllButton',
		'CustomizeButton',
		'SaveButton',
		'RejectButton',
		'PolicyActions',
		'Footer',
		'FooterSubGroup',
	],
	lazyWidgetExport
) as ConsentWidgetCompoundComponent;

export const OptOutConfirmation = withLazyProperties(
	LazyOptOutConfirmation,
	[
		'Card',
		'Description',
		'DoneButton',
		'Footer',
		'Header',
		'Overlay',
		'PreferencesLink',
		'Root',
		'Status',
		'Title',
	],
	lazyOptOutConfirmationExport
) as OptOutConfirmationCompoundComponent;
