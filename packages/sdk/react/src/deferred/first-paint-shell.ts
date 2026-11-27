'use client';

/**
 * Shared first-paint deferred-shell planning helpers for React SSR adapters
 * (`@inth/nextjs`, `@inth/tanstack-start`). Keeps engine code out of the
 * first-load chunk.
 *
 * @packageDocumentation
 * @internal
 */
import type { Script } from '@inth/sdk/modules/script-loader';
import type { FirstPaintPayload } from '@inth/sdk/session';

import type { InthProviderOptions } from '../provider';
import { awaitsChoice, iabProviderLoaded, rootNeedsEngine } from './boot';
import type { ConsentBoot, RootEngineInputs } from './boot';
import type { DeferredCommitConfig } from './deferred-committed.model';
import { scriptsNeedEngine } from './runnable-script.model';
import { startsScriptsWithoutEngine } from './use-consent-boot-plan';

/** Minimal props shape shared by React SSR adapter roots. @internal */
export interface FirstPaintRootShellProps extends RootEngineInputs {
	options?: Pick<
		InthProviderOptions,
		| 'callbacks'
		| 'consentSource'
		| 'enabled'
		| 'experiment'
		| 'firstPaint'
		| 'nonce'
		| 'storageConfig'
	>;
	persistence?: InthProviderOptions['persistence'];
	scriptLoader?: InthProviderOptions['scriptLoader'];
	scripts?: Script[];
	state?:
		| { readonly initialFirstPaint?: FirstPaintPayload }
		| PromiseLike<{ readonly initialFirstPaint?: FirstPaintPayload }>;
}

/** Browser render plan for a React SSR adapter root. @internal */
export type FirstPaintRootPlan =
	| { kind: 'eager' }
	| {
			kind: 'shell';
			boot: ConsentBoot;
			defer: boolean;
			startScripts: boolean;
	  };

/**
 * What a banner choice tapped before the engine loads is recorded with, so
 * it needs no engine. None when persistence is off or a consent source owns
 * consent.
 *
 * @internal
 */
export const commitConfigOf = function commitConfigOf(
	props: Pick<
		FirstPaintRootShellProps,
		'options' | 'persistence' | 'scriptLoader' | 'scripts'
	>
): DeferredCommitConfig | undefined {
	const { options, persistence, scriptLoader, scripts } = props;
	if (persistence === false || options?.consentSource) {
		return undefined;
	}
	return {
		callbacks: options?.callbacks,
		nonce: options?.nonce,
		onDebug: scriptLoader?.onDebug,
		scripts,
		storageConfig:
			(typeof persistence === 'object'
				? persistence.storageConfig
				: undefined) ?? options?.storageConfig,
	};
};

/**
 * Extracts a compact {@link FirstPaintPayload} from provider options or a
 * synchronously available SSR `state`.
 *
 * @internal
 */
export const extractFirstPaint = function extractFirstPaint(
	props: Pick<FirstPaintRootShellProps, 'options' | 'state'>
): FirstPaintPayload | undefined {
	const optionFirstPaint = props.options?.firstPaint;
	if (optionFirstPaint && !('gates' in optionFirstPaint)) {
		return optionFirstPaint;
	}
	if (
		props.state &&
		typeof (props.state as PromiseLike<unknown>).then !== 'function'
	) {
		return (props.state as { initialFirstPaint?: FirstPaintPayload })
			.initialFirstPaint;
	}
	return undefined;
};

/**
 * Restores `snapshot.gates` to a `Map` after JSON round-tripping through
 * `script[data-inth-boot]`, so contract-2 gate checks and plain-script
 * starters never crash on a plain `{}` object.
 *
 * @internal
 */
export const hydrateBootSnapshot = function hydrateBootSnapshot<
	Snapshot extends ConsentBoot['s'],
>(snapshot: Snapshot, firstPaint: FirstPaintPayload | undefined): Snapshot {
	if (snapshot.contract !== 2 || snapshot.gates instanceof Map) {
		return snapshot;
	}
	const gates = new Map<
		string,
		{ nextChangeAt: string | null; open: boolean; reasons: readonly never[] }
	>();
	const open = new Set(firstPaint?.open);
	const nextChangeAt = firstPaint?.nextChangeAt ?? null;
	for (const key of new Set([...(firstPaint?.operations ?? []), ...open])) {
		gates.set(key, {
			nextChangeAt: open.has(key) ? nextChangeAt : null,
			open: open.has(key),
			reasons: [],
		});
	}
	for (const [purpose, allowed] of Object.entries(
		snapshot.effectivePermissions ?? {}
	)) {
		const key = `purpose:${purpose}`;
		if (!gates.has(key)) {
			gates.set(key, {
				nextChangeAt: allowed ? nextChangeAt : null,
				open: allowed === true,
				reasons: [],
			});
		}
	}
	return { ...snapshot, gates: gates as Snapshot['gates'] };
};

/** Restores `gates` maps on a deserialized {@link ConsentBoot}. @internal */
export const hydrateBoot = function hydrateBoot(
	boot: ConsentBoot,
	firstPaint: FirstPaintPayload | undefined
): ConsentBoot {
	return {
		...boot,
		r: boot.r ? hydrateBootSnapshot(boot.r, firstPaint) : undefined,
		s: hydrateBootSnapshot(boot.s, firstPaint),
	};
};

/**
 * Decides whether a React SSR adapter root can hydrate through the deferred
 * shell or must load its engine eagerly.
 *
 * @internal
 */
export const planFirstPaintRoot = function planFirstPaintRoot(
	props: FirstPaintRootShellProps,
	rawBoot: ConsentBoot | null,
	firstPaint: FirstPaintPayload | undefined,
	options: { requireState?: boolean } = {}
): FirstPaintRootPlan {
	const boot = rawBoot ? hydrateBoot(rawBoot, firstPaint) : null;
	const snapshot = boot && (boot.r ?? boot.s);
	if (
		!snapshot ||
		(options.requireState && props.state === undefined) ||
		rootNeedsEngine(props) ||
		// IAB state lives in `IABProvider`'s handle on the engine's kernel,
		// which a stand-in cannot serve.
		snapshot.model === 'iab' ||
		iabProviderLoaded()
	) {
		return { kind: 'eager' };
	}
	const serverStart = props.scriptLoader?.serverStart !== false;
	const startScripts = startsScriptsWithoutEngine(snapshot);
	return {
		boot: boot as ConsentBoot,
		defer:
			(awaitsChoice(snapshot) || startScripts) &&
			!scriptsNeedEngine(
				props.scripts,
				snapshot,
				serverStart,
				startScripts && commitConfigOf(props) !== undefined
			),
		kind: 'shell',
		startScripts,
	};
};
