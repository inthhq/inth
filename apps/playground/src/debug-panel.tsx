import { hasIn } from '@inth/sdk/engine';
import type { HasTarget } from '@inth/sdk/engine';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import type { Sandbox } from './consent';
import { backendURLFor } from './scenarios';
import { Code, Disclosure, Panel, StateBadge, TableWrap } from './ui';

const json = (value: unknown) =>
	JSON.stringify(
		value,
		(_key, v: unknown) => (v instanceof Map ? Object.fromEntries(v) : v),
		2
	);

const Json = ({ label, value }: { label: string; value: unknown }) => (
	<Disclosure label={label}>
		<pre className="sandbox-json">{json(value)}</pre>
	</Disclosure>
);

const Row = ({
	label,
	children,
	testId,
}: {
	label: string;
	children: ReactNode;
	testId?: string;
}) => (
	<tr className="border-t border-(--rule) first:border-t-0">
		<th
			className="w-36 px-2 py-2 font-medium"
			scope="row"
		>
			{label}
		</th>
		<td
			className="px-2 py-2"
			data-testid={testId}
		>
			{children}
		</td>
	</tr>
);

interface ServerView {
	artifact: string;
	calls: string[];
	place: string;
	publishes: number;
	state: {
		revision: string;
		grants: unknown[];
		refusals: unknown[];
		objections: unknown[];
		rights: unknown[];
		signals: unknown[];
	};
}

const useServerView = function useServerView(
	sandbox: Sandbox
): ServerView | null {
	const [view, setView] = useState<ServerView | null>(null);
	useEffect(() => {
		const { settings, session } = sandbox;
		if (settings.delivery === 'offline') {
			return;
		}
		let live = true;
		const load = async () => {
			const response = await fetch(
				`${backendURLFor(settings.scenario.id)}/_sandbox/state`
			);
			if (!response.ok) {
				return;
			}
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
	if (sandbox.settings.delivery === 'offline') {
		return 'none (offline: acts stay in the outbox)';
	}
	if (!server) {
		return 'loading';
	}
	const { state } = server;
	return `revision ${state.revision}; ${state.grants.length} grants, ${state.refusals.length} refusals, ${state.objections.length} objections, ${state.rights.length} rights exercised, ${state.signals.length} signals; ${server.publishes} vendor-list updates for this visitor; last calls: ${server.calls.slice(-10).join(' ')}`;
};

export const DebugPanel = ({ sandbox }: { sandbox: Sandbox }) => {
	const { kernel, settings, session } = sandbox;
	const snapshot = kernel.getSnapshot();
	const server = useServerView(sandbox);
	const outbox = session.outbox.all();
	const open = session.outbox.open();
	const targets: [string, HasTarget][] = [
		...(['measurement', 'marketing', 'functionality'] as const).map(
			(p) => [`'${p}'`, p] as [string, HasTarget]
		),
		...settings.keys.map((key) => {
			const [service, operation] = key.split('/') as [
				string,
				string | undefined,
			];
			return [
				operation
					? `{ service: '${service}', operation: '${operation}' }`
					: `{ service: '${service}' }`,
				operation ? { operation, service } : { service },
			] as [string, HasTarget];
		}),
	];

	return (
		<Panel
			description="The session's own view, the mock backend's copy of the visitor, and the raw objects."
			testId="debug-panel"
			title="Session and backend"
		>
			<TableWrap>
				<tbody>
					<Row
						label="Session"
						testId="debug-status"
					>
						{session.status}, contract {session.contract}, delivery{' '}
						{settings.delivery}, first layer{' '}
						<span data-testid="debug-first-layer">{session.firstLayer}</span>
					</Row>
					<Row
						label="Policy"
						testId="debug-policy"
					>
						<Code>{session.view?.hashes.policy ?? 'none'}</Code>
					</Row>
					<Row
						label="GPC"
						testId="debug-gpc"
					>
						page reports {String(settings.gpc)}; kernel{' '}
						{String(snapshot.privacySignals.gpc.active)}; signal bindings in
						state {session.state.signals.length}
					</Row>
					<Row
						label="Outbox"
						testId="debug-outbox"
					>
						{outbox.length} acts, {open.length} open
					</Row>
					<Row
						label="Mock backend"
						testId="debug-server"
					>
						{serverSummary(sandbox, server)}
					</Row>
				</tbody>
			</TableWrap>

			<TableWrap>
				<tbody>
					{targets.map(([label, target]) => {
						const value = hasIn(snapshot, target);
						return (
							<tr
								className="border-t border-(--rule) first:border-t-0"
								key={label}
							>
								<th
									className="px-2 py-1.5 font-normal"
									scope="row"
								>
									<Code>has({label})</Code>
								</th>
								<td
									className="px-2 py-1.5"
									data-testid={`debug-has-${label}`}
								>
									<StateBadge open={value}>{String(value)}</StateBadge>
								</td>
							</tr>
						);
					})}
				</tbody>
			</TableWrap>

			<div className="grid gap-2">
				<Json
					label="Envelope"
					value={session.envelope}
				/>
				<Json
					label="Gates"
					value={session.gates}
				/>
				<Json
					label="Client policy (from /init)"
					value={session.policy}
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
			</div>
		</Panel>
	);
};
