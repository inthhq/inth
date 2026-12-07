/**
 * IAB TCF for the consent tools. Under an `iab` policy the choice lives in
 * the TC string, so every change goes through the CMP's own controls (the
 * handle `@inth/sdk/iab` registers per kernel) and its save, never a bare
 * kernel save: the TC string, the `__tcfapi` answer and the record stay in
 * step.
 *
 * Targets are purposes, special features and vendors from the vendor list.
 * Refusing, objecting to legitimate interest and switching off go through,
 * attributed to the agent. Switching on needs the person.
 *
 * @packageDocumentation
 */

import { permittedLegitimateInterestPurposes } from '@inth/sdk-schema/types';

import type { ConsentKernel, ConsentSnapshot } from '../consent-kernel.model';
import { applyPublisherRestrictionsToGVL } from '../libs/effective-vendor-list.model';
import { getIABControls } from '../modules/iab-controls';
import type {
	IABSaveContext,
	KernelIABControls,
} from '../modules/iab-controls';
import { getSurfaceSession } from '../surface-session/session';
import { cap, LABEL_LIMIT } from './errors.model';
import type { Named } from './resolve.model';

/** What an IAB step can name. */
export type IABTargetKind = 'purpose' | 'feature' | 'iab-vendor';

/** An IAB purpose, special feature or vendor. */
export interface IABTarget extends Named<IABTargetKind> {
	/** The id in the vendor list, or a custom vendor's own id. */
	readonly id: number | string;
	/** The vendor or purpose may rely on legitimate interest. */
	readonly legitimateInterest?: boolean;
}

/** Whether `snapshot` runs under an IAB policy with IAB enabled. */
export const isIABPolicy = function isIABPolicy(
	snapshot: ConsentSnapshot
): boolean {
	return snapshot.model === 'iab' && snapshot.iab?.enabled !== false;
};

/** The CMP controls for `kernel`, once `@inth/sdk/iab` has mounted. */
export const iabControls = function iabControls(
	kernel: ConsentKernel
): KernelIABControls | undefined {
	return getIABControls(kernel);
};

/**
 * The purposes a custom vendor relies on legitimate interest for, limited
 * to the ones TCF allows it on.
 */
const customLegitimateInterest = (vendor: {
	readonly legIntPurposes?: readonly number[];
}): number[] =>
	permittedLegitimateInterestPurposes(vendor.legIntPurposes ?? []);

/** Purposes, special features and vendors of the vendor list. */
export const iabTargets = function iabTargets(
	snapshot: ConsentSnapshot
): IABTarget[] {
	const listed = snapshot.iab?.gvl;
	if (!listed) {
		return [];
	}
	// The list the CMP itself uses: publisher restrictions can move a
	// vendor's purposes to or from legitimate interest.
	const gvl = applyPublisherRestrictionsToGVL(
		listed,
		snapshot.iab?.publisherRestrictions
	);
	const targets: IABTarget[] = [];
	const liPurposes = new Set<number>();
	for (const vendor of Object.values(gvl.vendors)) {
		for (const purpose of vendor.legIntPurposes) {
			liPurposes.add(purpose);
		}
	}
	const customVendors = snapshot.iab?.customVendors ?? [];
	for (const vendor of customVendors) {
		for (const purpose of customLegitimateInterest(vendor)) {
			liPurposes.add(purpose);
		}
	}
	for (const purpose of Object.values(gvl.purposes)) {
		targets.push({
			aliases: [`purpose ${purpose.id}`, String(purpose.id)],
			id: purpose.id,
			key: `purpose:${purpose.id}`,
			kind: 'purpose',
			label: cap(purpose.name, LABEL_LIMIT),
			...(liPurposes.has(purpose.id) && { legitimateInterest: true }),
		});
	}
	for (const feature of Object.values(gvl.specialFeatures)) {
		targets.push({
			aliases: [`special feature ${feature.id}`, `feature ${feature.id}`],
			id: feature.id,
			key: `feature:${feature.id}`,
			kind: 'feature',
			label: cap(feature.name, LABEL_LIMIT),
		});
	}
	for (const vendor of Object.values(gvl.vendors)) {
		targets.push({
			aliases: [`vendor ${vendor.id}`],
			id: vendor.id,
			key: `iab-vendor:${vendor.id}`,
			kind: 'iab-vendor',
			label: cap(vendor.name, LABEL_LIMIT),
			...(vendor.legIntPurposes.length > 0 && { legitimateInterest: true }),
		});
	}
	// Vendors outside the vendor list that the site declares for TCF.
	for (const vendor of customVendors) {
		targets.push({
			aliases: [`vendor ${vendor.id}`],
			id: vendor.id,
			key: `iab-vendor:${vendor.id}`,
			kind: 'iab-vendor',
			label: cap(vendor.name, LABEL_LIMIT),
			...(customLegitimateInterest(vendor).length > 0 && {
				legitimateInterest: true,
			}),
		});
	}
	return targets;
};

