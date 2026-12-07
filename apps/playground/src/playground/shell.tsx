import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router';
/**
 * 3-card Dashboard / Backoffice shell built with pure React + Tailwind v4 +
 * TanStack Router (`<Link>`, `<Outlet>`, `useLocation`) — zero private
 * monorepo dependencies.
 */
import {
	Code2,
	Eye,
	LayoutGrid,
	Menu,
	Moon,
	PanelLeft,
	SlidersHorizontal,
	Sparkles,
	Sun,
	X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { DESIGNS } from '../designs/registry';
import type { DesignId } from '../designs/registry';
import { PLACES } from '../showcase/options';
import { Button, InthMark } from '../ui';
import { areaForPathname, NAV_AREAS, pageForPathname } from './nav.model';
import { usePlaygroundState } from './state';

const QUICK_DESIGNS: readonly DesignId[] = [
	'stock',
	'zed-style',
	'editorial',
	'brutalist',
	'tailwind',
	'glass',
	'headless',
];

const QUICK_PLACES = [
	'uk',
	'germany',
	'spain',
	'switzerland',
	'california',
	'oregon',
	'japan',
] as const;

const navRowClass = (active: boolean) =>
	`relative flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-sm transition-colors ${
		active
			? 'bg-sidebar-accent text-foreground md:before:opacity-100'
			: 'text-sidebar-foreground hover:bg-sidebar-accent/45 hover:text-foreground md:before:opacity-0'
	} md:before:pointer-events-none md:before:absolute md:before:top-1/2 md:before:-left-1.5 md:before:h-4 md:before:w-0.5 md:before:-translate-y-1/2 md:before:rounded-full md:before:bg-primary md:before:transition-opacity`;

const NavGroup = ({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) => (
	<section className="pt-3 pb-1 first:pt-2">
		<h2 className="px-2 pb-1 text-xs font-medium text-(--text-2)">{label}</h2>
		<ul className="grid gap-0.5">{children}</ul>
	</section>
);

export const PlaygroundShell = () => {
	const { state, set, setUi, toggleScheme, detailsUrl, summaryLabel } =
		usePlaygroundState();
	const pathname = useLocation({ select: (loc) => loc.pathname });
	const navigate = useNavigate();

	const [navOpen, setNavOpen] = useState(true);
	const [mobileOpen, setMobileOpen] = useState(false);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
				event.preventDefault();
				setNavOpen((open) => !open);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);

	const currentPage = pageForPathname(pathname);
	const activeArea = areaForPathname(pathname);

	return (
		<div className="bg-sidebar text-text-strong-950 flex h-svh min-h-0 w-full overflow-clip text-sm">
			{/* Card 1: 60px Dashboard Rail (desktop) */}
			<aside
				aria-label="Primary rail"
				className="bg-card z-30 my-[5px] ms-[5px] hidden h-[calc(100svh-10px)] w-(--rail-width) shrink-0 flex-col items-center gap-1 rounded-xl py-2.5 shadow-(--raised) md:flex"
				data-testid="playground-rail"
			>
				<Link
					aria-label="Inth SDK Playground"
					className="hover:bg-sidebar-accent grid size-9 place-items-center rounded-lg transition-colors"
					data-testid="rail-home"
					title="Inth SDK Playground"
					to="/"
				>
					<InthMark className="size-5" />
				</Link>

				<hr className="my-1 h-px w-6 border-0 bg-(--rule)" />

				<nav
					aria-label="Areas"
					className="flex flex-col items-center gap-1"
				>
					{NAV_AREAS.map((area) => {
						const AreaIcon = area.icon;
						const isActive = activeArea.key === area.key;
						const isLanding = currentPage.to === area.defaultTo;
						return (
							<Link
								aria-current={isActive ? 'page' : undefined}
								aria-label={area.label}
								className={`relative grid size-9 place-items-center rounded-lg transition-colors ${
									isActive
										? 'bg-sidebar-accent text-foreground'
										: 'hover:bg-sidebar-accent/60 hover:text-foreground text-(--text-2)'
								} ${
									isActive && isLanding
										? 'before:bg-primary before:absolute before:top-1/2 before:-left-[10px] before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full'
										: ''
								}`}
								data-testid={`rail-area-${area.key}`}
								key={area.key}
								title={area.label}
								to={area.defaultTo}
							>
								<AreaIcon className="size-[18px]" />
							</Link>
						);
					})}
				</nav>

				<div className="flex-1" />

				<div className="flex flex-col items-center gap-1">
					<button
						aria-expanded={navOpen}
						aria-label={navOpen ? 'Collapse navigation' : 'Expand navigation'}
						className="hover:bg-sidebar-accent hover:text-foreground grid size-9 cursor-pointer place-items-center rounded-lg text-(--text-2) transition-colors"
						data-testid="rail-toggle-sidebar"
						onClick={() => setNavOpen((v) => !v)}
						title={`${navOpen ? 'Collapse' : 'Expand'} navigation (⌘B)`}
						type="button"
					>
						<PanelLeft className="size-[18px]" />
					</button>
					<button
						aria-label={
							state.scheme === 'dark'
								? 'Switch preview to light'
								: 'Switch preview to dark'
						}
						className="hover:bg-sidebar-accent hover:text-foreground grid size-9 cursor-pointer place-items-center rounded-lg text-(--text-2) transition-colors"
						data-testid="toggle-scheme"
						onClick={toggleScheme}
						title={
							state.scheme === 'dark'
								? 'Switch preview to light'
								: 'Switch preview to dark'
						}
						type="button"
					>
						{state.scheme === 'dark' ? (
							<Sun className="size-[18px]" />
						) : (
							<Moon className="size-[18px]" />
						)}
					</button>
				</div>
			</aside>

			{/* Card 2: Raised contextual Dashboard Navigation Card (slides smoothly on collapse) */}
			<aside
				aria-hidden={!navOpen}
				className={`bg-card z-20 my-[5px] hidden h-[calc(100svh-10px)] shrink-0 flex-col overflow-hidden rounded-xl shadow-(--raised) transition-[width,margin,opacity] duration-200 ease-out md:flex ${
					navOpen
						? 'ms-[5px] w-[17rem] opacity-100'
						: 'pointer-events-none ms-0 w-0 opacity-0'
				}`}
				data-testid="playground-sidebar"
			>
				<div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
					<NavGroup label={activeArea.label}>
						{activeArea.items.map((item) => {
							const ItemIcon = item.icon;
							const current = currentPage.to === item.to;
							return (
								<li key={item.to}>
									<Link
										aria-current={current ? 'page' : undefined}
										className={navRowClass(current)}
										data-testid={`nav-${item.to === '/' ? 'preview' : item.to.slice(1)}`}
										to={item.to}
									>
										<ItemIcon
											className={`size-4 shrink-0 ${current ? 'text-foreground' : 'text-(--text-2)'}`}
										/>
										<span className="min-w-0 flex-1 truncate">
											{item.label}
										</span>
										{item.badge === undefined ? null : (
											<span className="text-xs text-(--text-2) tabular-nums">
												{item.badge}
											</span>
										)}
									</Link>
								</li>
							);
						})}
					</NavGroup>

					{activeArea.key === 'studio' ? (
						<NavGroup label="Quick designs">
							{QUICK_DESIGNS.map((designId) => {
								const design = DESIGNS.find((d) => d.id === designId);
								if (!design) {
									return null;
								}
								const selected =
									currentPage.to === '/' && state.design === designId;
								return (
									<li key={designId}>
										<button
											className={navRowClass(selected)}
											onClick={() => {
												set({ design: designId });
												void navigate({ to: '/' });
											}}
											type="button"
										>
											<Sparkles
												className={`size-4 shrink-0 ${selected ? 'text-foreground' : 'text-(--text-2)'}`}
											/>
											<span className="min-w-0 flex-1 truncate text-left">
												{design.title}
											</span>
										</button>
									</li>
								);
							})}
						</NavGroup>
					) : null}

					{activeArea.key === 'policy' ? (
						<NavGroup label="Jurisdictions">
							{QUICK_PLACES.map((placeId) => {
								const place = PLACES.find((p) => p.id === placeId);
								if (!place) {
									return null;
								}
								return (
									<li key={placeId}>
										<button
											className={navRowClass(false)}
											onClick={() => {
												set({ place: placeId });
												void navigate({ to: '/' });
											}}
											type="button"
										>
											<span className="text-sm leading-none">{place.flag}</span>
											<span className="min-w-0 flex-1 truncate text-left">
												{place.label}
											</span>
											<span className="text-xs text-(--text-2) tabular-nums">
												{place.territory}
											</span>
										</button>
									</li>
								);
							})}
						</NavGroup>
					) : null}

					{activeArea.key === 'developer' ? (
						<NavGroup label="Jump to">
							<li>
								<Link
									className={navRowClass(false)}
									to="/"
								>
									<Eye className="size-4 shrink-0 text-(--text-2)" />
									<span className="min-w-0 flex-1 truncate">Live preview</span>
								</Link>
							</li>
							<li>
								<Link
									className={navRowClass(false)}
									to="/matrix"
								>
									<LayoutGrid className="size-4 shrink-0 text-(--text-2)" />
									<span className="min-w-0 flex-1 truncate">Skew matrix</span>
								</Link>
							</li>
						</NavGroup>
					) : null}
				</div>

				<footer className="border-t border-(--rule) px-3 py-2.5">
					<div className="truncate font-mono text-[11px] text-(--text-2)">
						{summaryLabel}
					</div>
				</footer>
			</aside>

			{/* Mobile drawer sheet */}
			{mobileOpen ? (
				<div className="fixed inset-0 z-50 flex md:hidden">
					<button
						aria-label="Close navigation menu"
						className="fixed inset-0 bg-black/40"
						onClick={() => setMobileOpen(false)}
						type="button"
					/>
					<aside className="bg-card relative z-10 flex h-full w-72 flex-col p-3 shadow-xl">
						<div className="flex items-center justify-between border-b border-(--rule) pb-2">
							<div className="flex items-center gap-2">
								<InthMark className="size-5" />
								<span className="font-semibold">Inth SDK Playground</span>
							</div>
							<button
								aria-label="Close menu"
								className="p-1"
								onClick={() => setMobileOpen(false)}
								type="button"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="min-h-0 flex-1 overflow-y-auto py-2">
							{NAV_AREAS.map((area) => (
								<NavGroup
									key={area.key}
									label={area.label}
								>
									{area.items.map((item) => {
										const ItemIcon = item.icon;
										const current = currentPage.to === item.to;
										return (
											<li key={item.to}>
												<Link
													className={navRowClass(current)}
													onClick={() => setMobileOpen(false)}
													to={item.to}
												>
													<ItemIcon className="size-4 shrink-0" />
													<span className="flex-1 truncate">{item.label}</span>
												</Link>
											</li>
										);
									})}
								</NavGroup>
							))}
						</div>
					</aside>
				</div>
			) : null}

			{/* Card 3: Raised Workspace Page Card */}
			<div className="bg-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:m-[5px] md:h-[calc(100svh-10px)] md:rounded-2xl md:shadow-(--raised)">
				<header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-(--rule) px-4">
					<div className="flex min-w-0 items-center gap-2.5">
						<button
							aria-label="Open navigation"
							className="hover:bg-sidebar-accent grid size-8 place-items-center rounded-lg text-(--text-2) md:hidden"
							onClick={() => setMobileOpen(true)}
							type="button"
						>
							<Menu className="size-4" />
						</button>
						<div className="flex min-w-0 items-baseline gap-2.5">
							<h1 className="truncate text-sm font-semibold">
								{currentPage.label}
							</h1>
							<span className="hidden truncate text-xs text-(--text-2) xl:inline">
								{currentPage.description}
							</span>
						</div>
					</div>

					<div className="flex shrink-0 items-center gap-1.5">
						{currentPage.to === '/' ? (
							<>
								<Button
									data-testid="toggle-code-panel"
									mode={state.showCode ? 'filled' : 'stroke'}
									onClick={() => setUi({ showCode: !state.showCode })}
									size="xs"
									variant={state.showCode ? 'primary' : 'neutral'}
								>
									<Code2 className="size-3.5" />
									{state.showCode ? 'Hide code' : 'Live code'}
								</Button>
								<Button
									data-testid="toggle-controls-panel"
									mode={state.showControls ? 'filled' : 'stroke'}
									onClick={() => setUi({ showControls: !state.showControls })}
									size="xs"
									variant={state.showControls ? 'primary' : 'neutral'}
								>
									<SlidersHorizontal className="size-3.5" />
									Controls
								</Button>
							</>
						) : null}
						{currentPage.to === '/inspector' ? (
							<a
								className="text-primary inline-flex items-center gap-1 px-2 text-xs underline-offset-4 hover:underline"
								href={detailsUrl}
								rel="noreferrer"
								target="_blank"
							>
								Open standalone
							</a>
						) : null}
					</div>
				</header>

				<div
					className={
						currentPage.fullHeight
							? 'min-h-0 flex-1 overflow-hidden'
							: 'bg-bg-weak-50/40 min-h-0 flex-1 overflow-y-auto'
					}
				>
					<Outlet />
				</div>
			</div>
		</div>
	);
};
