import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import type { Sandbox } from '../consent';
import { startLive, switchTo } from '../navigation';
import type { HostMessage, ReadyMessage } from '../navigation';
import { readSettings } from '../settings';
import { ShowcaseSite } from '../showcase/site';

const RUN_KEY = 'sandbox:run';

const isNewRun = (search: string): boolean => {
	const searchParams = new URLSearchParams(search);
	if (searchParams.get('isolated') === '1') {
		return false;
	}
	if (searchParams.get('keepVisitor') === '1') {
		return false;
	}
	const run = searchParams.get('run') ?? '';
	try {
		return localStorage.getItem(RUN_KEY) !== run;
	} catch {
		return true;
	}
};

const rememberRun = (search: string): void => {
	const searchParams = new URLSearchParams(search);
	if (searchParams.get('isolated') === '1') {
		return;
	}
	try {
		localStorage.setItem(RUN_KEY, searchParams.get('run') ?? '');
	} catch {
		// Ignore restricted storage
	}
};

const FrameRoute = () => {
	const [view, setView] = useState<
		| { kind: 'loading' }
		| { kind: 'ready'; sandbox: Sandbox; generation: number }
		| { kind: 'error'; error: unknown }
	>({ kind: 'loading' });

	useEffect(() => {
		const initialSearch = window.location.search;
		if (new URLSearchParams(initialSearch).get('scheme') === 'dark') {
			document.documentElement.classList.add('dark');
		}

		const tell = (type: ReadyMessage['type'], search: string) => {
			const message: ReadyMessage = {
				run: new URLSearchParams(search).get('run') ?? '',
				type,
			};
			window.parent.postMessage(message, window.location.origin);
		};

		const request = (search: string, keepVisitor = false) => ({
			newVisitor: keepVisitor ? false : isNewRun(search),
			onCommit: () => {
				window.history.replaceState(null, '', `/frame${search}`);
				rememberRun(search);
				tell('sandbox:ready', search);
			},
			onError: () => tell('sandbox:error', search),
			settings: readSettings(search),
		});

		let latestRun = new URLSearchParams(initialSearch).get('run') ?? '';

		const onMessage = (event: MessageEvent<HostMessage>) => {
			if (event.origin !== window.location.origin) {
				return;
			}
			if (event.data?.type === 'sandbox:scheme') {
				document.documentElement.classList.toggle(
					'dark',
					event.data.scheme === 'dark'
				);
				return;
			}
			if (event.data?.type !== 'sandbox:load') {
				return;
			}
			const run = new URLSearchParams(event.data.search).get('run') ?? '';
			if (run === latestRun) {
				return;
			}
			latestRun = run;
			void switchTo(
				request(event.data.search, event.data.keepVisitor === true)
			);
		};

		window.addEventListener('message', onMessage);
		tell('sandbox:listening', initialSearch);

		void startLive({
			...request(initialSearch),
			history: false,
			render: (sandbox, generation) =>
				setView({ generation, kind: 'ready', sandbox }),
			renderError: (error) => setView({ error, kind: 'error' }),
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
				<p>Pick another setup, or start again.</p>
			</div>
		);
	}

	if (view.kind === 'loading') {
		return null;
	}

	return (
		<ShowcaseSite
			key={view.generation}
			sandbox={view.sandbox}
		/>
	);
};

export const Route = createFileRoute('/frame')({
	component: FrameRoute,
	ssr: false,
});
