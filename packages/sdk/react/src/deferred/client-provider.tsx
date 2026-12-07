'use client';

/**
 * `InthProvider` for client-rendered apps (`#consent-provider` browser
 * condition). Loads `./client-engine` dynamically so the page shell renders
 * without blocking on the full engine chunk, or uses `DeferredConsentShell`
 * when server `firstPaint` data is provided.
 *
 * @packageDocumentation
 * @internal
 */

import { pendingBootSnapshot } from '@inth/sdk/runtime/deferred-boot';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { firstPaintPayload } from '@inth/sdk/session';
import type { FirstPaint, FirstPaintPayload } from '@inth/sdk/session';
import { isFirstPaintRemoteScriptOpen } from '@inth/sdk/surface-actions/plain-scripts';
import type { ReactNode } from 'react';
import { Suspense, useEffect, useState } from 'react';

import { STATIC_BANNER_ATTR } from '../components/prompt/static-banner-shell';
import { useIsHydrated } from '../hooks/use-is-hydrated';
import type {
	InthProviderOptions,
	InthProviderProps,
	OwnedRuntimeProviderProps,
} from '../provider';
import { liveRootKey, rootNeedsEngine } from './boot';
import type * as ClientEngine from './client-engine';
import { DeferredConsentShell } from './deferred-consent-shell';
import type { DeferredConsentShellProps } from './deferred-consent-shell';
import { read } from './read';
import { recordOnce } from './recorded-promise.model';

type EngineModule = typeof ClientEngine;
type ClientEngineSlotProps = Parameters<
	NonNullable<DeferredConsentShellProps<EngineModule>['renderSlot']>
>[0];

/**
 * Mounts `DeferredEngineHost` via state/effect on client-only SPAs so React 19
 * never applies its 300ms Suspense commit throttle, while propagating terminal
 * chunk-load errors to an enclosing error boundary after all retries exhaust.
 */
const ClientEngineSlot = ({
	attach,
	committed,
	engine,
	renderEngine,
}: ClientEngineSlotProps): ReactNode => {
	const [loaded, setLoaded] = useState<EngineModule | null>(() => {
		const initial = engine();
		return initial.status === 'fulfilled'
			? (initial.value as EngineModule)
			: null;
	});
	const [terminalError, setTerminalError] = useState<unknown>(null);
	useEffect(() => {
		let active = true;
		const attachLoad = () => {
			const load = engine();
			if (load.status === 'fulfilled') {
				setLoaded(load.value as EngineModule);
				return;
			}
			const wait = async (): Promise<void> => {
				try {
					const module = await load;
					if (active) {
						setLoaded(module as EngineModule);
					}
				} catch (error) {
					if (!active) {
						return;
					}
					const next = engine();
					if (next === load) {
						setTerminalError(error);
					} else {
						attachLoad();
					}
				}
			};
			void wait();
		};
		attachLoad();
		return () => {
			active = false;
		};
	}, [engine]);
	if (terminalError !== null) {
		throw terminalError;
	}
	if (!loaded) {
		return null;
	}
	return renderEngine(loaded, attach, committed());
};

const renderClientSlot: NonNullable<
	DeferredConsentShellProps<EngineModule>['renderSlot']
> = (slotProps) => <ClientEngineSlot {...slotProps} />;

const normalizeFirstPaint = (
	value: FirstPaint | FirstPaintPayload | undefined
): FirstPaintPayload | undefined => {
	if (!value) {
		return undefined;
	}
	return 'gates' in value && 'init' in value ? firstPaintPayload(value) : value;
};

const canDeferWithFirstPaint = (options: InthProviderOptions): boolean => {
	const firstPaint = normalizeFirstPaint(options.firstPaint);
	return Boolean(
		firstPaint &&
		!rootNeedsEngine({ networkBlocker: options.networkBlocker, options }) &&
		// The engine waits only while the banner shows, so a remote script
		// that may not run yet waits for the choice, which loads the engine.
		!(
			options.remoteScripts === true && isFirstPaintRemoteScriptOpen(firstPaint)
		) &&
		!options.consentSource &&
		!options.scripts?.length
	);
};

