import {
	ConsentBanner,
	ConsentDialog,
	ConsentDialogTrigger,
	InthProvider,
	PrivacyChoicesLink,
} from '@inth/react';
import {
	ConsentSessionProvider,
	useSessionSurface,
} from '@inth/react/headless';
import { useEffect, useState } from 'react';

import type { Sandbox } from './consent';
import { DebugPanel } from './debug-panel';
import { Demos } from './demos';
import { backendURLFor, SCENARIOS } from './scenarios';
import type { ScenarioId } from './scenarios';

/** Re-renders whenever the kernel or the session publishes. */
export const useSandboxTick = function useSandboxTick(
	sandbox: Sandbox
): number {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const bump = () => setTick((value) => value + 1);
		const offKernel = sandbox.kernel.subscribe(bump);
		const offSession = sandbox.session.subscribe(bump);
		return () => {
			offKernel();
			offSession();
		};
	}, [sandbox]);
	return tick;
};

/** Clears everything the session stored in this browser: record, outbox, cookie and epoch. */
const forgetBrowser = async function forgetBrowser(): Promise<void> {
	localStorage.clear();
	sessionStorage.clear();
	for (const cookie of document.cookie.split(';')) {
		const name = cookie.split('=')[0]?.trim();
		if (name) {
			document.cookie = `${name}=; Max-Age=0; path=/`;
		}
	}
	const databases = await indexedDB.databases();
	await Promise.all(
		databases.map(
			({ name }) =>
				new Promise<void>((resolve) => {
					if (!name) {
						resolve();
						return;
					}
					const request = indexedDB.deleteDatabase(name);
					request.onsuccess = () => resolve();
					request.onerror = () => resolve();
					// The session still holds a connection; deletion finishes on reload.
					request.onblocked = () => resolve();
				})
		)
	);
};

const post = (url: string) => fetch(url, { method: 'POST' });

/**
 * The mock backend holds one visitor per scenario, so a fresh browser (a
 * new subject) starts that scenario's backend over too.
 */
const startOver = async function startOver(id: ScenarioId): Promise<void> {
	await post(`${backendURLFor(id)}/_sandbox/reset`);
	await forgetBrowser();
	window.location.search = `?scenario=${id}`;
};

const Controls = ({ sandbox }: { sandbox: Sandbox }) => {
	const { scenario } = sandbox;
	const surface = useSessionSurface();
	const base = backendURLFor(scenario.id);
	return (
		<section>
			<h2>Scenario</h2>
			<label>
				Scenario{' '}
				<select
					data-testid="sandbox-scenario"
					onChange={async (event) => {
						await startOver(event.target.value as ScenarioId);
					}}
					value={scenario.id}
				>
					{SCENARIOS.map((option) => (
						<option
							key={option.id}
							value={option.id}
						>
							{option.label}
						</option>
					))}
				</select>
			</label>
			<p>{scenario.summary}</p>
			<p>
				<button
					onClick={() => surface?.openSettings()}
					type="button"
				>
					Open preference centre
				</button>{' '}
				<button
					data-testid="sandbox-start-over"
					onClick={async () => {
						await startOver(scenario.id);
					}}
					type="button"
				>
					Start over as a new visitor
				</button>{' '}
				{scenario.id === 'policy-update' ? (
					<button
						data-testid="sandbox-publish-update"
						onClick={async () => {
							await post(`${base}/_sandbox/publish-update`);
							window.location.reload();
						}}
						type="button"
					>
						Publish policy update and reload
					</button>
				) : null}
			</p>
		</section>
	);
};

export const App = ({ sandbox }: { sandbox: Sandbox }) => {
	useSandboxTick(sandbox);
	return (
		<InthProvider runtime={sandbox.runtime}>
			<ConsentSessionProvider session={sandbox.session}>
				<main
					style={{
						fontFamily: 'system-ui',
						margin: '0 auto',
						maxWidth: 960,
						padding: 16,
					}}
				>
					<h1>Contract 2 sandbox</h1>
					<Controls sandbox={sandbox} />
					<Demos sandbox={sandbox} />
					<DebugPanel sandbox={sandbox} />
					<footer>
						<PrivacyChoicesLink />
					</footer>
				</main>
				<ConsentBanner />
				<ConsentDialog />
				<ConsentDialogTrigger />
			</ConsentSessionProvider>
		</InthProvider>
	);
};