/** Whether `target` is granted now. */
export const iabValue = function iabValue(
	snapshot: ConsentSnapshot,
	target: Pick<IABTarget, 'id' | 'kind'>
): boolean {
	const { iab } = snapshot;
	if (!iab) {
		return false;
	}
	switch (target.kind) {
		case 'purpose': {
			return iab.purposeConsents[Number(target.id)] === true;
		}
		case 'feature': {
			return iab.specialFeatureOptIns[Number(target.id)] === true;
		}
		default: {
			return iab.vendorConsents[String(target.id)] === true;
		}
	}
};

/** How many purposes, special features and vendors the list has. */
export const iabCounts = function iabCounts(snapshot: ConsentSnapshot) {
	const gvl = snapshot.iab?.gvl;
	if (!gvl) {
		return undefined;
	}
	return {
		purposes: Object.keys(gvl.purposes).length,
		specialFeatures: Object.keys(gvl.specialFeatures).length,
		vendors:
			Object.keys(gvl.vendors).length +
			(snapshot.iab?.customVendors.length ?? 0),
	};
};

/** Apply one consent value through the CMP's controls. */
export const applyIABValue = function applyIABValue(
	controls: KernelIABControls,
	target: Pick<IABTarget, 'id' | 'kind'>,
	value: boolean
): void {
	switch (target.kind) {
		case 'purpose': {
			controls.setPurposeConsent(Number(target.id), value);
			break;
		}
		case 'feature': {
			controls.setSpecialFeatureOptIn(Number(target.id), value);
			break;
		}
		default: {
			controls.setVendorConsent(target.id, value);
		}
	}
};

/** Object to legitimate interest for one target, or every one. */
export const objectIAB = function objectIAB(
	controls: KernelIABControls,
	targets: readonly IABTarget[]
): void {
	for (const target of targets) {
		if (target.kind === 'purpose') {
			if (controls.setPurposeObjection) {
				controls.setPurposeObjection(Number(target.id), true);
			} else {
				controls.setPurposeLegitimateInterest(Number(target.id), false);
			}
		} else if (target.kind === 'iab-vendor') {
			controls.setVendorLegitimateInterest(target.id, false);
		}
	}
};

/** One map of CMP selections, what the saved choice holds, and its setter. */
interface SelectionField {
	readonly current: Readonly<Record<string | number, boolean>>;
	readonly recorded?: Readonly<Record<string | number, boolean>>;
	/** The target kind a `keep` key names, for fields a step can name. */
	readonly kind?: string;
	readonly set: (id: string, value: boolean) => void;
}

/** Every selection map an IAB save reads, beside the saved choice's. */
const selectionFields = function selectionFields(
	controls: KernelIABControls,
	iab: NonNullable<ConsentSnapshot['iab']>
): SelectionField[] {
	// A saved choice past its expiry, which a throttled tab has not cleared
	// yet, holds nothing: its grants are not the person's any more.
	const saved =
		iab.authority && iab.authority.expiresAt > Date.now()
			? iab.authority
			: undefined;
	const fields: SelectionField[] = [
		{
			current: iab.purposeConsents,
			kind: 'purpose',
			recorded: saved?.purposeConsents,
			set: (id, value) => controls.setPurposeConsent(Number(id), value),
		},
		{
			current: iab.purposeLegitimateInterests,
			recorded: saved?.purposeLegitimateInterests,
			set: (id, value) =>
				controls.setPurposeLegitimateInterest(Number(id), value),
		},
		{
			current: iab.specialFeatureOptIns,
			kind: 'feature',
			recorded: saved?.specialFeatureOptIns,
			set: (id, value) => controls.setSpecialFeatureOptIn(Number(id), value),
		},
		{
			current: iab.vendorConsents,
			kind: 'iab-vendor',
			recorded: saved?.vendorConsents,
			set: (id, value) => controls.setVendorConsent(id, value),
		},
		{
			current: iab.vendorLegitimateInterests,
			recorded: saved?.vendorLegitimateInterests,
			set: (id, value) => controls.setVendorLegitimateInterest(id, value),
		},
	];
	// Google Additional Consent providers ride in the same save.
	const { setAdTechProviderConsent } = controls;
	if (setAdTechProviderConsent) {
		fields.push({
			current: iab.adTechProviderConsents ?? {},
			recorded: saved?.adTechProviderConsents,
			set: (id, value) => setAdTechProviderConsent(Number(id), value),
		});
	}
	return fields;
};

