import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { App } from '../app';
import type { Sandbox } from '../consent';
import { go, startLive, switchTo } from '../navigation';
import type { HostMessage } from '../navigation';
import { readSettings } from '../settings';
import { Button } from '../ui';

const DetailsRoute = () => {
	const [view, setView] = useState<
		| { kind: 'loading' }
		| { kind: 'ready'; sandbox: Sandbox; generation: number }
		| { kind: 'error'; error: unknown }
	>({ kind: 'loading' });

	useEffect(() => {
		if (new URLSearchParams(window.location.search).get('scheme') === 'dark') {
			document.documentElement.classList.add('dark');
		}

		const onMessage = (event: MessageEvent<Partial<HostMessage>>) => {
			if (event.origin !== window.location.origin) {
				return;
			}
			if (event.data?.type === 'sandbox:scheme') {
				document.documentElement.classList.toggle(
					'dark',
					event.data.scheme === 'dark'
				);
			}
		};
		window.addEventListener('message', onMessage);

		void startLive({
			history: true,
			newVisitor: false,
			render: (sandbox, generation) =>
				setView({ generation, kind: 'ready', sandbox }),
			renderError: (error) => setView({ error, kind: 'error' }),
			settings: readSettings(window.location.search),
		});

		return () => {
			window.removeEventListener('message', onMessage);
		};
	}, []);

	if (view.kind === 'error') {
		return (
			<div
				className="text-text-sub-600 grid min-h-dvh place-content-center gap-3 p-6 text-center text-sm"
				data-testid="setup-error"
				role="alert"
			>
				<p>
					Couldn’t load this setup:{' '}
					{view.error instanceof Error
						? view.error.message
						: String(view.error)}
					.
				</p>
				<div className="flex justify-center gap-2">
					<Button
						data-testid="setup-error-retry"
						onClick={() => {
							void switchTo({
								newVisitor: false,
								settings: readSettings(window.location.search),
							});
						}}
						size="sm"
					>
						Try again
					</Button>
					<Button
						data-testid="setup-error-start-over"
						mode="stroke"
						onClick={() => {
							void go(readSettings(''), { newVisitor: true });
						}}
						size="sm"
						variant="neutral"
					>
						Start over
					</Button>
				</div>
			</div>
		);
	}

	if (view.kind === 'loading') {
		return null;
	}

	return (
		<App
			key={view.generation}
			sandbox={view.sandbox}
		/>
	);
};

export const Route = createFileRoute('/details')({
	component: DetailsRoute,
	ssr: false,
});