/**
 * Builds `InthProvider` around the engine import it loads.
 *
 * @internal
 */
export const createConsentProvider = function createConsentProvider(
	importEngine: () => Promise<EngineModule> = () => import('./client-engine')
): (props: InthProviderProps) => ReactNode {
	const loadEngine = recordOnce(() =>
		importChunk(importEngine, (module) =>
			typeof module.InthProvider === 'function' &&
			typeof module.DeferredEngineHost === 'function'
				? module
				: undefined
		)
	);

	const EngineProvider = (props: InthProviderProps): ReactNode => {
		const loaded = read(loadEngine());
		return <loaded.InthProvider {...props} />;
	};

	const Provider = (props: InthProviderProps): ReactNode => {
		const clientRender = useIsHydrated();
		// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
		const [deferPlan] = useState(() => {
			if (props.runtime || !props.options) {
				return null;
			}
			const { options } = props as OwnedRuntimeProviderProps;
			const fp = normalizeFirstPaint(options.firstPaint);
			if (fp) {
				if (!canDeferWithFirstPaint(options)) {
					return null;
				}
				return {
					defer: !clientRender && fp.firstLayer !== 'none',
					firstPaint: fp,
					hydrating: !clientRender,
					pending: pendingBootSnapshot({
						branding: fp.branding,
						consentCategories: options.consentCategories,
						gpc: fp.gpc,
						overrides: options.overrides,
					}),
				};
			}
			// Client-rendered SPAs without server `firstPaint` still render their
			// page immediately through `DeferredConsentShell` so `<Suspense>`
			// never hides the page or triggers React 19's 300ms Suspense commit
			// throttle. When `consentManifest()` placed a static banner in
			// `index.html` (already removed by its inline script for returning
			// visitors), defer engine download until priority images finish or
			// the visitor interacts so LCP images get full mobile bandwidth.
			if (
				rootNeedsEngine({ networkBlocker: options.networkBlocker, options }) ||
				options.consentSource
			) {
				return null;
			}
			const hasStaticBanner =
				typeof document !== 'undefined' &&
				document.querySelector(`[${STATIC_BANNER_ATTR}]`) !== null;
			return {
				defer: hasStaticBanner,
				firstPaint: undefined,
				hydrating: false,
				pending: pendingBootSnapshot({
					consentCategories: options.consentCategories,
					overrides: options.overrides,
				}),
			};
		});

		if (!deferPlan) {
			return (
				<Suspense fallback={null}>
					<EngineProvider {...props} />
				</Suspense>
			);
		}
		const { children } = props;
		const { options } = props as OwnedRuntimeProviderProps;
		const boot = deferPlan.firstPaint?.privacyChoicesLink
			? {
					p: deferPlan.firstPaint.privacyChoicesLink,
					s: deferPlan.pending,
				}
			: { s: deferPlan.pending };
		const engineOptions = deferPlan.firstPaint
			? { ...options, firstPaint: deferPlan.firstPaint }
			: options;
		return (
			<DeferredConsentShell<EngineModule>
				boot={boot}
				defer={deferPlan.defer}
				live={liveRootKey({ options })}
				loadEngine={loadEngine}
				options={engineOptions}
				prefetch={undefined}
				renderEngine={(loaded, attach, committed) => (
					<loaded.DeferredEngineHost
						attach={attach}
						committed={committed}
						options={engineOptions}
					/>
				)}
				renderSlot={deferPlan.firstPaint ? undefined : renderClientSlot}
				slotAfterMount={deferPlan.hydrating}
			>
				{children}
			</DeferredConsentShell>
		);
	};
	return Provider;
};

/**
 * Provides the policies consent session to the tree under it.
 */
export const InthProvider = createConsentProvider();
