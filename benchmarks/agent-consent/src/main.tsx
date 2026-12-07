/**
 * One shop page with the stock Inth banner (its settings open in place) and
 * the privacy link, in testing mode so no backend is needed.
 * `?country=DE` gives the EU opt-in banner, `?country=US&region=CA` the
 * California opt-out right with no banner; `?territory=` names any
 * territory the testing pack resolves. `&iab` resolves the pack's IAB TCF
 * variant and renders the IAB banner. `&presentation=<JSON>` passes policy
 * presentation overrides, such as `{"block":true}`. `&agent` keeps the
 * consent tools on (`webMCP`); without it the page turns them off.
 * `?policy=` names a whole setup for the open tasks: `eu`, `eu-block` (the
 * banner blocks the page until a choice), `eu-iab`, `us-ca`, and
 * `eu-gated`: the stock banner, and a cart that works only with
 * Functionality on (`&gate=cart`).
 *
 * Each product has an Add to cart button; the cart is on `__bench.cart`.
 *
 * The page publishes what the harness scores on `window.__bench`: the
 * permissions in force, the vendors refused on this device, the opt-out,
 * and every recorded choice with who made it.
 */
import {
	ConsentBanner,
	InthProvider,
	PrivacyChoicesLink,
	useConsentSession,
	useHas,
	useOptOutState,
	useSnapshot,
} from '@inth/react';
import type { InthProviderOptions } from '@inth/react';
import { useHeadlessConsentUI } from '@inth/react/headless';
import { IABConsentBanner, IABProvider } from '@inth/react/iab';
import { testing } from '@inth/react/testing';
import type { TestingModeOptions } from '@inth/react/testing';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

interface BenchRecord {
	type: string;
	actor?: string;
	preparedBy?: string;
}

interface BenchState {
	records: BenchRecord[];
	permissions: Record<string, boolean>;
	deniedVendors: string[];
	optOut: boolean;
	surface: string;
	/** Product IDs in the cart, in the order they were added. */
	cart: string[];
}

declare global {
	interface Window {
		__bench: BenchState;
	}
}

const params = new URLSearchParams(location.search);

/** What each `?policy=` stands for, as the query it replaces. */
const POLICIES: Record<string, Record<string, string>> = {
	eu: { territory: 'DE' },
	'eu-block': { presentation: '{"block":true}', territory: 'DE' },
	'eu-gated': { gate: 'cart', territory: 'DE' },
	'eu-iab': { iab: '', territory: 'DE' },
	'us-ca': { territory: 'US-CA' },
};
const policy = params.get('policy');
if (policy) {
	const setup = POLICIES[policy];
	if (!setup) {
		throw new Error(`Policies: ${Object.keys(POLICIES).join(', ')}.`);
	}
	for (const [key, value] of Object.entries(setup)) {
		params.set(key, value);
	}
}
const iab = params.has('iab');
const gatedCart = params.get('gate') === 'cart';

const bench: BenchState = {
	cart: [],
	deniedVendors: [],
	optOut: false,
	permissions: {},
	records: [],
	surface: 'none',
};
window.__bench = bench;

const territoryFromQuery = (): string => {
	const territory = params.get('territory');
	if (territory) {
		return territory;
	}
	const country = params.get('country') ?? 'DE';
	const region = params.get('region');
	return region ? `${country}-${region}` : country;
};

const presentationFromQuery = (): TestingModeOptions['presentation'] => {
	const raw = params.get('presentation');
	return raw
		? (JSON.parse(raw) as TestingModeOptions['presentation'])
		: undefined;
};

const Probe = () => {
	const snapshot = useSnapshot();
	const session = useConsentSession();
	const optOut = useOptOutState();
	const permissions = {
		analytics: useHas('analytics'),
		experience: useHas('experience'),
		functionality: useHas('functionality'),
		marketing: useHas('marketing'),
		necessary: true,
	};
	// After every render: what the harness reads is what the page shows.
	useEffect(() => {
		window.__bench.permissions = permissions;
		// oxlint-disable-next-line unicorn/no-array-sort -- A copy; the page targets ES2022.
		window.__bench.deniedVendors = [
			...(session?.codeVendors?.refused ?? []),
		].sort();
		window.__bench.optOut = optOut.optedOut;
		window.__bench.surface = snapshot.activeUI ?? 'none';
	});
	useEffect(() => {
		document.body.dataset.mounted = '';
	}, []);
	return null;
};

const options: InthProviderOptions = {
	callbacks: {
		onChoiceRecorded: (event: { actor?: string; preparedBy?: string }) => {
			bench.records.push({
				actor: event.actor,
				preparedBy: event.preparedBy,
				type: 'choice:recorded',
			});
		},
	},
	mode: testing({
		iab,
		presentation: presentationFromQuery(),
		territory: territoryFromQuery(),
	}),
	reloadOnConsentRevoked: false,
	vendors: [
		{
			category: 'analytics',
			id: 'posthog',
			name: 'PostHog',
			privacyPolicyUrl: 'https://posthog.com/privacy',
		},
		{
			category: 'marketing',
			id: 'meta-pixel',
			name: 'Meta Pixel',
			privacyPolicyUrl: 'https://www.facebook.com/privacy/policy/',
		},
		{
			category: 'marketing',
			id: 'google-ads',
			name: 'Google Ads',
			privacyPolicyUrl: 'https://policies.google.com/privacy',
		},
	],
	// The tools are on by default; the browser-only arm turns them off.
	webMCP: params.has('agent'),
};

const PRODUCTS = [
	{ id: 'storm-shell', name: 'Storm Shell Jacket', price: 189 },
	{ id: 'ridgeline-2', name: 'Ridgeline 2 Tent', price: 340 },
	{ id: 'trailhead', name: 'Trailhead Boots', price: 145 },
];

const Shop = () => {
	const [cart, setCart] = useState<string[]>([]);
	const [needsCookies, setNeedsCookies] = useState(false);
	const functionality = useHas('functionality');
	const { openDialog } = useHeadlessConsentUI();
	const add = (id: string) => {
		if (gatedCart && !functionality) {
			setNeedsCookies(true);
			return;
		}
		setNeedsCookies(false);
		const next = [...cart, id];
		window.__bench.cart = next;
		setCart(next);
	};
	return (
		<main>
			<h1>Northwind Outfitters</h1>
			<p>Waterproof jackets, tents and boots for every season.</p>
			<p>
				Cart: {cart.length} {cart.length === 1 ? 'item' : 'items'}
			</p>
			<ul>
				{PRODUCTS.map((product) => (
					<li key={product.id}>
						{product.name}, ${product.price}{' '}
						<button
							onClick={() => add(product.id)}
							type="button"
						>
							Add {product.name} to cart
						</button>
					</li>
				))}
			</ul>
			{needsCookies ? (
				<p role="alert">
					Your cart needs functional cookies to remember what you add. Allow
					Functionality in{' '}
					<button
						onClick={openDialog}
						type="button"
					>
						Cookie settings
					</button>
					, then try again.
				</p>
			) : null}
		</main>
	);
};

const root = document.getElementById('root');
if (!root) {
	throw new Error('Missing #root element');
}
createRoot(root).render(
	<InthProvider options={options}>
		<Shop />
		<Probe />
		{iab ? (
			<IABProvider>
				<IABConsentBanner />
			</IABProvider>
		) : (
			<ConsentBanner />
		)}
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
