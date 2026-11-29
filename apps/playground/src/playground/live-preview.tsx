import type { Requirement } from '@inth/policy-packs/types';
import { Check, ExternalLink, Link2, RotateCcw, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import type { Sandbox } from '../consent';
import { generatePlaygroundCode } from '../designs/code-generator';
import { CodePanel } from '../designs/code-panel';
import { DESIGNS } from '../designs/registry';
import type { DesignId } from '../designs/registry';
import {
	alwaysInset,
	blocksPage,
	centred,
	CONTAINER_TYPES,
	EDGE_STYLES,
	POSITIONS,
	withType,
} from '../layout';
import type { Layout } from '../layout';
import {
	gpcWords,
	linksOf,
	primaryReason,
	strictest,
	toolLabel,
} from '../model/compare';
import { PLAYGROUND_LANGUAGES } from '../model/languages';
import type { LanguageCode } from '../model/languages';
import { packById } from '../model/packs';
import { artifactFor, resolveFor, servicesFromKeys } from '../model/project';
import type { ProjectConfig } from '../model/project';
import type {
	LoadMessage,
	ReadyMessage,
	ReopenMessage,
	SchemeMessage,
} from '../navigation';
import { ageInput } from '../scenarios';
import type { Delivery } from '../scenarios';
import {
	FIRST_LAYER_WORDS,
	PLACES,
	REQUIREMENT_WORDS,
	reasonWords,
	SHOWCASE_AGES,
	TOOL_SETS,
} from '../showcase/options';
import { Badge, Button, Segmented } from '../ui';
import { usePlaygroundState } from './state';
import type { Viewport } from './state';

const DELIVERY_OPTIONS: readonly (readonly [Delivery, string])[] = [
	['hosted', 'Hosted'],
	['manifest', 'Manifest'],
	['offline', 'Offline'],
];

const PACKS = packById({ ukNoticeFloor: true });

interface FrameSession {
	sandbox: Sandbox | null;
	run: number;
}

const searchOfUrl = (url: string) => {
	const idx = url.indexOf('?');
	return idx === -1 ? '' : url.slice(idx);
};

const runOfUrl = (url: string) =>
	new URLSearchParams(searchOfUrl(url)).get('run') ?? '';

const useFrameSandbox = function useFrameSandbox(
	frame: RefObject<HTMLIFrameElement | null>,
	url: string,
	keepVisitor: boolean
): FrameSession | null {
	const [current, setCurrent] = useState<FrameSession | null>(null);
	const [, setTick] = useState(0);
	const loaded = useRef(url);
	const keepRef = useRef(keepVisitor);
	const listening = useRef(false);

	const send = useCallback(() => {
		const view = frame.current?.contentWindow;
		if (!listening.current || !view) {
			return;
		}
		const message: LoadMessage = {
			keepVisitor: keepRef.current,
			search: searchOfUrl(loaded.current),
			type: 'sandbox:load',
		};
		view.postMessage(message, window.location.origin);
	}, [frame]);

	useEffect(() => {
		const element = frame.current;
		if (!element) {
			return;
		}
		let stop: (() => void) | null = null;
		const attach = (run: string) => {
			stop?.();
			stop = null;
			const view = element.contentWindow as
				| (Window & { __sandbox?: Sandbox })
				| null;
			const found = view?.__sandbox;
			if (!found || !view) {
				setCurrent(null);
				return;
			}
			setCurrent({ run: Number(run), sandbox: found });
			const bump = () => setTick((n) => n + 1);
			const offSession = found.session.subscribe(bump);
			const offKernel = found.kernel.subscribe(bump);
			stop = () => {
				offSession();
				offKernel();
			};
		};
		const onMessage = (event: MessageEvent<Partial<ReadyMessage>>) => {
			if (
				event.origin !== window.location.origin ||
				event.source !== element.contentWindow
			) {
				return;
			}
			const { type, run = '' } = event.data ?? {};
			if (
				type !== 'sandbox:listening' &&
				type !== 'sandbox:ready' &&
				type !== 'sandbox:error'
			) {
				return;
			}
			listening.current = true;
			const wanted = runOfUrl(loaded.current);
			if (run !== wanted) {
				send();
			} else if (type === 'sandbox:ready') {
				attach(run);
			} else if (type === 'sandbox:error') {
				stop?.();
				stop = null;
				setCurrent({ run: Number(run), sandbox: null });
			}
		};
		const onLoad = () => {
			const view = element.contentWindow as
				| (Window & { __sandbox?: Sandbox })
				| null;
			if (!view?.__sandbox) {
				stop?.();
				stop = null;
				setCurrent(null);
			}
		};
		window.addEventListener('message', onMessage);
		element.addEventListener('load', onLoad);
		if (!element.getAttribute('src')) {
			element.setAttribute('src', loaded.current);
		}
		return () => {
			window.removeEventListener('message', onMessage);
			element.removeEventListener('load', onLoad);
			stop?.();
		};
	}, [frame, send]);

	useEffect(() => {
		if (url === loaded.current) {
			return;
		}
		const prevRun = runOfUrl(loaded.current);
		loaded.current = url;
		keepRef.current = keepVisitor;
		// Scheme-only toggles keep the same `run` and are pushed via `sandbox:scheme`.
		if (runOfUrl(url) === prevRun) {
			return;
		}
		setCurrent(null);
		send();
	}, [send, url, keepVisitor]);

	return current;
};

const EMPTY_DISABLED: readonly never[] = [];
const PREVIEW_OPENED_AT = new Date().toISOString();

const nextIabPatch = (nextIab: boolean, layout: Layout) =>
	nextIab && layout.type === 'pill'
		? { iab: true, layout: withType(layout, 'banner') }
		: { iab: nextIab };

const Control = <T extends string>({
	label,
	hint,
	value,
	options,
	onChange,
	testId,
	disabled = EMPTY_DISABLED,
}: {
	label: string;
	hint?: string;
	value: T;
	options: readonly (readonly [T, string])[];
	onChange: (value: T) => void;
	testId: string;
	disabled?: readonly T[];
}) => (
	<div className="grid gap-1.5">
		<span className="text-xs font-medium">{label}</span>
		<Segmented
			className="w-full"
			disabled={disabled}
			onChange={onChange}
			options={options}
			testId={testId}
			value={value}
		/>
		{hint ? <span className="text-text-sub-600 text-xs">{hint}</span> : null}
	</div>
);

const LayoutControls = ({
	iab,
	layout,
	onLayoutChange,
	onTypeChange,
}: {
	iab: boolean;
	layout: Layout;
	onLayoutChange: (patch: Partial<Layout>) => void;
	onTypeChange: (type: Layout['type']) => void;
}) => (
	<section
		className="grid gap-3 border-t border-(--rule) pt-3"
		data-testid="showcase-layout"
	>
		<Control
			disabled={iab ? ['pill'] : EMPTY_DISABLED}
			hint={iab ? 'Pill is not available with IAB TCF 2.4.' : undefined}
			label="Prompt layout"
			onChange={onTypeChange}
			options={CONTAINER_TYPES}
			testId="showcase-container"
			value={layout.type}
		/>
		<Control
			label="Position"
			onChange={(position) => onLayoutChange({ position })}
			options={POSITIONS[layout.type]}
			testId="showcase-position"
			value={layout.position}
		/>
		<div className="grid grid-cols-3 gap-2">
			<Control
				disabled={alwaysInset(layout) ? ['flush'] : EMPTY_DISABLED}
				label="Edges"
				onChange={(edgeStyle) => onLayoutChange({ edgeStyle })}
				options={EDGE_STYLES}
				testId="showcase-edge"
				value={alwaysInset(layout) ? 'inset' : layout.edgeStyle}
			/>
			<Control
				disabled={centred(layout) ? ['off'] : EMPTY_DISABLED}
				label="Block"
				onChange={(value) => onLayoutChange({ block: value === 'on' })}
				options={[
					['off', 'Off'],
					['on', 'On'],
				]}
				testId="showcase-block"
				value={blocksPage(layout) ? 'on' : 'off'}
			/>
			<Control
				label="Close ×"
				onChange={(value) => onLayoutChange({ close: value === 'on' })}
				options={[
					['off', 'Off'],
					['on', 'On'],
				]}
				testId="showcase-close"
				value={layout.close ? 'on' : 'off'}
			/>
		</div>
	</section>
);

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
	<div className="grid gap-0.5">
		<span className="text-text-sub-600 text-xs">{label}</span>
		<span className="text-xs">{children}</span>
	</div>
);

