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
import type { ConsentCopy } from './consent-copy.model';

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

const mark = function mark(
	session: ConsentSession,
	targets: readonly string[]
): void {
	// Each mark recomputes the session and so builds a new envelope; marking
	// only what is new keeps a shown surface from marking forever.
	let marked = delivered.get(session);
	if (marked === undefined) {
		marked = new Set();
		delivered.set(session, marked);
	}
	for (const target of targets) {
		if (!marked.has(target)) {
			marked.add(target);
			session.markDelivered(target);
		}
	}
};

/** Whether a notice is placed as a persistent link, so a link carries it. */
const linked = (session: ConsentSession, version: string): boolean =>
	session.policy?.notices.some(
		(notice) =>
			notice.version === version && notice.placement === 'persistent-link'
	) === true;

/**
 * Mark what a surface delivers once it is visible (impl/sdk.md §4.6
 * "Delivery"): the notices it shows that are not placed as a persistent
 * link, and the objection route of each objection switch on it. A notice
 * placed as a persistent link is delivered by its link. The first layer
 * passes no notices: its notice is delivered by its acknowledgement, and
 * marking it would end the first layer under the person.
 *
 * @param session - The session.
 * @param notices - The notice versions the surface shows.
 * @param objections - The objection switches on screen.
 */
export const deliverSurface = function deliverSurface(
	session: ConsentSession,
	notices: readonly string[],
	objections: readonly EnvelopeControl[]
): void {
	mark(session, [
		...notices.filter((version) => !linked(session, version)),
		...objections.flatMap((control) =>
			control.operation === undefined ? [] : [`operation:${control.operation}`]
		),
	]);
};

/** Whether a right is placed as a persistent link, shown on every screen. */
const persistentRight = (
	session: ConsentSession,
	control: EnvelopeControl
): boolean =>
	(control.rights ?? []).some(
		(right) =>
			session.policy?.rights
				.find((each) => each.id === right)
				?.placement.includes('persistent-link') === true
	);

/**
 * The links that stay once the first layer is gone (impl/sdk.md §4.2, spec
 * §10.4): the settings link carrying a notice, the notice at collection,
 * and the rights placed as persistent links.
 *
 * @param session - The session.
 * @param envelope - The current envelope.
 * @returns The persistent links, in envelope order.
 */
export const persistentLinks = (
	session: ConsentSession,
	envelope: Envelope
): EnvelopeControl[] =>
	envelope.controls.filter(
		(control) =>
			(control.kind === 'settings-link' && control.id === 'links:settings') ||
			control.kind === 'notice-at-collection-link' ||
			(control.kind === 'right-link' && persistentRight(session, control))
	);

/**
 * A right's title: the pack's in the session's language, else the link's
 * own label when it carries that one right, else the right's id.
 *
 * @param session - The session.
 * @param text - Its text view.
 * @param control - The right link.
 * @param right - One of its rights.
 * @returns The title.
 */
export const rightTitle = function rightTitle(
	session: ConsentSession,
	text: SessionText | null,
	control: EnvelopeControl,
	right: string
): string {
	const titles = session.policy?.rights.find(
		(each) => each.id === right
	)?.titles;
	return (
		titles?.[text?.language ?? ''] ??
		(control.rights?.length === 1 ? controlLabel(text, control, right) : right)
	);
};

/** Whether a link carries a notice the session must be told was shown. */
export const carriesNotice = (control: EnvelopeControl): boolean =>
	(control.kind === 'settings-link' && control.notice !== undefined) ||
	control.kind === 'notice-at-collection-link';

/**
 * Mark what persistent links deliver once they are visible (spec §10.4):
 * the settings link its notice and the objection route of each site
 * operation that notice discloses; the notice-at-collection link the
 * notices placed as persistent links. A right's link carries none.
 *
 * @param session - The session.
 * @param envelope - The envelope the links came from.
 * @param links - The links on screen.
 */
export const deliverLinks = function deliverLinks(
	session: ConsentSession,
	envelope: Envelope,
	links: readonly EnvelopeControl[]
): void {
	const notices = session.policy?.notices ?? [];
	const targets: string[] = [];
	for (const control of links) {
		if (control.kind === 'settings-link' && control.notice !== undefined) {
			const { id, version } = control.notice;
			targets.push(version);
			const notice = notices.find(
				(each) => each.id === id && each.version === version
			);
			for (const operation of notice?.operations ?? []) {
				if (!operation.startsWith('purpose:')) {
					targets.push(`operation:${operation}`);
				}
			}
		} else if (control.kind === 'notice-at-collection-link') {
			targets.push(
				...envelope.notices.filter((version) =>
					notices.some(
						(notice) =>
							notice.version === version &&
							notice.placement === 'persistent-link' &&
							notice.id !== '@settings-link'
					)
				)
			);
		}
	}
	mark(session, targets);
};
