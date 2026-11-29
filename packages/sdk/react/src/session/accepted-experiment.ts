/**
 * The experiment a provider runs: the site's, or none when the policies
 * session refuses its definition.
 *
 * The session refuses an arm that varies more than the theme (a `prompt`
 * layout, say) by throwing when the runtime is built. A provider builds the
 * runtime while it renders, so that throw unmounted the whole app. A refused
 * experiment now leaves the page as it is: every visitor gets the default
 * presentation, nobody is in the experiment, and the site is told why.
 */
import type { ConsentExperiment } from '@inth/sdk/engine';
import { validateSessionExperiment } from '@inth/sdk/session';

/** Definitions already reported, so a re-render does not repeat the warning. */
const reported = new WeakSet<ConsentExperiment>();

/**
 * `experiment`, or `undefined` with one console warning when the policies
 * session refuses it.
 */
export const acceptedExperiment = function acceptedExperiment(
	experiment: ConsentExperiment | undefined,
	pkg: string
): ConsentExperiment | undefined {
	if (experiment === undefined) {
		return undefined;
	}
	try {
		validateSessionExperiment(experiment);
		return experiment;
	} catch (error) {
		if (!reported.has(experiment)) {
			reported.add(experiment);
			const reason = error instanceof Error ? error.message : String(error);
			// oxlint-disable-next-line no-console -- The site has to hear its experiment is not running.
			console.warn(
				`${pkg}: ${reason} The experiment is off: every visitor gets the default presentation.`
			);
		}
		return undefined;
	}
};
