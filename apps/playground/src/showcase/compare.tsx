import { useMemo } from 'react';

import { placeOutcome, primaryReason } from '../model/compare';
import type { PlaceOutcome, ToolOutcome } from '../model/compare';
import { packById } from '../model/packs';
import { artifactFor, servicesFromKeys } from '../model/project';
import type { ProjectConfig } from '../model/project';
import { ageInput } from '../scenarios';
import type { AgeChoice } from '../scenarios';
import { Badge, TableWrap } from '../ui';
import type { BadgeColor } from '../ui';
import { FIRST_LAYER_WORDS, PLACES, reasonWords } from './options';
import type { ShowcasePlace } from './options';

const PACKS = packById({ ukNoticeFloor: true });

const toolState = function toolState(tool: ToolOutcome): {
	color: BadgeColor;
	text: string;
} {
	if (tool.open) {
		return { color: 'green', text: 'Runs' };
	}
	if (tool.requirement === 'prohibited') {
		return { color: 'red', text: 'Not allowed' };
	}
	const reason = primaryReason(tool.requirement, tool.reasons);
	if (!reason) {
		return { color: 'gray', text: 'Blocked' };
	}
	if (reason.kind === 'signal-active') {
		return { color: 'orange', text: 'Off: GPC' };
	}
	if (reason.kind === 'no-grant') {
		return { color: 'red', text: 'Waits for consent' };
	}
	return { color: 'yellow', text: reasonWords(reason) };
};

const FIRST_LAYER_SHORT: Record<string, string> = {
	choice: 'Choice banner',
	none: 'No banner',
	notice: 'Notice banner',
};

const Row = ({
	place,
	outcome,
	current,
	onPick,
}: {
	place: ShowcasePlace;
	outcome: PlaceOutcome;
	current: boolean;
	onPick: () => void;
}) => (
	<tr
		className={`border-t border-(--rule) ${current ? 'bg-bg-weak-50/70' : ''}`}
		data-testid={`compare-row-${place.id}`}
	>
		<th
			className="w-48 px-3 py-3 text-left align-top font-normal whitespace-normal"
			scope="row"
		>
			<button
				className="text-primary cursor-pointer text-start text-xs font-medium underline-offset-4 hover:underline"
				onClick={onPick}
				type="button"
			>
				<span className="me-1.5">{place.flag}</span>
				{place.label}
			</button>
			{place.caveat && !place.caveatTools ? (
				<span className="text-text-sub-600 mt-0.5 block text-[11px] italic">
					{place.caveat}
				</span>
			) : null}
			<span className="text-text-sub-600 mt-0.5 block text-[11px]">
				{outcome.packs
					.map((id) => PACKS.get(id)?.display.en?.title ?? id)
					.join(' + ') || 'Fallback'}
			</span>
		</th>
		<td
			className="px-3 py-3 align-top whitespace-normal"
			data-testid={`compare-first-${place.id}`}
			title={FIRST_LAYER_WORDS[outcome.firstLayer]}
		>
			{FIRST_LAYER_SHORT[outcome.firstLayer] ?? outcome.firstLayer}
		</td>
		<td className="px-3 py-3 align-top whitespace-normal">
			{outcome.links.length > 0 ? outcome.links.join(', ') : '—'}
		</td>
		<td className="px-3 py-3 align-top whitespace-normal">{outcome.gpc}</td>
		<td className="px-3 py-3 align-top whitespace-normal">
			<ul className="grid gap-1">
				{outcome.tools.map((tool) => {
					const { color, text } = toolState(tool);
					return (
						<li
							data-open={tool.open}
							data-testid={`compare-tool-${place.id}-${tool.key}`}
							key={tool.key}
						>
							<Badge
								color={color}
								size="sm"
							>
								{tool.label}: {text}
							</Badge>
						</li>
					);
				})}
			</ul>
		</td>
	</tr>
);

const COMPARE_AT = new Date().toISOString();

export const ComparePlaces = ({
	keys,
	age,
	gpc,
	currentPlace,
	onPick,
}: {
	keys: readonly string[];
	age: AgeChoice;
	gpc: boolean;
	currentPlace: string;
	onPick: (placeId: string) => void;
}) => {
	const rows = useMemo(() => {
		const config: ProjectConfig = {
			packs: { ukNoticeFloor: true },
			services: servicesFromKeys(keys),
		};
		const artifact = artifactFor(config);
		return PLACES.map((place) => ({
			outcome: placeOutcome(
				artifact,
				config,
				place.territory,
				ageInput(age),
				gpc,
				COMPARE_AT
			),
			place,
		}));
	}, [keys, age, gpc]);

	return (
		<div
			className="grid content-start gap-3"
			data-testid="compare-places"
		>
			<p className="text-text-sub-600 text-xs">
				The same site in every place, for a visitor who has not chosen anything
				yet. Computed by the policy engine from each place’s draft pack; pick a
				place to see it in the live preview. Illustrative, not reviewed by
				counsel.
			</p>
			<TableWrap>
				<thead>
					<tr className="text-text-sub-600 border-b border-(--rule)">
						<th className="px-3 py-2 font-medium">Place</th>
						<th className="px-3 py-2 font-medium">First thing they see</th>
						<th className="px-3 py-2 font-medium">Links on every page</th>
						<th className="px-3 py-2 font-medium">GPC</th>
						<th className="px-3 py-2 font-medium">
							Tools once the page shows, before any choice
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.map(({ place, outcome }) => (
						<Row
							current={place.id === currentPlace}
							key={place.id}
							onPick={() => onPick(place.id)}
							outcome={outcome}
							place={place}
						/>
					))}
				</tbody>
			</TableWrap>
		</div>
	);
};
