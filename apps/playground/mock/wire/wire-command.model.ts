/**
 * Copied unchanged from the inth SDK (packages/sdk/core/src/session/wire-command.model.ts at
 * 985865c83), which does not export it. The mock backend applies commands and
 * writes state exactly as the SDK's own in-memory transport does.
 */
/**
 * Wire commands (api.md §4.1) and the engine acts the client mirror applies
 * for them. One wire command can carry decisions the engine applies as
 * several acts (accept-all grants purposes and operations at once); those
 * acts share the command's `requestId`, and each after the first expects
 * the revision the one before it produced.
 */

import type {
	Act,
	Action,
	CommandTarget,
	Observed,
} from '@inth/policies/state';
import type { Activity, OperationKey, Purpose } from '@inth/policies/types';
import type {
	V3CommandKind,
	V3CommandTarget,
	V3Decision,
	V3WireCommand,
} from '@inth/sdk-schema/v3';

const PURPOSE_PREFIX = 'purpose:';
const OPERATION_PREFIX = 'operation:';
const RIGHT_PREFIX = 'right:';

/**
 * The event kind of an act (api.md §4.2). A refusal is `prompt.dismissed`
 * only from close or continue; reject-all and a multi-row save are
 * `consent.saved` with target `prompt`.
 */
export const commandKind = function commandKind(
	action: Action,
	target: V3CommandTarget,
	control?: string
): V3CommandKind {
	switch (action) {
		case 'acknowledge':
			return 'notice.acknowledged';
		case 'dismiss':
			return 'prompt.dismissed';
		case 'opt-out':
		case 'limit':
			return 'opt_out.recorded';
		case 'signal':
			return 'signal.applied';
		case 'opt-back-in':
			return target.startsWith(RIGHT_PREFIX)
				? 'opt_out.opted_back_in'
				: 'consent.saved';
		case 'refuse':
			return target === 'prompt' &&
				(control === 'close' || control === 'continue')
				? 'prompt.dismissed'
				: 'consent.saved';
		default:
			return 'consent.saved';
	}
};

/** `purpose:<p>` or `operation:<key>` for one operation key (synthetic keys name their purpose). */
export const operationTarget = function operationTarget(
	key: OperationKey
): V3CommandTarget {
	return key.startsWith(PURPOSE_PREFIX)
		? (key as V3CommandTarget)
		: `operation:${key}`;
};

/**
 * The command's target: one purpose or operation when every decision names
 * it, else `prompt` (§3.4 "Mapping controls to acts").
 */
export const decisionsTarget = function decisionsTarget(
	decisions: readonly V3Decision[]
): V3CommandTarget {
	const operations = new Set(decisions.map((d) => d.operation));
	const [only] = [...operations];
	if (operations.size === 1 && only !== undefined) {
		return operationTarget(only);
	}
	return 'prompt';
};

/** The operation key a `purpose:` or `operation:` target names, else null. */
export const targetKey = function targetKey(
	target: string
): OperationKey | null {
	if (target.startsWith(OPERATION_PREFIX)) {
		return target.slice(OPERATION_PREFIX.length);
	}
	if (target.startsWith(PURPOSE_PREFIX)) {
		return target;
	}
	return null;
};

export interface ActCapture {
	observed: Observed;
	observedSignals: readonly 'gpc'[];
	/** Qualified id of the notice an `acknowledge` names (§10.12). */
	noticeId?: string | null;
}

/** Engine targets for a command's decisions, grouped as the engine applies them. */
const decisionTargets = function decisionTargets(
	decisions: readonly V3Decision[]
): CommandTarget[] {
	const purposes: Purpose[] = [];
	const operations: OperationKey[] = [];
	const separate: CommandTarget[] = [];
	for (const d of decisions) {
		if (d.activity !== undefined) {
			separate.push({
				activity: d.activity as Activity,
				kind: 'separate',
				operation: d.operation,
				purpose: d.purpose,
			});
		} else if (d.operation.startsWith(PURPOSE_PREFIX)) {
			purposes.push(d.operation.slice(PURPOSE_PREFIX.length) as Purpose);
		} else {
			operations.push(d.operation);
		}
	}
	const out: CommandTarget[] = [];
	if (purposes.length > 0) {
		out.push({ kind: 'purposes', purposes });
	}
	if (operations.length > 0) {
		out.push({ kind: 'operations', operations });
	}
	return [...out, ...separate];
};

const plainTarget = function plainTarget(
	command: V3WireCommand,
	capture: ActCapture
): CommandTarget[] {
	const { target } = command;
	if (command.action === 'signal') {
		return [
			{
				bindings: command.bindings ?? [],
				kind: 'signal',
				signal: 'gpc',
			},
		];
	}
	if (target.startsWith(RIGHT_PREFIX)) {
		return [{ kind: 'right', right: target.slice(RIGHT_PREFIX.length) }];
	}
	if (target.startsWith('notice:')) {
		// `notice.acknowledged` names the notice version it acknowledges (§10.4).
		return command.notice === undefined
			? [{ kind: 'prompt' }]
			: [
					{
						kind: 'notice',
						notice: capture.noticeId ?? command.notice,
						version: command.notice,
					},
				];
	}
	if (target.startsWith(PURPOSE_PREFIX)) {
		return [
			{
				kind: 'purposes',
				purposes: [target.slice(PURPOSE_PREFIX.length) as Purpose],
			},
		];
	}
	if (target.startsWith(OPERATION_PREFIX)) {
		return [
			{
				kind: 'operations',
				operations: [target.slice(OPERATION_PREFIX.length)],
			},
		];
	}
	return [{ kind: 'prompt' }];
};

/**
 * The engine acts the mirror applies for one wire command. `expected` is
 * the local revision (or `pending:<requestId>`) the first act expects.
 */
export const localActs = function localActs(
	command: V3WireCommand,
	capture: ActCapture,
	expected: string
): Act[] {
	const decisions = command.decisions ?? [];
	const targets =
		decisions.length > 0
			? decisionTargets(decisions)
			: plainTarget(command, capture);
	return targets.map((target, index) => {
		const act: Act = {
			action: command.action,
			actor: command.actor,
			expectedRevision: index === 0 ? expected : `pending:${command.requestId}`,
			idempotencyKey:
				targets.length === 1
					? command.idempotencyKey
					: `${command.idempotencyKey}#${index}`,
			observed: capture.observed,
			observedSignals: capture.observedSignals,
			occurredAt: command.occurredAt,
			requestId: command.requestId,
			scope: command.scope,
			source: command.source,
			target,
			verification: 'verified',
		};
		if (command.step !== undefined) {
			act.step = command.step;
		}
		if (
			index === targets.length - 1 &&
			command.adapters !== undefined &&
			command.adapters.length > 0
		) {
			act.adapters = command.adapters;
		}
		return act;
	});
};
