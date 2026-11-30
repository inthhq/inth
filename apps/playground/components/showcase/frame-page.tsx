import { PrivacyChoicesLink } from '@inth/react';
import type { ComponentType, ReactNode } from 'react';

/**
 * Runs before paint and before React. It sets the color scheme, then
 * forgets the example's stored choice so every load shows the banner again.
 * A reload keeps it, since Inth reloads the page when consent is
 * withdrawn. With `?returning`, it keeps the choice, as for a returning
 * visitor.
 * Each example stores under its own key, so a choice in one frame never
 * reaches another frame through storage sync.
 */
const resetScript = (id: string) => `
(function () {
	// Withdrawing consent reloads the page; keep the choice through it.
	var nav = performance.getEntriesByType('navigation')[0];
	if (nav && nav.type === 'reload') return;
	var prefix = ${JSON.stringify(`showcase-${id}`)};
	try {
		Object.keys(localStorage).forEach(function (key) {
			if (key.indexOf(prefix) === 0) localStorage.removeItem(key);
		});
	} catch (error) {}
	document.cookie.split(';').forEach(function (cookie) {
		var name = cookie.split('=')[0].trim();
		if (name.indexOf(prefix) === 0) {
			document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
		}
	});
})();`;

const bootScript = (id: string, dark: boolean, returning: boolean) =>
	`document.documentElement.classList.toggle('dark', ${dark});${
		returning ? '' : resetScript(id)
	}`;

/**
 * A plain shop page for the banner to sit on, rendered inside the example's
 * provider so its footer link can reopen the banner.
 */
const DemoSite = () => (
	<div className="min-h-screen bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
		<header className="flex items-center justify-between border-b border-stone-200 px-6 py-4 dark:border-stone-800">
			<strong className="tracking-tight">Northwind Coffee</strong>
			<nav
				aria-label="Main"
				className="flex gap-5 text-sm text-stone-500 dark:text-stone-400"
			>
				<span>Menu</span>
				<span>Stores</span>
				<span>About</span>
			</nav>
		</header>
		<main className="mx-auto max-w-3xl px-6 py-10">
			<h1 className="text-3xl font-semibold tracking-tight">
				Fresh roasts, delivered weekly
			</h1>
			<p className="mt-3 max-w-prose text-stone-600 dark:text-stone-400">
				Pick a roast, choose how often it arrives, and change your plan any
				time. Every bag is roasted the day before it ships.
			</p>
			<div className="mt-8 grid gap-4 sm:grid-cols-3">
				{['Light', 'Medium', 'Dark'].map((roast) => (
					<section
						key={roast}
						className="rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900"
					>
						<h2 className="font-medium">{roast}</h2>
						<div className="mt-3 h-16 rounded-lg bg-stone-100 dark:bg-stone-800" />
					</section>
				))}
			</div>
		</main>
		<footer className="mx-auto flex max-w-3xl justify-between border-t border-stone-200 px-6 py-6 text-sm text-stone-500 dark:border-stone-800 dark:text-stone-400">
			<span>© Northwind Coffee</span>
			{/* Reopens the banner with the choices open. */}
			<PrivacyChoicesLink className="underline-offset-4 hover:underline" />
		</footer>
	</div>
);

interface FramePageProps {
	searchParams: Promise<{ returning?: string; scheme?: string }>;
}

/**
 * Builds the page at /showcase/frame/<id>. Each example has its own route
 * and imports its example statically, so the example ships with the page
 * (no lazy chunk) and its stylesheet stays out of the other frames.
 */
export const framePage = (
	id: string,
	Example: ComponentType<{ children?: ReactNode }>
) => {
	const FramePage = async ({ searchParams }: FramePageProps) => {
		const { returning, scheme } = await searchParams;

		return (
			<>
				<script
					// oxlint-disable-next-line react/no-danger -- static script built from a fixed id
					dangerouslySetInnerHTML={{
						__html: bootScript(id, scheme === 'dark', returning !== undefined),
					}}
				/>
				<Example>
					<DemoSite />
				</Example>
			</>
		);
	};

	return FramePage;
};