/** Revert one field's unsaved grants, and with `restoring` its refusals. */
const revertField = function revertField(
	{ current, recorded = {}, kind, set }: SelectionField,
	keep: ReadonlySet<string>,
	restoring: boolean
): void {
	const ids = new Set(Object.keys(current));
	if (restoring) {
		for (const id of Object.keys(recorded)) {
			ids.add(id);
		}
	}
	for (const id of ids) {
		const held = recorded[id] === true;
		if (current[id] === true && !held && !keep.has(`${kind}:${id}`)) {
			set(id, false);
		} else if (restoring && held && current[id] !== true) {
			set(id, true);
		}
	}
};

/**
 * Undo selections the visitor staged in the CMP but never saved that
 * switch something on: an agent's save must record only what the agent
 * asked for, never a grant nobody confirmed. With `restore`, staged
 * refusals go back to the saved choice too, so the save carries only the
 * agent's own changes; the final pass before the CMP reads leaves the
 * agent's refusals alone.
 */
export const revertUnsavedGrants = function revertUnsavedGrants(
	controls: KernelIABControls,
	snapshot: ConsentSnapshot,
	keep: ReadonlySet<string> = new Set(),
	restore = false
): void {
	const { iab } = snapshot;
	if (!iab) {
		return;
	}
	for (const field of selectionFields(controls, iab)) {
		// Nothing to restore without a saved choice in force.
		revertField(field, keep, restore && field.recorded !== undefined);
	}
};

/** A saved TC choice, or none. */
type SavedAuthority =
	| NonNullable<ConsentSnapshot['iab']>['authority']
	| undefined;

/** What an agent's IAB save did. */
export interface IABSaveOutcome {
	/** The CMP committed a new choice for this save. */
	readonly recorded: boolean;
	/**
	 * The choice this save committed, read when it landed: a later save by
	 * the person replaces the state, not what this save did. Without a
	 * commit, the choice in force afterwards.
	 */
	readonly authority: SavedAuthority;
}

/** The saved TC choice, unless it is past its expiry. */
const inForce = function inForce(
	authority: SavedAuthority,
	at = Date.now()
): SavedAuthority {
	return authority && authority.expiresAt > at ? authority : null;
};

/**
 * Switch off legitimate interest the choice in force does not hold. Left
 * unset, the CMP fills it in for purposes a publisher restriction moves to
 * legitimate interest: an agent's save would then let vendors run that
 * nothing let run before.
 */
const withholdLegitimateInterest = function withholdLegitimateInterest(
	controls: KernelIABControls,
	snapshot: ConsentSnapshot
): void {
	const { iab } = snapshot;
	if (!iab) {
		return;
	}
	const held = inForce(iab.authority);
	for (const target of iabTargets(snapshot)) {
		if (!target.legitimateInterest) {
			continue;
		}
		if (target.kind === 'purpose') {
			const id = Number(target.id);
			if (
				held?.purposeLegitimateInterests[id] !== true &&
				iab.purposeLegitimateInterests[id] !== false
			) {
				controls.setPurposeLegitimateInterest(id, false);
			}
		} else if (
			target.kind === 'iab-vendor' &&
			held?.vendorLegitimateInterests[String(target.id)] !== true &&
			iab.vendorLegitimateInterests[String(target.id)] !== false
		) {
			controls.setVendorLegitimateInterest(target.id, false);
		}
	}
};

/** Revert passes before an agent save gives up on selections that keep moving. */
const SETTLE_PASSES = 5;

/**
 * Whether the saved TC choice holds every value in `expected`: what an
 * agent's save asked for, read back from the authority the CMP committed.
 * A CMP that discarded the save leaves the earlier authority, or none.
 */
export const authorityHolds = function authorityHolds(
	saved: SavedAuthority,
	expected: readonly {
		readonly target: Pick<IABTarget, 'id' | 'kind'>;
		readonly value: boolean;
	}[]
): boolean {
	const authority = saved;
	if (!authority) {
		return false;
	}
	return expected.every(({ target, value }) => {
		let held: boolean | undefined;
		if (target.kind === 'purpose') {
			held = authority.purposeConsents[Number(target.id)];
		} else if (target.kind === 'feature') {
			held = authority.specialFeatureOptIns[Number(target.id)];
		} else {
			held = authority.vendorConsents[String(target.id)];
		}
		return (held === true) === value;
	});
};

/**
 * Whether the saved TC choice refuses everything reject all clears:
 * consents, legitimate interest and ad tech providers.
 */
export const authorityRefusesAll = function authorityRefusesAll(
	saved: SavedAuthority
): boolean {
	const authority = saved;
	if (!authority) {
		return false;
	}
	return [
		authority.purposeConsents,
		authority.purposeLegitimateInterests,
		authority.specialFeatureOptIns,
		authority.vendorConsents,
		authority.vendorLegitimateInterests,
		// Google Additional Consent providers ride in the same save.
		authority.adTechProviderConsents ?? {},
	].every((values) => !Object.values(values).includes(true));
};

