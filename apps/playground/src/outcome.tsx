import type {
	Clause,
	Constraint,
	Pack,
	ResolvedPolicy,
} from '@inth/policies/types';
import type { ConsentSession } from '@inth/sdk/session';
import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { serviceInfo } from './model/catalogue';
import { packById } from './model/packs';
import { compileProject, resolveFor } from './model/project';
import type { ProjectConfig, Resolved } from './model/project';
import { ageInput } from './scenarios';
import type { SandboxSettings } from './settings';
import { projectConfig } from './settings';
import {
	Code,
	Disclosure,
	Panel,
	RequirementBadge,
	StateBadge,
	TableWrap,
	Tag,
} from './ui';

interface RowInfo {
	pack: string;
	kind: 'interpretation' | 'rule' | 'exception' | 'raise' | 'duty' | 'right';
	title?: string;
	summary?: string;
	when?: readonly Clause[];
	sources: string[];
}

const rowIndex = function rowIndex(
	config: ProjectConfig
): Map<string, RowInfo> {
	const out = new Map<string, RowInfo>();
	for (const pack of packById(config.packs).values()) {
		const locate = (ids: readonly string[]) =>
			ids.map((id) => pack.sources[id]?.locator ?? id);
		const add = (
			id: string,
			kind: RowInfo['kind'],
			row: {
				display?: Pack['display'];
				sources: readonly string[];
				when?: readonly Clause[];
			}
		) => {
			out.set(`${pack.id}:${id}`, {
				kind,
				pack: pack.id,
				sources: locate(row.sources),
				summary: row.display?.en?.summary,
				title: row.display?.en?.title,
				when: row.when,
			});
		};
		for (const i of pack.interpretations) {
			add(i.id, 'interpretation', i);
		}
		for (const rule of Object.values(pack.activities)) {
			if (!rule) {
				continue;
			}
			add(rule.id, 'rule', rule);
			for (const e of rule.exceptions ?? []) {
				add(e.id, 'exception', e);
			}
			for (const r of rule.raises ?? []) {
				add(r.id, 'raise', r);
			}
		}
		for (const d of pack.settings) {
			add(d.id, 'duty', d);
		}
		for (const r of pack.rights) {
			add(r.id, 'right', r);
		}
	}
	return out;
};

const clauseText = function clauseText(clause: Clause): string {
	if ('is' in clause) {
		return `${clause.fact} is ${String(clause.is)}`;
	}
	if ('in' in clause) {
		return `${clause.fact} in [${clause.in.join(', ')}]`;
	}
	if ('intersects' in clause) {
		return `${clause.fact} intersects [${clause.intersects.join(', ')}]`;
	}
	if ('gte' in clause) {
		return `${clause.fact} ≥ ${clause.gte}`;
	}
	return `${clause.fact} at most ${clause.atMost}`;
};

const REQUIREMENT_ORDER = [
	'prohibited',
	'consent',
	'opt-out',
	'can-object',
	'notice',
	'exempt',
] as const;

const headline = (constraints: readonly Constraint[]): string => {
	for (const r of REQUIREMENT_ORDER) {
		if (constraints.some((c) => c.requirement === r)) {
			return r;
		}
	}
	return 'none';
};

const operationLabel = (key: string): string => {
	const [id, op] = key.split('/') as [string, string | undefined];
	const info = serviceInfo(id);
	if (!info) {
		return key;
	}
	return op
		? `${info.label}: ${info.operations.find((o) => o.id === op)?.label ?? op}`
		: info.label;
};

const formatValue = (value: unknown): string =>
	Array.isArray(value) ? `[${value.join(', ')}]` : String(value);

const reasonText = (
	reason: { kind: string } & Record<string, unknown>
): string => {
	const { kind, ...rest } = reason;
	const detail = Object.entries(rest)
		.filter(([, v]) => typeof v === 'string')
		.map(([k, v]) => `${k} ${String(v)}`)
		.join(', ');
	return detail ? `${kind} (${detail})` : kind;
};

type Outcome =
	| {
			ok: false;
			errors: readonly unknown[];
	  }
	| {
			ok: true;
			compare: Resolved | null;
			config: ProjectConfig;
			resolved: Resolved;
			rows: Map<string, RowInfo>;
			warnings: readonly { code: string }[];
	  };

