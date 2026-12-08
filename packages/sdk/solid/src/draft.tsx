import type {
	AllConsentNames,
	ConsentKernel,
	ConsentState,
	SaveResult,
} from '@inth/sdk/engine';
import { createPreferenceDraft } from '@inth/sdk/preference-draft';
import type { PreferenceDraft } from '@inth/sdk/preference-draft';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, untrack, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useKernel } from './context';
import { DraftContext } from './draft-context';
import { useResolvedPresentation } from './hooks';
import { createSessionPreferenceDraft } from './session-draft.model';
import { fromStore } from './utils/accessors';

const buildDraft = (
	kernel: ConsentKernel,
	defaults: Partial<ConsentState> | undefined
): PreferenceDraft =>
	kernel.getSnapshot().contract === 2
		? createSessionPreferenceDraft(kernel, { defaults })
		: createPreferenceDraft(kernel, { defaults });

/** A local, unmasked selection, committed only by an explicit save. */
export interface ConsentDraftHandle {
	/** The value each category shows: the record with staged edits over it. */
	values: Readonly<ConsentState>;
	/** The categories the policy lets the visitor choose, in display order. */
	displayedCategories: readonly AllConsentNames[];
	/**
	 * Granted flag per declared vendor. Seeded from the denials the gate
	 * honors, so a vendor declared `disabled` reads `true` whatever an older
	 * record says; every vendor not denied is `true`. Empty under an `iab`
	 * policy.
	 */
	vendors: Readonly<Record<string, boolean>>;
	/** Whether any draft value, category or vendor, differs from the record. */
	isDirty: boolean;
	/** A policy or displayed-category change requires reset and review before saving. */
	isStale: boolean;
	/** Stage one category. `necessary` and undisplayed categories are ignored. */
	set: (category: AllConsentNames, value: boolean) => void;
	/** Stage several categories. */
	update: (patch: Partial<ConsentState>) => void;
	/**
	 * Stage one vendor's grant. Recorded by the next save. Ignored for a
	 * vendor that is not declared or is declared `disabled`, since the kernel
	 * would drop the grant on save.
	 */
	setVendor: (vendorId: string, granted: boolean) => void;
	/** Stage every displayed category and every vendor on. */
	acceptAll: () => void;
	/** Stage every displayed category off. */
	rejectAll: () => void;
	/** Record the draft. Resolves `{ ok: false }` for a stale draft. */
	save: () => Promise<SaveResult>;
	/** Discard staged edits and show the record. */
	reset: () => void;
}

/**
 * A draft of this component's own, on the kernel in context. It follows
 * `defaults`: a clean draft shows new defaults at once, a dirty one keeps
 * what the visitor saw until it is saved or reset.
 */
const createLocalDraft = function createLocalDraft(
	kernel: ConsentKernel,
	defaults: Accessor<Partial<ConsentState> | undefined>
): PreferenceDraft {
	// Seeded once here; the effect follows later changes.
	const draft = buildDraft(kernel, untrack(defaults));
	createEffect(defaults, (next) => draft.setDefaults(next), { defer: true });
	return draft;
};

/** Props of {@link ConsentDraftProvider}. */
export interface ConsentDraftProviderProps {
	children?: JSX.Element;
	/**
	 * Defaults for categories without a recorded choice. A provider given
	 * `initial` holds its own draft instead of sharing an outer provider's.
	 * Whether it is given is read once; later values are followed.
	 */
	initial?: Partial<ConsentState>;
}

/**
 * Share one draft with every draft hook and stock control below it, so
 * switches, vendor rows and a save button stage into and confirm the same
 * draft.
 *
 * A provider nested in another on the same `InthProvider` shares the outer
 * draft, unless it is given `initial`.
 *
 * @throws {Error} When rendered outside an `InthProvider`.
 * @example
 * ```tsx
 * <ConsentDraftProvider>
 *   <CategorySwitches />
 *   <SaveButton />
 * </ConsentDraftProvider>
 * ```
 */
export const ConsentDraftProvider = (
	props: ConsentDraftProviderProps
): JSX.Element => {
	const kernel = useKernel();
	const parent = useContext(DraftContext);
	const presentation = useResolvedPresentation();
	// Inherit an outer draft only while it belongs to this kernel. A nested
	// provider on another runtime must not save into the outer one.
	const inherited =
		parent?.kernel === kernel && untrack(() => props.initial) === undefined
			? parent
			: null;
	const draft =
		inherited ??
		createLocalDraft(
			kernel,
			() => props.initial ?? presentation()?.preferences?.defaults
		);
	return <DraftContext value={draft}>{props.children}</DraftContext>;
};

