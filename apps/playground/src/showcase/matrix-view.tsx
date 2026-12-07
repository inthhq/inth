import { RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { DESIGNS } from '../designs/registry';
import type { DesignId } from '../designs/registry';
import type { ContainerType } from '../layout';
import { PLAYGROUND_LANGUAGES } from '../model/languages';
import type { LanguageCode } from '../model/languages';
import type { ReadyMessage } from '../navigation';
import type { AgeChoice } from '../scenarios';
import type { ColorScheme } from '../settings';
import { Button } from '../ui';
import { PLACES, SHOWCASE_AGES, TOOL_SETS } from './options';

interface Option {
	value: string;
	label: string;
}

type AxisKey =
	| 'design'
	| 'place'
	| 'state'
	| 'container'
	| 'language'
	| 'scheme'
	| 'viewport';

interface Axis {
	key: AxisKey;
	label: string;
	options: Option[];
}

const MATRIX_PLACES: Option[] = [
	{ label: 'UK · PECR', value: 'GB' },
	{ label: 'Germany · opt-in', value: 'DE' },
	{ label: 'Germany · IAB TCF', value: 'DE+iab' },
	{ label: 'Spain · opt-in', value: 'ES' },
	{ label: 'California · opt-out', value: 'US-CA' },
	{ label: 'Oregon · sensitive + minor', value: 'US-OR' },
	{ label: 'Switzerland · notice/refuse', value: 'CH' },
	{ label: 'Japan · no prompt', value: 'JP' },
	{ label: 'Unknown · fallback', value: 'unknown' },
];

const MATRIX_LANGUAGES: Option[] = PLAYGROUND_LANGUAGES.map((l) => ({
	label: l.label,
	value: l.code,
}));

const MATRIX_STATES: Option[] = [
	{ label: 'First visit', value: 'first' },
	{ label: 'Choices open', value: 'choices' },
	{ label: 'After Accept all', value: 'accepted' },
	{ label: 'After Reject all', value: 'rejected' },
	{ label: 'Reopened from link', value: 'reopened' },
];

const MATRIX_CONTAINERS: Option[] = [
	{ label: 'Card · start', value: 'card:start' },
	{ label: 'Card · end', value: 'card:end' },
	{ label: 'Card · centre', value: 'card:center' },
	{ label: 'Bar · bottom', value: 'banner:bottom' },
	{ label: 'Bar · top', value: 'banner:top' },
	{ label: 'Drawer · end', value: 'drawer:end' },
	{ label: 'Drawer · start', value: 'drawer:start' },
	{ label: 'Drawer · bottom', value: 'drawer:bottom' },
	{ label: 'Drawer · top', value: 'drawer:top' },
];

const MATRIX_SCHEMES: Option[] = [
	{ label: 'Light', value: 'light' },
	{ label: 'Dark', value: 'dark' },
];

const MATRIX_VIEWPORTS: Option[] = [
	{ label: 'Desktop 1280', value: '1280x800' },
	{ label: 'Tablet 820', value: '820x900' },
	{ label: 'Phone 390', value: '390x844' },
];

const AXIS_KEYS: AxisKey[] = [
	'design',
	'place',
	'state',
	'container',
	'language',
	'scheme',
	'viewport',
];

type Selection = Record<AxisKey, string>;

const DEFAULTS: Selection = {
	container: 'card:start',
	design: 'stock',
	language: 'en',
	place: 'GB',
	scheme: 'light',
	state: 'first',
	viewport: '1280x800',
};

interface MatrixSettings {
	rows: AxisKey;
	cols: AxisKey;
	fixed: Selection;
	tools: string;
	age: AgeChoice;
	gpc: boolean;
	iab: boolean;
	block: boolean;
	close: boolean;
	width: number;
}

const PRESETS: readonly {
	label: string;
	patch: Partial<MatrixSettings>;
}[] = [
	{
		label: 'Designs × Places',
		patch: { cols: 'place', rows: 'design', width: 300 },
	},
	{
		label: 'Designs × States',
		patch: { cols: 'state', rows: 'design', width: 300 },
	},
	{
		label: 'Designs × Languages (RTL)',
		patch: { cols: 'language', rows: 'design', width: 300 },
	},
	{
		label: 'Containers × Viewports',
		patch: { cols: 'viewport', rows: 'container', width: 320 },
	},
	{
		label: 'Places × States',
		patch: { cols: 'state', rows: 'place', width: 300 },
	},
	{
		label: 'Designs × Light/Dark',
		patch: { cols: 'scheme', rows: 'design', width: 420 },
	},
];

const MAX_LOADING = 6;
let activeSlots = 0;
const queue: (() => void)[] = [];

const acquireSlot = (run: () => void) => {
	if (activeSlots < MAX_LOADING) {
		activeSlots += 1;
		run();
	} else {
		queue.push(run);
	}
};

const releaseSlot = () => {
	const next = queue.shift();
	if (next) {
		next();
		return;
	}
	activeSlots = Math.max(0, activeSlots - 1);
};

const removeQueued = (run: () => void) => {
	const idx = queue.indexOf(run);
	if (idx !== -1) {
		queue.splice(idx, 1);
	}
};

const buildCellSrc = (
	values: Selection,
	settings: MatrixSettings,
	nonce: number
): string => {
	const [layoutType = 'card', position = 'start'] = values.container.split(':');
	const [territory = 'GB', placeIab] = values.place.split('+');
	const useIab = settings.iab || placeIab === 'iab';
	const toolSet =
		TOOL_SETS.find((t) => t.id === settings.tools) ?? TOOL_SETS[0];
	const params = new URLSearchParams({
		age: settings.age,
		at: position,
		block: settings.block ? '1' : '0',
		close: settings.close ? '1' : '0',
		compact: '1',
		design: values.design,
		edge: 'inset',
		gpc: settings.gpc ? '1' : '0',
		iab: useIab ? '1' : '0',
		isolated: '1',
		lang: values.language,
		layout: layoutType,
		place: territory,
		run: `${nonce}-${values.design}-${values.place}-${values.state}-${values.container}-${values.language}-${values.scheme}-${useIab}`,
		scenario: 'showcase',
		scheme: values.scheme,
		state: values.state,
		vendors: (toolSet?.keys ?? []).join(','),
	});
	return `/frame?${params.toString()}`;
};

export interface MatrixOpenPayload {
	design: DesignId;
	placeTerritory: string;
	containerType: ContainerType;
	position: string;
	scheme: ColorScheme;
	language: LanguageCode;
	iab: boolean;
	tools: string;
	age: AgeChoice;
	gpc: boolean;
	block: boolean;
	close: boolean;
	viewport: 'desktop' | 'tablet' | 'phone';
}

const Cell = ({
	src,
	viewport,
	width,
	onOpenInPlayground,
}: {
	src: string;
	viewport: string;
	width: number;
	onOpenInPlayground: () => void;
}) => {
	const [vw = 1280, vh = 800] = viewport.split('x').map(Number);
	const scale = width / vw;
	const [inView, setInView] = useState(false);
	const [mounted, setMounted] = useState(false);
	const [ready, setReady] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	const frame = useRef<HTMLIFrameElement>(null);
	const held = useRef(false);

	const done = useCallback(() => {
		if (held.current) {
			held.current = false;
			releaseSlot();
		}
	}, []);

	useEffect(() => {
		const el = box.current;
		if (!el) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setInView(true);
					observer.disconnect();
				}
			},
			{ rootMargin: '350px' }
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (!inView) {
			return;
		}
		const start = () => {
			held.current = true;
			setMounted(true);
		};
		acquireSlot(start);
		return () => {
			removeQueued(start);
			done();
		};
	}, [inView, done]);

	useEffect(() => {
		if (!mounted || ready) {
			return;
		}
		const onMessage = (event: MessageEvent<Partial<ReadyMessage>>) => {
			if (
				event.origin !== window.location.origin ||
				event.source !== frame.current?.contentWindow
			) {
				return;
			}
			if (
				event.data?.type === 'sandbox:ready' ||
				event.data?.type === 'sandbox:error'
			) {
				setReady(true);
				window.setTimeout(done, 150);
			}
		};
		window.addEventListener('message', onMessage);
		const fallback = window.setTimeout(() => {
			setReady(true);
			done();
		}, 6000);
		return () => {
			window.removeEventListener('message', onMessage);
			window.clearTimeout(fallback);
		};
	}, [mounted, ready, done]);

	let placeholderText = 'Scroll to load';
	if (mounted) {
		placeholderText = 'Loading…';
	} else if (inView) {
		placeholderText = 'Queued';
	}

	return (
		<div
			className="group relative"
			ref={box}
		>
			<div
				className="border-stroke-soft-200 bg-bg-white-0 relative overflow-hidden rounded-lg border shadow-xs"
				style={{ height: vh * scale, width }}
			>
				{mounted ? (
					/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin interactive skew-matrix preview frame. */
					<iframe
						className="origin-top-left border-0"
						ref={frame}
						src={src}
						style={{ height: vh, transform: `scale(${scale})`, width: vw }}
						title={src}
					/>
				) : null}
				{ready ? null : (
					<span className="bg-bg-white-0/75 text-text-sub-600 pointer-events-none absolute inset-0 flex items-center justify-center text-xs backdrop-blur-[1px]">
						{placeholderText}
					</span>
				)}
			</div>
			<div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
				<button
					className="cursor-pointer rounded bg-neutral-900/85 px-1.5 py-0.5 text-[11px] text-white hover:bg-neutral-900"
					onClick={onOpenInPlayground}
					type="button"
				>
					Playground
				</button>
				<a
					className="rounded bg-neutral-900/85 px-1.5 py-0.5 text-[11px] text-white hover:bg-neutral-900"
					href={src}
					rel="noreferrer"
					target="_blank"
				>
					Open
				</a>
			</div>
		</div>
	);
};

