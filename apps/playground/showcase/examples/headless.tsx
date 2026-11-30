'use client';

import { ConsentBanner, InthProvider } from '@inth/react';
import {
	useBannerCopy,
	useConsentLabels,
	useHeadlessConsentUI,
} from '@inth/react/headless';
import { testing } from '@inth/react/testing';
import type { ReactNode } from 'react';

/** Your markup. Inth decides when it shows and which actions it offers. */
const CookiePill = () => {
	const { banner, performAction, openDialog } = useHeadlessConsentUI();
	const { title } = useBannerCopy();
	const labels = useConsentLabels();

	if (!banner.isVisible) {
		return null;
	}

	return (
		<section
			aria-label={title}
			className="fixed inset-x-0 bottom-6 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-3 rounded-full bg-zinc-900 py-2 pr-2 pl-5 text-sm text-zinc-100 shadow-xl ring-1 ring-white/10 dark:bg-zinc-100 dark:text-zinc-900"
		>
			<span>🍪 We use cookies to improve your visit.</span>
			<button
				type="button"
				onClick={openDialog}
				className="underline underline-offset-4 opacity-80 hover:opacity-100"
			>
				Preferences
			</button>
			{banner.orderedActions
				.filter((action) => action !== 'customize')
				.map((action) => (
					<button
						key={action}
						type="button"
						onClick={() => performAction(action)}
						className="rounded-full bg-white/10 px-4 py-1.5 font-medium hover:bg-white/20 dark:bg-zinc-900/10 dark:hover:bg-zinc-900/20"
					>
						{labels.actions[action]}
					</button>
				))}
		</section>
	);
};

const Example = ({ children }: { children?: ReactNode }) => (
	<InthProvider
		options={{
			consentCategories: [
				'necessary',
				'functionality',
				'measurement',
				'experience',
				'marketing',
			],
			mode: testing(),
			// @hide-next-line
			storageConfig: { storageKey: 'showcase-headless' },
		}}
	>
		{children}
		<CookiePill />
		{/* No stock prompt; Preferences reopens the stock banner. */}
		<ConsentBanner showPrompt={false} />
	</InthProvider>
);

export default Example;
