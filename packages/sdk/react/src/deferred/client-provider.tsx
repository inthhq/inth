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
import { Suspense, useState } from 'react';

import { useIsHydrated } from '../hooks/use-is-hydrated';
import type {
	InthProviderOptions,
	InthProviderProps,
	OwnedRuntimeProviderProps,
} from '../provider';
import { liveRootKey, rootNeedsEngine } from './boot';
import type * as ClientEngine from './client-engine';
import { DeferredConsentShell } from './deferred-consent-shell';
import { read } from './read';
import { recordOnce } from './recorded-promise.model';

type EngineModule = typeof ClientEngine;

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
			if (!canDeferWithFirstPaint(options)) {
				return null;
			}
			const fp = normalizeFirstPaint(options.firstPaint);
			if (!fp) {
				return null;
			}
			return {
				firstPaint: fp,
				hydrating: !clientRender,
				pending: pendingBootSnapshot({
					branding: fp.branding,
					consentCategories: options.consentCategories,
					gpc: fp.gpc,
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
		const boot = deferPlan.firstPaint.privacyChoicesLink
			? {
					p: deferPlan.firstPaint.privacyChoicesLink,
					s: deferPlan.pending,
				}
			: { s: deferPlan.pending };
		return (
			<DeferredConsentShell<EngineModule>
				boot={boot}
				defer={
					deferPlan.hydrating && deferPlan.firstPaint.firstLayer !== 'none'
				}
				live={liveRootKey({ options })}
				loadEngine={loadEngine}
				options={{ ...options, firstPaint: deferPlan.firstPaint }}
				prefetch={undefined}
				renderEngine={(loaded, attach, committed) => (
					<loaded.DeferredEngineHost
						attach={attach}
						committed={committed}
						options={{ ...options, firstPaint: deferPlan.firstPaint }}
					/>
				)}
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
