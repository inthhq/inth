/**
 * The consent state as the tools show it: built from the kernel snapshot,
 * never from the rendered banner, so it costs a few hundred bytes and reads
 * the same whatever the site's markup.
 *
 * @packageDocumentation
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { displayedCategories } from '../consent/consent-types';
import {
	resolveCategoryTitle,
	resolvePrivacyChoicesRegime,
	resolvePromptCopy,
	resolveSurfaceTranslations,
} from '../libs/consent-copy';
import { resolveCategoryOptOutLock } from '../libs/opt-out-state.model';
import type { OptOutLock } from '../libs/opt-out-state.model';
import { vendorsListedUnder } from '../libs/vendor-listing';
import { hasConsentUI } from '../surface-actions/rules';
import { resolveSaleRight } from '../surface-session/surface-rights.model';
import { cap, LABEL_LIMIT, TEXT_LIMIT } from './errors.model';
import type { ConsentHandoff } from './handoff.store';
import { iabCounts, isIABPolicy } from './iab';
import type {
	ConsentAgentAction,
	ConsentAgentCategory,
	ConsentAgentLock,
	ConsentAgentOptions,
	ConsentAgentSale,
	ConsentAgentState,
} from './types';

const LOCKS: Readonly<Record<OptOutLock, ConsentAgentLock>> = {
	'gpc-active': 'gpc',
	'held-by-account': 'account',
};

/** A US regime: rights the visitor exercises, applied at once. */
export const isUSRegime = function isUSRegime(
	snapshot: ConsentSnapshot
): boolean {
	return resolvePrivacyChoicesRegime(snapshot.policyRule) === 'us';
};

/** The categories the person decides, `necessary` first. */
export const agentCategoryNames = function agentCategoryNames(
	snapshot: ConsentSnapshot
): AllConsentNames[] {
	return displayedCategories(snapshot.evaluationPolicy.choiceScope);
};

/** The label the visitor reads for `name`. */
export const categoryLabel = function categoryLabel(
	snapshot: ConsentSnapshot,
	name: string
): string {
	return cap(
		resolveCategoryTitle(resolveSurfaceTranslations(snapshot), name),
		LABEL_LIMIT
	);
};

/** One category as the tools show it. */
const toCategory = function toCategory(
	snapshot: ConsentSnapshot,
	name: AllConsentNames
): ConsentAgentCategory {
	const category: {
		-readonly [Key in keyof ConsentAgentCategory]: ConsentAgentCategory[Key];
	} = {
		label: categoryLabel(snapshot, name),
		name,
		value: name === 'necessary' || snapshot.effectivePermissions[name],
	};
	if (name === 'necessary') {
		category.required = true;
		return category;
	}
	const lock = resolveCategoryOptOutLock(snapshot, name);
	if (lock !== null) {
		category.locked = LOCKS[lock];
	}
	const vendors = vendorsListedUnder(snapshot, name).length;
	if (vendors > 0) {
		category.vendors = vendors;
	}
	return category;
};

/** Every category the person decides. */
export const agentCategories = function agentCategories(
	snapshot: ConsentSnapshot
): ConsentAgentCategory[] {
	return agentCategoryNames(snapshot).map((name) => toCategory(snapshot, name));
};

/** The sale right, when the site offers it. */
export const agentSale = function agentSale(
	snapshot: ConsentSnapshot
): ConsentAgentSale | undefined {
	const right = resolveSaleRight(snapshot);
	if (!(right.available && isUSRegime(snapshot))) {
		return undefined;
	}
	return right.lock === null
		? { allowed: right.selected === 'allow' }
		: { allowed: right.selected === 'allow', lock: LOCKS[right.lock] };
};

/** The surface on screen. */
export const agentSurface = function agentSurface(
	snapshot: ConsentSnapshot
): ConsentAgentState['surface'] {
	return snapshot.activeUI ?? 'none';
};

/** What the site still needs from the person, if anything. */
export const agentAsk = function agentAsk(
	snapshot: ConsentSnapshot
): ConsentAgentState['ask'] {
	const { kind } = snapshot.promptRequirement;
	return kind === 'none' ? undefined : kind;
};

/** The actions that work now, in the order the tools list them. */
export const agentActions = function agentActions(
	snapshot: ConsentSnapshot,
	options: Pick<ConsentAgentOptions, 'later'>
): ConsentAgentAction[] {
	if (snapshot.externalPermissions) {
		// The app owns consent: the tools can only ask it to open its settings.
		return ['open'];
	}
	if (!hasConsentUI(snapshot)) {
		return [];
	}
	const actions: ConsentAgentAction[] = ['refuse', 'set', 'allow'];
	if (isUSRegime(snapshot)) {
		actions.push('optOut');
	}
	if (snapshot.promptRequirement.kind === 'notice') {
		actions.push('dismiss');
	}
	const surface = agentSurface(snapshot);
	if (isIABPolicy(snapshot)) {
		actions.push('object');
	}
	actions.push(surface === 'dialog' ? 'close' : 'open');
	if (options.later === true && surface === 'banner') {
		actions.push('later');
	}
	return actions;
};

type Mutable<Type> = { -readonly [Key in keyof Type]: Type[Key] };

/**
 * The full state for `consent_snapshot`. Empty and default fields are left
 * out.
 */
export const buildAgentState = function buildAgentState(
	snapshot: ConsentSnapshot,
	options: Pick<ConsentAgentOptions, 'later'>,
	handoff: ConsentHandoff | null
): ConsentAgentState {
	const state: Mutable<ConsentAgentState> = {
		actions: [],
		categories: [],
		surface: agentSurface(snapshot),
	};
	if (snapshot.externalPermissions) {
		state.ownedBy = 'app';
	}
	if (snapshot.policyPending) {
		state.loading = true;
		return state;
	}
	const ask = agentAsk(snapshot);
	if (ask) {
		state.ask = ask;
	}
	// A policies (contract 2) snapshot names its own model; what the person
	// sees is the contract-1 model it derives for this place.
	const model =
		snapshot.model === 'policies'
			? snapshot.evaluationPolicy.model
			: snapshot.model;
	if (model === 'opt-in' || model === 'opt-out' || model === 'iab') {
		state.model = model;
	}
	const language = snapshot.translations?.language;
	if (language) {
		state.language = language;
	}
	if (ask) {
		const copy = resolvePromptCopy(
			resolveSurfaceTranslations(snapshot),
			snapshot.policyRule.prompt
		);
		state.title = cap(copy.title, LABEL_LIMIT);
		state.text = cap(copy.description, TEXT_LIMIT);
	}
	state.categories = agentCategories(snapshot);
	const sale = agentSale(snapshot);
	if (sale) {
		state.sale = sale;
	}
	if (snapshot.privacySignals.gpc.active) {
		state.gpc = true;
	}
	const iab = isIABPolicy(snapshot) ? iabCounts(snapshot) : undefined;
	if (iab) {
		state.iab = iab;
	}
	state.actions = agentActions(snapshot, options);
	if (state.actions.length > 0) {
		state.needsPerson = ['allow', 'set on'];
	}
	if (handoff) {
		state.waitingFor = handoff.need;
	}
	return state;
};
