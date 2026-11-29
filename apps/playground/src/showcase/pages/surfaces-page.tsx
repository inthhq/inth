import { RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { DESIGNS } from '../../designs/registry';
import type { DesignId } from '../../designs/registry';
import type { ColorScheme } from '../../settings';
import { Badge, Button } from '../../ui';
import { TOOL_SETS } from '../options';

const MARKETING_KEYS = (TOOL_SETS[0]?.keys ?? []).join(',');

const SURFACE_CARDS = [
	{
		badge: 'ConsentGate',
		description:
			'Wraps YouTube (<ConsentGate category="functionality">) and a personalized promo (<ConsentGate category="marketing">). Both themed placeholders sit right at the top of the frame.',
		focus: 'gates' as const,
		place: 'GB',
		state: 'rejected' as const,
		title: 'Gated embeds & promos (<ConsentGate>)',
	},
	{
		badge: 'OptOutConfirmation',
		description:
			'California CCPA/CPRA opt-out flow with persistent "Your Privacy Choices" & "Notice at Collection" links, GPC handling, and <OptOutConfirmation />.',
		focus: undefined,
		place: 'US-CA',
		state: 'choices' as const,
		title: 'US Opt-out & Confirmation (<OptOutConfirmation>)',
	},
	{
		badge: 'Choices & Trigger',
		description:
			'Reopened choices inside the stock banner container alongside <PrivacyChoicesLink /> in the footer and the floating <ConsentBannerTrigger />.',
		focus: undefined,
		place: 'DE',
		state: 'choices' as const,
		title: 'Reopened preferences & floating trigger',
	},
] as const;

export const SurfacesPage = ({
	scheme,
	onOpenInPlayground,
}: {
	scheme: ColorScheme;
	onOpenInPlayground: (config: {
		design: DesignId;
		placeTerritory: string;
	}) => void;
}) => {
	const [design, setDesign] = useState<DesignId>('editorial');
	const [run, setRun] = useState(1);

	return (
		<div className="mx-auto grid w-full max-w-[96rem] gap-5 p-4 sm:p-6">
			<section className="border-stroke-soft-200 bg-bg-white-0 flex flex-wrap items-end justify-between gap-4 rounded-xl border p-4">
				<div className="flex flex-wrap items-end gap-3">
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Apply design &amp; theme to all surfaces
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setDesign(e.target.value as DesignId)}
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
				</div>
				<Button
					mode="stroke"
					onClick={() => setRun((n) => n + 1)}
					size="xs"
					variant="neutral"
				>
					<RotateCcw className="size-3.5" />
					Replay all
				</Button>
			</section>

			<div className="grid gap-6">
				{SURFACE_CARDS.map((card) => {
					const query: Record<string, string> = {
						age: 'unknown',
						at: 'start',
						block: '0',
						close: '0',
						design,
						edge: 'inset',
						gpc: '0',
						iab: '0',
						isolated: '1',
						lang: 'en',
						layout: 'card',
						place: card.place,
						run: `surf-${card.place}-${card.state}-${run}`,
						scenario: 'showcase',
						scheme,
						state: card.state,
						vendors: MARKETING_KEYS,
					};
					if (card.focus) {
						query.focus = card.focus;
					}
					const src = `/frame?${new URLSearchParams(query).toString()}`;

					return (
						<section
							className="border-stroke-soft-200 bg-bg-white-0 overflow-hidden rounded-xl border shadow-xs"
							key={card.title}
						>
							<div className="border-stroke-soft-200 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
								<div className="grid gap-0.5">
									<div className="flex items-center gap-2">
										<h2 className="text-sm font-semibold">{card.title}</h2>
										<Badge
											color="blue"
											size="sm"
										>
											{card.badge}
										</Badge>
									</div>
									<p className="text-text-sub-600 text-xs">
										{card.description}
									</p>
								</div>
								<Button
									mode="ghost"
									onClick={() =>
										onOpenInPlayground({ design, placeTerritory: card.place })
									}
									size="xs"
									variant="primary"
								>
									Try in Live preview
								</Button>
							</div>
							{/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin interactive playground preview frame. */}
							<iframe
								className="h-[560px] w-full border-0"
								key={src}
								loading="lazy"
								src={src}
								title={card.title}
							/>
						</section>
					);
				})}
			</div>
		</div>
	);
};
