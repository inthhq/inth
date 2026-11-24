/**
 * The contract-2 rows a consent surface renders, from the envelope.
 *
 * The stock surfaces decide no policy: every row is an envelope control,
 * with its label from the session's wording and the package's own copy only
 * where the wording has none. Purpose switches are the category rows the
 * surfaces already draw; operation, separate and joint-consent rows nest
 * inside their parent's disclosure, and objection switches use the same row.
 */

import type { Envelope, EnvelopeControl } from '../../protocol';
import { DRAFT_KINDS, shownValue } from '../../session/session-draft';
import { controlLabel } from '../../session/session-text';
import type { SessionText } from '../../session/session-text';
import type { ConsentSession, SessionPolicyView } from '../../session/types';
import type { ConsentCopy } from './copy';

/** One switch row, with the rows nested under it. */
export interface ConsentSessionRow {
	readonly control: EnvelopeControl;
	/** Purpose rows keep the category's id, so test ids stay the same. */
	readonly key: string;
	readonly label: string;
	readonly description: string;
	readonly disabled: boolean;
	readonly value: boolean;
	readonly children: readonly ConsentSessionRow[];
}

/** Fallback text for controls the contract-1 copy has no words for. */
const FALLBACK = {
	guardianStep: 'Consent from a parent or guardian',
	needsGuardian: 'Needs a parent or guardian',
	selfStep: 'Your consent',
};

const vendorName = function vendorName(
	view: SessionPolicyView | null,
	control: EnvelopeControl
): string {
	const service = view?.services.find(
		(each) =>
			each.vendor.id === control.vendor ||
			(control.operation !== undefined &&
				each.operations.includes(control.operation))
	);
	return (
		service?.vendor.name ?? control.vendor ?? control.operation ?? control.id
	);
};

/** What a row's label falls back to, by kind. */
const fallbackLabel = function fallbackLabel(
	control: EnvelopeControl,
	copy: ConsentCopy,
	view: SessionPolicyView | null
): string {
	const purpose = control.purposes?.[0];
	switch (control.kind) {
		case 'purpose-switch':
			return purpose === undefined
				? control.id
				: copy.categories[purpose].title;
		case 'separate-switch':
			return `${vendorName(view, control)} (${control.activity ?? ''})`;
		case 'consent-step':
			return control.actor === 'guardian'
				? FALLBACK.guardianStep
				: FALLBACK.selfStep;
		default:
			return vendorName(view, control);
	}
};

const descriptionOf = function descriptionOf(
	control: EnvelopeControl,
	text: SessionText | null,
	copy: ConsentCopy
): string {
	const own = text?.slot(`control.${control.id}.description`)?.text;
	if (own !== undefined) {
		return own;
	}
	if (control.kind === 'consent-step' && control.actor === 'guardian') {
		return text?.slot('control.needs-guardian')?.text ?? FALLBACK.needsGuardian;
	}
	const purpose = control.purposes?.[0];
	return control.kind === 'purpose-switch' && purpose !== undefined
		? copy.categories[purpose].description
		: '';
};

/**
 * Whether the stock UI can act on a control. A guardian's step needs the
 * guardian's session, which the stock surfaces never hold (impl/sdk.md
 * §10): the row shows, locked, and says so.
 */
const actionable = (control: EnvelopeControl): boolean =>
	control.disabled !== true &&
	!(control.kind === 'consent-step' && control.actor === 'guardian');

const rowOf = function rowOf(
	control: EnvelopeControl,
	all: readonly EnvelopeControl[],
	context: RowContext
): ConsentSessionRow {
	const { copy, staged, text, view } = context;
	const purpose = control.purposes?.[0];
	return {
		children: all
			.filter((each) => each.parent === control.id)
			.map((each) => rowOf(each, all, context)),
		control,
		description: descriptionOf(control, text, copy),
		disabled: !actionable(control),
		key:
			control.kind === 'purpose-switch' && purpose !== undefined
				? purpose
				: control.id,
		label: controlLabel(text, control, fallbackLabel(control, copy, view)),
		value: DRAFT_KINDS.has(control.kind)
			? shownValue(control, staged)
			: control.value === true,
	};
};

interface RowContext {
	readonly copy: ConsentCopy;
	readonly staged: ReadonlyMap<string, boolean>;
	readonly text: SessionText | null;
	readonly view: SessionPolicyView | null;
}

/** The switch rows and links of one envelope. */
export interface ConsentSessionRows {
	/** Purpose switches with their nested rows. */
	readonly purposes: readonly ConsentSessionRow[];
	/** Objection switches, on unless the person objected. */
	readonly objections: readonly ConsentSessionRow[];
	/** Right links, the notice-at-collection link and the signal status line. */
	readonly links: readonly EnvelopeControl[];
	/** Every switch a settings Save confirms, at the value it shows. */
	readonly confirm: readonly EnvelopeControl[];
}

/**
 * Build the rows of the settings layer.
 *
 * @param envelope - The current envelope.
 * @param context - Copy, staged values, wording and the `/init` view.
 * @returns The rows to render.
 */
export const buildSessionRows = function buildSessionRows(
	envelope: Envelope,
	context: RowContext
): ConsentSessionRows {
	const { controls } = envelope;
	return {
		confirm: controls.filter((control) => DRAFT_KINDS.has(control.kind)),
		links: controls.filter(
			(control) =>
				control.kind === 'right-link' ||
				control.kind === 'notice-at-collection-link' ||
				control.kind === 'signal-status'
		),
		objections: controls
			.filter((control) => control.kind === 'objection-switch')
			.map((control) => rowOf(control, controls, context)),
		purposes: controls
			.filter((control) => control.kind === 'purpose-switch')
			.map((control) => rowOf(control, controls, context)),
	};
};

const delivered = new WeakMap<ConsentSession, Set<string>>();

/**
 * Mark what a shown surface delivers (impl/sdk.md §4.6 "Delivery"): the
 * notice versions the envelope shows and the objection route of each
 * objection switch on screen.
 *
 * A delivered first-layer notice ends the first layer, so the banner passes
 * `persistent` and marks only persistent-link notices: its own notice is
 * delivered by the acknowledge act, or when the person opens settings.
 *
 * @param session - The session.
 * @param envelope - The envelope the surface rendered.
 * @param objections - The objection switches on screen.
 * @param notices - Which shown notices to mark.
 */
export const markShown = function markShown(
	session: ConsentSession,
	envelope: Envelope,
	objections: readonly EnvelopeControl[] = [],
	notices: 'all' | 'persistent' = 'all'
): void {
	// Each mark recomputes the session and so builds a new envelope; marking
	// only what is new keeps a shown surface from marking forever.
	let marked = delivered.get(session);
	if (marked === undefined) {
		marked = new Set();
		delivered.set(session, marked);
	}
	const persistent = new Set(
		session.policy?.notices
			.filter((notice) => notice.placement === 'persistent-link')
			.map((notice) => notice.version)
	);
	const targets = [
		...envelope.notices.filter(
			(version) => notices === 'all' || persistent.has(version)
		),
		...objections.flatMap((control) =>
			control.operation === undefined ? [] : [`operation:${control.operation}`]
		),
	];
	for (const target of targets) {
		if (!marked.has(target)) {
			marked.add(target);
			session.markDelivered(target);
		}
	}
};