/** The nearest shared draft on this kernel, or one of this component's own. */
const useDraftStore = function useDraftStore(): PreferenceDraft {
	const kernel = useKernel();
	const shared = useContext(DraftContext);
	const presentation = useResolvedPresentation();
	// A shared draft bound to another kernel belongs to an outer provider.
	if (shared?.kernel === kernel) {
		return shared;
	}
	return createLocalDraft(kernel, () => presentation()?.preferences?.defaults);
};

/**
 * Read and edit displayed choices without replacing masked effective
 * permissions. Edits are staged on the nearest {@link ConsentDraftProvider}'s
 * draft, or on a draft of this component's own outside one, and recorded
 * only by `save()`.
 *
 * @returns An accessor of the draft's state and its actions. The actions
 * keep their identity across updates.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const draft = useConsentDraft();
 * <input
 *   type="checkbox"
 *   checked={draft().values.marketing}
 *   onChange={(event) => draft().set('marketing', event.currentTarget.checked)}
 * />;
 * <button onClick={() => void draft().save()}>Save</button>;
 * ```
 */
export const useConsentDraft =
	function useConsentDraft(): Accessor<ConsentDraftHandle> {
		const draft = useDraftStore();
		const state = fromStore(draft.subscribe, draft.getState);
		const actions = {
			acceptAll: draft.acceptAll,
			rejectAll: draft.rejectAll,
			reset: draft.reset,
			save: () => draft.save(),
			set: draft.set,
			setVendor: draft.setVendor,
			update: draft.update,
		};
		return createMemo(() => ({ ...state(), ...actions }));
	};

/** The vendor slice of the consent draft, for a custom vendor control. */
export interface VendorDraftHandle {
	/** Granted flag per declared vendor. See {@link ConsentDraftHandle.vendors}. */
	vendors: Readonly<Record<string, boolean>>;
	/** Stage one vendor's grant for the next save. See {@link ConsentDraftHandle.setVendor}. */
	setVendor: (vendorId: string, granted: boolean) => void;
	/** Whether any draft value, category or vendor, differs from the record. */
	isDirty: boolean;
	/**
	 * Whether the policy or the vendor surface changed under an unsaved edit.
	 * `save` refuses a stale draft. See {@link ConsentDraftHandle.isStale}.
	 */
	isStale: boolean;
	/** Confirm the draft, categories and vendors together. */
	save: () => Promise<SaveResult>;
	/** Discard staged edits and reseed from the record. See {@link ConsentDraftHandle.reset}. */
	reset: () => void;
}

const sameVendorSlice = (
	previous: VendorDraftHandle,
	next: VendorDraftHandle
): boolean =>
	previous.vendors === next.vendors &&
	previous.isDirty === next.isDirty &&
	previous.isStale === next.isStale;

/**
 * Read and stage vendor grants on the same draft the category switches use.
 * A custom vendor toggle needs only this; the categories stay where
 * `useConsentDraft()` left them, and one save confirms both. When the
 * policy or the vendor list changes under a staged edit the draft turns
 * stale and `save` refuses it; `reset` reseeds it from the record.
 *
 * @returns An accessor of the draft's vendor map, the setter, the dirty
 * and stale flags, the save and the reset. It changes only when the vendor
 * map or a flag does.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const draft = useVendorDraft();
 * <input
 *   type="checkbox"
 *   checked={draft().vendors['meta-pixel'] ?? true}
 *   onChange={(event) =>
 *     draft().setVendor('meta-pixel', event.currentTarget.checked)
 *   }
 * />;
 * <Show when={draft().isStale}>
 *   <button onClick={() => draft().reset()}>Review again</button>
 * </Show>;
 * ```
 */
export const useVendorDraft =
	function useVendorDraft(): Accessor<VendorDraftHandle> {
		const draft = useDraftStore();
		const state = fromStore(draft.subscribe, draft.getState);
		const save = () => draft.save();
		return createMemo(
			(): VendorDraftHandle => {
				const { isDirty, isStale, vendors } = state();
				return {
					isDirty,
					isStale,
					reset: draft.reset,
					save,
					setVendor: draft.setVendor,
					vendors,
				};
			},
			{ equals: sameVendorSlice }
		);
	};
