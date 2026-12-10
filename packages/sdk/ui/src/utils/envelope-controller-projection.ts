import { carriersOf, placedPersistent } from './envelope-controller-banner';
import type {
	BannerShown,
	CachedStateInputs,
	ControllerRuntime,
	ControllerSession,
	SurfaceBanner,
	SurfaceBoundActions,
	SurfaceCarrier,
	SurfaceCodeVendor,
	SurfaceConfirm,
	SurfaceRightEntry,
	SurfaceRowView,
	SurfaceSource,
	SurfaceState,
	SurfaceView,
} from './envelope-controller-types';
import {
	activeCodeVendorDecisions,
	checkedPurposesOf,
	CODE_VENDOR_SWITCH_KIND,
	codeVendorRowView,
	eligibleCodeVendors,
	necessaryCodeVendorsOf,
	refusedSetOf,
	rowsWithCodeVendors,
	vendorPoliciesOf,
} from './envelope-controller-vendors';
import {
	controlInitiallyChecked,
	SAVE_CONTROL,
	resolveSafeNoticeHref,
	surfaceActions,
	surfaceLinks,
} from './envelope-surface';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceActions,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLayout,
	SurfaceLinks,
	SurfaceRow,
	SurfaceText,
} from './envelope-surface';
import { SURFACE_PANEL_SLOTS, SURFACE_SLOTS } from './surface-slots';
import type { SurfaceSlot } from './surface-slots';

/**
 * The request id of a confirmation the controller asks itself: for a right
 * core lifts in one step, so every "allow again" is confirmed.
 */
export const OWN_CONFIRM = 'own:';
/** How long that confirmation stays open: core's two-step window. */
export const OWN_CONFIRM_MS = 15 * 60 * 1000;
export const isOwnConfirm = (requestId: string): boolean =>
	requestId.startsWith(OWN_CONFIRM);

/** A row's label, description and note, each with its language. */
const labelled = function labelled(
	text: SurfaceText,
	control: SurfaceControl
): Omit<SurfaceRowView, 'checked' | 'children' | 'disabled'> {
	const label = text.labelOf(control);
	const description = text.descriptionOf(control);
	const note = text.noteOf(control);
	return {
		description: description?.text,
		descriptionLang: description?.lang,
		id: control.id,
		kind: control.kind,
		lang: label?.lang ?? text.language,
		note: note?.text,
		noteLang: note?.lang,
		title: label?.text ?? '',
	};
};

const rowView = function rowView(
	text: SurfaceText,
	row: SurfaceRow,
	codeVendorsById?: ReadonlyMap<string, SurfaceCodeVendor>
): SurfaceRowView {
	const { control } = row;
	if (
		control.kind === CODE_VENDOR_SWITCH_KIND &&
		control.operation !== undefined
	) {
		const vendor = codeVendorsById?.get(control.operation);
		if (vendor) {
			return codeVendorRowView(
				text,
				vendor,
				control,
				row.checked,
				row.disabled
			);
		}
	}
	return {
		...labelled(text, control),
		checked: row.checked,
		children: row.children.map((child) =>
			rowView(text, child, codeVendorsById)
		),
		disabled: row.disabled,
	};
};

const rightEntriesOf = (
	session: ControllerSession,
	text: SurfaceText,
	links: SurfaceLinks | null
): SurfaceRightEntry[] =>
	(links?.rights ?? []).flatMap((control) =>
		(control.rights ?? []).map((right) => {
			const exercised = control.exercised?.includes(right) ?? false;
			const liftRefusal = exercised ? session.liftRefusal?.(right) : undefined;
			// The entry's control reads as locked, so every surface that
			// shows a locked right with its note shows this one.
			const shown: SurfaceControl =
				liftRefusal === undefined
					? control
					: { ...control, disabled: true, lockReason: liftRefusal };
			return {
				control: shown,
				exercised,
				label:
					(control.rights?.length ?? 0) > 1
						? (text.slot(`control.right:${right}`)?.text ?? text.label(control))
						: text.label(control),
				liftNote:
					liftRefusal === undefined ? undefined : text.noteOf(shown)?.text,
				liftRefusal,
				right,
			};
		})
	);

const collectActionLabels = (
	text: SurfaceText,
	settings: SurfaceActions | null,
	firstFooter: SurfaceActions | undefined
): Partial<Record<SurfaceAction, string>> => {
	const labels: Partial<Record<SurfaceAction, string>> = {};
	for (const actions of [settings, firstFooter]) {
		for (const [action, id] of Object.entries(actions?.controls ?? {})) {
			labels[action as SurfaceAction] =
				id === SAVE_CONTROL
					? text.ui('control.save')
					: text.label({
							group: 'primary',
							id,
							kind: id,
							layer: 'first',
							locked: false,
							required: true,
						});
		}
	}
	return labels;
};

