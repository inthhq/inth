/**
 * Lightweight, self-contained UI primitives for the Inth SDK Playground
 * (zero private monorepo dependencies). Matches the Inth Dashboard visual
 * tokens (`--raised`, `--rule`, `--text-2`, `--surface-surround`).
 */
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type BadgeColor =
	| 'gray'
	| 'blue'
	| 'orange'
	| 'red'
	| 'green'
	| 'yellow'
	| 'purple';

const BADGE_COLORS: Record<BadgeColor, string> = {
	blue: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
	gray: 'bg-bg-weak-50 text-text-sub-600 border-stroke-soft-200',
	green:
		'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
	orange:
		'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
	purple:
		'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
	red: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
	yellow:
		'bg-yellow-50 text-yellow-800 border-yellow-200 dark:bg-yellow-950/60 dark:text-yellow-300 dark:border-yellow-800',
};

export const Badge = ({
	color = 'gray',
	size = 'sm',
	variant = 'lighter',
	children,
	className,
	...props
}: {
	color?: BadgeColor;
	size?: 'sm' | 'md';
	variant?: 'lighter' | 'stroke';
	children: ReactNode;
	className?: string;
	'data-testid'?: string;
}) => (
	<span
		className={`inline-flex items-center rounded-md font-medium whitespace-nowrap tabular-nums ${
			size === 'sm' ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
		} ${variant === 'stroke' ? 'border bg-transparent' : 'border border-transparent'} ${BADGE_COLORS[color]} ${className ?? ''}`}
		{...props}
	>
		{children}
	</span>
);

export const Button = ({
	mode = 'stroke',
	variant = 'neutral',
	size = 'xs',
	className,
	children,
	...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
	mode?: 'filled' | 'stroke' | 'ghost';
	variant?: 'primary' | 'neutral';
	size?: 'xs' | 'sm';
}) => {
	let tone =
		'border border-stroke-soft-200 bg-bg-white-0 text-text-strong-950 hover:bg-bg-weak-50 shadow-2xs';
	if (mode === 'filled' && variant === 'primary') {
		tone =
			'border border-transparent bg-primary text-primary-foreground hover:opacity-95 shadow-2xs';
	} else if (mode === 'stroke' && variant === 'primary') {
		tone =
			'border border-primary/40 bg-bg-white-0 text-primary hover:bg-primary/5';
	} else if (mode === 'ghost' && variant === 'primary') {
		tone = 'border border-transparent text-primary hover:bg-primary/8';
	} else if (mode === 'ghost') {
		tone =
			'border border-transparent text-text-sub-600 hover:bg-bg-weak-50 hover:text-text-strong-950';
	}

	const sizing =
		size === 'sm' ? 'h-8 px-3 text-xs gap-1.5' : 'h-7 px-2.5 text-xs gap-1.5';

	return (
		<button
			className={`inline-flex cursor-pointer items-center justify-center rounded-lg font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-45 ${sizing} ${tone} ${className ?? ''}`}
			type="button"
			{...props}
		>
			{children}
		</button>
	);
};

const EMPTY_DISABLED: readonly never[] = [];

export const Segmented = <T extends string>({
	value,
	options,
	onChange,
	disabled = EMPTY_DISABLED,
	testId,
	className,
}: {
	value: T;
	options: readonly (readonly [T, string])[];
	onChange: (next: T) => void;
	disabled?: readonly T[];
	testId?: string;
	className?: string;
}) => (
	<div
		className={`bg-bg-weak-50 border-stroke-soft-200 inline-flex flex-wrap items-center gap-0.5 rounded-lg border p-0.5 ${className ?? ''}`}
		data-testid={testId}
		role="tablist"
	>
		{options.map(([key, label]) => {
			const active = key === value;
			const isDisabled = disabled.includes(key);
			return (
				<button
					aria-selected={active}
					className={`flex-1 cursor-pointer rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-all disabled:pointer-events-none disabled:opacity-40 ${
						active
							? 'bg-bg-white-0 text-text-strong-950 shadow-(--raised)'
							: 'text-text-sub-600 hover:text-text-strong-950'
					}`}
					data-state={active ? 'active' : 'inactive'}
					data-testid={testId ? `${testId}-${key}` : undefined}
					disabled={isDisabled}
					key={key}
					onClick={() => {
						if (key !== value) {
							onChange(key);
						}
					}}
					role="tab"
					type="button"
				>
					{label}
				</button>
			);
		})}
	</div>
);

