import { ExternalLink, RotateCcw } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { generatePlaygroundCode } from '../../designs/code-generator';
import { CodePanel } from '../../designs/code-panel';
import { DESIGNS } from '../../designs/registry';
import type { DesignId, PreviewState } from '../../designs/registry';
import {
	DEFAULT_LAYOUT,
	EDGE_STYLES,
	layoutParams,
	POSITIONS,
	withType,
} from '../../layout';
import type { ContainerType, Layout } from '../../layout';
import { PLAYGROUND_LANGUAGES } from '../../model/languages';
import type { LanguageCode } from '../../model/languages';
import {
	SchemeSyncedIframe,
	withSchemeParam,
} from '../../playground/scheme-iframe';
import type { ColorScheme } from '../../settings';
import { Badge, Button, Segmented } from '../../ui';
import { TOOL_SETS } from '../options';

const IAB_PLACES = [
	{ label: 'Germany (DE)', territory: 'DE' },
	{ label: 'UK (GB)', territory: 'GB' },
	{ label: 'Spain (ES)', territory: 'ES' },
] as const;

const IAB_DESIGNS = DESIGNS.filter((d) => d.id !== 'headless');
const MARKETING_KEYS = TOOL_SETS[0]?.keys ?? [];

export const IabPage = ({
	scheme,
	onOpenInPlayground,
}: {
	scheme: ColorScheme;
	onOpenInPlayground: (config: {
		design: DesignId;
		language: LanguageCode;
		placeTerritory: string;
	}) => void;
}) => {
	const [place, setPlace] = useState<string>('DE');
	const [design, setDesign] = useState<DesignId>('stock');
	const [language, setLanguage] = useState<LanguageCode>('en');
	const [state, setState] = useState<PreviewState>('first');
	const [layout, setLayout] = useState<Layout>(DEFAULT_LAYOUT);
	const [viewport, setViewport] = useState<'desktop' | 'phone'>('desktop');
	const [run, setRun] = useState(1);
	const frameRef = useRef<HTMLIFrameElement>(null);

	const baseSrc = useMemo(() => {
		const params = new URLSearchParams({
			age: 'unknown',
			design,
			gpc: '0',
			iab: '1',
			isolated: '1',
			lang: language,
			...layoutParams(layout),
			place,
			run: `iab-${run}`,
			scenario: 'showcase',
			state,
			vendors: MARKETING_KEYS.join(','),
		});
		return `/frame?${params.toString()}`;
	}, [design, language, layout, place, run, state]);
	const src = useMemo(
		() => withSchemeParam(baseSrc, scheme),
		[baseSrc, scheme]
	);

	const codeSources = useMemo(
		() =>
			generatePlaygroundCode({
				delivery: 'hosted',
				design,
				iab: true,
				keys: MARKETING_KEYS,
				language,
				layout,
				placeTerritory: place,
			}),
		[design, language, layout, place]
	);

	return (
		<div className="mx-auto grid w-full max-w-[96rem] gap-5 p-4 sm:p-6">
			<section className="border-stroke-soft-200 bg-bg-white-0 flex flex-wrap items-end justify-between gap-4 rounded-xl border p-4">
				<div className="flex flex-wrap items-end gap-3">
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Jurisdiction
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setPlace(e.target.value)}
							value={place}
						>
							{IAB_PLACES.map((p) => (
								<option
									key={p.territory}
									value={p.territory}
								>
									{p.label}
								</option>
							))}
						</select>
					</label>
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Design &amp; theme
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setDesign(e.target.value as DesignId)}
							value={design}
						>
							{IAB_DESIGNS.map((d) => (
								<option
									key={d.id}
									value={d.id}
								>
									{d.title}
								</option>
							))}
						</select>
					</label>
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Language
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setLanguage(e.target.value as LanguageCode)}
							value={language}
						>
							{PLAYGROUND_LANGUAGES.map((l) => (
								<option
									key={l.code}
									value={l.code}
								>
									{l.label}
								</option>
							))}
						</select>
					</label>
					<div className="grid gap-1">
						<span className="text-text-sub-600 text-xs">Layout</span>
						<Segmented
							onChange={(v) =>
								setLayout((cur) => withType(cur, v as ContainerType))
							}
							options={[
								['card', 'Card'],
								['banner', 'Bar'],
								['pill', 'Pill'],
								['drawer', 'Drawer'],
							]}
							value={layout.type}
						/>
					</div>
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Position
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) =>
								setLayout((cur) => ({ ...cur, position: e.target.value }))
							}
							value={layout.position}
						>
							{POSITIONS[layout.type].map(([value, label]) => (
								<option
									key={value}
									value={value}
								>
									{label}
								</option>
							))}
						</select>
					</label>
					{layout.type === 'card' || layout.type === 'pill' ? null : (
						<div className="grid gap-1">
							<span className="text-text-sub-600 text-xs">Edge</span>
							<Segmented
								onChange={(edgeStyle) =>
									setLayout((cur) => ({ ...cur, edgeStyle }))
								}
								options={EDGE_STYLES}
								value={layout.edgeStyle}
							/>
						</div>
					)}
					<div className="grid gap-1">
						<span className="text-text-sub-600 text-xs">Surface state</span>
						<Segmented
							onChange={(v) => setState(v as PreviewState)}
							options={[
								['first', 'Folded'],
								['choices', 'Expanded'],
							]}
							value={state}
						/>
					</div>
					<div className="grid gap-1">
						<span className="text-text-sub-600 text-xs">Viewport</span>
						<Segmented
							onChange={(v) => setViewport(v as 'desktop' | 'phone')}
							options={[
								['desktop', 'Desktop'],
								['phone', 'Phone'],
							]}
							value={viewport}
						/>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<Button
						mode="stroke"
						onClick={() => setRun((n) => n + 1)}
						size="xs"
						variant="neutral"
					>
						<RotateCcw className="size-3.5" />
						Replay
					</Button>
					<Button
						mode="filled"
						onClick={() =>
							onOpenInPlayground({ design, language, placeTerritory: place })
						}
						size="xs"
						variant="primary"
					>
						Open in Live preview
					</Button>
				</div>
			</section>

			<div className="grid gap-4 xl:grid-cols-[1fr_minmax(380px,460px)]">
				<div className="border-stroke-soft-200 bg-bg-white-0 flex flex-col overflow-hidden rounded-xl border shadow-xs">
					<div className="border-stroke-soft-200 flex items-center justify-between gap-2 border-b px-3 py-2 text-xs">
						<div className="flex items-center gap-2">
							<Badge
								color="purple"
								size="sm"
							>
								IAB TCF 2.4
							</Badge>
							<span className="text-text-sub-600">
								CMP ID 160 · 11 purposes · 4 stacks · 4 GVL vendors (offline
								mock GVL)
							</span>
						</div>
						<a
							className="text-text-sub-600 hover:text-text-strong-950 inline-flex items-center gap-1"
							href={src}
							rel="noreferrer"
							target="_blank"
						>
							<ExternalLink className="size-3.5" />
							Open
						</a>
					</div>
					<div className="bg-bg-weak-50 grid min-h-[680px] place-items-center p-4">
						<div
							className={
								viewport === 'phone'
									? 'bg-bg-white-0 h-[760px] w-[390px] overflow-hidden rounded-[40px] border-[10px] border-neutral-900 shadow-xl'
									: 'border-stroke-soft-200 bg-bg-white-0 h-[680px] w-full overflow-hidden rounded-xl border shadow-sm'
							}
						>
							<SchemeSyncedIframe
								baseSrc={baseSrc}
								className="size-full border-0"
								frameRef={frameRef}
								scheme={scheme}
								title="IAB TCF 2.4 preview"
							/>
						</div>
					</div>
				</div>

				<div className="h-[720px] min-h-0 min-w-0 max-xl:h-auto max-xl:max-h-[34rem]">
					<CodePanel
						badge="Live IAB"
						sources={codeSources}
					/>
				</div>
			</div>
		</div>
	);
};
