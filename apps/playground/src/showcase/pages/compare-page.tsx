import type { AgeChoice } from '../../scenarios';
import { Segmented } from '../../ui';
import { ComparePlaces } from '../compare';
import { SHOWCASE_AGES, TOOL_SETS } from '../options';

export const ComparePage = ({
	tools,
	onToolsChange,
	age,
	onAgeChange,
	gpc,
	onGpcChange,
	keys,
	currentPlace,
	onPickPlace,
}: {
	tools: string;
	onToolsChange: (tools: string) => void;
	age: AgeChoice;
	onAgeChange: (age: AgeChoice) => void;
	gpc: boolean;
	onGpcChange: (gpc: boolean) => void;
	keys: readonly string[];
	currentPlace: string;
	onPickPlace: (placeId: string) => void;
}) => (
	<div className="mx-auto grid w-full max-w-[96rem] gap-5 p-4 sm:p-6">
		<section className="border-stroke-soft-200 bg-bg-white-0 flex flex-wrap items-end gap-4 rounded-xl border p-4">
			<div className="grid gap-1.5">
				<span className="text-text-sub-600 text-xs font-medium">
					Tools on the site
				</span>
				<Segmented
					onChange={onToolsChange}
					options={TOOL_SETS.map((t) => [t.id, t.label] as const)}
					testId="compare-tools"
					value={tools}
				/>
			</div>

			<div className="grid gap-1.5">
				<span className="text-text-sub-600 text-xs font-medium">
					Visitor age
				</span>
				<Segmented
					onChange={(v) => onAgeChange(v as AgeChoice)}
					options={SHOWCASE_AGES}
					testId="compare-age"
					value={age}
				/>
			</div>

			<div className="grid gap-1.5">
				<span className="text-text-sub-600 text-xs font-medium">
					GPC signal
				</span>
				<Segmented
					onChange={(v) => onGpcChange(v === 'on')}
					options={[
						['off', 'Off'],
						['on', 'On'],
					]}
					testId="compare-gpc"
					value={gpc ? 'on' : 'off'}
				/>
			</div>
		</section>

		<section className="border-stroke-soft-200 bg-bg-white-0 rounded-xl border p-4">
			<ComparePlaces
				age={age}
				currentPlace={currentPlace}
				gpc={gpc}
				keys={keys}
				onPick={onPickPlace}
			/>
		</section>
	</div>
);
