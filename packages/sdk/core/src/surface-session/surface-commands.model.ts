/**
 * Surface commands: the rights decisions in `surface-rights.model.ts`, carried out
 * through the kernel's own commands.
 *
 * The kernel enforces what it already knows: `commands.optOut()` records a
 * refusal once and keeps the first record's time, a refusing save under an
 * opt-out rule records the opt-out too, `commands.optIn()` refuses while a
 * live GPC signal holds the opt-out, and a save that grants the deciding
 * category lifts a held opt-out. These functions decide which command to
 * call so a surface never reaches that last path by accident.
 *
 * @packageDocumentation
 */

import type { Translations } from '@inth/sdk-translations';

import type {
	ConsentActor,
	ConsentKernel,
	OptInResult,
	OptOutResult,
	SaveResult,
	SaveUISource,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { resolveOptOutCopy } from '../libs/consent-copy';
import { resolveOptOutState } from '../libs/opt-out-state.model';
import type { PreferenceDraft } from '../preference-draft';
import { markOptOutReloadIfDue } from '../surface-actions/opt-out';
import { actions, beginAction } from '../surface-actions/rules';
import {
	saveConsentSurface,
	settleSurface,
} from '../surface-actions/save-consent-surface';
import { readSurfaceHandoff } from './handoff-slot';
import { getSurfaceSession } from './session';
import {
	resolveBannerCommit,
	resolveRightPress,
	resolveSaleRight,
} from './surface-rights.model';
import type {
	BannerCommitAction,
	BannerCommitPlan,
	RightOption,
	RightPressOutcome,
} from './surface-rights.model';

/** Options for {@link commitBannerChoice}. */
export interface BannerCommitOptions {
	/**
	 * The draft behind an expanded panel's switches. A `'save'` records it;
	 * without one, `'save'` confirms what the kernel has staged.
	 */
	draft?: PreferenceDraft;
	/** Surface to attribute the save to. Defaults to `'banner'`. */
	uiSource?: SaveUISource;
	/** Software made the choice for the visitor (`metadata.actor`). */
	actor?: ConsentActor;
	/**
	 * When the visitor chose, such as a tap the early-tap script recorded
	 * before the banner hydrated. Defaults to now. Allow and Don't allow
	 * only: a Save records the panel, which a tap never reaches.
	 */
	actionAt?: number;
}

/** What {@link commitBannerChoice} did. */
export interface BannerCommitOutcome {
	readonly plan: BannerCommitPlan;
	readonly result: Promise<SaveResult>;
}

/**
 * Commit a banner's Allow, Don't allow or Save (§3.6, PERM-02) and end the
 * banner: the save closes it as any surface save does, and the session
 * drops its expanded panel, confirmation, copy state and announcement.
 *
 * When live GPC withholds every category the commit could record, the
 * signal already refused them, which answers the prompt, so the banner
 * closes at once. Only a Save still records the vendor edits in `draft`
 * then.
 *
 * The renderer then moves focus to "Your Privacy Choices" and announces
 * the outcome on the page; `plan.keptOff` says whether sale and sharing
 * stayed off and why.
 */
export const commitBannerChoice = function commitBannerChoice(
	kernel: ConsentKernel,
	action: BannerCommitAction,
	options: BannerCommitOptions = {}
): BannerCommitOutcome {
	const snapshot = kernel.getSnapshot();
	const { category } = resolveSaleRight(snapshot);
	const plan = resolveBannerCommit(snapshot, action, {
		sale:
			action === 'save' && options.draft && category !== null
				? options.draft.getState().values[category]
				: undefined,
	});
	const uiSource = options.uiSource ?? 'banner';
	const { actionAt, actor } = options;
	const { categories } = plan;
	const { draft } = options;
	// Vendor edits in the panel are still the visitor's to keep when no
	// category is left to record, but only Save records the panel: Allow
	// and Don't allow never save its switches.
	const keepsVendorEdits =
		plan.input === 'draft' &&
		draft?.toSaveInput(categories)?.vendors !== undefined;
	if (categories?.length === 0 && !keepsVendorEdits) {
		beginAction(kernel);
		settleSurface(kernel);
		getSurfaceSession(kernel).commit();
		return { plan, result: Promise.resolve({ confirmed: [], ok: true }) };
	}
	const save = (): Promise<SaveResult> => {
		if (plan.input === 'draft') {
			return draft
				? draft.save({ categories, uiSource })
				: kernel.commands.save(undefined, { actor, categories, uiSource });
		}
		if (plan.input === 'all' && categories !== undefined) {
			return kernel.commands.save('all', {
				actionAt,
				actor,
				categories,
				uiSource,
			});
		}
		return kernel.commands.save(plan.input, { actionAt, actor, uiSource });
	};
	const result = saveConsentSurface(kernel, save);
	getSurfaceSession(kernel).commit();
	return { plan, result };
};

/**
 * Commit the EU dialog's Reject all, Accept all or Save choices (EU-01) and
 * close the dialog. The same protections as a banner commit apply: a
 * commit never lifts a held opt-out or grants past a live GPC signal
 * (PERM-02). Closing without one of these discards the draft (EU-02).
 */
export const commitDialogChoice = function commitDialogChoice(
	kernel: ConsentKernel,
	action: BannerCommitAction,
	options: BannerCommitOptions = {}
): BannerCommitOutcome {
	return commitBannerChoice(kernel, action, {
		...options,
		uiSource: options.uiSource ?? 'dialog',
	});
};

/**
 * Apply the categories a US dialog's switches changed, at once (LAW-04):
 * the draft's values for `categories` and the vendors the visitor moved.
 * The dialog stays open, and a choice prompt still owed is answered, as a
 * rights control answers it. The sale right's own record is untouched, so
 * the receipt keeps its date (RCPT-02).
 *
 * @returns The save, or `undefined` when the draft is stale.
 */
export const applyDialogCategories = function applyDialogCategories(
	kernel: ConsentKernel,
	draft: PreferenceDraft,
	categories: readonly AllConsentNames[],
	options: RightCommandOptions = {}
): Promise<SaveResult> | undefined {
	const input = draft.toSaveInput(categories);
	if (!input) {
		return undefined;
	}
	const { vendors, ...values } = input;
	const picked: Partial<Record<AllConsentNames, boolean>> = {};
	for (const category of categories) {
		const value = values[category];
		if (value !== undefined) {
			picked[category] = value;
		}
	}
	const result = kernel.commands.save(picked, {
		// The visitor applies a choice software prepared for them.
		preparedBy: readSurfaceHandoff(kernel) ? 'agent' : undefined,
		rightsControl: true,
		uiSource: options.uiSource ?? 'dialog',
		vendors,
	});
	// The record now holds what the draft staged; show it, not the edits.
	draft.reset();
	return result;
};

/** What {@link pressSaleRight} did. */
export interface RightPressResult {
	readonly outcome: RightPressOutcome;
	/** The command it started, if it recorded something. */
	readonly result?: Promise<OptOutResult | SaveResult>;
}

/** Options for the sale-right commands. */
export interface RightCommandOptions {
	/** Surface to attribute the choice to. Defaults to the snapshot's `activeUI`. */
	uiSource?: SaveUISource;
	/** Software made the choice for the visitor (`metadata.actor`). */
	actor?: ConsentActor;
}

/**
 * Press one option of the sale control in the dialog or a banner panel.
 *
 * Refusing applies at once, in one action. Allowing a recorded refusal, or
 * any grant under an opt-in policy, opens the confirmation instead and
 * records nothing (LAW-02); pressing "Allow" again while it is open nudges
 * (RIGHT-04). The renderer plays the nudge and announces the outcome; the
 * session already holds the confirmation and the nudge count.
 *
 * A recorded right keeps the surface open and answers the first-layer
 * prompt without deciding any other category, so closing the dialog
 * afterwards never brings the banner back (BNR-05, RIGHT-08).
 */
export const pressSaleRight = function pressSaleRight(
	kernel: ConsentKernel,
	option: RightOption,
	options: RightCommandOptions = {}
): RightPressResult {
	const session = getSurfaceSession(kernel);
	const snapshot = kernel.getSnapshot();
	const right = resolveSaleRight(snapshot);
	const { category } = right;
	if (!right.available || category === null) {
		return { outcome: 'none' };
	}
	const outcome = resolveRightPress({
		confirmationOpen: session.getState().confirmation?.right === 'sale',
		model: snapshot.evaluationPolicy.model,
		option,
		right,
	});
	// A press is the visitor's newest decision: a lift confirmed before it
	// must not record its grant once the backend answers.
	beginAction(kernel);
	const uiSource = options.uiSource ?? snapshot.activeUI;
	const { actor } = options;
	// A rights control records one right and the visitor carries on: the
	// surface stays open, and the right answers the first-layer prompt.
	const record = (value: boolean) =>
		kernel.commands.save(
			{ [category]: value },
			{ actor, rightsControl: true, uiSource }
		);
	// The opt-out may reload the page (`reloadOnConsentRevoked`). The
	// marker brings the visitor back to the receipt on the next document,
	// as the one-click opt-out does; without it they would see nothing.
	const optOut = () => {
		const result = kernel.commands.optOut({
			actor,
			rightsControl: true,
			uiSource,
		});
		const after = kernel.getSnapshot();
		if (resolveOptOutState(after).honored) {
			markOptOutReloadIfDue(kernel, snapshot, after);
		} else {
			// A deferred kernel records once its engine settles, before the
			// reload, which waits for the command to complete.
			// oxlint-disable-next-line promise/prefer-await-to-then, promise/prefer-catch -- The press must not wait on the network.
			void result.then(
				(recorded) => {
					const settled = kernel.getSnapshot();
					if (recorded.ok && resolveOptOutState(settled).honored) {
						markOptOutReloadIfDue(kernel, snapshot, settled);
					}
				},
				() => undefined
			);
		}
		return result;
	};
	switch (outcome) {
		case 'apply-protect': {
			session.closeConfirmation();
			return {
				outcome,
				result:
					snapshot.evaluationPolicy.model === 'opt-out'
						? optOut()
						: record(false),
			};
		}
		case 'apply-allow': {
			session.closeConfirmation();
			return { outcome, result: record(true) };
		}
		case 'record-default': {
			return {
				outcome,
				result:
					right.selected === 'protect' &&
					snapshot.evaluationPolicy.model === 'opt-out'
						? optOut()
						: record(right.selected === 'allow'),
			};
		}
		case 'confirm': {
			session.openConfirmation('sale');
			return { outcome };
		}
		case 'nudge': {
			session.nudgeConfirmation();
			return { outcome };
		}
		case 'close-confirmation': {
			session.closeConfirmation();
			return { outcome };
		}
		default: {
			return { outcome };
		}
	}
};

/**
 * Confirm the open sale confirmation: lift the held opt-out, or record the
 * grant. Does nothing unless that confirmation is open.
 *
 * @returns The command it started, or `undefined`.
 */
export const confirmSaleRight = function confirmSaleRight(
	kernel: ConsentKernel,
	options: RightCommandOptions = {}
): Promise<OptInResult | SaveResult> | undefined {
	const session = getSurfaceSession(kernel);
	if (session.getState().confirmation?.right !== 'sale') {
		return undefined;
	}
	session.closeConfirmation();
	const snapshot = kernel.getSnapshot();
	const right = resolveSaleRight(snapshot);
	if (right.locked || right.category === null) {
		return undefined;
	}
	const action = beginAction(kernel);
	const uiSource = options.uiSource ?? snapshot.activeUI;
	// A stored refusal of the deciding category outlives a lifted opt-out
	// and would keep the control on the refusal, so that case saves the
	// grant: the save lifts the opt-out as it records it.
	const refused =
		snapshot.explicitChoice?.categories?.[right.category]?.value === false;
	const liftIsEnough =
		snapshot.evaluationPolicy.model === 'opt-out' && !refused;
	const grant = () =>
		kernel.commands.save(
			{ [right.category as AllConsentNames]: true },
			{
				preparedBy: readSurfaceHandoff(kernel) ? 'agent' : undefined,
				rightsControl: true,
				uiSource,
			}
		);
	if (!snapshot.optOut) {
		return grant();
	}
	if (right.lock !== 'held-by-account') {
		return liftIsEnough ? kernel.commands.optIn({ uiSource }) : grant();
	}
	// The account's opt-out is the backend's to lift. A save would return
	// before that answer, so the lift goes first and the grant is recorded
	// only once it holds.
	// An account is its id within a provider and an id type: two providers
	// may issue the same id.
	const accountOf = (user: typeof snapshot.user) =>
		user
			? [user.identityProvider, user.externalIdType, user.externalId].join(
					'\u0000'
				)
			: null;
	const asked = accountOf(snapshot.user);
	const liftThenGrant = async (): Promise<OptInResult | SaveResult> => {
		const lifted = await kernel.commands.optIn({ uiSource });
		// The grant belongs to the account that asked. If the site
		// identified someone else while the lift was out, it is not theirs.
		const sameUser = accountOf(kernel.getSnapshot().user) === asked;
		// A press or navigation since then is the visitor's newer decision.
		const current = actions.get(kernel) === action;
		return lifted.ok && !liftIsEnough && sameUser && current ? grant() : lifted;
	};
	return liftThenGrant();
};

/** Options for {@link confirmSaleRightThen}. */
export interface ConfirmSaleRightOptions extends RightCommandOptions {
	/** The active language bundle, for the message a refused lift announces. */
	translations?: Partial<Translations>;
}

/**
 * Confirm the open sale confirmation and call `onAllowed` once the grant
 * holds, so a surface never announces a choice that did not happen.
 *
 * A grant this browser records holds at once. An opt-out the visitor's
 * account holds is the backend's to lift: `onAllowed` waits for its answer,
 * and a refusal announces that the account still holds the opt-out.
 *
 * @returns Whether a confirmation was open.
 */
export const confirmSaleRightThen = function confirmSaleRightThen(
	kernel: ConsentKernel,
	options: ConfirmSaleRightOptions,
	onAllowed: () => void
): boolean {
	const heldByAccount =
		resolveSaleRight(kernel.getSnapshot()).lock === 'held-by-account';
	const pending = confirmSaleRight(kernel, options);
	if (!pending) {
		return false;
	}
	if (!heldByAccount) {
		onAllowed();
		return true;
	}
	const session = getSurfaceSession(kernel);
	const refused = () => {
		session.announce(resolveOptOutCopy(options.translations).lockedByAccount);
	};
	// What the visitor hears follows what the control now shows, not the
	// last request: a grant whose save is queued for a retry is still
	// recorded on this browser. An opt-out still held is a refusal. A
	// lifted opt-out with the control still on the refusal means the grant
	// was skipped for a user who changed, so nothing is announced.
	const settle = async () => {
		try {
			await pending;
		} catch {
			// Decided below, by what the snapshot holds.
		}
		const after = kernel.getSnapshot();
		if (after.optOut !== null) {
			refused();
		} else if (resolveSaleRight(after).selected === 'allow') {
			onAllowed();
		}
	};
	void settle();
	return true;
};