const collectCopyErrors = (input: {
	readonly carriers: Partial<Record<CarrierId, SurfaceCarrier>>;
	readonly env: SurfaceEnvelope | null;
	readonly missing: ReadonlySet<string>;
	readonly shownCarriers:
		| Partial<Record<CarrierId, SurfaceCarrier>>
		| undefined;
	readonly text: SurfaceText;
}): string[] => [
	...Object.entries({ ...input.shownCarriers, ...input.carriers }).flatMap(
		([id, c]) =>
			c && c.missing.length > 0
				? [`${id}: no pack wording for ${c.missing.join(', ')}`]
				: []
	),
	...(input.env?.controls ?? [])
		.filter((c) => {
			if (!c.locked) {
				return false;
			}
			const label = input.text.labelOf(c);
			return !label || label.code === true;
		})
		.map((c) => `${c.id}: no pack wording for this locked control`),
	...[...input.missing].map((slot) => `${slot}: no pack wording for this slot`),
];

const isEnvelopeDirty = (
	env: SurfaceEnvelope | null,
	draft: ReadonlyMap<string, boolean>
): boolean =>
	(env?.controls.some(
		(c) =>
			c.disabled !== true && c.value === 'unanswered' && c.preselected === true
	) ??
		false) ||
	[...draft].some(([id, value]) => {
		const control = env?.controls.find((c) => c.id === id);
		return control !== undefined && value !== controlInitiallyChecked(control);
	});

const sameStateInputs = (
	left: CachedStateInputs,
	right: CachedStateInputs
): boolean =>
	left.awaiting === right.awaiting &&
	left.codeRefused === right.codeRefused &&
	left.codeVendors === right.codeVendors &&
	left.envelope === right.envelope &&
	left.gates === right.gates &&
	left.policy === right.policy &&
	left.dismissed === right.dismissed &&
	left.staleRejections === right.staleRejections &&
	left.view === right.view &&
	left.local === right.local &&
	left.lifts === right.lifts;

export const confirmNowOf = function confirmNowOf(
	rt: ControllerRuntime
): SurfaceConfirm | null {
	if (rt.confirm && isOwnConfirm(rt.confirm.requestId)) {
		// The controller's own question, open for the same window as core's.
		return Date.now() < rt.confirm.deadline ? rt.confirm : null;
	}
	// Core lists a step 1 only inside its window on the session clock.
	return rt.confirm &&
		rt.session.pendingOptBackIns.some(
			(p) => p.requestId === rt.confirm?.requestId
		)
		? rt.confirm
		: null;
};

const projectShownBanner = (
	shown: BannerShown | null,
	env: SurfaceEnvelope | null,
	bannerPolicy: string | undefined,
	makeActions: (
		layer: 'first' | 'settings',
		shownView: () => SurfaceView | null,
		source: SurfaceSource
	) => SurfaceBoundActions
): SurfaceBanner | null =>
	shown
		? {
				...shown,
				actions: makeActions('first', () => shown.view, 'banner'),
				objections: shown.objections.map(
					(c) =>
						env?.controls.find((now) => now.id === c.id) ?? {
							...c,
							disabled: true,
						}
				),
				policy: bannerPolicy,
				// A right's status shows as soon as it is exercised.
				rights: shown.rights.map(
					(c) => env?.controls.find((now) => now.id === c.id) ?? c
				),
			}
		: null;

const warmWordings = (
	env: SurfaceEnvelope | null,
	text: SurfaceText
): Record<SurfaceSlot, string> => {
	const slots = Object.fromEntries(
		SURFACE_SLOTS.map((id) => [id, env ? text.ui(id) : ''])
	) as Record<SurfaceSlot, string>;
	// The panel's own wording must come from the pack too.
	if (env) {
		for (const id of SURFACE_PANEL_SLOTS) {
			text.panelOf(id);
		}
	}
	// Every control's label, description and note must come from the pack.
	for (const c of env?.controls ?? []) {
		text.labelOf(c);
		text.descriptionOf(c);
		text.noteOf(c);
	}
	return slots;
};

