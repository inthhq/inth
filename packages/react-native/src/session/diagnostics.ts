/**
 * Where the stock surfaces report what they could not render as the pack
 * requires: the `onDiagnostic` the session was created with.
 */

import type { ConsentSession } from './types';

type Report = (code: string, detail?: unknown) => void;

const reporters = new WeakMap<ConsentSession, Report>();

/**
 * Route a session's surface diagnostics to `report`.
 *
 * @param session - The session.
 * @param report - The session's `onDiagnostic`.
 */
export const registerDiagnostics = function registerDiagnostics(
	session: ConsentSession,
	report: Report
): void {
	reporters.set(session, report);
};

/**
 * Report a surface diagnostic for `session`, when it has a reporter.
 *
 * @param session - The session.
 * @param code - What went wrong.
 * @param detail - Which controls, slots or values.
 */
export const reportDiagnostic = function reportDiagnostic(
	session: ConsentSession,
	code: string,
	detail?: unknown
): void {
	reporters.get(session)?.(code, detail);
};
