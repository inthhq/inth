'use client';

import type { FirstPaintPayload } from '@inth/sdk/session';
import * as React from 'react';
import { Suspense, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';

import { StreamedFirstPaintContext } from '~/context';
import {
	SessionSurfaceContext,
	useSessionSurface,
} from '~/context/session-surface-context';
import { GlobalThemeContext } from '~/context/theme-context';
import { read } from '~/deferred/read';
import { recordOnce } from '~/deferred/recorded-promise.model';
import { useSetActiveUI } from '~/hooks';
import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/use-ui-config';

type RecordedThenable<Value> = PromiseLike<Value> & {
	status?: 'pending' | 'fulfilled' | 'rejected';
	value?: Value;
};

/** `use()` where React has it (19); React 18 throws and reads it on retry. */
const useSettled = function useSettled<Value>(
	thenable: PromiseLike<Value>
): Value {
	const recorded = thenable as RecordedThenable<Value>;
	if (recorded.status === 'fulfilled') {
		return recorded.value as Value;
	}
	const { use } = React as { use?: <Read>(usable: PromiseLike<Read>) => Read };
	if (use) {
		// oxlint-disable-next-line react-hooks/rules-of-hooks -- `use` keeps its own rules.
		return use(thenable);
	}
	throw thenable;
};

/**
 * The first-paint surface builder. Loaded on demand: in the browser the
 * provider's own surface is there by the time a streamed surface renders,
 * so the banner's chunk does not carry the session parts the builder
 * needs. A server render finds it loaded.
 */
const loadFirstPaint = recordOnce(
	() => import('~/session/first-paint-surface')
);
if (typeof window === 'undefined') {
	loadFirstPaint();
}

/**
 * Loads the first-paint surface builder now, so a streamed surface that
 * hydrates without the provider's surface renders without suspending. A
 * deferred root's banner does, when it hydrates after the engine attached
 * (`banner-hold.ts`).
 *
 * @internal
 */
export const preloadStreamedFirstPaint = async (): Promise<void> => {
	try {
		await loadFirstPaint();
	} catch {
		// The surface keeps the provider's, as `StreamedSessionSurface` does.
	}
};

/** Keeps the server's `<style>` across hydration: React leaves its text. */
const KEEP_SERVER_STYLE = { __html: '' };

/**
 * Renders `children` from the provider's surface once it has one, else
 * from one built from `firstPaint`, the streamed state's resolved first
 * paint. On the server the provider has none while the state is pending,
 * so the surface renders from `firstPaint`, with the session styles and
 * the policy's look. In the browser it renders one `<style>` in the same
 * place, empty, so hydration keeps the server's.
 *
 * The built surface's actions are inert: a tap before hydration is the
 * early-tap script's, which replays it once the engine runs, and in the
 * browser the provider's own surface replaces this one.
 */
const StreamedSessionSurface = ({
	children,
	firstPaint,
}: {
	children: ReactNode;
	firstPaint: FirstPaintPayload | undefined;
}) => {
	const outer = useSessionSurface();
	const setActiveUI = useSetActiveUI();
	const globalTheme = useContext(GlobalThemeContext);
	const { nonce, presentation } = useUIConfig();
	const blockUntilChoice = presentation?.prompt?.blockUntilChoice;
	const { colorScheme, noStyle } = useTheme();
	const data = outer === null ? firstPaint?.surface : undefined;
	const loading = data ? loadFirstPaint() : undefined;
	// A chunk that failed to load leaves the provider's surface, as a
	// render without a streamed state would.
	const builder =
		loading && loading.status !== 'rejected' ? read(loading) : undefined;
	const own = useMemo(
		() =>
			builder && data && firstPaint
				? builder.streamedFirstPaint(data, firstPaint, {
						blockUntilChoice,
						colorScheme,
						noStyle,
						setActiveUI,
						theme: globalTheme.theme,
					})
				: undefined,
		[
			builder,
			data,
			firstPaint,
			blockUntilChoice,
			colorScheme,
			noStyle,
			setActiveUI,
			globalTheme.theme,
		]
	);
	const theme = useMemo(
		() =>
			own && own.theme !== globalTheme.theme
				? { ...globalTheme, theme: own.theme }
				: globalTheme,
		[own, globalTheme]
	);
	const css = own && typeof document === 'undefined' ? own.css : '';
	return (
		<SessionSurfaceContext.Provider value={outer ?? own?.surface ?? null}>
			<GlobalThemeContext.Provider value={theme}>
				<style
					// oxlint-disable-next-line react/no-danger -- generatePolicyAppearanceCSS escapes `<`; empty in the browser keeps the server's.
					dangerouslySetInnerHTML={css ? { __html: css } : KEEP_SERVER_STYLE}
					nonce={nonce}
					suppressHydrationWarning
				/>
				{children}
			</GlobalThemeContext.Provider>
		</SessionSurfaceContext.Provider>
	);
};

const StreamedScope = ({
	children,
	streamed,
}: {
	children: ReactNode;
	streamed: PromiseLike<
		{ readonly initialFirstPaint?: FirstPaintPayload } | undefined
	>;
}) => {
	const state = useSettled(streamed);
	return (
		<StreamedSessionSurface firstPaint={state?.initialFirstPaint}>
			{/* A surface inside this one is already in the boundary. */}
			<StreamedFirstPaintContext.Provider value={undefined}>
				{children}
			</StreamedFirstPaintContext.Provider>
		</StreamedSessionSurface>
	);
};

export interface StreamedConsentSurfaceProps {
	/** The surface. Its consent hooks must run inside this component. */
	children: ReactNode;
}

/**
 * Renders a consent surface the server can stream, such as a banner built
 * with the headless hooks. The stock `ConsentBanner` uses it too.
 *
 * While the provider's `state` is a promise, as with Next.js
 * `<InthProvider state={resolveConsent()}>` or a TanStack Start loader that
 * does not await it, the surface waits for it in its own Suspense boundary:
 * the rest of the page streams at once, and the surface follows in a later
 * chunk of the same response, rendered from the resolved state. It shows
 * only when that state carries a policy that shows it. Hydration reads the
 * same state, so the surface hydrates in place. Without a pending `state`,
 * or with `streamBanner: false`, it renders its children as they are.
 *
 * Call the hooks in a component inside it. Hooks called above it read the
 * state from before consent resolved, which has no banner.
 *
 * @returns The children, in a Suspense boundary while consent streams.
 * @example
 * ```tsx
 * 'use client';
 * import {
 *   StreamedConsentSurface,
 *   useHeadlessConsentUI,
 * } from '@inth/nextjs/headless';
 *
 * function BannerContent() {
 *   const { banner, performAction } = useHeadlessConsentUI();
 *   if (!banner.isVisible) return null;
 *   return (
 *     <section aria-label="Cookie consent">
 *       <button onClick={() => performAction('accept')}>Accept</button>
 *     </section>
 *   );
 * }
 *
 * export function ConsentBanner() {
 *   return (
 *     <StreamedConsentSurface>
 *       <BannerContent />
 *     </StreamedConsentSurface>
 *   );
 * }
 * ```
 */
export const StreamedConsentSurface = ({
	children,
}: StreamedConsentSurfaceProps) => {
	const streamed = useContext(StreamedFirstPaintContext);
	if (!streamed) {
		return children;
	}
	return (
		<Suspense fallback={null}>
			<StreamedScope streamed={streamed}>{children}</StreamedScope>
		</Suspense>
	);
};