const computeSaveState = (input: {
	readonly codeVendorsById: ReadonlyMap<string, SurfaceCodeVendor>;
	readonly env: SurfaceEnvelope | null;
	readonly refusedSet: ReadonlySet<string>;
	readonly rows: readonly SurfaceRow[];
	readonly rt: ControllerRuntime;
	readonly view: SurfaceView | null;
}): { readonly canSave: boolean; readonly dirty: boolean } => {
	const { codeVendorsById, env, refusedSet, rows, rt, view } = input;
	const hasCodeVendorChanges =
		activeCodeVendorDecisions(
			rt.codeVendorDraft,
			codeVendorsById,
			checkedPurposesOf(rows),
			refusedSet
		).size > 0;
	const envelopeDirty = isEnvelopeDirty(env, rt.draft);
	const dirty = envelopeDirty || hasCodeVendorChanges;
	const sessionCanSave =
		rt.session.canSave === undefined
			? envelopeDirty
			: rt.session.canSave({
					draft: rt.draft,
					view: (rt.draftView ?? view)?.capture ?? undefined,
				});
	return {
		canSave: sessionCanSave || hasCodeVendorChanges,
		dirty,
	};
};

const projectPersistentState = (input: {
	readonly actions: SurfaceBoundActions;
	readonly links: SurfaceLinks | null;
	readonly rightEntries: readonly SurfaceRightEntry[];
	readonly session: ControllerSession;
	readonly slots: Readonly<Record<SurfaceSlot, string>>;
}): SurfaceState['persistent'] => ({
	actions: input.actions,
	label: input.slots['links.label'],
	noticeAtCollection: input.links?.noticeAtCollection,
	rights: (input.links?.rights ?? []).filter((c) =>
		placedPersistent(input.session, c)
	),
	settings: input.links?.settings,
	// "Opt-Out Request Honored" is true while a right is held. After a
	// lift none is, whatever the browser still sends.
	signalStatus:
		input.rightEntries.length === 0 ||
		input.rightEntries.some((entry) => entry.exercised)
			? input.links?.signalStatus
			: undefined,
});

const projectRowViews = (
	text: SurfaceText,
	rows: readonly SurfaceRow[],
	links: SurfaceLinks | null,
	codeVendorsById: ReadonlyMap<string, SurfaceCodeVendor>
): SurfaceRowView[] => [
	...rows.map((row) => rowView(text, row, codeVendorsById)),
	...(links?.objections ?? []).map((c) => ({
		...labelled(text, c),
		checked: c.value === true,
		children: [],
		disabled: c.disabled === true,
	})),
];

const resolveNoticeHref = (
	links: SurfaceLinks | null,
	legal: Readonly<Record<string, string>>
): string =>
	resolveSafeNoticeHref(
		links?.noticeAtCollection ? legal[links.noticeAtCollection.id] : undefined,
		legal.privacyPolicy
	);

const projectBannerFields = (input: {
	readonly layout: SurfaceLayout | null;
	readonly layoutEnv: SurfaceEnvelope | null;
	readonly mountedBanners: number;
	readonly shown: BannerShown | null;
	readonly shownBanner: SurfaceBanner | null;
}) => ({
	banner: input.shownBanner,
	bannerOpen: input.shownBanner !== null && input.mountedBanners > 0,
	blocking: input.layout?.desktop.blocking ?? false,
	container: input.layoutEnv?.container ?? null,
	description: input.shown?.body?.text,
	first: input.shown?.footer ?? null,
	title: input.shown?.title?.text,
});

const projectSlotTextFields = (
	slots: Readonly<Record<SurfaceSlot, string>>,
	staleNote: boolean
) => ({
	cancelText: slots['control.cancel'],
	closeText: slots['control.close'],
	confirmText: slots['confirm.opt-back-in'],
	confirmYesText: slots['confirm.opt-back-in.yes'],
	exercisedText: slots['status.exercised'],
	liftText: slots['control.opt-back-in'],
	staleNote: staleNote ? slots['note.stale-view'] : undefined,
});