const ToolStatus = ({
	sandbox,
	opKey,
	requirement,
	failed,
}: {
	sandbox: Sandbox | null;
	opKey: string;
	requirement: Requirement | 'none';
	failed: boolean;
}) => {
	const gate = sandbox?.session.gates.get(opKey);
	const name = toolLabel(opKey);
	let badge: ReactNode = (
		<Badge
			color="gray"
			size="sm"
		>
			{failed ? '—' : '…'}
		</Badge>
	);
	if (gate) {
		badge = (
			<Badge
				color={gate.open ? 'green' : 'red'}
				data-testid={`showcase-gate-${opKey}`}
				size="sm"
			>
				{gate.open ? 'Running' : 'Blocked'}
			</Badge>
		);
	}
	const reason =
		gate && !gate.open ? primaryReason(requirement, gate.reasons) : undefined;
	return (
		<li className="border-stroke-soft-200 grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-0.5 border-t py-2 first:border-t-0">
			<span className="text-xs font-medium">{name}</span>
			{badge}
			<span className="text-text-sub-600 col-span-2 text-xs">
				{REQUIREMENT_WORDS[requirement] ?? requirement}
				{reason ? ` · ${reasonWords(reason)}` : ''}
			</span>
		</li>
	);
};

const WhatApplies = ({ live }: { live: FrameSession | null }) => {
	const { state, place, keys } = usePlaygroundState();
	const mine = live?.run === state.run ? live : null;
	const sandbox = mine?.sandbox ?? null;
	const failed = mine !== null && mine.sandbox === null;

	const outcome = useMemo(() => {
		const config: ProjectConfig = {
			packs: { ukNoticeFloor: true },
			services: servicesFromKeys(keys),
		};
		return resolveFor(
			artifactFor(config),
			config,
			place.territory,
			ageInput(state.age),
			PREVIEW_OPENED_AT
		);
	}, [place.territory, keys, state.age]);

	const seen = sandbox?.session.envelope?.firstLayer ?? null;

	const { policy } = outcome;
	const authorities = outcome.packs
		.map((id) => PACKS.get(id))
		.filter((p) => p !== undefined);
	const links = linksOf(policy).map((title) => `“${title}”`);
	const gpc = gpcWords(policy);
	const site = policy.operations.filter((o) => !o.synthetic);

	let firstLayerLabel = '…';
	if (failed) {
		firstLayerLabel = 'Couldn’t load this setup. Pick another, or start again.';
	} else if (seen) {
		firstLayerLabel = FIRST_LAYER_WORDS[seen] ?? seen;
	}

	return (
		<section
			className="border-stroke-soft-200 bg-bg-weak-50 grid gap-3 rounded-xl border p-3.5"
			data-testid="showcase-summary"
		>
			<div className="grid gap-1">
				<span className="text-text-sub-600 text-xs">Default policy pack</span>
				{authorities.map((pack) => (
					<div key={pack.id}>
						<span className="text-xs font-medium">
							{pack.display.en?.title}
						</span>
						<p className="text-text-sub-600 text-xs">
							{pack.display.en?.summary}
						</p>
					</div>
				))}
			</div>
			<Fact label="What the visitor sees first">
				<span data-testid="showcase-first-layer">{firstLayerLabel}</span>
			</Fact>
			<Fact label="Links on every page">
				{links.length > 0 ? links.join(', ') : 'No required privacy links'}
			</Fact>
			<Fact label="Global Privacy Control">{gpc}</Fact>
			<div className="grid">
				<span className="text-text-sub-600 text-xs">
					The site’s tools, live
				</span>
				<ul>
					{site.map((o) => (
						<ToolStatus
							failed={failed}
							key={o.key}
							opKey={o.key}
							requirement={strictest(
								policy.constraints.filter((c) => c.operation === o.key)
							)}
							sandbox={sandbox}
						/>
					))}
				</ul>
			</div>
		</section>
	);
};