export const Switch = ({
	ariaLabel = 'Toggle',
	checked,
	disabled,
	id,
	onCheckedChange,
	testId,
}: {
	ariaLabel?: string;
	checked: boolean;
	disabled?: boolean;
	id?: string;
	onCheckedChange: (checked: boolean) => void;
	testId?: string;
}) => (
	<button
		aria-checked={checked}
		aria-label={ariaLabel}
		className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-45 ${
			checked ? 'bg-primary' : 'bg-bg-soft-200'
		}`}
		data-testid={testId}
		disabled={disabled}
		id={id}
		onClick={() => onCheckedChange(!checked)}
		role="switch"
		type="button"
	>
		<span
			className={`inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${
				checked ? 'translate-x-4.5' : 'translate-x-0.5'
			}`}
		/>
	</button>
);

export const Checkbox = ({
	checked,
	id,
	onCheckedChange,
	testId,
	className,
}: {
	checked: boolean;
	id?: string;
	onCheckedChange: (checked: boolean) => void;
	testId?: string;
	className?: string;
}) => (
	<input
		checked={checked}
		className={`accent-primary size-4 rounded ${className ?? ''}`}
		data-testid={testId}
		id={id}
		onChange={(event) => onCheckedChange(event.target.checked)}
		type="checkbox"
	/>
);

export const Disclosure = ({
	label,
	children,
	defaultOpen = false,
	className,
}: {
	label: ReactNode;
	children: ReactNode;
	defaultOpen?: boolean;
	className?: string;
}) => {
	const [open, setOpen] = useState(defaultOpen);
	return (
		<div
			className={`border-stroke-soft-200 rounded-lg border ${className ?? ''}`}
		>
			<button
				aria-expanded={open}
				className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-start text-xs font-medium"
				onClick={() => setOpen((v) => !v)}
				type="button"
			>
				<span>{label}</span>
				<ChevronDown
					className={`text-text-sub-600 size-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
				/>
			</button>
			{open ? (
				<div className="border-stroke-soft-200 border-t p-2.5">{children}</div>
			) : null}
		</div>
	);
};

export const AlertBox = ({
	title,
	children,
	testId,
}: {
	title: string;
	children: ReactNode;
	testId?: string;
}) => (
	<output
		className="block rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100"
		data-testid={testId}
	>
		<div className="font-medium">{title}</div>
		<div className="mt-0.5 text-xs opacity-90">{children}</div>
	</output>
);

export const TableWrap = ({
	children,
	testId,
}: {
	children: ReactNode;
	testId?: string;
}) => (
	<div className="overflow-x-auto">
		<table
			className="w-full border-collapse text-left text-xs"
			data-testid={testId}
		>
			{children}
		</table>
	</div>
);

export const Kbd = ({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) => (
	<kbd
		className={`border-stroke-soft-200 bg-bg-weak-50 text-text-sub-600 inline-flex items-center rounded border px-1 py-0.5 font-mono text-[10px] leading-none ${className ?? ''}`}
	>
		{children}
	</kbd>
);

export const Panel = ({
	title,
	description,
	children,
	testId,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	testId?: string;
	className?: string;
}) => (
	<section
		className={`bg-card rounded-xl shadow-(--raised) ${className ?? ''}`}
		data-testid={testId}
	>
		<header className="border-b border-(--rule) px-4 py-3">
			<h2 className="text-sm font-semibold">{title}</h2>
			{description ? (
				<p className="text-text-sub-600 mt-0.5 text-xs">{description}</p>
			) : null}
		</header>
		<div className="grid gap-4 p-4">{children}</div>
	</section>
);

const REQUIREMENT_COLOR: Record<string, BadgeColor> = {
	consent: 'red',
	exempt: 'green',
	none: 'green',
	notice: 'blue',
	objectable: 'blue',
	'opt-out': 'orange',
	prohibited: 'red',
};

export const RequirementBadge = ({
	requirement,
	testId,
}: {
	requirement: string;
	testId?: string;
}) => (
	<Badge
		color={REQUIREMENT_COLOR[requirement] ?? 'gray'}
		data-testid={testId}
		size="md"
	>
		{requirement}
	</Badge>
);

export const StateBadge = ({
	open,
	children,
	testId,
}: {
	open: boolean | null;
	children: ReactNode;
	testId?: string;
}) => {
	let color: BadgeColor = 'gray';
	if (open !== null) {
		color = open ? 'green' : 'red';
	}
	return (
		<Badge
			color={color}
			data-testid={testId}
			size="md"
		>
			{children}
		</Badge>
	);
};

export const Tag = ({ children }: { children: ReactNode }) => (
	<Badge
		color="gray"
		size="sm"
		variant="stroke"
	>
		{children}
	</Badge>
);

export const Code = ({ children }: { children: ReactNode }) => (
	<code className="bg-bg-weak-50 text-text-sub-600 rounded px-1 py-0.5 font-mono text-[12px]">
		{children}
	</code>
);

/** Crisp inline SVG Inth mark for the Dashboard Rail */
export const InthMark = ({ className = 'size-5' }: { className?: string }) => (
	<svg
		aria-hidden="true"
		className={className}
		fill="none"
		viewBox="0 0 24 24"
	>
		<rect
			className="fill-text-strong-950"
			height="20"
			rx="4"
			width="20"
			x="2"
			y="2"
		/>
		<text
			className="fill-bg-white-0"
			fontFamily="ui-sans-serif, system-ui, sans-serif"
			fontSize="9"
			fontWeight="700"
			textAnchor="middle"
			x="12"
			y="15"
		>
			IN
		</text>
	</svg>
);
