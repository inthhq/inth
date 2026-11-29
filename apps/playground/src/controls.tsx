import { useState } from 'react';

import {
	blocksPage,
	centred,
	CONTAINER_TYPES,
	EDGE_STYLES,
	POSITIONS,
	withType,
} from './layout';
import type { ContainerType, Layout } from './layout';
import { serviceInfo } from './model/catalogue';
import { PLAYGROUND_LANGUAGES } from './model/languages';
import type { LanguageCode } from './model/languages';
import { go } from './navigation';
import { AGE_CHOICES, DELIVERIES, SCENARIOS, scenarioById } from './scenarios';
import type { AgeChoice, Delivery } from './scenarios';
import type { SandboxSettings } from './settings';
import { Badge, Button, Checkbox, Panel, Switch } from './ui';

export const ScenarioTabs = ({ settings }: { settings: SandboxSettings }) => (
	<div
		aria-label="Scenarios"
		className="bg-bg-weak-50 border-stroke-soft-200 flex max-w-full gap-1 overflow-x-auto rounded-lg border p-1"
		role="tablist"
	>
		{SCENARIOS.filter((scenario) => !scenario.hidden).map((scenario) => {
			const active = scenario.id === settings.scenario.id;
			return (
				<button
					aria-selected={active}
					className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
						active
							? 'bg-bg-white-0 text-text-strong-950 shadow-(--raised)'
							: 'text-text-sub-600 hover:text-text-strong-950'
					}`}
					data-testid={`scenario-${scenario.id}`}
					key={scenario.id}
					onClick={() => {
						const next = scenarioById(scenario.id);
						if (!next || next.id === settings.scenario.id) {
							return;
						}
						void go(
							{
								...settings,
								age: 'unknown',
								gpc: next.gpc,
								keys: next.presets[0]?.keys ?? [],
								place: next.places[0]?.territory ?? 'GB',
								scenario: next,
								ukNoticeFloor: true,
							},
							{ newVisitor: true }
						);
					}}
					role="tab"
					type="button"
				>
					{scenario.label}
				</button>
			);
		})}
	</div>
);

const Choice = <T extends string>({
	label,
	value,
	options,
	onChange,
	testId,
}: {
	label: string;
	value: T;
	options: readonly { id: T; label: string }[];
	onChange: (value: T) => void;
	testId: string;
}) => (
	<label className="grid gap-1">
		<span className="text-text-sub-600 text-xs font-medium">{label}</span>
		<select
			aria-label={label}
			className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 w-full rounded-lg border px-2 text-xs"
			data-testid={testId}
			onChange={(event) => onChange(event.target.value as T)}
			value={value}
		>
			{options.map((o) => (
				<option
					key={o.id}
					value={o.id}
				>
					{o.label}
				</option>
			))}
		</select>
	</label>
);

const VendorRow = ({
	checked,
	onChange,
	title,
	meta,
	note,
	testId,
	nested,
}: {
	checked: boolean;
	onChange: (on: boolean) => void;
	title: string;
	meta: string;
	note: string;
	testId: string;
	nested?: boolean;
}) => (
	<label
		className={`border-stroke-soft-200 bg-bg-white-0 flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 ${nested ? 'ms-7' : ''}`}
		htmlFor={testId}
	>
		<Checkbox
			checked={checked}
			className="mt-0.5"
			id={testId}
			onCheckedChange={onChange}
			testId={testId}
		/>
		<span className="grid gap-0.5">
			<span className="flex flex-wrap items-center gap-2">
				<span className="text-xs font-medium">{title}</span>
				<Badge
					color="gray"
					size="sm"
				>
					{meta}
				</Badge>
			</span>
			<span className="text-text-sub-600 text-xs">{note}</span>
		</span>
	</label>
);

const VendorToggles = ({
	settings,
	keys,
	setKeys,
}: {
	settings: SandboxSettings;
	keys: readonly string[];
	setKeys: (keys: string[]) => void;
}) => {
	const toggle = (key: string, on: boolean) => {
		const [service] = key.split('/');
		let next = on ? [...keys, key] : keys.filter((k) => k !== key);
		if (!on && !key.includes('/')) {
			next = next.filter((k) => !k.startsWith(`${key}/`));
		}
		if (on && key.includes('/') && service && !next.includes(service)) {
			next = [...next, service];
		}
		setKeys(next);
	};
	const offered = [
		...new Set([...settings.scenario.available, ...settings.keys]),
	];
	const services = offered.filter((k) => !k.includes('/'));
	return (
		<div className="grid gap-2">
			{services.map((id) => {
				const info = serviceInfo(id);
				if (!info) {
					return null;
				}
				const ops = offered.filter((k) => k.startsWith(`${id}/`));
				return (
					<div
						className="grid gap-2"
						key={id}
					>
						<VendorRow
							checked={keys.includes(id)}
							meta={`${info.vendor.legalName} · ${info.entry.purpose}`}
							note={info.summary}
							onChange={(on) => toggle(id, on)}
							testId={`vendor-${id}`}
							title={info.label}
						/>
						{ops.map((key) => {
							const op = info.operations.find((o) => `${id}/${o.id}` === key);
							return op ? (
								<VendorRow
									checked={keys.includes(key)}
									key={key}
									meta={`operation · ${op.purpose}`}
									nested
									note={op.note}
									onChange={(on) => toggle(key, on)}
									testId={`vendor-${key}`}
									title={op.label}
								/>
							) : null;
						})}
					</div>
				);
			})}
		</div>
	);
};

const sameKeys = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((key) => b.includes(key));

export const SetupPanel = ({ settings }: { settings: SandboxSettings }) => {
	const [keys, setKeys] = useState<string[]>([...settings.keys]);
	const [newVisitor, setNewVisitor] = useState(false);
	const { scenario } = settings;
	const dirty = !sameKeys(keys, settings.keys);
	const apply = (next: Partial<SandboxSettings>, fresh = false) =>
		go({ ...settings, ...next }, { newVisitor: fresh });
	const applyLayout = (layout: Layout) => apply({ layout }, true);
	const { layout } = settings;
	return (
		<Panel
			description={scenario.summary}
			testId="setup-panel"
			title="Setup"
		>
			<div className="grid gap-3 sm:grid-cols-2">
				<Choice
					label="Place"
					onChange={(place) => apply({ place })}
					options={scenario.places.map((p) => ({
						id: p.territory,
						label: p.label,
					}))}
					testId="setup-place"
					value={settings.place}
				/>
				<Choice
					label="Visitor age (sent by the site)"
					onChange={(age: AgeChoice) => apply({ age })}
					options={AGE_CHOICES}
					testId="setup-age"
					value={settings.age}
				/>
				<Choice
					label="Policy delivery"
					onChange={(delivery: Delivery) => apply({ delivery }, true)}
					options={DELIVERIES}
					testId="setup-delivery"
					value={settings.delivery}
				/>
				<Choice
					label="Language & RTL"
					onChange={(language: LanguageCode) => apply({ language })}
					options={PLAYGROUND_LANGUAGES.map((l) => ({
						id: l.code,
						label: l.label,
					}))}
					testId="setup-language"
					value={settings.language}
				/>
				{scenario.ukFloorToggle ? (
					<Choice
						label="UK pack release"
						onChange={(release) =>
							apply({ ukNoticeFloor: release === 'floor' })
						}
						options={[
							{ id: 'floor', label: 'Current: first-layer notice floor' },
							{ id: 'link', label: 'Pending counsel: settings link only' },
						]}
						testId="setup-uk-floor"
						value={settings.ukNoticeFloor ? 'floor' : 'link'}
					/>
				) : null}
				<Choice
					label="Prompt layout"
					onChange={(type: ContainerType) =>
						applyLayout(withType(layout, type))
					}
					options={CONTAINER_TYPES.filter(
						([id]) => !(settings.iab && id === 'pill')
					).map(([id, label]) => ({ id, label }))}
					testId="setup-container"
					value={layout.type}
				/>
				<Choice
					label="Position"
					onChange={(position) => applyLayout({ ...layout, position })}
					options={POSITIONS[layout.type].map(([id, label]) => ({
						id,
						label,
					}))}
					testId="setup-position"
					value={layout.position}
				/>
				<Choice
					label="Edges (Cards and Pills are always inset)"
					onChange={(edgeStyle) => applyLayout({ ...layout, edgeStyle })}
					options={EDGE_STYLES.map(([id, label]) => ({ id, label }))}
					testId="setup-edge"
					value={
						layout.type === 'card' || layout.type === 'pill'
							? 'inset'
							: layout.edgeStyle
					}
				/>
				<label
					className="flex items-center gap-2 text-xs"
					htmlFor="setup-block"
				>
					<Switch
						ariaLabel="Ask to block the page until the visitor chooses"
						checked={blocksPage(layout)}
						disabled={centred(layout)}
						id="setup-block"
						onCheckedChange={(block) => applyLayout({ ...layout, block })}
						testId="setup-block"
					/>
					{centred(layout)
						? 'A centred Card always asks to block'
						: 'Ask to block the page until the visitor chooses'}
				</label>
				<label
					className="flex items-center gap-2 text-xs"
					htmlFor="setup-close"
				>
					<Switch
						ariaLabel="Show Close button where allowed"
						checked={layout.close}
						id="setup-close"
						onCheckedChange={(close) => applyLayout({ ...layout, close })}
						testId="setup-close"
					/>
					Show Close (×) button where allowed
				</label>
				<label
					className="flex items-center gap-2 text-xs"
					htmlFor="setup-gpc"
				>
					<Switch
						ariaLabel="Browser sends Global Privacy Control"
						checked={settings.gpc}
						id="setup-gpc"
						onCheckedChange={(gpc) => apply({ gpc })}
						testId="setup-gpc"
					/>
					Browser sends Global Privacy Control (GPC)
				</label>
				<label
					className="flex items-center gap-2 text-xs"
					htmlFor="setup-iab"
				>
					<Switch
						ariaLabel="Enable IAB TCF 2.4 mode"
						checked={settings.iab}
						id="setup-iab"
						onCheckedChange={(iab) => apply({ iab }, true)}
						testId="setup-iab"
					/>
					Enable IAB TCF 2.4 mode (&lt;IABProvider&gt;)
				</label>
			</div>

			<div className="grid gap-2">
				<div className="flex flex-wrap items-baseline justify-between gap-2">
					<h3 className="text-xs font-medium">Vendor list</h3>
					<div className="flex flex-wrap gap-1.5">
						{scenario.presets.map((preset) => (
							<Button
								key={preset.label}
								mode="stroke"
								onClick={() => setKeys([...preset.keys])}
								size="xs"
								variant="neutral"
							>
								{preset.label}
							</Button>
						))}
					</div>
				</div>
				<p className="text-text-sub-600 text-xs">
					Declared services, each backed by a catalogue entry with its facts.
					The engine recompiles the packs from this list.
				</p>
				<VendorToggles
					keys={keys}
					setKeys={setKeys}
					settings={settings}
				/>
			</div>

			<div className="grid gap-3">
				<label
					className="flex items-center gap-2 text-xs"
					htmlFor="setup-new-visitor"
				>
					<Checkbox
						checked={newVisitor}
						id="setup-new-visitor"
						onCheckedChange={setNewVisitor}
					/>
					As a new visitor (otherwise a policy update: saved choices stay)
				</label>
				<div className="flex flex-wrap gap-2">
					<Button
						data-testid="setup-apply-vendors"
						disabled={!dirty && !newVisitor}
						mode="filled"
						onClick={() => apply({ keys }, newVisitor)}
						size="sm"
						variant="primary"
					>
						Publish vendor list
					</Button>
					<Button
						data-testid="setup-start-over"
						mode="stroke"
						onClick={() => apply({}, true)}
						size="sm"
						variant="neutral"
					>
						Start over as a new visitor
					</Button>
				</div>
			</div>
		</Panel>
	);
};