const viewportFrameClass = (viewport: Viewport): string => {
	if (viewport === 'phone') {
		return 'bg-bg-white-0 grid h-[min(800px,100%)] w-[min(390px,100%)] overflow-hidden rounded-[44px] border-[12px] border-neutral-900 shadow-xl';
	}
	if (viewport === 'tablet') {
		return 'border-stroke-soft-200 bg-bg-white-0 grid h-full w-[min(820px,100%)] grid-rows-[auto_1fr] overflow-hidden rounded-2xl border shadow-md';
	}
	return 'border-stroke-soft-200 bg-bg-white-0 grid size-full grid-rows-[auto_1fr] overflow-hidden rounded-xl border shadow-sm';
};

const CopyLinkButton = ({ url }: { url: string }) => {
	const [copied, setCopied] = useState(false);

	return (
		<Button
			data-testid="showcase-copy-link"
			mode="stroke"
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(url);
					setCopied(true);
					window.setTimeout(() => setCopied(false), 1500);
				} catch {
					// Clipboard unavailable
				}
			}}
			size="xs"
			variant="neutral"
		>
			{copied ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />}
			{copied ? 'Copied' : 'Copy link'}
		</Button>
	);
};

const PreviewToolbar = ({ onReopen }: { onReopen: () => void }) => {
	const {
		state,
		frameUrl,
		isModified,
		shareUrl,
		reset,
		set,
		setUi,
		triggerPolicyUpdate,
	} = usePlaygroundState();

	return (
		<div className="bg-card flex flex-wrap items-center justify-between gap-2 border-b border-(--rule) px-4 py-2">
			<div className="flex flex-wrap items-center gap-2">
				<select
					aria-label="Visitor location"
					className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
					data-testid="showcase-place"
					onChange={(event) => set({ place: event.target.value })}
					value={state.place}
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
				<select
					aria-label="Banner design"
					className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 rounded-lg border px-2 text-xs"
					data-testid="showcase-design"
					onChange={(event) => set({ design: event.target.value as DesignId })}
					value={state.design}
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
				<Segmented
					onChange={(viewport) => setUi({ viewport })}
					options={
						[
							['desktop', 'Desktop'],
							['tablet', 'Tablet'],
							['phone', 'Phone'],
						] as readonly (readonly [Viewport, string])[]
					}
					testId="showcase-viewport"
					value={state.viewport}
				/>
				{state.iab ? (
					<Badge
						color="purple"
						size="sm"
					>
						IAB TCF
					</Badge>
				) : null}
				{state.language === 'en' ? null : (
					<Badge
						color="gray"
						size="sm"
						variant="stroke"
					>
						{state.language.toUpperCase()}
					</Badge>
				)}
				{state.extraKeys.length > 0 ? (
					<Badge
						color="blue"
						size="sm"
					>
						+{state.extraKeys.length} policy update
					</Badge>
				) : null}
			</div>

			<div className="flex flex-wrap items-center gap-1.5">
				<Button
					data-testid="showcase-restart"
					mode="stroke"
					onClick={() => set({})}
					size="xs"
					variant="neutral"
				>
					<RotateCcw className="size-3.5" />
					New visitor
				</Button>
				<Button
					data-testid="showcase-reopen"
					mode="stroke"
					onClick={onReopen}
					size="xs"
					variant="neutral"
				>
					Reopen
				</Button>
				<Button
					data-testid="showcase-policy-update"
					mode="stroke"
					onClick={triggerPolicyUpdate}
					size="xs"
					variant="primary"
				>
					Policy update
				</Button>
				<CopyLinkButton url={shareUrl} />
				{isModified ? (
					<Button
						data-testid="showcase-reset"
						mode="ghost"
						onClick={reset}
						size="xs"
						variant="neutral"
					>
						<Undo2 className="size-3.5" />
						Reset
					</Button>
				) : null}
				<a
					className="text-text-sub-600 hover:bg-bg-weak-50 hover:text-text-strong-950 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs"
					href={frameUrl}
					rel="noreferrer"
					target="_blank"
				>
					<ExternalLink className="size-3.5" />
					Open
				</a>
			</div>
		</div>
	);
};

