/**
 * A deferred root's first-render plan, from boot data only the mount it
 * was rendered for may use, and the checks a root plans its engine load
 * with. Only roots import this module. `./boot` also loads with the
 * trigger, which the dialog's chunk imports, so a rule `./boot` called
 * from `plain-scripts` would move that module out of the registry's
 * first-load file into one of its own.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { FirstPaintPayload } from '@inth/sdk/session';
import {
	awaitsChoice,
	isFirstPaintRemoteScriptOpen,
	rootNeedsEngine,
} from '@inth/sdk/surface-actions/plain-scripts';
import type { RootEngineInputs } from '@inth/sdk/surface-actions/plain-scripts';
import { useLayoutEffect, useState } from 'react';

import type { InthProviderOptions } from '../provider';
import {
	CONSENT_BOOT_ATTRIBUTE,
	canDeferEngineAfterChoice,
	iabProviderLoaded,
	readConsentBoot,
	storedChoiceCurrent,
} from './boot';
import type { ConsentBoot } from './boot';
import type { DeferredCommitConfig } from './deferred-committed.model';
import { scriptsNeedEngine } from './runnable-script.model';

/** Boot data elements a committed root has planned from. */
const consumed = new WeakSet<Element>();

/**
 * Plans a root's first render from the document's boot data, once. The
 * boot data describes the state the server rendered, so only the mount
 * that hydrates that HTML may plan from it: the element is marked consumed
 * when that mount commits, and a later mount, such as a remount after a
 * client-side navigation, gets `null` and takes the eager engine.
 *
 * Render only reads. A render thrown away before it commits (a descendant
 * that suspends outside a boundary, a restarted concurrent render) leaves
 * the boot data for the retry. StrictMode's mount, unmount and mount in
 * development keep the state, and so the plan, of the one committed mount.
 *
 * @param plan - Decides the plan from the boot data, or `null`.
 * @returns The plan the root's first render made.
 * @internal
 */
export const useConsentBootPlan = function useConsentBootPlan<Plan>(
	plan: (boot: ConsentBoot | null) => Plan
): Plan {
	// oxlint-disable-next-line react/hook-use-state -- Decided once, at mount.
	const [first] = useState(() => {
		const element = document.querySelector(`script[${CONSENT_BOOT_ATTRIBUTE}]`);
		const boot = element && !consumed.has(element) ? readConsentBoot() : null;
		return { element, plan: plan(boot) };
	});
	useLayoutEffect(() => {
		if (first.element) {
			consumed.add(first.element);
		}
	}, [first]);
	return first.plan;
};

/**
 * Whether a root can start the plain scripts this visitor's stored choice
 * allows without its engine, and let the engine wait for the page's
 * priority images: a returning visitor who chose
 * ({@link canDeferEngineAfterChoice}), and whose browser holds nothing
 * newer than what the server read ({@link storedChoiceCurrent}). When the
 * browser's records differ, a GPC signal the server did not see, a newer
 * stored denial, or an expired decision, the engine applies them when it
 * loads and the app's callbacks hear the change, so it loads at once.
 *
 * @param snapshot - The snapshot the visitor's page renders from.
 * @returns `true` when the root starts the scripts itself.
 * @internal
 */
export const startsScriptsWithoutEngine = function startsScriptsWithoutEngine(
	snapshot: ConsentSnapshot
): boolean {
	return (
		!awaitsChoice(snapshot) &&
		canDeferEngineAfterChoice(snapshot) &&
		storedChoiceCurrent()
	);
};

/**
 * Whether a root's engine starts downloading as soon as its chunk runs,
 * ahead of hydration: the app loaded `IABProvider`, which the shell cannot
 * serve ({@link iabProviderLoaded}), or the page's boot data names a
 * visitor the engine must serve at once.
 *
 * @param root - Where the page's boot data is.
 * @returns `true` when the engine loads at once.
 * @internal
 */
const isIabSnapshot = (snapshot: ConsentSnapshot | null): boolean =>
	Boolean(
		snapshot &&
		(snapshot.model === 'iab' ||
			snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true)
	);

export const engineNeededAtLoad = function engineNeededAtLoad(
	root: ParentNode = document
): boolean {
	if (iabProviderLoaded()) {
		return true;
	}
	const boot = readConsentBoot(root);
	const snapshot = boot && (boot.r ?? boot.s);
	return Boolean(
		snapshot &&
		(isIabSnapshot(snapshot) ||
			(!awaitsChoice(snapshot) && !startsScriptsWithoutEngine(snapshot)))
	);
};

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
		| 'remoteScripts'
		| 'storageConfig'
	>;
	persistence?: InthProviderOptions['persistence'];
	scriptLoader?: InthProviderOptions['scriptLoader'];
	scripts?: Script[];
	state?:
		| {
				readonly experiment?: unknown;
				readonly initialFirstPaint?: FirstPaintPayload;
		  }
		| PromiseLike<{
				readonly experiment?: unknown;
				readonly initialFirstPaint?: FirstPaintPayload;
		  }>;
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
 * What a banner choice tapped before the engine loads is recorded with.
 * Read on every render, never from the plan: the plan is made once, and a
 * later render may pass different `scripts`.
 * @internal
 */
