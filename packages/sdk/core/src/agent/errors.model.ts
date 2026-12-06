/**
 * Every message the consent tools return, in one place. A message says
 * what went wrong, lists the valid choices, and shows a step that works,
 * so the agent fixes its call without reading the page first.
 *
 * @packageDocumentation
 */

/** Longest label or name the tools return. */
export const LABEL_LIMIT = 80;

/** Longest banner text the tools return. */
export const TEXT_LIMIT = 280;

/** `value` cut to `limit` characters, with an ellipsis when cut. */
export const cap = function cap(value: string, limit: number): string {
	const trimmed = value.replace(/\s+/gu, ' ').trim();
	return trimmed.length > limit
		? `${trimmed.slice(0, limit - 1).trimEnd()}…`
		: trimmed;
};

/** "A", "A and B", "A, B and C". */
export const listWords = function listWords(words: readonly string[]): string {
	if (words.length <= 1) {
		return words.join('');
	}
	return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
};

const example = (step: unknown): string => JSON.stringify(step);

export const ERRORS = {
	ambiguous: (query: string, matches: readonly string[]) =>
		`"${query}" matches ${listWords(matches.map((name) => `"${name}"`))}. Use one of those names.`,
	badArgs: (action: string, sample: unknown) =>
		`${action} needs other arguments. Try ${example(sample)}.`,
	badSteps: () =>
		`steps must be a list of steps. Try ${example({ steps: [{ action: 'refuse' }] })}.`,
	badSwitch: (value: unknown, target: string) =>
		`${JSON.stringify(value)} is not on or off. Try ${example({ action: 'set', args: [target, false] })}.`,
	cancelled: () => 'The call was cancelled. Nothing more was saved.',
	changedWhileWaiting: (need: string) =>
		`The site's consent changed while the person was deciding on "${need}". It was not saved. Read the snapshot and ask again.`,
	closeBanner: () =>
		'The banner needs an answer before it closes. Use refuse, or ask the person.',
	declined: (need: string) =>
		`The person did not confirm "${need}". It was not saved.`,
	fixedVendor: (name: string) =>
		`${name} can't be switched alone. Switch its category instead.`,
	iabCategory: (label: string) =>
		`Under IAB TCF, ${label} follows its purposes. Name a purpose, special feature or vendor, or use refuse.`,
	iabLoading: () =>
		"The site's IAB consent tool is still loading. Try again in a moment.",
	iabSession: (label: string) =>
		`Under IAB TCF, ${label} can't be switched alone from the tools. Use refuse to refuse everything optional, or ask the person to choose in the site's privacy settings.`,
	laterOff: () =>
		'This site does not offer later. Use refuse, or ask the person.',
	loading: () => "The site's consent is still loading. Try again in a moment.",
	locked: (label: string, why: 'gpc' | 'opt-out' | 'account') => {
		if (why === 'gpc') {
			return `Global Privacy Control keeps ${label} off in this browser. Only the person can change their browser setting.`;
		}
		return `The person opted out of ${label}${why === 'account' ? ' on their account' : ''}. Only they can opt back in, in the site's privacy choices.`;
	},
	needsPerson: (need: string) =>
		`Needs a person: "${need}". The site's privacy dialog is open with this choice ready. Ask them the question in askPerson and wait for their answer. Don't press Save for them. Once they say it's done, check with consent_snapshot and carry on with your task.`,
	needsPersonUnstaged: (need: string) =>
		`Needs a person: "${need}". The site's privacy dialog is open. Ask them the question in askPerson and wait for their answer. Don't switch it on for them. Once they say it's done, check with consent_snapshot and carry on with your task.`,
	noConsent: () => 'This site asks for no consent on this page.',
	noDialog: (need: string) =>
		`Needs a person: "${need}". The site's privacy dialog could not show this choice here. Ask them the question in askPerson and wait for their answer. Once they say it's done, check with consent_snapshot and carry on with your task.`,
	noNotice: () =>
		'There is no notice to dismiss. Use refuse to answer the banner.',
	noObjection: () =>
		'Nothing on this site uses legitimate interest. Use refuse or set.',
	noSale: () =>
		'This site offers no opt-out of sale or sharing here. Use refuse.',
	notSaved: (need: string) =>
		`The site's consent tool did not save "${need}". It was not recorded. Read the snapshot and try again.`,
	ownedByApp: () =>
		"The app this page runs in owns consent. Ask the person to change it in the app's privacy settings.",
	refusalsSaved: () => 'The refusals in this call were saved.',
	required: (label: string) => `${label} is always on. It can't be refused.`,
	timedOut: (need: string) =>
		`The person did not answer "${need}" in time. It was not saved.`,
	unknownAction: (action: string, actions: readonly string[]) =>
		`No action "${action}". Actions: ${actions.join(', ')}. Try ${example({ action: 'refuse' })}.`,
	unknownObjection: (target: string, examples: readonly string[]) =>
		`No purpose or vendor "${target}" that uses legitimate interest. For example: ${examples.join(', ')}. Try {"action":"object"} to object to all.`,
	unknownTarget: (target: string, labels: readonly string[]) =>
		`No category or vendor "${target}". Categories: ${labels.join(', ')}. Try ${example({ action: 'set', args: [labels.at(-1) ?? 'Marketing', false] })}.`,
	waiting: (need: string) =>
		`Waiting for the person to press Save for "${need}". Ask them, or use close to cancel it.`,
} as const;

/** Where the person answers a choice the tools handed to them. */
export type PersonAnswer = 'staged' | 'unstaged' | 'elsewhere';

/**
 * The question an agent puts to the person for a choice only they can
 * make: what turns on, and where they answer. `need` reads like
 * "Turn on Analytics".
 */
export const personQuestion = function personQuestion(
	need: string,
	where: PersonAnswer
): string {
	if (where === 'staged') {
		return `${need} on this site? The privacy settings are open with it ready: press Save if you agree.`;
	}
	if (where === 'unstaged') {
		return `${need} on this site? The privacy settings are open: switch it on there if you agree.`;
	}
	return `${need} on this site? If you agree, open the site's privacy settings and switch it on.`;
};