export const LivePreviewPage = () => {
	const { state, place, tools, keys, frameUrl, set, setLayout } =
		usePlaygroundState();

	const frame = useRef<HTMLIFrameElement>(null);
	const live = useFrameSandbox(frame, frameUrl, state.keepVisitor);

	useEffect(() => {
		const view = frame.current?.contentWindow;
		if (view) {
			const msg: SchemeMessage = {
				scheme: state.scheme,
				type: 'sandbox:scheme',
			};
			view.postMessage(msg, window.location.origin);
		}
	}, [state.scheme]);

	const handleReopen = () => {
		const view = frame.current?.contentWindow;
		if (view) {
			const msg: ReopenMessage = { type: 'sandbox:reopen' };
			view.postMessage(msg, window.location.origin);
		}
	};

	const liveCodeSources = useMemo(
		() =>
			generatePlaygroundCode({
				delivery: state.delivery,
				design: state.design,
				iab: state.iab,
				keys,
				language: state.language,
				layout: state.layout,
				placeTerritory: place.territory,
			}),
		[
			state.delivery,
			state.design,
			state.iab,
			keys,
			state.language,
			state.layout,
			place.territory,
		]
	);

	return (
		<div className="grid h-full min-h-0 grid-rows-[auto_1fr]">
			<PreviewToolbar onReopen={handleReopen} />

			<div
				className={`grid min-h-0 ${
					state.showControls
						? 'lg:grid-cols-[1fr_340px]'
						: 'grid-cols-[minmax(0,1fr)]'
				}`}
			>
				<section className="bg-bg-weak-50/60 grid min-h-0 min-w-0 p-4">
					<div
						className={
							state.showCode
								? 'grid min-h-0 grid-cols-1 gap-3 xl:grid-cols-[1fr_minmax(340px,440px)]'
								: 'grid min-h-0 place-items-center'
						}
					>
						<div className="grid size-full min-h-0 place-items-center">
							<div className={viewportFrameClass(state.viewport)}>
								{state.viewport === 'phone' ? null : (
									<div className="border-stroke-soft-200 flex items-center gap-1.5 border-b px-3 py-2">
										<span className="bg-bg-soft-200 size-2.5 rounded-full" />
										<span className="bg-bg-soft-200 size-2.5 rounded-full" />
										<span className="bg-bg-soft-200 size-2.5 rounded-full" />
										<span className="text-text-sub-600 ms-3 text-xs">
											acme-outdoor.example
										</span>
										{state.viewport === 'tablet' ? (
											<span className="text-text-sub-600 ms-auto font-mono text-[11px]">
												820px
											</span>
										) : null}
									</div>
								)}
								{/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin interactive playground preview frame needs scripts and postMessage. */}
								<iframe
									className="size-full border-0"
									data-testid="showcase-preview"
									ref={frame}
									title="Site preview"
								/>
							</div>
						</div>

						{state.showCode ? (
							<div className="min-h-0 min-w-0 max-xl:max-h-[28rem]">
								<CodePanel
									badge="Live"
									sources={liveCodeSources}
								/>
							</div>
						) : null}
					</div>
				</section>

				{state.showControls ? (
					<aside className="bg-card grid min-h-0 content-start gap-4 overflow-y-auto border-s border-(--rule) p-4">
						{place.blurb ? (
							<div className="grid gap-1">
								<span className="text-text-sub-600 text-xs">{place.blurb}</span>
								{place.caveat &&
								(!place.caveatTools ||
									place.caveatTools.some((key) => keys.includes(key))) ? (
									<span
										className="text-text-sub-600 text-xs italic"
										data-testid="showcase-place-caveat"
									>
										{place.caveat}
									</span>
								) : null}
							</div>
						) : null}

						<Control
							hint={
								state.extraKeys.length > 0
									? `${tools.blurb} + Policy update: ${state.extraKeys.join(', ')}`
									: tools.blurb
							}
							label="Tools on the site"
							onChange={(id) => set({ tools: id })}
							options={TOOL_SETS.map((t) => [t.id, t.label] as const)}
							testId="showcase-tools"
							value={state.tools}
						/>

						<Control
							label="Visitor age"
							onChange={(age) => set({ age })}
							options={SHOWCASE_AGES}
							testId="showcase-age"
							value={state.age}
						/>

						<div className="grid grid-cols-[2fr_3fr] gap-2">
							<Control
								label="GPC"
								onChange={(value) => set({ gpc: value === 'on' })}
								options={[
									['off', 'Off'],
									['on', 'On'],
								]}
								testId="showcase-gpc"
								value={state.gpc ? 'on' : 'off'}
							/>
							<Control
								label="Delivery"
								onChange={(delivery) => set({ delivery })}
								options={DELIVERY_OPTIONS}
								testId="showcase-delivery"
								value={state.delivery}
							/>
						</div>

						<div className="grid grid-cols-[3fr_2fr] gap-2">
							<label className="grid gap-1 text-xs font-medium">
								Language &amp; RTL
								<select
									aria-label="Language & RTL"
									className="border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 h-8 w-full rounded-lg border px-2 text-xs font-normal"
									data-testid="showcase-language"
									onChange={(event) =>
										set({ language: event.target.value as LanguageCode })
									}
									value={state.language}
								>
									{PLAYGROUND_LANGUAGES.map((lang) => (
										<option
											key={lang.code}
											value={lang.code}
										>
											{lang.label}
										</option>
									))}
								</select>
							</label>
							<Control
								label="IAB TCF"
								onChange={(value) =>
									set(nextIabPatch(value === 'on', state.layout))
								}
								options={[
									['off', 'Off'],
									['on', 'On'],
								]}
								testId="showcase-iab"
								value={state.iab ? 'on' : 'off'}
							/>
						</div>

						<LayoutControls
							iab={state.iab}
							layout={state.layout}
							onLayoutChange={setLayout}
							onTypeChange={(type) =>
								set({ layout: withType(state.layout, type) })
							}
						/>

						<WhatApplies live={live} />
					</aside>
				) : null}
			</div>
		</div>
	);
};
