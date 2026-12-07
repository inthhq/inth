import type {
	ControllerRuntime,
	SurfaceCodeVendor,
	SurfacePressOptions,
	SurfacePressResult,
	SurfaceSource,
	SurfaceState,
	SurfaceView,
} from './envelope-controller-types';
import {
	checkedPurposesOf,
	codeVendorGranted,
	eligibleCodeVendors,
	parseCodeVendorControlId,
	refusedSetOf,
} from './envelope-controller-vendors';
import { controlInitiallyChecked } from './envelope-surface';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceRow,
	SurfaceText,
} from './envelope-surface';

const PRESSES_AT_ONCE = new Set(['objection-switch', 'consent-step']);

/** What the draft edit `id` made in `seen` no longer matches in `now`. */
export const changedSince = function changedSince(
	seen: SurfaceEnvelope,
	now: SurfaceEnvelope,
	id: string
): boolean {
	const before = seen.controls.find((c) => c.id === id);
	const after = now.controls.find((c) => c.id === id);
	return (
		after === undefined ||
		before?.value !== after.value ||
		before?.preselected !== after.preselected ||
		before?.disabled !== after.disabled ||
		before?.lockReason !== after.lockReason
	);
};

export const buildBulkDraft = (
	shownIn: SurfaceView | null | undefined,
	value: boolean
): Map<string, boolean> => {
	const bulkDraft = new Map<string, boolean>();
	for (const c of shownIn?.envelope.controls ?? []) {
		if (
			(c.kind === 'purpose-switch' || c.kind === 'operation-switch') &&
			c.disabled !== true
		) {
			bulkDraft.set(c.id, value);
		}
	}
	return bulkDraft;
};

export interface DraftManager {
	readonly discardDraft: () => void;
	readonly dropStagedUpTo: (pressedAt: number) => void;
	readonly rebaseDraft: (env: SurfaceEnvelope | null) => void;
	readonly toggle: (
		control: string,
		value: boolean,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	) => void;
}

