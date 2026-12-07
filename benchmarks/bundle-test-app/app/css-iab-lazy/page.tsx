'use client';

import { benchPolicy } from '@inth/benchmarking/bench-policy';
import { InthProvider } from '@inth/react/provider';
import dynamic from 'next/dynamic';
import { useState } from 'react';

const LazyIABConsentBanner = dynamic(
	async () => {
		const mod = await import('@inth/react/iab');
		return mod.IABConsentBanner;
	},
	{ ssr: false }
);

const CssIabLazyPage = () => {
	const [open, setOpen] = useState(false);

	return (
		<InthProvider
			options={{
				mode: benchPolicy({
					policy: [
						{
							id: 'bench-iab',
							match: { fallback: true, isDefault: true },
							model: 'iab',
							prompt: 'choice',
						},
					],
				}),
			}}
		>
			<main style={{ fontFamily: 'system-ui', padding: '2rem' }}>
				<h1>React Lazy IAB CSS Modules Benchmark</h1>
				<button
					data-testid="open-iab-dialog"
					onClick={() => setOpen(true)}
					type="button"
				>
					Open IAB dialog
				</button>
			</main>
			{open ? <LazyIABConsentBanner /> : null}
		</InthProvider>
	);
};

export default CssIabLazyPage;
