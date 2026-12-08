/**
 * Lightweight script-readiness checks used by client-rendered SPAs and
 * `useScriptLoader` without pulling imperative `plain-scripts` DOM helpers
 * into the first-load chunk.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot, HasCondition } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import {
	contractTwoGates,
	readDeclarationGate,
} from '@inth/sdk/runtime/page-globals';

type RunnableSnapshot = Pick<ConsentSnapshot, 'effectivePermissions'> &
	Partial<
		Pick<
			ConsentSnapshot,
			| 'codeServices'
			| 'contract'
			| 'gates'
			| 'policy'
			| 'refusedServices'
			| 'registration'
			| 'session'
		>
	>;

const PURPOSES: ReadonlySet<unknown> = new Set([
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
]);

const allows = (
	condition: HasCondition<string>,
	granted: Record<string, boolean | undefined>
): boolean => {
	if (typeof condition === 'string') {
		if (condition in granted) {
			return granted[condition] === true;
		}
	} else if (typeof condition === 'object' && condition !== null) {
		const all = 'and' in condition;
		if (all || 'or' in condition) {
			const part = all ? condition.and : condition.or;
			const parts = Array.isArray(part) ? part : [part];
			if (parts.length > 0) {
				return all
					? parts.every((each) => allows(each, granted))
					: parts.some((each) => allows(each, granted));
			}
		} else if ('not' in condition) {
			return !allows(condition.not, granted);
		}
	}
	throw new TypeError('condition');
};

/** @internal */
export const isScriptRunnableNow = function isScriptRunnableNow(
	script: Pick<Script, 'alwaysLoad' | 'category'> &
		Partial<Pick<Script, 'operation' | 'purpose' | 'service' | 'vendor'>>,
	snapshot: RunnableSnapshot
): boolean {
	if (script.alwaysLoad === true) {
		return true;
	}
	if (snapshot.contract === 2 && snapshot.gates !== undefined) {
		if (contractTwoGates() !== null) {
			return readDeclarationGate(
				{
					alwaysLoad: script.alwaysLoad,
					category: script.category,
					operation: script.operation,
					purpose: script.purpose,
					service: script.service,
					vendor: script.vendor,
				},
				{
					codeServices: snapshot.codeServices ?? null,
					gates: snapshot.gates,
					policy: snapshot.policy ?? null,
					refusedServices: snapshot.refusedServices ?? null,
					registration: snapshot.registration ?? null,
					session: snapshot.session,
				}
			).open;
		}
		if (
			script.operation !== undefined ||
			script.purpose !== undefined ||
			script.service !== undefined ||
			script.vendor !== undefined ||
			!PURPOSES.has(script.category)
		) {
			return false;
		}
		const site = `site-${script.category as string}`;
		const key = snapshot.policy?.operations.some((op) => op.key === site)
			? site
			: `purpose:${script.category as string}`;
		return snapshot.gates.get(key)?.open === true;
	}
	try {
		return allows(
			script.category as HasCondition<string>,
			snapshot.effectivePermissions as Record<string, boolean | undefined>
		);
	} catch {
		return false;
	}
};

/** @internal */
export const scriptObservesConsent = function scriptObservesConsent(
	script: Pick<Script, 'observeConsentBeforeLoad' | 'onConsentChange'>
): boolean {
	return (
		script.observeConsentBeforeLoad === true &&
		typeof script.onConsentChange === 'function'
	);
};
