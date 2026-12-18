import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk-core';
import {
	clearPendingStaticTap,
	pendingStaticTapMatchesScope,
	readPendingStaticTap,
} from '@inth/sdk-core/runtime/deferred-boot';
import type { PendingStaticTap } from '@inth/sdk-core/runtime/deferred-boot';
import { earlyTapQueue } from '@inth/sdk-core/runtime/page-globals';

import type { SurfaceController } from './envelope-controller';
import { replayEarlyTaps } from './envelope-early-taps';
import { NO_SURFACE_HOST } from './surface-parts';

// A different tab may have parked another choice since this one started.
const clearMatchingTap = (pending: PendingStaticTap | undefined): void => {
	if (!pending) {
		return;
	}
	const stored = readPendingStaticTap();
	if (
		stored?.at === pending.at &&
		stored.policy === pending.policy &&
		stored.action === pending.action
	) {
		clearPendingStaticTap();
	}
};

const stillOwesChoice = (
	session: ConsentSnapshot['session'],
	pending: PendingStaticTap | undefined
): boolean =>
	session?.firstLayer === 'choice' &&
	(!pending ||
		(session.policy === pending.policy &&
			pendingStaticTapMatchesScope(pending, session.choicePurposes)));

// Give a replayed choice the same head start over the script loader in
// both adapters. A failed save must release the loader and the listener.
const settleChoice = async (kernel: ConsentKernel): Promise<void> => {
	if (kernel.getSnapshot().explicitChoice !== null) {
		return;
	}
	await new Promise<void>((resolve) => {
		let stop = (): void => undefined;
		const timer = setTimeout(() => {
			stop();
			resolve();
		}, 500);
		stop = kernel.subscribe((next) => {
			if (next.explicitChoice !== null) {
				clearTimeout(timer);
				stop();
				resolve();
			}
		});
	});
};

/**
 * A static banner leaves a tap in the page and parks the same tap for a
 * reload. The kernel may already have recorded or rejected the stored copy.
 * Keep the original scope even when storage refused the write or the
 * kernel has cleared it. Customize belongs to the prompt when it mounts.
 */
export const replayStaticBannerTap = async function replayStaticBannerTap(
	kernel: ConsentKernel,
	controller: SurfaceController,
	pending: PendingStaticTap | undefined
): Promise<boolean> {
	const taps = earlyTapQueue()?.taps ?? [];
	const tap = [...taps].reverse().find((entry) => entry.action !== 'customize');
	if (!tap && !pending) {
		return false;
	}

	const { session } = kernel.getSnapshot();
	const choice = tap?.action ?? pending?.action;
	if (
		(choice === 'accept' || choice === 'reject') &&
		!stillOwesChoice(session, pending)
	) {
		if (tap) {
			replayEarlyTaps(null, NO_SURFACE_HOST);
		}
		if (session?.firstLayer === 'none') {
			// The controller can still hold the banner it saw during init.
			controller.hideBanner();
		}
		if (session?.status === 'ready') {
			clearMatchingTap(pending);
		}
		return session?.firstLayer === 'none';
	}
	if (tap) {
		replayEarlyTaps(controller, NO_SURFACE_HOST);
	} else if (pending) {
		controller.replayTap(
			{ action: pending.action, at: pending.at, prompt: pending.policy },
			NO_SURFACE_HOST
		);
	}

	await settleChoice(kernel);
	if (kernel.getSnapshot().explicitChoice !== null) {
		clearMatchingTap(pending);
	}
	return true;
};