export const createDraftManager = function createDraftManager(
	rt: ControllerRuntime,
	deps: {
		readonly getState: () => SurfaceState;
		readonly notify: () => void;
		readonly press: (
			control: string,
			pressOptions: SurfacePressOptions,
			view: SurfaceView | null | undefined
		) => Promise<SurfacePressResult>;
		readonly textNow: (onMissing?: (slot: string) => void) => SurfaceText;
		readonly viewOf: (env: SurfaceEnvelope, text: SurfaceText) => SurfaceView;
	}
): DraftManager {
	const { codeVendorDraft, codeVendorStagedAt, draft, session, stagedAt } = rt;

	const rebaseDraft = function rebaseDraft(env: SurfaceEnvelope | null): void {
		if (!rt.draftView || !env) {
			return;
		}
		for (const id of [...draft.keys()]) {
			// Against the view the switch itself was staged in: one made
			// after the change it is refused for has seen it.
			const seen = stagedAt.get(id)?.view ?? rt.draftView;
			if (changedSince(seen.envelope, env, id)) {
				draft.delete(id);
				stagedAt.delete(id);
			}
		}
		rt.draftView = draft.size > 0 ? deps.viewOf(env, deps.textNow()) : null;
		// What is left was shown again in this view.
		for (const edit of stagedAt.values()) {
			edit.view = rt.draftView;
		}
	};

	const discardDraft = function discardDraft(): void {
		if (
			draft.size > 0 ||
			codeVendorDraft.size > 0 ||
			rt.draftView ||
			rt.staleNote
		) {
			draft.clear();
			stagedAt.clear();
			codeVendorDraft.clear();
			codeVendorStagedAt.clear();
			rt.draftView = null;
			rt.staleNote = false;
			deps.notify();
		}
	};

	const dropStagedUpTo = function dropStagedUpTo(pressedAt: number): void {
		let dropped = false;
		for (const [id, edit] of stagedAt) {
			if (edit.at <= pressedAt) {
				draft.delete(id);
				stagedAt.delete(id);
				dropped = true;
			}
		}
		for (const [id, at] of codeVendorStagedAt) {
			if (at <= pressedAt) {
				codeVendorDraft.delete(id);
				codeVendorStagedAt.delete(id);
				dropped = true;
			}
		}
		if (draft.size === 0 && codeVendorDraft.size === 0) {
			discardDraft();
		} else if (dropped) {
			const [first] = [...stagedAt.values()].sort((a, b) => a.at - b.at);
			rt.draftView = first?.view ?? null;
			deps.notify();
		}
	};

	const stageCodeVendorValue = (
		vendorId: string,
		value: boolean,
		refusedSet: ReadonlySet<string>
	): void => {
		const initial = !refusedSet.has(vendorId);
		if (value === initial) {
			codeVendorDraft.delete(vendorId);
			codeVendorStagedAt.delete(vendorId);
			return;
		}
		codeVendorDraft.set(vendorId, value);
		codeVendorStagedAt.set(vendorId, rt.edits);
	};

	const stageSingleControl = (
		controlId: string,
		value: boolean,
		controls: readonly SurfaceControl[],
		shownIn: SurfaceView
	): void => {
		const entry = controls.find((item) => item.id === controlId);
		const initial = entry ? controlInitiallyChecked(entry) : undefined;
		if (initial !== undefined && value === initial && draft.has(controlId)) {
			draft.delete(controlId);
			stagedAt.delete(controlId);
			if (draft.size === 0) {
				rt.draftView = null;
			}
			return;
		}
		rt.draftView ??= shownIn;
		draft.set(controlId, value);
		stagedAt.set(controlId, { at: rt.edits, view: shownIn });
	};

	const clearFalseChildOverrides = (
		controls: readonly SurfaceControl[],
		parentId: string
	): void => {
		for (const c of controls) {
			if (
				c.kind === 'operation-switch' &&
				c.parent === parentId &&
				c.disabled !== true &&
				draft.get(c.id) === false &&
				controlInitiallyChecked(c) === false
			) {
				draft.delete(c.id);
				stagedAt.delete(c.id);
			}
		}
	};

	const enableParentForCodeVendor = (
		parentControl: SurfaceControl,
		parentRow: SurfaceRow | undefined,
		controls: readonly SurfaceControl[],
		shownIn: SurfaceView,
		siblings: readonly SurfaceCodeVendor[],
		vendorId: string,
		refusedSet: ReadonlySet<string>
	): void => {
		rt.edits += 1;
		if (parentControl.disabled !== true) {
			stageSingleControl(parentControl.id, true, controls, shownIn);
			for (const child of parentRow?.children ?? []) {
				if (
					child.control.kind === 'operation-switch' &&
					!child.disabled &&
					!child.checked &&
					!draft.has(child.control.id)
				) {
					stageSingleControl(child.control.id, false, controls, shownIn);
				}
			}
		}
		for (const sib of siblings) {
			stageCodeVendorValue(sib.id, sib.id === vendorId, refusedSet);
		}
		deps.notify();
	};

	const toggleCodeVendorControl = function toggleCodeVendorControl(
		parsedCodeVendor: { readonly purpose: string; readonly vendorId: string },
		value: boolean,
		shownIn: SurfaceView | null | undefined,
		controls: readonly SurfaceControl[]
	): void {
		if (!shownIn || parsedCodeVendor.purpose === 'necessary') {
			return;
		}
		const eligible = eligibleCodeVendors(session, shownIn.envelope);
		const vendor = eligible.find(
			(item) => item.id === parsedCodeVendor.vendorId
		);
		if (!vendor || vendor.disabled === true) {
			return;
		}
		const parentControl = controls.find(
			(c) =>
				c.kind === 'purpose-switch' &&
				c.purposes?.[0] === parsedCodeVendor.purpose
		);
		if (!parentControl) {
			return;
		}
		const parentRow = deps
			.getState()
			.rows.find((r) => r.control.id === parentControl.id);
		const refusedSet = refusedSetOf(session);
		const siblings = eligible.filter(
			(item) =>
				item.disabled !== true &&
				item.categories.includes(parsedCodeVendor.purpose)
		);
		if (!(parentRow?.checked ?? false)) {
			if (value) {
				enableParentForCodeVendor(
					parentControl,
					parentRow,
					controls,
					shownIn,
					siblings,
					vendor.id,
					refusedSet
				);
			}
			return;
		}
		rt.edits += 1;
		stageCodeVendorValue(vendor.id, value, refusedSet);
		const anyPolicyChildOn = (parentRow?.children ?? []).some(
			(child) =>
				child.control.kind === 'operation-switch' &&
				!child.disabled &&
				child.checked
		);
		const anyCodeChildOn = siblings.some((sib) =>
			codeVendorGranted(codeVendorDraft, sib, refusedSet)
		);
		if (
			!anyPolicyChildOn &&
			!anyCodeChildOn &&
			parentControl.disabled !== true
		) {
			clearFalseChildOverrides(controls, parentControl.id);
			stageSingleControl(parentControl.id, false, controls, shownIn);
			if (draft.size === 0) {
				rt.draftView = null;
			}
		}
		deps.notify();
	};

	const clearPurposeChildOverrides = (
		control: string,
		toggled: SurfaceControl,
		controls: readonly SurfaceControl[],
		shownIn: SurfaceView | null | undefined
	): void => {
		for (const c of controls) {
			if (
				c.kind === 'operation-switch' &&
				c.parent === control &&
				c.disabled !== true
			) {
				draft.delete(c.id);
				stagedAt.delete(c.id);
			}
		}
		const purpose = toggled.purposes?.[0];
		if (purpose === undefined || !shownIn) {
			return;
		}
		const otherCheckedPurposes = checkedPurposesOf(deps.getState().rows);
		otherCheckedPurposes.delete(purpose);
		for (const vendor of eligibleCodeVendors(session, shownIn.envelope)) {
			if (
				vendor.disabled !== true &&
				vendor.categories.includes(purpose) &&
				!vendor.categories.some((p) => otherCheckedPurposes.has(p))
			) {
				codeVendorDraft.delete(vendor.id);
				codeVendorStagedAt.delete(vendor.id);
			}
		}
	};

	const toggle = function toggle(
		control: string,
		value: boolean,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const shownIn = view ?? deps.getState().view;
		const controls = shownIn?.envelope.controls ?? [];
		const parsedCodeVendor = parseCodeVendorControlId(control);
		if (parsedCodeVendor !== null) {
			toggleCodeVendorControl(parsedCodeVendor, value, shownIn, controls);
			return;
		}
		const toggled = controls.find((c) => c.id === control);
		if (toggled !== undefined && PRESSES_AT_ONCE.has(toggled.kind)) {
			void deps.press(control, { source, value }, shownIn);
			return;
		}
		// A site operation that serves two purposes has a row under each, and
		// a save records it for all of them at once. So its rows move together.
		const rows =
			toggled?.kind === 'operation-switch' && toggled.operation !== undefined
				? controls
						.filter(
							(c) =>
								c.kind === 'operation-switch' &&
								c.operation === toggled.operation &&
								(c.id === control || c.disabled !== true)
						)
						.map((c) => c.id)
				: [control];
		// Toggling a purpose switch supersedes any earlier per-operation child
		// overrides staged under it so children inherit the parent's new value.
		// Saved code-vendor refusals are preserved; only unsaved staged edits
		// under this purpose are cleared.
		if (toggled?.kind === 'purpose-switch') {
			clearPurposeChildOverrides(control, toggled, controls, shownIn);
		}
		const allReverting = rows.every((id) => {
			const c = controls.find((item) => item.id === id);
			const initial = c ? controlInitiallyChecked(c) : undefined;
			return initial !== undefined && value === initial && draft.has(id);
		});
		if (allReverting) {
			for (const id of rows) {
				draft.delete(id);
				stagedAt.delete(id);
			}
			if (draft.size === 0) {
				rt.draftView = null;
			}
			deps.notify();
			return;
		}
		rt.draftView ??= shownIn;
		rt.edits += 1;
		for (const id of rows) {
			draft.set(id, value);
			stagedAt.set(id, { at: rt.edits, view: shownIn });
		}
		deps.notify();
	};

	return {
		discardDraft,
		dropStagedUpTo,
		rebaseDraft,
		toggle,
	};
};