export const createStateProjector = function createStateProjector(
	rt: ControllerRuntime,
	deps: {
		readonly bannerPolicy: () => string | undefined;
		readonly layoutOf: (env: SurfaceEnvelope) => SurfaceLayout;
		readonly makeActions: (
			layer: 'first' | 'settings',
			shownView: () => SurfaceView | null,
			source: SurfaceSource
		) => SurfaceBoundActions;
		readonly reportMissing: (slot: string) => void;
		readonly textNow: (onMissing?: (slot: string) => void) => SurfaceText;
		readonly viewOf: (env: SurfaceEnvelope, text: SurfaceText) => SurfaceView;
	}
): () => SurfaceState {
	const { session } = rt;

	const compute = function compute(): SurfaceState {
		const env = session.envelope;
		const missing = new Set<string>();
		const text = deps.textNow((slot) => {
			missing.add(slot);
			deps.reportMissing(slot);
		});
		const slots = warmWordings(env, text);
		const view = env ? deps.viewOf(env, text) : null;
		const { shown } = rt.banner.getSnapshot().context;
		// The banner's own view: delivery that ends the first layer does not move it.
		const layoutEnv = shown?.view.envelope ?? env;
		const layout = layoutEnv ? deps.layoutOf(layoutEnv) : null;
		const settings = env ? surfaceActions(env, 'settings') : null;
		const labels = collectActionLabels(text, settings, shown?.footer);
		const links = env ? surfaceLinks(env) : null;
		const codeVendors = eligibleCodeVendors(session, env);
		const codeVendorsById = new Map(
			codeVendors.map((vendor) => [vendor.id, vendor])
		);
		const refusedSet = refusedSetOf(session);
		const rows = rowsWithCodeVendors({
			codeVendorDraft: rt.codeVendorDraft,
			codeVendors,
			draft: rt.draft,
			env,
			refusedSet,
		});
		const necessaryCodeVendors = necessaryCodeVendorsOf(
			rows,
			codeVendors,
			text
		);
		const legal = session.view?.legalLinks ?? {};
		const carriers = env
			? carriersOf(
					session,
					env,
					text,
					(id) => id === 'noticeAtCollection' || id === 'settingsLink'
				)
			: {};
		const errors = collectCopyErrors({
			carriers,
			env,
			missing,
			shownCarriers: shown?.carriers,
			text,
		});
		const shownBanner = projectShownBanner(
			shown,
			env,
			deps.bannerPolicy(),
			deps.makeActions
		);
		const { canSave, dirty } = computeSaveState({
			codeVendorsById,
			env,
			refusedSet,
			rows,
			rt,
			view,
		});
		const rightEntries = rightEntriesOf(session, text, links);
		return {
			...projectBannerFields({
				layout,
				layoutEnv,
				mountedBanners: rt.mountedBanners,
				shown,
				shownBanner,
			}),
			...projectSlotTextFields(slots, rt.staleNote),
			actions: deps.makeActions('settings', () => view, 'dialog'),
			appearance: session.view?.policy.appearance,
			canSave,
			carriers,
			confirm: confirmNowOf(rt),
			dirty,
			envelope: env,
			errors,
			labels,
			layout,
			links,
			necessaryCodeVendors:
				necessaryCodeVendors.length > 0 ? necessaryCodeVendors : undefined,
			noticeHref: resolveNoticeHref(links, legal),
			persistent: projectPersistentState({
				actions: deps.makeActions('first', () => view, 'widget'),
				links,
				rightEntries,
				session,
				slots,
			}),
			rightEntries,
			rowViews: projectRowViews(text, rows, links, codeVendorsById),
			rows,
			settings,
			slots,
			text,
			vendorPolicies: vendorPoliciesOf(session, codeVendors),
			view,
		};
	};

	const liftsKey = () =>
		session.pendingOptBackIns.map((p) => p.requestId).join(' ');

	// The same envelope, view and local state give the same state object,
	// subscribed or not, so a framework can compare snapshots by identity.
	return (): SurfaceState => {
		const { envelope, gates, policy, view } = session;
		const nextFrom: CachedStateInputs = {
			awaiting: session.awaitingFirstState === true,
			codeRefused: session.codeVendors?.refused,
			codeVendors: session.codeVendors?.declared,
			dismissed: session.dismissed ?? null,
			envelope,
			gates,
			lifts: rt.confirm ? liftsKey() : '',
			local: rt.local,
			policy,
			staleRejections: session.staleRejections ?? 0,
			view,
		};
		if (
			rt.cached === null ||
			rt.cachedFrom === null ||
			!sameStateInputs(rt.cachedFrom, nextFrom)
		) {
			// Keyed before the state is built: a lift that expires while it is
			// built leaves a key that is behind, so the next read builds again.
			rt.cached = compute();
			rt.cachedFrom = nextFrom;
			for (const error of rt.cached.errors) {
				if (!rt.reported.has(error)) {
					rt.reported.add(error);
					console.error(
						`@inth/sdk: ${error}; nothing it carries is delivered.`
					);
				}
			}
		}
		return rt.cached;
	};
};
