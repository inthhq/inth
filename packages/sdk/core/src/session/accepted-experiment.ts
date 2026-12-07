/**
 * The experiment a framework runs: the site's, or none when the policies
 * session refuses its definition.
 *
 * The session refuses an arm that varies disallowed fields (such as
 * `prompt.layout`, `prompt.primaryActions`, `preferences`, `optOutLink` or
 * copy) by throwing when a runtime or a first paint is built. A framework
 * builds those while it renders a page, on the server or in the browser, so
 * the throw took the page down. A framework passes its experiment through
 * here first. A refused one is left out: every visitor gets the default
 * presentation, nobody is in the experiment, and the site is told why.
 *
 * Building a runtime or a browser client by hand still throws.
 */
import type { ConsentExperiment } from '../libs/experiment';
import { validateSessionExperiment } from './experiment';

/** Definitions already reported, so a re-render does not repeat the warning. */
const reported = new WeakSet<object>();

/**
 * `experiment`, or `undefined` with one console warning when the policies
 * session refuses it.
 *
 * @param pkg - The package that speaks in the warning, such as `@inth/vue`.
 */
export const acceptedSessionExperiment = function acceptedSessionExperiment<
	Experiment extends ConsentExperiment,
>(experiment: Experiment | undefined, pkg: string): Experiment | undefined {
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
