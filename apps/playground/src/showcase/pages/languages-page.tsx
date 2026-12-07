import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { DESIGNS } from '../../designs/registry';
import type { DesignId, PreviewState } from '../../designs/registry';
import { PLAYGROUND_LANGUAGES } from '../../model/languages';
import type { LanguageCode, PlaygroundLanguage } from '../../model/languages';
import type { ReadyMessage } from '../../navigation';
import { SchemeSyncedIframe } from '../../playground/scheme-iframe';
import type { ColorScheme } from '../../settings';
import { Badge, Button } from '../../ui';
import { PLACES, TOOL_SETS } from '../options';

const MARKETING_KEYS = (TOOL_SETS[0]?.keys ?? []).join(',');

const CONTAINERS = [
	{ label: 'Card · start', value: 'card:start' },
	{ label: 'Bar · bottom', value: 'banner:bottom' },
	{ label: 'Drawer · end', value: 'drawer:end' },
] as const;

const LanguageCard = ({
	lang,
	baseSrc,
	scheme,
	active,
	onDone,
	onTry,
}: {
	lang: PlaygroundLanguage;
	baseSrc: string;
	scheme: ColorScheme;
	active: boolean;
	onDone: () => void;
	onTry: () => void;
}) => {
	const [ready, setReady] = useState(false);
	const frame = useRef<HTMLIFrameElement>(null);
	const reported = useRef(false);

	useEffect(() => {
		if (!active || ready) {
			return;
		}
		const finish = () => {
			if (!reported.current) {
				reported.current = true;
				setReady(true);
				onDone();
			}
		};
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
				finish();
			}
		};
		window.addEventListener('message', onMessage);
		const timer = window.setTimeout(finish, 4000);
		return () => {
			window.removeEventListener('message', onMessage);
			window.clearTimeout(timer);
		};
	}, [active, ready, onDone]);

	return (
		<article className="border-stroke-soft-200 bg-bg-white-0 flex flex-col overflow-hidden rounded-xl border shadow-xs">
			<div className="border-stroke-soft-200 flex items-center justify-between gap-2 border-b px-3 py-2">
				<div className="flex items-center gap-2">
					<span className="text-sm font-medium">{lang.label}</span>
					<Badge
						color={lang.dir === 'rtl' ? 'orange' : 'gray'}
						size="sm"
					>
						{lang.dir.toUpperCase()}
					</Badge>
				</div>
				<Button
					mode="ghost"
					onClick={onTry}
					size="xs"
					variant="primary"
				>
					Try in Live preview
				</Button>
			</div>
			<div className="relative h-[460px] w-full">
				{active ? (
					<SchemeSyncedIframe
						baseSrc={baseSrc}
						className="size-full border-0"
						frameRef={frame}
						scheme={scheme}
						title={`${lang.label} preview`}
					/>
				) : null}
				{ready ? null : (
					<div className="bg-bg-weak-50/75 text-text-sub-600 pointer-events-none absolute inset-0 grid place-items-center text-xs">
						{active ? 'Loading preview…' : 'Queued…'}
					</div>
				)}
			</div>
		</article>
	);
};

export const LanguagesPage = ({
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
	const [design, setDesign] = useState<DesignId>('stock');
	const [place, setPlace] = useState<string>('GB');
	const [container, setContainer] = useState<string>('card:start');
	const [state, setState] = useState<PreviewState>('first');
	const [run, setRun] = useState(1);
	const batchKey = `${design}-${place}-${container}-${state}-${run}`;
	const [unlockState, setUnlockState] = useState({ batchKey, count: 2 });
	const unlockedCount =
		unlockState.batchKey === batchKey ? unlockState.count : 2;

	const [layoutType = 'card', position = 'start'] = container.split(':');

	return (
		<div className="mx-auto grid w-full max-w-[96rem] gap-5 p-4 sm:p-6">
			<section className="border-stroke-soft-200 bg-bg-white-0 flex flex-wrap items-end justify-between gap-4 rounded-xl border p-4">
				<div className="flex flex-wrap items-end gap-3">
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Design &amp; theme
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
									{d.title}
								</option>
							))}
						</select>
					</label>
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Jurisdiction
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setPlace(e.target.value)}
							value={place}
						>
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
						Container
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setContainer(e.target.value)}
							value={container}
						>
							{CONTAINERS.map((c) => (
								<option
									key={c.value}
									value={c.value}
								>
									{c.label}
								</option>
							))}
						</select>
					</label>
					<label className="text-text-sub-600 grid gap-1 text-xs">
						Banner state
						<select
							className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
							onChange={(e) => setState(e.target.value as PreviewState)}
							value={state}
						>
							<option value="first">First visit</option>
							<option value="choices">Choices open</option>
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

			<div className="grid w-full grid-cols-1 gap-5 lg:grid-cols-2">
				{PLAYGROUND_LANGUAGES.map((lang, idx) => {
					const baseSrc = `/frame?${new URLSearchParams({
						age: 'unknown',
						at: position,
						block: '0',
						close: '0',
						compact: '1',
						design,
						edge: 'inset',
						gpc: '0',
						iab: '0',
						isolated: '1',
						lang: lang.code,
						layout: layoutType,
						place,
						run: `lang-${lang.code}-${run}`,
						scenario: 'showcase',
						state,
						vendors: MARKETING_KEYS,
					}).toString()}`;

					return (
						<LanguageCard
							active={idx < unlockedCount}
							baseSrc={baseSrc}
							key={`${lang.code}-${baseSrc}`}
							lang={lang}
							onDone={() =>
								setUnlockState((curr) => ({
									batchKey,
									count: (curr.batchKey === batchKey ? curr.count : 2) + 1,
								}))
							}
							onTry={() =>
								onOpenInPlayground({
									design,
									language: lang.code,
									placeTerritory: place,
								})
							}
							scheme={scheme}
						/>
					);
				})}
			</div>
		</div>
	);
};
