/**
 * The grant action of a consent gate's placeholder button.
 */

import type { ConsentKernel, SaveUISource } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { isSessionIABPolicy } from '../session/client-location.model';
import { hasIn } from '../session/has';
import { wakeKernelSession } from '../session/session-kernel-bridge';
import { saveConsentSurface } from './save-consent-surface';

// A gate is no banner or dialog, so the record names a custom UI.
const GATE_UI_SOURCE: SaveUISource = 'none';

/**
 * Record an explicit grant of one category from a consent gate. The save
 * records that category alone: every other category keeps its current
 * value, and one the visitor never answered stays unanswered. So an open
 * first-visit banner stays open while any other category is unanswered:
 * the grant doesn't answer it.
 *
 * Resolves `false` when the gate is still closed, and the caller then
 * opens the consent settings instead. It saves nothing under an IAB TCF
 * policy, while an external CMP owns consent, or when the kernel wouldn't
 * accept the grant on its own, such as when the category's switch is
 * locked or a separate consent or a guardian's consent under it is still
 * unanswered. The kernel decides that with a dry run of the same save, so
 * nothing is recorded and no `command:error` fires. It also resolves
 * `false` when the save went through but the gate stayed closed, as when
 * a refusal kept from an older record still covers one of the category's
 * services.
 *
 * @param kernel - The kernel the choice is recorded in.
 * @param category - The category the gate needs.
 * @returns Whether the gate for `category` is open afterwards.
 */
export const grantConsentGateCategory = async function grantConsentGateCategory(
	kernel: ConsentKernel,
	category: AllConsentNames
): Promise<boolean> {
	if (
		category === 'necessary' ||
		kernel.getSnapshot().externalPermissions !== undefined
	) {
		return false;
	}
	// Wait for a session that is still waking: one picked up before it has
	// started can't answer `canSave` yet.
	const session = await wakeKernelSession(kernel);
	const snapshot = kernel.getSnapshot();
	const input = { [category]: true };
	const options = {
		includeUntouched: false,
		uiSource: GATE_UI_SOURCE,
	} as const;
	if (
		!session ||
		isSessionIABPolicy(snapshot) ||
		snapshot.externalPermissions !== undefined ||
		kernel.commands.canSave?.(input, options) !== true
	) {
		return false;
	}
	// A refusal `canSave` couldn't foresee, such as a view that changed while
	// the save waited, opens the settings without reaching the site's onError.
	const result = await saveConsentSurface(kernel, () =>
		kernel.commands.save(input, { ...options, reportRefusal: false })
	);
	return result.ok && hasIn(kernel.getSnapshot(), category);
};