const AxisSelect = ({
	label,
	value,
	options,
	disabled,
	onChange,
}: {
	label: string;
	value: string;
	options: Option[];
	disabled?: boolean;
	onChange: (value: string) => void;
}) => (
	<label className="text-text-sub-600 flex flex-col gap-1 text-xs">
		{label}
		<select
			className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 rounded-lg border px-2 py-1.5 text-xs disabled:opacity-40"
			disabled={disabled}
			onChange={(event) => onChange(event.target.value)}
			value={disabled ? '' : value}
		>
			{disabled ? <option value="">Every value</option> : null}
			{options.map((option) => (
				<option
					key={option.value}
					value={option.value}
				>
					{option.label}
				</option>
			))}
		</select>
	</label>
);

export const MatrixView = ({
	defaultScheme,
	onOpenInPlayground,
}: {
	defaultScheme: ColorScheme;
	onOpenInPlayground: (payload: MatrixOpenPayload) => void;
}) => {
	const [settings, setSettings] = useState<MatrixSettings>({
		age: 'unknown',
		block: false,
		close: false,
		cols: 'place',
		fixed: { ...DEFAULTS, scheme: defaultScheme },
		gpc: false,
		iab: false,
		rows: 'design',
		tools: 'marketing',
		width: 300,
	});
	const [nonce, setNonce] = useState(1);

	const designOptions = useMemo<Option[]>(
		() => DESIGNS.map((d) => ({ label: d.title, value: d.id })),
		[]
	);

	const axes = useMemo<Record<AxisKey, Axis>>(
		() => ({
			container: {
				key: 'container',
				label: 'Container',
				options: MATRIX_CONTAINERS,
			},
			design: { key: 'design', label: 'Design', options: designOptions },
			language: {
				key: 'language',
				label: 'Language / RTL',
				options: MATRIX_LANGUAGES,
			},
			place: { key: 'place', label: 'Place (policy)', options: MATRIX_PLACES },
			scheme: { key: 'scheme', label: 'Color scheme', options: MATRIX_SCHEMES },
			state: { key: 'state', label: 'State', options: MATRIX_STATES },
			viewport: {
				key: 'viewport',
				label: 'Viewport',
				options: MATRIX_VIEWPORTS,
			},
		}),
		[designOptions]
	);

	const rowAxis = axes[settings.rows];
	const colAxis = axes[settings.cols];
	const count = rowAxis.options.length * colAxis.options.length;

	const update = (patch: Partial<MatrixSettings>) =>
		setSettings((current) => ({ ...current, ...patch }));

	const setAxis = (which: 'rows' | 'cols', key: AxisKey) => {
		const other = which === 'rows' ? 'cols' : 'rows';
		update(
			settings[other] === key
				? { [other]: settings[which], [which]: key }
				: { [which]: key }
		);
	};

	const axisOptions: Option[] = AXIS_KEYS.map((key) => ({
		label: axes[key].label,
		value: key,
	}));

	return (
		<div className="grid min-h-0 gap-4 p-4 sm:p-6">
			<section className="border-stroke-soft-200 bg-bg-white-0 grid gap-3 rounded-xl border p-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h2 className="text-sm font-semibold">
							Component &amp; policy skew matrix
						</h2>
						<p className="text-text-sub-600 text-xs">
							Compare any two dimensions side by side across live isolated
							frames. Hover a cell to open that exact skew in the Playground.
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-text-sub-600 font-mono text-xs">
							{rowAxis.options.length} × {colAxis.options.length} = {count}{' '}
							frames
						</span>
						<Button
							mode="stroke"
							onClick={() => setNonce((n) => n + 1)}
							size="xs"
							variant="neutral"
						>
							<RotateCcw className="size-3.5" />
							Replay all
						</Button>
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					<span className="text-text-sub-600 me-1 text-xs">Presets:</span>
					{PRESETS.map((preset) => {
						const active =
							settings.rows === preset.patch.rows &&
							settings.cols === preset.patch.cols;
						return (
							<Button
								key={preset.label}
								mode={active ? 'filled' : 'stroke'}
								onClick={() => update(preset.patch)}
								size="xs"
								variant={active ? 'primary' : 'neutral'}
							>
								{preset.label}
							</Button>
						);
					})}
				</div>

				<div className="flex flex-wrap items-end gap-3 pt-1">
					<AxisSelect
						label="Rows"
						onChange={(v) => setAxis('rows', v as AxisKey)}
						options={axisOptions}
						value={settings.rows}
					/>
					<AxisSelect
						label="Columns"
						onChange={(v) => setAxis('cols', v as AxisKey)}
						options={axisOptions}
						value={settings.cols}
					/>
					<span className="bg-stroke-soft-200 mx-0.5 h-8 w-px self-end" />
					{AXIS_KEYS.map((key) => (
						<AxisSelect
							disabled={key === settings.rows || key === settings.cols}
							key={key}
							label={axes[key].label}
							onChange={(value) =>
								update({ fixed: { ...settings.fixed, [key]: value } })
							}
							options={axes[key].options}
							value={settings.fixed[key]}
						/>
					))}
					<AxisSelect
						label="Tools"
						onChange={(tools) => update({ tools })}
						options={TOOL_SETS.map((t) => ({ label: t.label, value: t.id }))}
						value={settings.tools}
					/>
					<AxisSelect
						label="Age"
						onChange={(age) => update({ age: age as AgeChoice })}
						options={SHOWCASE_AGES.map(([value, label]) => ({ label, value }))}
						value={settings.age}
					/>
					<label className="flex items-center gap-1.5 self-end pb-1.5 text-xs">
						<input
							checked={settings.gpc}
							onChange={(e) => update({ gpc: e.target.checked })}
							type="checkbox"
						/>
						GPC
					</label>
					<label className="flex items-center gap-1.5 self-end pb-1.5 text-xs">
						<input
							checked={settings.iab}
							onChange={(e) => update({ iab: e.target.checked })}
							type="checkbox"
						/>
						IAB TCF
					</label>
					<label className="flex items-center gap-1.5 self-end pb-1.5 text-xs">
						<input
							checked={settings.block}
							onChange={(e) => update({ block: e.target.checked })}
							type="checkbox"
						/>
						Block
					</label>
					<label className="flex items-center gap-1.5 self-end pb-1.5 text-xs">
						<input
							checked={settings.close}
							onChange={(e) => update({ close: e.target.checked })}
							type="checkbox"
						/>
						Close ×
					</label>
					<label className="text-text-sub-600 flex flex-col gap-1 text-xs">
						Cell {settings.width}px
						<input
							max={640}
							min={220}
							onChange={(e) => update({ width: Number(e.target.value) })}
							step={20}
							type="range"
							value={settings.width}
						/>
					</label>
				</div>
			</section>

			<div className="overflow-x-auto pb-8">
				<table className="border-separate border-spacing-3">
					<thead>
						<tr>
							<th
								aria-label="Row"
								className="sticky left-0 z-10"
							/>
							{colAxis.options.map((col) => (
								<th
									className="text-text-sub-600 text-left text-xs font-medium"
									key={col.value}
								>
									{col.label}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rowAxis.options.map((row) => (
							<tr key={row.value}>
								<th className="text-text-sub-600 sticky left-0 z-10 w-36 pr-2 text-left align-top text-xs font-medium">
									{row.label}
								</th>
								{colAxis.options.map((col) => {
									const values: Selection = {
										...settings.fixed,
										[settings.rows]: row.value,
										[settings.cols]: col.value,
									};
									const src = buildCellSrc(values, settings, nonce);
									const [containerType = 'card', position = 'start'] =
										values.container.split(':');
									const [territory = 'GB', placeIab] = values.place.split('+');
									let viewportName: 'desktop' | 'phone' | 'tablet' = 'desktop';
									if (values.viewport.startsWith('390')) {
										viewportName = 'phone';
									} else if (values.viewport.startsWith('820')) {
										viewportName = 'tablet';
									}
									const knownPlace =
										PLACES.find((p) => p.territory === territory)?.territory ??
										'GB';
									return (
										<td
											className="align-top"
											key={col.value}
										>
											<Cell
												key={src}
												onOpenInPlayground={() =>
													onOpenInPlayground({
														age: settings.age,
														block: settings.block,
														close: settings.close,
														containerType: containerType as ContainerType,
														design: values.design as DesignId,
														gpc: settings.gpc,
														iab: settings.iab || placeIab === 'iab',
														language: values.language as LanguageCode,
														placeTerritory: knownPlace,
														position,
														scheme: values.scheme as ColorScheme,
														tools: settings.tools,
														viewport: viewportName,
													})
												}
												src={src}
												viewport={values.viewport}
												width={settings.width}
											/>
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
};
