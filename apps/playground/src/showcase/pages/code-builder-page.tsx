import { useMemo } from 'react';

import { generatePlaygroundCode } from '../../designs/code-generator';
import { CodePanel } from '../../designs/code-panel';
import { DESIGNS } from '../../designs/registry';
import type { DesignId } from '../../designs/registry';
import {
	blocksPage,
	centred,
	CONTAINER_TYPES,
	EDGE_STYLES,
	POSITIONS,
	withType,
} from '../../layout';
import type { Layout } from '../../layout';
import { PLAYGROUND_LANGUAGES } from '../../model/languages';
import type { LanguageCode } from '../../model/languages';
import type { Delivery } from '../../scenarios';
import { Button, Segmented } from '../../ui';
import { PLACES } from '../options';

export const CodeBuilderPage = ({
	placeId,
	placeTerritory,
	onPlaceChange,
	design,
	onDesignChange,
	delivery,
	onDeliveryChange,
	layout,
	onLayoutChange,
	iab,
	onIabChange,
	language,
	onLanguageChange,
	keys,
	onOpenLivePreview,
}: {
	placeId: string;
	placeTerritory: string;
	onPlaceChange: (placeId: string) => void;
	design: DesignId;
	onDesignChange: (design: DesignId) => void;
	delivery: Delivery;
	onDeliveryChange: (delivery: Delivery) => void;
	layout: Layout;
	onLayoutChange: (layout: Layout) => void;
	iab: boolean;
	onIabChange: (iab: boolean) => void;
	language: LanguageCode;
	onLanguageChange: (language: LanguageCode) => void;
	keys: readonly string[];
	onOpenLivePreview: () => void;
}) => {
	const sources = useMemo(
		() =>
			generatePlaygroundCode({
				delivery,
				design,
				iab,
				keys,
				language,
				layout,
				placeTerritory,
			}),
		[delivery, design, iab, keys, language, layout, placeTerritory]
	);

	return (
		<div className="mx-auto grid w-full max-w-[96rem] gap-5 p-4 sm:p-6 lg:grid-cols-[360px_minmax(0,1fr)]">
			<section className="border-stroke-soft-200 bg-bg-white-0 grid content-start gap-4 rounded-xl border p-4">
				<div>
					<h2 className="text-sm font-semibold">SDK configuration</h2>
					<p className="text-text-sub-600 text-xs">
						Every control regenerates copy-pasteable React, theme, CSS and
						policy config files in real time.
					</p>
				</div>

				<label className="grid gap-1 text-xs font-medium">
					Design &amp; theme
					<select
						className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-9 rounded-lg border px-2.5 text-xs font-normal"
						onChange={(e) => onDesignChange(e.target.value as DesignId)}
						value={design}
					>
						{DESIGNS.map((d) => (
							<option
								key={d.id}
								value={d.id}
							>
								{d.title} — {d.layer}
							</option>
						))}
					</select>
				</label>

				<div className="grid gap-1.5">
					<span className="text-xs font-medium">Delivery mode</span>
					<Segmented
						className="w-full"
						onChange={(v) => onDeliveryChange(v as Delivery)}
						options={[
							['hosted', 'Hosted'],
							['manifest', 'Manifest'],
							['offline', 'Offline'],
						]}
						value={delivery}
					/>
				</div>

				<label className="grid gap-1 text-xs font-medium">
					Example jurisdiction
					<select
						className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-9 rounded-lg border px-2.5 text-xs font-normal"
						onChange={(e) => onPlaceChange(e.target.value)}
						value={placeId}
					>
						{PLACES.map((p) => (
							<option
								key={p.id}
								value={p.id}
							>
								{p.flag} {p.label} ({p.territory})
							</option>
						))}
					</select>
				</label>

				<label className="grid gap-1 text-xs font-medium">
					Language &amp; RTL
					<select
						className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-9 rounded-lg border px-2.5 text-xs font-normal"
						onChange={(e) => onLanguageChange(e.target.value as LanguageCode)}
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

				<div className="grid gap-1.5">
					<span className="text-xs font-medium">IAB TCF 2.4</span>
					<Segmented
						className="w-full"
						onChange={(v) => onIabChange(v === 'on')}
						options={[
							['off', 'Standard'],
							['on', 'IAB TCF 2.4'],
						]}
						value={iab ? 'on' : 'off'}
					/>
				</div>

				<div className="border-stroke-soft-200 grid gap-3 border-t pt-3">
					<div className="grid gap-1.5">
						<span className="text-xs font-medium">Prompt container</span>
						<Segmented
							className="w-full"
							onChange={(v) =>
								onLayoutChange(withType(layout, v as Layout['type']))
							}
							options={CONTAINER_TYPES}
							value={layout.type}
						/>
					</div>

					<div className="grid gap-1.5">
						<span className="text-xs font-medium">Position</span>
						<Segmented
							className="w-full"
							onChange={(position) => onLayoutChange({ ...layout, position })}
							options={POSITIONS[layout.type]}
							value={layout.position}
						/>
					</div>

					<div className="grid grid-cols-3 gap-2">
						<div className="grid gap-1">
							<span className="text-xs font-medium">Edges</span>
							<Segmented
								className="w-full"
								onChange={(edgeStyle) =>
									onLayoutChange({
										...layout,
										edgeStyle: edgeStyle as Layout['edgeStyle'],
									})
								}
								options={EDGE_STYLES}
								value={layout.edgeStyle}
							/>
						</div>
						<div className="grid gap-1">
							<span className="text-xs font-medium">Block</span>
							<Segmented
								className="w-full"
								disabled={centred(layout) ? ['off'] : []}
								onChange={(v) =>
									onLayoutChange({ ...layout, block: v === 'on' })
								}
								options={[
									['off', 'Off'],
									['on', 'On'],
								]}
								value={blocksPage(layout) ? 'on' : 'off'}
							/>
						</div>
						<div className="grid gap-1">
							<span className="text-xs font-medium">Close ×</span>
							<Segmented
								className="w-full"
								onChange={(v) =>
									onLayoutChange({ ...layout, close: v === 'on' })
								}
								options={[
									['off', 'Off'],
									['on', 'On'],
								]}
								value={layout.close ? 'on' : 'off'}
							/>
						</div>
					</div>
				</div>

				<Button
					mode="filled"
					onClick={onOpenLivePreview}
					size="sm"
					variant="primary"
				>
					Open in Live preview
				</Button>
			</section>

			<div className="min-h-[640px] min-w-0 lg:h-[calc(100dvh-108px)]">
				<CodePanel
					badge="Live"
					sources={sources}
				/>
			</div>
		</div>
	);
};
