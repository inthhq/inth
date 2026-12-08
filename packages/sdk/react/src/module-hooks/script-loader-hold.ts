/**
 * Holds a `useScriptLoader`'s loader back, under a deferred root whose
 * engine attached, until one of its scripts may run.
 *
 * A first visit that grants nothing optional has nothing for the loader
 * to start, but its chunk costs a fetch and main-thread time while the
 * page loads. Meanwhile the hold declares the scripts' categories and
 * vendors to the kernel as the loader would, so the banner asks about the
 * same categories and lists the same vendors.
 *
 * A script that may run at once (`alwaysLoad`, a `necessary` category, a
 * category the policy or a stored choice grants) never waits. Nor does
 * one the loader reports a denial to (`observeConsentBeforeLoad`), or one
 * with IAB fields, which only the loader can check.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';

import { attachedKernel } from '../deferred/deferred-registry.model';
import type { DeferredModules } from '../deferred/deferred-registry.model';
import {
	isScriptRunnableNow,
	scriptObservesConsent,
} from '../deferred/immediate-script.model';

const IAB_FIELDS = [
	'iab',
	'iabLegIntPurposes',
	'iabPurposes',
	'iabSpecialFeatures',
] as const;

/**
 * Whether the loader has something to do for `scripts` under `snapshot`:
 * one may run now, or only the loader can tell.
 *
 * @internal
 */
export const loaderHasWork = function loaderHasWork(
	scripts: readonly Script[],
	snapshot: ConsentSnapshot
): boolean {
	return scripts.some(
		(script) =>
			isScriptRunnableNow(script, snapshot) ||
			scriptObservesConsent(script) ||
			IAB_FIELDS.some((field) => script[field] !== undefined)
	);
};

/** @internal */
export interface ScriptLoaderHold {
	/**
	 * Resolves once the loader has work, with `true` when it waited for
	 * that, or `false` when it had work at once or the hold was released.
	 */
	readonly open: Promise<boolean>;
	/** Checks again, after the page changed its scripts. */
	check: () => void;
	/** Stops holding, and takes back the vendors it declared. */
	release: () => void;
}

const NOTHING = (): void => undefined;

/**
 * Holds the loader for the scripts `read` returns until the stand-in
 * `kernel`'s snapshot lets one run.
 *
 * @param kernel - The deferred root's stand-in, routed to its engine.
 * @param modules - The engine's modules.
 * @param read - The hook's current scripts.
 * @internal
 */
export const holdScriptLoader = function holdScriptLoader(
	kernel: ConsentKernel,
	modules: DeferredModules,
	read: () => readonly Script[]
): ScriptLoaderHold {
	let held = true;
	let declared: readonly Script[] | undefined;
	let declaredOn: ConsentKernel | undefined;
	let undo = NOTHING;
	let unsubscribe = NOTHING;
	let waited = false;
	let opened: (value: boolean) => void = NOTHING;
	const open = new Promise<boolean>((resolve) => {
		opened = resolve;
	});
	const stop = (allowed: boolean): void => {
		held = false;
		unsubscribe();
		opened(allowed && waited);
	};
	const check = (): void => {
		if (!held) {
			return;
		}
		const scripts = read();
		if (loaderHasWork(scripts, kernel.getSnapshot())) {
			stop(true);
			return;
		}
		waited = true;
		// On the engine's kernel, where the loader declares them: vendor
		// ownership is kept per kernel.
		const target = attachedKernel(kernel) ?? kernel;
		if (scripts !== declared || target !== declaredOn) {
			// Recorded first: declaring changes the snapshot, which calls
			// this again.
			declared = scripts;
			declaredOn = target;
			const previous = undo;
			undo = modules.declareScripts(target, scripts);
			previous();
		}
	};
	unsubscribe = kernel.subscribe(check);
	check();
	return {
		check,
		open,
		release() {
			stop(false);
			undo();
			undo = NOTHING;
		},
	};
};
