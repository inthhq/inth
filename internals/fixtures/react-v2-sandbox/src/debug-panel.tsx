import { hasIn } from '@inth/sdk/engine';
import type { HasTarget } from '@inth/sdk/engine';
import { useEffect, useState } from 'react';

import type { Sandbox } from './consent';
import { backendURLFor } from './scenarios';

const HAS_TARGETS: readonly [string, HasTarget][] = [
	["'measurement'", 'measurement'],
	["'marketing'", 'marketing'],
	["{ service: 'posthog' }", { service: 'posthog' }],
	["{ service: 'google-ads' }", { service: 'google-ads' }],
	["{ service: 'crm' }", { service: 'crm' }],
	[
		"{ service: 'posthog', operation: 'replay' }",
		{ operation: 'replay', service: 'posthog' },
	],
];

const json = (value: unknown) =>
	JSON.stringify(
		value,
		(_key, v: unknown) => (v instanceof Map ? Object.fromEntries(v) : v),
		2
	);

const Json = ({ label, value }: { label: string; value: unknown }) => (
	<details>
		<summary>{label}</summary>
		<pre
			style={{
				background: '#f4f4f4',
				fontSize: 12,
				maxHeight: 360,
				overflow: 'auto',
				padding: 8,
			}}
		>
			{json(value)}
		</pre>
	</details>
);

interface ServerView {
	calls: string[];
	policyVersion: number;
	state: {
		revision: string;
		grants: unknown[];
		refusals: unknown[];
		signals: unknown[];
	};
}

/** The mock backend's own copy of the subject state, re-read whenever the session publishes. */
const useServerView = function useServerView(
	sandbox: Sandbox
): ServerView | null {
	const [view, setView] = useState<ServerView | null>(null);
	useEffect(() => {
		const { scenario, session } = sandbox;
		if (scenario.mode === 'offline') {
			return;
		}
		let live = true;
		const load = async () => {
			const response = await fetch(
				`${backendURLFor(scenario.id)}/_sandbox/state`
			);
			const next = (await response.json()) as ServerView;
			if (live) {
				setView(next);
			}
		};
		void load();
		const unsubscribe = session.subscribe(() => {
			void load();
		});
		return () => {
			live = false;
			unsubscribe();
		};
	}, [sandbox]);
	return view;
};

const serverSummary = function serverSummary(
	sandbox: Sandbox,
	server: ServerView | null
): string {
	if (sandbox.scenario.mode === 'offline') {
		return 'none (offline)';
	}
	if (!server) {
		return 'loading';
	}
	const { state } = server;
	return `revision ${state.revision}, ${state.grants.length} grants, ${state.refusals.length} refusals, policy v${server.policyVersion}, last calls: ${server.calls.slice(-12).join(' ')}`;
};

/** Reads the kernel and session on each render; `App` re-renders whenever either publishes. */
export const DebugPanel = ({ sandbox }: { sandbox: Sandbox }) => {
	const { kernel, scenario, session } = sandbox;
	const snapshot = kernel.getSnapshot();
	const server = useServerView(sandbox);
	const outbox = session.outbox.all();
	const open = session.outbox.open();

	return (
		<section data-testid="debug-panel">
			<h2>Debug</h2>
			<table>
				<tbody>
					<tr>
						<th scope="row">Session</th>
						<td data-testid="debug-status">
							{session.status}, contract {session.contract}, first layer{' '}
							<span data-testid="debug-first-layer">{session.firstLayer}</span>
						</td>
					</tr>
					<tr>
						<th scope="row">Policy</th>
						<td data-testid="debug-policy">
							{session.view?.hashes.policy ?? 'none'}
						</td>
					</tr>
					<tr>
						<th scope="row">Revision</th>
						<td data-testid="debug-revision">
							{snapshot.session?.revision ?? 'none'}
						</td>
					</tr>
					<tr>
						<th scope="row">GPC</th>
						<td data-testid="debug-gpc">
							page reports {String(scenario.gpc)}; kernel{' '}
							{String(snapshot.privacySignals.gpc.active)}; signals in state{' '}
							{session.state.signals.length}
						</td>
					</tr>
					<tr>
						<th scope="row">Outbox</th>
						<td data-testid="debug-outbox">
							{outbox.length} acts, {open.length} open
						</td>
					</tr>
					<tr>
						<th scope="row">Mock backend</th>
						<td data-testid="debug-server">{serverSummary(sandbox, server)}</td>
					</tr>
				</tbody>
			</table>

			<h3>has()</h3>
			<table>
				<tbody>
					{HAS_TARGETS.map(([label, target]) => (
						<tr key={label}>
							<th scope="row">
								<code>has({label})</code>
							</th>
							<td data-testid={`debug-has-${label}`}>
								{String(hasIn(snapshot, target))}
							</td>
						</tr>
					))}
				</tbody>
			</table>

			<Json
				label="Envelope"
				value={session.envelope}
			/>
			<Json
				label="Gates"
				value={snapshot.gates}
			/>
			<Json
				label="Outbox acts"
				value={outbox}
			/>
			<Json
				label="Record v4"
				value={session.record}
			/>
			<Json
				label="State mirror"
				value={session.state}
			/>
			<Json
				label="Mock backend state"
				value={server}
			/>
		</section>
	);
};
