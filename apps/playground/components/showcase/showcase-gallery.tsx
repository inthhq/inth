'use client';

import { Check, Copy, ExternalLink, Moon, RotateCcw, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { ShowcaseExample } from '../../showcase/registry';

export interface ShowcaseSource {
	file: string;
	code: string;
	/** Highlighted HTML from showcase/highlight.ts. */
	html: string;
}

export interface ShowcaseEntry extends ShowcaseExample {
	sources: ShowcaseSource[];
}

type Scheme = 'light' | 'dark';

const CopyButton = ({ code }: { code: string }) => {
	const [copied, setCopied] = useState(false);

	return (
		<button
			type="button"
			onClick={async () => {
				await navigator.clipboard.writeText(code);
				setCopied(true);
				setTimeout(() => setCopied(false), 1500);
			}}
			className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs"
		>
			{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
			{copied ? 'Copied' : 'Copy'}
		</button>
	);
};

const CodePanel = ({ sources }: { sources: ShowcaseSource[] }) => {
	const [active, setActive] = useState(0);
	const source = sources[active] ?? sources[0];

	return (
		<div className="border-border bg-card flex h-full min-h-0 flex-col overflow-hidden rounded-xl border">
			<div className="border-border flex items-center justify-between gap-2 border-b px-2 py-1.5">
				<div
					role="tablist"
					className="flex gap-1 overflow-x-auto"
				>
					{sources.map((item, index) => (
						<button
							key={item.file}
							type="button"
							role="tab"
							aria-selected={index === active}
							onClick={() => setActive(index)}
							className={`rounded-md px-2.5 py-1 font-mono text-xs whitespace-nowrap ${
								index === active
									? 'bg-accent text-foreground'
									: 'text-muted-foreground hover:text-foreground'
							}`}
						>
							{item.file}
						</button>
					))}
				</div>
				<CopyButton code={source.code} />
			</div>
			<div
				className="showcase-code min-h-0 flex-1 overflow-auto text-[12.5px] leading-relaxed"
				// oxlint-disable-next-line react/no-danger -- highlighted copy of our own files, HTML-escaped
				dangerouslySetInnerHTML={{ __html: source.html }}
			/>
		</div>
	);
};

const ExampleRow = ({
	entry,
	index,
	scheme,
}: {
	entry: ShowcaseEntry;
	index: number;
	scheme: Scheme;
}) => {
	const [run, setRun] = useState(0);
	const src = `/showcase/frame/${entry.id}?scheme=${scheme}`;
	const height = entry.height ?? 560;

	return (
		<section
			id={entry.id}
			className="scroll-mt-6"
		>
			<div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<span className="text-muted-foreground font-mono text-xs">
					{String(index + 1).padStart(2, '0')}
				</span>
				<h2 className="text-lg font-semibold tracking-tight">{entry.title}</h2>
				<span className="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-[11px] font-medium">
					{entry.layer}
				</span>
			</div>
			<p className="text-muted-foreground mb-4 max-w-3xl text-sm">
				{entry.summary}
			</p>
			<div
				className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2"
				style={{ ['--row-h' as string]: `${height}px` }}
			>
				<div className="border-border bg-card flex flex-col overflow-hidden rounded-xl border">
					<div className="border-border flex items-center justify-end gap-1 border-b px-2 py-1.5">
						<button
							type="button"
							onClick={() => setRun((value) => value + 1)}
							className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs"
						>
							<RotateCcw className="size-3.5" />
							Replay
						</button>
						<a
							href={src}
							target="_blank"
							rel="noreferrer"
							className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs"
						>
							<ExternalLink className="size-3.5" />
							Open
						</a>
					</div>
					{/* oxlint-disable-next-line react/iframe-missing-sandbox -- our own same-origin page, which needs localStorage */}
					<iframe
						key={`${scheme}-${run}`}
						title={`${entry.title} preview`}
						src={src}
						loading="lazy"
						className="h-[var(--row-h)] w-full bg-white dark:bg-stone-950"
					/>
				</div>
				<div className="h-[calc(var(--row-h)+2.4rem)] min-h-0 max-lg:h-auto max-lg:max-h-[32rem]">
					<CodePanel sources={entry.sources} />
				</div>
			</div>
		</section>
	);
};

export const ShowcaseGallery = ({ entries }: { entries: ShowcaseEntry[] }) => {
	const [scheme, setScheme] = useState<Scheme>('light');

	useEffect(() => {
		document.documentElement.classList.toggle('dark', scheme === 'dark');
	}, [scheme]);

	return (
		<div className="bg-background text-foreground min-h-screen">
			<header className="border-border bg-background/85 sticky top-0 z-10 border-b backdrop-blur">
				<div className="mx-auto flex max-w-[96rem] items-center justify-between gap-4 px-4 py-3 sm:px-6">
					<div>
						<h1 className="font-semibold tracking-tight">Banner showcase</h1>
						<p className="text-muted-foreground text-xs">
							Stock Inth UI, styled each way it supports. Preview on the left,
							the code that makes it on the right.
						</p>
					</div>
					<button
						type="button"
						onClick={() =>
							setScheme((value) => (value === 'dark' ? 'light' : 'dark'))
						}
						className="border-border hover:bg-accent inline-flex shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
					>
						{scheme === 'dark' ? (
							<Sun className="size-4" />
						) : (
							<Moon className="size-4" />
						)}
						{scheme === 'dark' ? 'Light' : 'Dark'}
					</button>
				</div>
				<nav
					aria-label="Examples"
					className="mx-auto flex max-w-[96rem] gap-1 overflow-x-auto px-4 pb-2 sm:px-6"
				>
					{entries.map((entry) => (
						<a
							key={entry.id}
							href={`#${entry.id}`}
							className="text-muted-foreground hover:bg-accent hover:text-foreground rounded-md px-2 py-1 text-xs whitespace-nowrap"
						>
							{entry.title}
						</a>
					))}
				</nav>
			</header>
			<main className="mx-auto flex max-w-[96rem] flex-col gap-14 px-4 py-8 sm:px-6">
				{entries.map((entry, index) => (
					<ExampleRow
						key={entry.id}
						entry={entry}
						index={index}
						scheme={scheme}
					/>
				))}
			</main>
		</div>
	);
};
