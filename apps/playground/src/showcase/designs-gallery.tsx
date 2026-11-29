import { ExternalLink, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { CodePanel } from '../designs/code-panel';
import { DESIGNS } from '../designs/registry';
import type { DesignDefinition, DesignId } from '../designs/registry';
import { PLAYGROUND_LANGUAGES } from '../model/languages';
import type { LanguageCode } from '../model/languages';
import type { ColorScheme } from '../settings';
import { Badge, Button } from '../ui';
import { PLACES, TOOL_SETS } from './options';

const CONTAINER_OVERRIDES = [
	{ label: 'Policy default', value: 'default' },
	{ label: 'Card · start', value: 'card:start' },
	{ label: 'Card · end', value: 'card:end' },
	{ label: 'Card · centre', value: 'card:center' },
	{ label: 'Bar · bottom', value: 'banner:bottom' },
	{ label: 'Bar · top', value: 'banner:top' },
	{ label: 'Drawer · end', value: 'drawer:end' },
	{ label: 'Drawer · bottom', value: 'drawer:bottom' },
] as const;

const MARKETING_KEYS = (TOOL_SETS[0]?.keys ?? []).join(',');

const buildDesignSrc = (
	design: DesignDefinition,
	scheme: ColorScheme,
	placeOverride: string,
	containerOverride: string,
	language: LanguageCode,
	iab: boolean,
	run: number
): string => {
	const territory =
		placeOverride === 'default' ? (design.galleryPlace ?? 'GB') : placeOverride;
	const params = new URLSearchParams({
		age: 'unknown',
		design: design.id,
		gpc: '0',
		iab: iab ? '1' : '0',
		isolated: '1',
		lang: language,
		place: territory,
		run: String(run),
		scenario: 'showcase',
		scheme,
		vendors: MARKETING_KEYS,
	});
	if (design.galleryState && design.galleryState !== 'first') {
		params.set('state', design.galleryState);
	}
	if (containerOverride !== 'default') {
		const [type, at] = containerOverride.split(':');
		if (type && at) {
			params.set('layout', type);
			params.set('at', at);
		}
	}
	return `/frame?${params.toString()}`;
};

const DesignRow = ({
	design,
	index,
	scheme,
	placeOverride,
	containerOverride,
	language,
	iab,
	onTryInPlayground,
}: {
	design: DesignDefinition;
	index: number;
	scheme: ColorScheme;
	placeOverride: string;
	containerOverride: string;
	language: LanguageCode;
	iab: boolean;
	onTryInPlayground: (
		designId: DesignId,
		placeTerritory?: string,
		extras?: { iab?: boolean; language?: LanguageCode }
	) => void;
}) => {
	const [run, setRun] = useState(1);
	const src = buildDesignSrc(
		design,
		scheme,
		placeOverride,
		containerOverride,
		language,
		iab,
		run
	);
	const height = design.galleryHeight ?? 520;

	return (
		<section
			className="scroll-mt-6"
			id={`design-${design.id}`}
		>
			<div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<span className="text-text-sub-600 font-mono text-xs">
					{String(index + 1).padStart(2, '0')}
				</span>
				<h2 className="text-base font-semibold tracking-tight">
					{design.title}
				</h2>
				<Badge
					color="gray"
					size="sm"
					variant="stroke"
				>
					{design.layer}
				</Badge>
			</div>
			<p className="text-text-sub-600 mb-4 max-w-3xl text-xs">
				{design.summary}
			</p>
			<div
				className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2"
				style={{ ['--row-h' as string]: `${height}px` }}
			>
				<div className="border-stroke-soft-200 bg-bg-white-0 flex flex-col overflow-hidden rounded-xl border shadow-xs">
					<div className="border-stroke-soft-200 flex items-center justify-between gap-2 border-b px-2.5 py-1.5">
						<span className="text-text-sub-600 font-mono text-xs">
							{placeOverride === 'default'
								? (design.galleryPlace ?? 'GB')
								: placeOverride}
							{language === 'en' ? '' : ` · ${language.toUpperCase()}`}
							{iab ? ' · IAB' : ''}
							{design.galleryState && design.galleryState !== 'first'
								? ` · ${design.galleryState}`
								: ''}
						</span>
						<div className="flex items-center gap-1">
							<Button
								mode="ghost"
								onClick={() =>
									onTryInPlayground(
										design.id,
										placeOverride === 'default'
											? design.galleryPlace
											: placeOverride,
										{ iab, language }
									)
								}
								size="xs"
								variant="primary"
							>
								Try in Playground
							</Button>
							<Button
								mode="ghost"
								onClick={() => setRun((n) => n + 1)}
								size="xs"
								variant="neutral"
							>
								<RotateCcw className="size-3.5" />
								Replay
							</Button>
							<a
								className="text-text-sub-600 hover:bg-bg-weak-50 hover:text-text-strong-950 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs"
								href={src}
								rel="noreferrer"
								target="_blank"
							>
								<ExternalLink className="size-3.5" />
								Open
							</a>
						</div>
					</div>
					{/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin interactive design preview frame. */}
					<iframe
						className="h-[var(--row-h)] w-full border-0"
						key={`${scheme}-${placeOverride}-${containerOverride}-${language}-${iab}-${run}`}
						loading="lazy"
						src={src}
						title={`${design.title} preview`}
					/>
				</div>
				<div className="h-[calc(var(--row-h)+2.5rem)] min-h-0 min-w-0 max-lg:h-auto max-lg:max-h-[32rem]">
					<CodePanel sources={design.sources} />
				</div>
			</div>
		</section>
	);
};

export const DesignsGallery = ({
	scheme,
	onTryInPlayground,
}: {
	scheme: ColorScheme;
	onTryInPlayground: (
		designId: DesignId,
		placeTerritory?: string,
		extras?: { iab?: boolean; language?: LanguageCode }
	) => void;
}) => {
	const [placeOverride, setPlaceOverride] = useState('default');
	const [containerOverride, setContainerOverride] = useState('default');
	const [language, setLanguage] = useState<LanguageCode>('en');
	const [iab, setIab] = useState(false);

	return (
		<div className="mx-auto grid w-full max-w-[96rem] gap-8 p-4 sm:p-6">
			<div className="border-stroke-soft-200 bg-bg-white-0 grid gap-3 rounded-xl border p-4">
				<div className="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h2 className="text-sm font-semibold">
							Banner designs &amp; customization layers
						</h2>
						<p className="text-text-sub-600 text-xs">
							Every styling approach from the showcase and theme presets,
							running live against the real policy engine beside the code that
							produces it.
						</p>
					</div>
					<div className="flex flex-wrap items-end gap-3">
						<label className="text-text-sub-600 grid gap-1 text-xs">
							Place override
							<select
								className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 rounded-lg border px-2.5 py-1.5 text-xs"
								onChange={(event) => setPlaceOverride(event.target.value)}
								value={placeOverride}
							>
								<option value="default">Each design&apos;s default</option>
								{PLACES.map((p) => (
									<option
										key={p.id}
										value={p.territory}
									>
										{p.flag} {p.label} ({p.territory})
									</option>
								))}
							</select>
						</label>
						<label className="text-text-sub-600 grid gap-1 text-xs">
							Container override
							<select
								className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 rounded-lg border px-2.5 py-1.5 text-xs"
								onChange={(event) => setContainerOverride(event.target.value)}
								value={containerOverride}
							>
								{CONTAINER_OVERRIDES.map((opt) => (
									<option
										key={opt.value}
										value={opt.value}
									>
										{opt.label}
									</option>
								))}
							</select>
						</label>
						<label className="text-text-sub-600 grid gap-1 text-xs">
							Language &amp; RTL
							<select
								className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 rounded-lg border px-2.5 py-1.5 text-xs"
								onChange={(event) =>
									setLanguage(event.target.value as LanguageCode)
								}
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
						<label className="flex items-center gap-1.5 self-end pb-1.5 text-xs">
							<input
								checked={iab}
								onChange={(e) => setIab(e.target.checked)}
								type="checkbox"
							/>
							IAB TCF 2.4
						</label>
					</div>
				</div>
				<nav
					aria-label="Jump to design"
					className="flex flex-wrap gap-1.5 pt-1"
				>
					{DESIGNS.map((design) => (
						<button
							className="border-stroke-soft-200 bg-bg-weak-50 text-text-sub-600 hover:text-text-strong-950 cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors"
							key={design.id}
							onClick={() =>
								document
									.getElementById(`design-${design.id}`)
									?.scrollIntoView({ behavior: 'smooth', block: 'start' })
							}
							type="button"
						>
							{design.title}
						</button>
					))}
				</nav>
			</div>

			<div className="grid gap-12">
				{DESIGNS.map((design, index) => (
					<DesignRow
						containerOverride={containerOverride}
						design={design}
						iab={iab}
						index={index}
						key={design.id}
						language={language}
						onTryInPlayground={onTryInPlayground}
						placeOverride={placeOverride}
						scheme={scheme}
					/>
				))}
			</div>
		</div>
	);
};