const SESSION_OPENED_AT = new Date().toISOString();

export const useOutcome = function useOutcome(
	settings: SandboxSettings
): Outcome {
	return useMemo((): Outcome => {
		const config = projectConfig(settings);
		const compiled = compileProject(config);
		if (!compiled.ok) {
			return { errors: compiled.errors, ok: false };
		}
		const age = ageInput(settings.age);
		const resolved = resolveFor(
			compiled.artifact,
			config,
			settings.place,
			age,
			SESSION_OPENED_AT
		);
		const compare = settings.scenario.compareAt
			? resolveFor(
					compiled.artifact,
					config,
					settings.place,
					age,
					settings.scenario.compareAt.at
				)
			: null;
		return {
			compare,
			config,
			ok: true,
			resolved,
			rows: rowIndex(config),
			warnings: compiled.warnings,
		};
	}, [settings]);
};

const Section = ({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) => (
	<section className="grid min-w-0 content-start gap-2">
		<h3 className="text-xs font-semibold">{title}</h3>
		{children}
	</section>
);

const Muted = ({ children }: { children: ReactNode }) => (
	<p className="text-text-sub-600 text-xs">{children}</p>
);

const PackList = ({
	resolved,
	config,
}: {
	resolved: Resolved;
	config: ProjectConfig;
}) => {
	const packs = packById(config.packs);
	const { coverage } = resolved.policy;
	return (
		<div className="grid content-start gap-2 text-xs">
			<p>
				Coverage <Code>{coverage.territory ?? 'none'}</Code>{' '}
				<StateBadge
					open={coverage.status === 'active'}
					testId="outcome-coverage"
				>
					{coverage.status}
				</StateBadge>
				{coverage.entry ? (
					<span className="text-text-sub-600 ms-1 text-xs">
						entry from {coverage.entry.from.slice(0, 10)}
					</span>
				) : null}
			</p>
			<ul
				className="grid gap-2"
				data-testid="outcome-packs"
			>
				{resolved.packs.map((id) => {
					const pack = packs.get(id);
					return (
						<li
							className="border-stroke-soft-200 grid gap-1 rounded-lg border px-3 py-2"
							key={id}
						>
							<span className="flex flex-wrap items-center gap-2">
								<Code>{id}</Code>
								<Tag>{pack?.kind}</Tag>
								<span className="font-medium">{pack?.display.en?.title}</span>
							</span>
							<span className="text-text-sub-600 text-xs">
								{pack?.display.en?.summary}
							</span>
						</li>
					);
				})}
			</ul>
		</div>
	);
};

const PolicySettings = ({
	policy,
	rows,
}: {
	policy: ResolvedPolicy;
	rows: Map<string, RowInfo>;
}) => {
	const trace = policy.explain?.settings ?? [];
	if (trace.length === 0) {
		return <Muted>No settings.</Muted>;
	}
	return (
		<TableWrap>
			<thead>
				<tr className="text-text-sub-600 border-b border-(--rule)">
					<th className="px-2 py-1.5 font-medium">Duty</th>
					<th className="px-2 py-1.5 font-medium">Value</th>
					<th className="px-2 py-1.5 font-medium">From</th>
				</tr>
			</thead>
			<tbody>
				{trace.map((d) => (
					<tr
						className="border-t border-(--rule)"
						key={d.setting}
					>
						<td className="px-2 py-1.5">
							<Code>{d.setting}</Code>
						</td>
						<td className="px-2 py-1.5 font-mono text-xs">
							{JSON.stringify(
								(policy.settings as Record<string, unknown>)[d.setting]
							).replaceAll(',', ', ')}
						</td>
						<td className="text-text-sub-600 px-2 py-1.5 text-xs">
							{d.rows
								.map((r) => {
									const info = rows.get(r);
									return info ? `${r} (${info.sources.join('; ')})` : r;
								})
								.join(', ')}
						</td>
					</tr>
				))}
			</tbody>
		</TableWrap>
	);
};

const OperationRow = ({
	policy,
	opKey,
	packs,
	rows,
	session,
}: {
	policy: ResolvedPolicy;
	opKey: string;
	packs: Map<string, Pack>;
	rows: Map<string, RowInfo>;
	session: ConsentSession | null;
}) => {
	const constraints = policy.constraints.filter((c) => c.operation === opKey);
	const explained = (policy.explain?.operations ?? []).filter(
		(o) => o.operation === opKey
	);
	const op = policy.operations.find((o) => o.key === opKey);
	const gate = session?.gates.get(opKey);
	const rights = policy.rights.filter((r) =>
		r.targets.some((t) => t.operation === opKey)
	);
	const facts = explained[0]?.facts ?? [];
	const shownFacts = facts.filter((f) => f.layer !== 'default');
	return (
		<tr
			className="border-t border-(--rule)"
			data-testid={`outcome-op-${opKey}`}
		>
			<td className="px-2 py-2.5 align-top">
				<div className="font-medium">{operationLabel(opKey)}</div>
				<Code>{opKey}</Code>
				<div className="text-text-sub-600 text-xs">
					{op?.purposes.join(', ')}
				</div>
			</td>
			<td className="px-2 py-2.5 align-top">
				<RequirementBadge
					requirement={headline(constraints)}
					testId={`outcome-req-${opKey}`}
				/>
				<ul className="mt-1.5 grid gap-1 text-xs">
					{constraints.map((c) => {
						const info = rows.get(
							explained
								.flatMap((e) => e.constraints)
								.find(
									(x) =>
										x.activity === c.activity &&
										x.requirement === c.requirement &&
										x.row.startsWith(`${c.pack}:`)
								)?.row ?? ''
						);
						return (
							<li
								className={
									c.requirement === 'exempt' ? 'opacity-60' : undefined
								}
								key={`${c.pack}-${c.activity}-${c.requirement}-${c.grantBy}-${String(c.separate)}`}
							>
								<Code>{c.pack}</Code> {c.activity} →{' '}
								<span className="font-medium">{c.requirement}</span>
								{c.grantBy === 'person' ? '' : ` by ${c.grantBy}`}
								{c.separate ? ' (separate)' : ''}
								{info?.title ? ` · ${info.title}` : ''}
								<span className="text-text-sub-600">
									{' · '}
									{c.sources
										.map((s) => packs.get(c.pack)?.sources[s]?.locator ?? s)
										.join('; ')}
								</span>
							</li>
						);
					})}
				</ul>
			</td>
			<td className="px-2 py-2.5 align-top text-xs">
				<div className="grid gap-1">
					{explained.map((e) => (
						<div
							className="grid gap-1"
							key={e.purpose}
						>
							{e.interpretations
								.filter((i) => i.counted)
								.map((i) => (
									<div key={i.row}>
										✓ <Code>{i.row}</Code>
										{i.result === 'unknown' ? ' (unknown counts)' : ''}
									</div>
								))}
							{e.constraints
								.filter((c) => c.kind === 'exception' || c.kind === 'raise')
								.map((c) => (
									<div
										className="text-success-base"
										key={`${c.row}-${c.activity}`}
									>
										✓ {c.kind} <Code>{c.row}</Code>
										{rows.get(c.row)?.title
											? ` (${rows.get(c.row)?.title})`
											: ''}{' '}
										matched → {c.requirement}
									</div>
								))}
							{e.unmatchedExceptions.map((u) => {
								const info = rows.get(u.row);
								return (
									<div
										className="text-error-base"
										key={u.row}
									>
										✗ exception <Code>{u.row}</Code>
										{info?.title ? ` (${info.title})` : ''} fails:{' '}
										{u.failing
											.map((index) => {
												const clause = info?.when?.[index];
												if (!clause) {
													return `clause ${index}`;
												}
												const fact = facts.find(
													(f) => f.fact === clause.fact && f.trusted
												);
												return `${clauseText(clause)} (is ${fact ? formatValue(fact.value) : 'unknown'})`;
											})
											.join('; ')}
									</div>
								);
							})}
						</div>
					))}
					<Disclosure label={`Facts (${shownFacts.length})`}>
						<ul className="grid gap-0.5">
							{shownFacts.map((f) => (
								<li key={`${f.fact}-${f.layer}`}>
									<Code>
										{f.fact}={formatValue(f.value)}
									</Code>{' '}
									<span className="text-text-sub-600">
										{f.layer}
										{f.trusted ? ', trusted' : ', untrusted'}
									</span>
								</li>
							))}
						</ul>
					</Disclosure>
				</div>
			</td>
			<td className="px-2 py-2.5 align-top text-xs">
				{rights.length > 0 ? (
					rights.map((r) => (
						<div key={r.id}>
							{r.titles.en}:{' '}
							{r.targets
								.filter((t) => t.operation === opKey)
								.map((t) => t.activity)
								.join(', ')}
						</div>
					))
				) : (
					<span className="text-text-sub-600">none</span>
				)}
			</td>
			<td
				className="px-2 py-2.5 align-top"
				data-testid={`outcome-gate-${opKey}`}
			>
				{gate ? (
					<div className="grid gap-1">
						<StateBadge open={gate.open}>
							{gate.open ? 'open' : 'closed'}
						</StateBadge>
						<ul className="text-text-sub-600 grid gap-0.5 text-xs">
							{gate.reasons.map((r) => (
								<li key={JSON.stringify(r)}>
									{reasonText(
										r as unknown as { kind: string } & Record<string, unknown>
									)}
								</li>
							))}
						</ul>
					</div>
				) : (
					<span className="text-text-sub-600">no gate</span>
				)}
			</td>
		</tr>
	);
};

const OperationTable = ({ children }: { children: ReactNode }) => (
	<TableWrap>
		<thead>
			<tr className="text-text-sub-600 border-b border-(--rule)">
				<th className="px-2 py-2 font-medium">Operation</th>
				<th className="px-2 py-2 font-medium">
					Constraints (pack · activity → requirement)
				</th>
				<th className="px-2 py-2 font-medium">Why</th>
				<th className="px-2 py-2 font-medium">Rights</th>
				<th className="px-2 py-2 font-medium">Live gate</th>
			</tr>
		</thead>
		<tbody>{children}</tbody>
	</TableWrap>
);

const RightsAndNotices = ({ policy }: { policy: ResolvedPolicy }) => {
	const notices = policy.notices.filter((n) => n.scope === 'device');
	return (
		<div className="grid gap-4 text-xs md:grid-cols-3">
			<Section title="Rights">
				{policy.rights.length === 0 ? (
					<Muted>None: no opt-out link.</Muted>
				) : (
					<ul
						className="grid gap-2"
						data-testid="outcome-rights"
					>
						{policy.rights.map((r) => (
							<li key={r.id}>
								<span className="font-medium">“{r.titles.en}”</span>{' '}
								{r.icon ? <Tag>{r.icon}</Tag> : null}
								<div className="text-text-sub-600 text-xs">
									<Code>{r.id}</Code> · {r.activities.join(', ')} ·{' '}
									{r.placement.join(', ')} · scope {r.scope}
									{r.twoStepOptBackIn ? ' · two-step lift' : ''}
								</div>
							</li>
						))}
					</ul>
				)}
			</Section>
			<Section title="Signals">
				{policy.signals.length === 0 ? (
					<p
						className="text-text-sub-600"
						data-testid="outcome-signals"
					>
						GPC binds nothing here.
					</p>
				) : (
					<ul
						className="grid gap-1"
						data-testid="outcome-signals"
					>
						{policy.signals.map((s) => (
							<li key={`${s.activity}-${s.right}`}>
								GPC <span className="font-medium">{s.handling}</span> for{' '}
								{s.activity}
							</li>
						))}
					</ul>
				)}
			</Section>
			<Section title="Notices">
				{notices.length === 0 ? (
					<Muted>None.</Muted>
				) : (
					<ul
						className="grid gap-2"
						data-testid="outcome-notices"
					>
						{notices.map((n) => (
							<li key={n.id}>
								<Code>{n.id}</Code> on the{' '}
								<span className="font-medium">{n.placement}</span>
								<div className="text-text-sub-600 text-xs">
									discloses{' '}
									{n.operations
										.filter((o) => !o.startsWith('purpose:'))
										.join(', ') || 'purpose operations only'}
								</div>
							</li>
						))}
					</ul>
				)}
			</Section>
		</div>
	);
};

const Comparison = ({
	label,
	today,
	later,
}: {
	label: string;
	today: Resolved;
	later: Resolved;
}) => {
	const site = today.policy.operations.filter((o) => !o.synthetic);
	const req = (r: Resolved, key: string) =>
		headline(r.policy.constraints.filter((c) => c.operation === key));
	return (
		<section
			className="border-stroke-soft-200 grid gap-2 rounded-lg border p-3 text-xs"
			data-testid="outcome-compare"
		>
			<h3 className="font-medium">Dated coverage: today vs {label}</h3>
			<p className="text-text-sub-600 text-xs">
				The same artifact resolved at a later instant. Today the place has{' '}
				{today.packs.join(' + ')}; then {later.packs.join(' + ')}.
			</p>
			<TableWrap>
				<thead>
					<tr className="text-text-sub-600 border-b border-(--rule)">
						<th className="px-2 py-1.5 font-medium">Operation</th>
						<th className="px-2 py-1.5 font-medium">Today</th>
						<th className="px-2 py-1.5 font-medium">{label}</th>
					</tr>
				</thead>
				<tbody>
					{site.map((o) => (
						<tr
							className="border-t border-(--rule)"
							key={o.key}
						>
							<td className="px-2 py-1.5">{operationLabel(o.key)}</td>
							<td className="px-2 py-1.5">
								<RequirementBadge requirement={req(today, o.key)} />
							</td>
							<td className="px-2 py-1.5">
								<RequirementBadge requirement={req(later, o.key)} />
							</td>
						</tr>
					))}
					<tr className="border-t border-(--rule)">
						<td className="px-2 py-1.5">Rights</td>
						<td className="px-2 py-1.5">
							{today.policy.rights.map((r) => r.titles.en).join(', ') || 'none'}
						</td>
						<td className="px-2 py-1.5">
							{later.policy.rights.map((r) => r.titles.en).join(', ') || 'none'}
						</td>
					</tr>
				</tbody>
			</TableWrap>
		</section>
	);
};

export const OutcomePanel = ({
	settings,
	session,
}: {
	settings: SandboxSettings;
	session: ConsentSession;
}) => {
	const outcome = useOutcome(settings);
	if (!outcome.ok) {
		return (
			<Panel title="Pack outcome">
				<p className="text-error-base text-xs">The project does not compile:</p>
				<pre className="sandbox-json">
					{JSON.stringify(outcome.errors, null, 2)}
				</pre>
			</Panel>
		);
	}
	const { compare, config, resolved, rows, warnings } = outcome;
	const { policy } = resolved;
	const packs = packById(config.packs);
	const site = policy.operations.filter((o) => !o.synthetic);
	return (
		<Panel
			description={
				<>
					<Code>compile()</Code> over this vendor list and the sandbox packs,
					then <Code>resolve()</Code> for {settings.place}, age{' '}
					{JSON.stringify(policy.age.normalised)}, now. Policy{' '}
					<span data-testid="outcome-policy-hash">
						<Code>{policy.hash.slice(0, 22)}…</Code>
					</span>
					{warnings.length > 0
						? ` · compile warnings: ${warnings.map((w) => w.code).join(', ')}`
						: ''}
				</>
			}
			testId="outcome-panel"
			title="Pack outcome (computed by the engine)"
		>
			<div className="grid items-start gap-4 lg:grid-cols-2">
				<Section title="Jurisdiction → packs">
					<PackList
						config={config}
						resolved={resolved}
					/>
				</Section>
				<Section title="Merged settings">
					<PolicySettings
						policy={policy}
						rows={rows}
					/>
				</Section>
			</div>
			<Section title="Requirements per operation">
				{site.length === 0 ? (
					<Muted>No services declared.</Muted>
				) : (
					<OperationTable>
						{site.map((o) => (
							<OperationRow
								key={o.key}
								opKey={o.key}
								packs={packs}
								policy={policy}
								rows={rows}
								session={session}
							/>
						))}
					</OperationTable>
				)}
			</Section>
			<Disclosure
				label={
					<>
						Purpose operations (what <Code>has(purpose)</Code> reads)
					</>
				}
			>
				<OperationTable>
					{policy.operations
						.filter((o) => o.synthetic)
						.map((o) => (
							<OperationRow
								key={o.key}
								opKey={o.key}
								packs={packs}
								policy={policy}
								rows={rows}
								session={session}
							/>
						))}
				</OperationTable>
			</Disclosure>
			<RightsAndNotices policy={policy} />
			{compare && settings.scenario.compareAt ? (
				<Comparison
					label={settings.scenario.compareAt.label}
					later={compare}
					today={resolved}
				/>
			) : null}
		</Panel>
	);
};
