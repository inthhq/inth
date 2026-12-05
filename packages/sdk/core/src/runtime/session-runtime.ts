/**
 * Session-only consent runtime: builds a policies session kernel directly
 * without pulling in the contract-1 kernel, page-side policy rule evaluator,
 * v1 transports, or the contract-1 persistence writer.
 */

import { policies } from '../session/policies';
import { buildSessionRuntime } from './build-session-runtime';
import type { SessionRuntimeModules } from './build-session-runtime';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
} from './consent-runtime.model';

export type { SessionRuntimeModules } from './build-session-runtime';

/**
 * Creates a configure-once policies session runtime with the given modules.
 */
export const createSessionRuntimeWith = function createSessionRuntimeWith(
	options: ConsentRuntimeOptions,
	modules: SessionRuntimeModules
): ConsentRuntime {
	const enabled = options.enabled ?? true;
	const contract = enabled ? (options.contract ?? policies()) : policies();
	return buildSessionRuntime(options, modules, contract);
};
