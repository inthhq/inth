import { Check, Copy } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Badge, Button } from '../ui';
import { tokenize } from './highlight';
import type { CodeSource } from './registry';

const CopyButton = ({ code }: { code: string }) => {
	const [copied, setCopied] = useState(false);

	return (
		<Button
			mode="ghost"
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(code);
					setCopied(true);
					window.setTimeout(() => setCopied(false), 1500);
				} catch {
					// Clipboard unavailable
				}
			}}
			size="xs"
			variant="neutral"
		>
			{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
			{copied ? 'Copied' : 'Copy'}
		</Button>
	);
};

export const CodePanel = ({
	sources,
	badge,
	className,
}: {
	sources: readonly CodeSource[];
	badge?: string;
	className?: string;
}) => {
	const [active, setActive] = useState(0);
	const safeIndex = active < sources.length ? active : 0;
	const source = sources[safeIndex] ?? sources[0];

	const tokens = useMemo(
		() => (source ? tokenize(source.code, source.language) : []),
		[source]
	);

	if (!source) {
		return null;
	}

	return (
		<div
			className={`border-stroke-soft-200 bg-bg-white-0 flex h-full min-h-0 flex-col overflow-hidden rounded-xl border ${className ?? ''}`}
		>
			<div className="border-stroke-soft-200 flex items-center justify-between gap-2 border-b px-2 py-1.5">
				<div
					className="flex items-center gap-1 overflow-x-auto"
					role="tablist"
				>
					{sources.map((item, index) => (
						<button
							aria-selected={index === safeIndex}
							className={`cursor-pointer rounded-md px-2.5 py-1 font-mono text-xs whitespace-nowrap transition-colors ${
								index === safeIndex
									? 'bg-bg-weak-50 text-text-strong-950 font-medium'
									: 'text-text-sub-600 hover:text-text-strong-950'
							}`}
							key={item.file}
							onClick={() => setActive(index)}
							role="tab"
							type="button"
						>
							{item.file}
						</button>
					))}
					{badge ? (
						<Badge
							color="blue"
							size="sm"
						>
							{badge}
						</Badge>
					) : null}
				</div>
				<CopyButton code={source.code} />
			</div>
			<div className="showcase-code min-h-0 flex-1 overflow-auto text-[12.5px] leading-relaxed">
				<pre>
					<code>
						{tokens.map((token, idx) =>
							token.kind ? (
								<span
									className={`tok-${token.kind}`}
									key={idx}
								>
									{token.text}
								</span>
							) : (
								token.text
							)
						)}
					</code>
				</pre>
			</div>
		</div>
	);
};
