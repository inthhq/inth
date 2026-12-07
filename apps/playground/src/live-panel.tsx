import { useSessionSurface } from '@inth/react/headless';
import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { EffectEntry, Sandbox } from './consent';
import { go } from './navigation';
import { Button, Code, Panel, StateBadge, TableWrap, Tag } from './ui';

const useEffects = function useEffects(sandbox: Sandbox): EffectEntry[] {
	return useSyncExternalStore(
		sandbox.effects.subscribe,
		() => sandbox.effects.entries
	);
};

const label = function label(
	sandbox: Sandbox,
	control: {
		id: string;
		kind: string;
		titles?: Readonly<Record<string, string>>;
	}
): string {
	let slot = `control.${control.id}`;
	if (control.kind === 'notice-at-collection-link') {
		slot = 'noticeAtCollection.title';
	} else if (control.id === 'links:settings') {
		slot = 'settingsLink.label';
	}
	return sandbox.session.slotText(slot)?.text ?? control.titles?.en ?? '';
};

const Fact = ({ term, children }: { term: string; children: ReactNode }) => (
	<div className="border-stroke-soft-200 grid gap-0.5 rounded-lg border px-3 py-2">
		<span className="text-text-sub-600 text-xs">{term}</span>
		<span className="text-xs font-medium">{children}</span>
	</div>
);

const describeContainer = (
	c: { type: string } & Record<string, unknown>
): string => [c.type, c.position ?? c.edge ?? c.side].filter(Boolean).join(' ');

export const EnvelopePanel = ({ sandbox }: { sandbox: Sandbox }) => {
	const { session } = sandbox;
	const env = session.envelope;
	const surface = useSessionSurface();
	const [result, setResult] = useState('');
	if (!env) {
		return (
			<Panel title="Envelope">
				<p className="text-text-sub-600 text-xs">
					No envelope yet ({session.status}).
				</p>
			</Panel>
		);
	}
	const press = async (id: string) => {
		setResult(`${id}: ${JSON.stringify(await session.press(id))}`);
	};
	const pressable = env.controls.filter((c) =>
		['accept-all', 'reject-all', 'acknowledge', 'right-link'].includes(c.kind)
	);
	return (
		<Panel
			description="What the session computed from the policy, and what any UI must show."
			testId="envelope-panel"
			title="Envelope"
		>
			<div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
				<Fact term="First layer">
					<span data-testid="envelope-first-layer">{env.firstLayer}</span>
				</Fact>
				<Fact term="Container">{describeContainer(env.container)}</Fact>
				<Fact term="Reject on first layer">
					{String(env.rejectOnFirstLayer)}
				</Fact>
				<Fact term="Equal prominence">{String(env.equalProminence)}</Fact>
				<Fact term="Notices shown">{env.notices.length}</Fact>
			</div>
			<TableWrap testId="envelope-controls">
				<thead>
					<tr className="text-text-sub-600 border-b border-(--rule)">
						<th className="px-2 py-2 font-medium">Layer</th>
						<th className="px-2 py-2 font-medium">Kind</th>
						<th className="px-2 py-2 font-medium">Label</th>
						<th className="px-2 py-2 font-medium">Value</th>
					</tr>
				</thead>
				<tbody>
					{env.controls.map((c) => (
						<tr
							className="border-t border-(--rule)"
							data-testid={`envelope-control-${c.id}`}
							key={c.id}
						>
							<td className="px-2 py-2">{c.layer}</td>
							<td className="px-2 py-2">
								<Code>{c.kind}</Code>
								{c.parent ? (
									<span className="text-text-sub-600 ms-1 text-xs">
										under {c.parent}
									</span>
								) : null}
							</td>
							<td className="px-2 py-2">
								<span className="me-1.5">{label(sandbox, c)}</span>
								{c.locked ? <Tag>locked</Tag> : null}
							</td>
							<td className="text-text-sub-600 px-2 py-2 text-xs">
								{c.value === undefined ? '' : String(c.value)}
								{c.lockReason ? ` · ${c.lockReason}` : ''}
								{c.exercised && c.exercised.length > 0 ? ' · exercised' : ''}
							</td>
						</tr>
					))}
				</tbody>
			</TableWrap>
			<div className="grid gap-2">
				<h3 className="text-xs font-medium">Try it</h3>
				<p className="text-text-sub-600 text-xs">
					These press the same envelope controls the banner and dialog show,
					through the session&apos;s own API (<Code>session.press(id)</Code>).
				</p>
				<div className="flex flex-wrap gap-2">
					{pressable.map((c) => (
						<Button
							data-testid={`press-${c.id}`}
							key={c.id}
							mode="stroke"
							onClick={() => press(c.id)}
							size="xs"
							variant="neutral"
						>
							{c.kind === 'right-link'
								? `Exercise “${label(sandbox, c)}”`
								: label(sandbox, c)}
						</Button>
					))}
					<Button
						mode="stroke"
						onClick={() => surface?.openSettings()}
						size="xs"
						variant="neutral"
					>
						Open Privacy Choices
					</Button>
					<Button
						data-testid="toggle-gpc"
						mode="stroke"
						onClick={() =>
							go({ ...sandbox.settings, gpc: !sandbox.settings.gpc })
						}
						size="xs"
						variant="neutral"
					>
						Turn GPC {sandbox.settings.gpc ? 'off' : 'on'}
					</Button>
				</div>
				{result ? (
					<pre className="sandbox-json bg-bg-weak-50 rounded-lg p-2">
						{result}
					</pre>
				) : null}
			</div>
		</Panel>
	);
};

const EFFECT_LABEL: Record<EffectEntry['kind'], string> = {
	'request-blocked': 'request blocked',
	'request-sent': 'request sent',
	'script-loaded': 'tag ran',
};

export const EffectsPanel = ({ sandbox }: { sandbox: Sandbox }) => {
	const entries = useEffects(sandbox);
	return (
		<Panel
			description="Vendor tags the script loader ran and requests the network blocker stopped."
			testId="effects-panel"
			title="Live effects"
		>
			{entries.length === 0 ? (
				<p className="text-text-sub-600 text-xs">
					No vendor tag has run and no request was blocked yet.
				</p>
			) : (
				<ol
					className="grid max-h-64 gap-1.5 overflow-auto text-xs"
					data-testid="effects-log"
				>
					{entries.map((e) => (
						<li
							className="flex flex-wrap items-center gap-2"
							key={`${e.at}-${e.service}-${e.kind}`}
						>
							<time className="text-text-sub-600 text-xs tabular-nums">
								{e.at.slice(11, 19)}
							</time>
							<StateBadge open={e.kind !== 'request-blocked'}>
								{EFFECT_LABEL[e.kind]}
							</StateBadge>
							<span className="font-medium">{e.service}</span>
							<span className="text-text-sub-600">{e.detail}</span>
						</li>
					))}
				</ol>
			)}
		</Panel>
	);
};
