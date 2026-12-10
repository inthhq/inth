/**
 * The frame every docs demo runs in: an in-memory policy for one territory,
 * no storage and no network, so a demo works inside the docs' sandboxed
 * iframe (an opaque origin, where cookies and storage throw) and every
 * reload starts from a first visit.
 */
import { InthProvider } from '@inth/react';
import type { InthProviderOptions } from '@inth/react';
import { policies } from '@inth/sdk/session';
import { createSessionTestingTransport } from '@inth/sdk/testing';
import type { SessionTestingTransportOptions } from '@inth/sdk/testing';
import { StrictMode } from 'react';
import type { ComponentProps, ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

import { Backdrop } from './backdrop';

export interface DemoSetup {
	/** Provider options over the defaults, such as a `theme` */
	options?: Partial<InthProviderOptions>;
	/** The visitor's place: `DE` resolves EU opt-in, `US-CA` California opt-out */
	territory?: 'DE' | 'US-CA';
	/** Languages the policy has wording in, besides English */
	languages?: readonly string[];
	/** Serve the IAB TCF adapter, as an IAB policy does */
	iab?: boolean;
	/** The policy's presentation, such as a bottom Banner container */
	presentation?: SessionTestingTransportOptions['presentation'];
	/** What the Pigeonpost page shows around the demo */
	page?: Omit<ComponentProps<typeof Backdrop>, 'children'>;
}

/** Renders one demo on the Pigeonpost page. */
export function mountDemo(
	Demo: ComponentType,
	{
		options = {},
		territory = 'DE',
		languages = [],
		iab = false,
		presentation,
		page = {},
	}: DemoSetup = {}
): void {
	const root = document.getElementById('root');
	if (!root) {
		throw new Error('The demo page has no #root');
	}
	createRoot(root).render(
		<StrictMode>
			<InthProvider
				options={{
					consentCategories: [
						'necessary',
						'functionality',
						'analytics',
						'experience',
						'marketing',
					],
					contract: policies({
						cookie: null,
						indexedDB: null,
						locks: null,
						setTimer: null,
						storage: null,
						transport: createSessionTestingTransport({
							iab,
							languages: ['en', ...languages],
							presentation,
							territory,
						}),
					}),
					persistence: false,
					webMCP: false,
					...options,
				}}
			>
				<Backdrop {...page}>
					<Demo />
				</Backdrop>
			</InthProvider>
		</StrictMode>
	);
}