export const commitConfigOf = (
	props: Pick<
		FirstPaintRootShellProps,
		'options' | 'persistence' | 'scriptLoader' | 'scripts'
	>
): DeferredCommitConfig | undefined => {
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

/** @internal */
export const extractFirstPaint = (
	props: Pick<FirstPaintRootShellProps, 'options' | 'state'>
): FirstPaintPayload | undefined => {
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

const hydrateBootWording = (
	current: ConsentSnapshot['wording'],
	firstPaint: FirstPaintPayload | undefined
): ConsentSnapshot['wording'] | undefined => {
	const full = (firstPaint?.surface?.view?.wording ??
		(firstPaint?.init?.view as { wording?: unknown } | undefined)?.wording) as
		| ConsentSnapshot['wording']
		| undefined;
	if (
		full === undefined ||
		(current !== null &&
			current !== undefined &&
			'slots' in (current as Record<string, unknown>))
	) {
		return undefined;
	}
	return full;
};

/** @internal */
export const hydrateBootSnapshot = <Snapshot extends ConsentBoot['s']>(
	snapshot: Snapshot,
	firstPaint: FirstPaintPayload | undefined
): Snapshot => {
	const branding = firstPaint?.branding;
	if (snapshot.contract !== 2 || snapshot.gates instanceof Map) {
		return branding !== undefined && snapshot.branding !== branding
			? { ...snapshot, branding }
			: snapshot;
	}
	const gates = new Map<
		string,
		{ nextChangeAt: string | null; open: boolean; reasons: readonly never[] }
	>();
	const open = new Set(firstPaint?.open);
	const nextChangeAt = firstPaint?.nextChangeAt ?? null;
	const put = (key: string, isOpen: boolean): void => {
		gates.set(key, {
			nextChangeAt: isOpen ? nextChangeAt : null,
			open: isOpen,
			reasons: [],
		});
	};
	for (const key of new Set([...(firstPaint?.operations ?? []), ...open])) {
		put(key, open.has(key));
	}
	for (const [purpose, allowed] of Object.entries(
		snapshot.effectivePermissions ?? {}
	)) {
		const key = `purpose:${purpose}`;
		if (!gates.has(key)) {
			put(key, allowed === true);
		}
	}
	const wording = hydrateBootWording(snapshot.wording, firstPaint);
	let hydrated: Snapshot = {
		...snapshot,
		gates: gates as Snapshot['gates'],
	};
	if (wording !== undefined) {
		hydrated = { ...hydrated, wording };
	}
	if (branding !== undefined) {
		hydrated = { ...hydrated, branding };
	}
	return hydrated;
};

/** @internal */
export const hydrateBoot = (
	boot: ConsentBoot,
	firstPaint: FirstPaintPayload | undefined
): ConsentBoot => ({
	...boot,
	r: boot.r ? hydrateBootSnapshot(boot.r, firstPaint) : undefined,
	s: hydrateBootSnapshot(boot.s, firstPaint),
});

const hasFirstPaintExperiment = (
	props: FirstPaintRootShellProps,
	firstPaint: FirstPaintPayload | undefined,
	snapshot: ConsentSnapshot
): boolean => {
	const stateExperiment =
		props.state &&
		typeof (props.state as PromiseLike<unknown>).then !== 'function'
			? (props.state as { readonly experiment?: unknown }).experiment
			: undefined;
	return Boolean(
		stateExperiment ||
		firstPaint?.experiment ||
		snapshot.experiment ||
		snapshot.experimentPending
	);
};

/**
 * Whether the scripts the Inth server lists need the engine from the first
 * render: only the engine's loader runs them, so one that may run now does,
 * including one a returning visitor's stored choice allows. The others
 * wait for the choice that allows them, which loads the engine. Without a
 * first paint the list is unknown, so the engine loads at once.
 */
const remoteScriptsNeedEngine = (
	props: FirstPaintRootShellProps,
	firstPaint: FirstPaintPayload | undefined
): boolean =>
	props.options?.remoteScripts === true &&
	(!firstPaint || isFirstPaintRemoteScriptOpen(firstPaint));

/** @internal */
export const planFirstPaintRoot = (
	props: FirstPaintRootShellProps,
	rawBoot: ConsentBoot | null,
	firstPaint: FirstPaintPayload | undefined,
	requireState = false
): FirstPaintRootPlan => {
	const boot = rawBoot ? hydrateBoot(rawBoot, firstPaint) : null;
	const snapshot = boot && (boot.r ?? boot.s);
	if (
		!snapshot ||
		(requireState && props.state === undefined) ||
		rootNeedsEngine(props) ||
		remoteScriptsNeedEngine(props, firstPaint) ||
		hasFirstPaintExperiment(props, firstPaint, snapshot) ||
		isIabSnapshot(snapshot) ||
		iabProviderLoaded()
	) {
		return { kind: 'eager' };
	}
	const startScripts = startsScriptsWithoutEngine(snapshot);
	return {
		boot: boot as ConsentBoot,
		defer:
			(awaitsChoice(snapshot) || startScripts) &&
			!scriptsNeedEngine(
				props.scripts,
				snapshot,
				props.scriptLoader?.serverStart !== false,
				startScripts && commitConfigOf(props) !== undefined
			),
		kind: 'shell',
		startScripts,
	};
};