/** Whether the saved TC choice holds an objection for every target. */
export const authorityObjects = function authorityObjects(
	saved: SavedAuthority,
	targets: readonly Pick<IABTarget, 'id' | 'kind'>[]
): boolean {
	const authority = saved;
	if (!authority) {
		return false;
	}
	return targets.every((target) => {
		if (target.kind === 'purpose') {
			return authority.purposeLegitimateInterests[Number(target.id)] !== true;
		}
		if (target.kind === 'iab-vendor') {
			return authority.vendorLegitimateInterests[String(target.id)] !== true;
		}
		return true;
	});
};

/**
 * Run a CMP save from the tools, as a surface does: a failure is logged once
 * and leaves nothing recorded.
 */
const runCMPSave = async function runCMPSave(
	save: () => Promise<void> | void
): Promise<void> {
	try {
		await save();
	} catch (error) {
		// oxlint-disable-next-line no-console -- The tools' save diagnostic.
		console.error('[inth] Saving the IAB choice failed.', error);
	}
};

/**
 * Save through the CMP, so the TC string and the record agree, and close an
 * open surface as a visitor's save would.
 *
 * @returns Whether a new choice was recorded.
 */
export const saveIAB = async function saveIAB(
	kernel: ConsentKernel,
	controls: KernelIABControls,
	context: IABSaveContext,
	prepare: () => void,
	keep: ReadonlySet<string> = new Set()
): Promise<IABSaveOutcome> {
	const before = kernel.getSnapshot();
	const open = (before.activeUI ?? 'none') !== 'none';
	// The CMP names the choice this save committed, locally and before the
	// network answers. A save it dropped commits nothing, even when the
	// person's own save lands meanwhile, and the person may save again
	// before the answer arrives.
	let committed: SavedAuthority;
	let landedAt = 0;
	const saveContext: IABSaveContext = {
		...context,
		onCommit: (authority) => {
			committed = authority;
			landedAt = Date.now();
		},
	};
	// `prepare` sets the selections and the CMP reads them in the same task:
	// nothing can stage a choice in between. Callers wait for the CMP first.
	await runCMPSave(() => {
		prepare();
		withholdLegitimateInterest(controls, kernel.getSnapshot());
		// Last, in the task the CMP reads them: anything a listener
		// switched on while `prepare` ran is not part of this save. A
		// listener can answer the revert by switching on more, so revert
		// until a pass changes nothing and no listener runs again.
		let settled = false;
		for (let pass = 0; pass < SETTLE_PASSES && !settled; pass += 1) {
			const staged = kernel.getSnapshot().iab;
			revertUnsavedGrants(controls, kernel.getSnapshot(), keep);
			settled = kernel.getSnapshot().iab === staged;
		}
		if (!settled) {
			throw new Error('IAB selections kept changing; nothing was saved.');
		}
		return controls.save(saveContext);
	});
	// A choice queued while offline is recorded, and goes out with the
	// outbox. A withdrawn or expired authority is not a recorded choice.
	const recorded = committed !== undefined;
	if (open && recorded) {
		getSurfaceSession(kernel).commit();
	}
	return {
		// A commit counts as of when it landed, even when its expiry, kept
		// from the person's earlier choice, passes before the network
		// answers. Without one, only a choice in force now.
		authority: committed
			? inForce(committed, landedAt)
			: inForce(kernel.getSnapshot().iab?.authority),
		recorded,
	};
};

/**
 * Resolve `true` once the IAB dialog is on the page, or `false` after
 * `timeoutMs`. The dialog has no preference draft to attach, so this looks
 * for its root, which every prebuilt IAB dialog renders. A headless page
 * has none.
 */
export const whenIABDialogShown = function whenIABDialogShown(
	timeoutMs: number
): Promise<boolean> {
	const selector = '[data-testid="iab-consent-dialog-root"]';
	// The script-tag UI renders inside an open shadow root on its
	// `[data-inth-ui]` host, where a document query does not reach.
	const shown = () =>
		typeof document !== 'undefined' &&
		(document.querySelector(selector) !== null ||
			[...document.querySelectorAll('[data-inth-ui]')].some((host) =>
				Boolean(host.shadowRoot?.querySelector(selector))
			));
	if (shown()) {
		return Promise.resolve(true);
	}
	return new Promise<boolean>((resolve) => {
		const started = Date.now();
		const poll = () => {
			if (shown()) {
				resolve(true);
			} else if (Date.now() - started >= timeoutMs) {
				resolve(false);
			} else {
				setTimeout(poll, 50);
			}
		};
		setTimeout(poll, 50);
	});
};
