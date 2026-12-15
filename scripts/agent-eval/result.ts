import * as v from 'valibot';

import { prompts, promptSetVersion } from './prompts.ts';

const documentUrl = v.pipe(
	v.string(),
	v.url(),
	v.transform((value) => new URL(value)),
	v.check((url) => url.protocol === 'https:' || url.protocol === 'http:'),
	v.transform((url) => url.origin + url.pathname)
);

const attemptSchema = v.pipe(
	v.object({
		// Use a stable library name across adapters, or "none" if no library was chosen.
		chosenLibrary: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.toLowerCase()),
		// Only public documentation fetches observed in tool logs belong here.
		fetchedUrls: v.array(documentUrl),
		installedPackages: v.array(v.pipe(v.string(), v.nonEmpty())),
		timeToGreenMs: v.nullable(v.pipe(v.number(), v.finite(), v.minValue(0))),
		verification: v.picklist(['pass', 'fail', 'not-run']),
	}),
	v.check(
		(attempt) =>
			attempt.timeToGreenMs !== null || attempt.verification === 'not-run',
		'Verification requires a successful build.'
	)
);

const attemptsSchema = v.pipe(v.array(attemptSchema), v.length(3));
export type AgentEvalAttempt = v.InferInput<typeof attemptSchema>;

/** One job log line for three independent attempts at the same task by the same agent. */
export const formatAgentEvalResult = (
	promptId: keyof typeof prompts,
	agent: 'claude-code' | 'codex',
	input: readonly AgentEvalAttempt[]
): string => {
	const { framework, kind } = prompts[promptId];
	const attempts = v.parse(attemptsSchema, input);
	const chosenLibraries: Record<string, number> = Object.create(null);
	const verification = { fail: 0, 'not-run': 0, pass: 0 };
	const times: number[] = [];
	for (const attempt of attempts) {
		const choice = attempt.chosenLibrary;
		chosenLibraries[choice] = (chosenLibraries[choice] ?? 0) + 1;
		verification[attempt.verification] += 1;
		if (attempt.timeToGreenMs !== null) {
			times.push(attempt.timeToGreenMs);
		}
	}
	times.sort((a, b) => a - b);
	const timeToGreenMs =
		times.length === 0
			? null
			: {
					max: times[times.length - 1],
					median:
						times.length === 2
							? (times[0] + times[1]) / 2
							: times[Math.floor(times.length / 2)],
					min: times[0],
				};

	return `AGENT_EVAL_RESULT ${JSON.stringify({
		agent,
		attempts,
		framework,
		kind,
		promptId,
		promptSetVersion,
		spread: { chosenLibraries, timeToGreenMs, verification },
	})}`;
};
