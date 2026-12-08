import type {
	AllConsentNames,
	ConsentKernel,
	ConsentState,
	SaveInput,
	SaveResult,
	SaveUISource,
} from '@inth/sdk/engine';
import type { PreferenceDraft } from '@inth/sdk/preference-draft';
import {
	saveConsentSurface,
	saveConsentSurfaceWithOptInCheck,
} from '@inth/sdk/surface-actions';
import { createContext, useContext } from 'solid-js';

import { useConsentContext } from './context';
import { useResolvedPresentation } from './hooks';

/**
 * The draft a `ConsentDraftProvider` shares, or `null` outside one. Kept
 * apart from the draft module, so a button can read it without loading the
 * draft: the draft only runs once a preference surface renders.
 *
 * @internal
 */
export const DraftContext = createContext<PreferenceDraft | null>(null);

/**
 * Save the preferences a surface would show without a draft: what a fresh
 * draft seeds. Loaded on demand; only a "save" outside a preference
 * surface needs it.
 */
const saveFreshDraft = async function saveFreshDraft(
	kernel: ConsentKernel,
	defaults: Partial<ConsentState> | undefined,
	categories: readonly AllConsentNames[] | undefined,
	uiSource: SaveUISource | undefined
): Promise<SaveResult> {
	if (kernel.getSnapshot().contract === 2) {
		const { createSessionPreferenceDraft } =
			await import('./session-draft.model');
		return createSessionPreferenceDraft(kernel, { defaults }).save({
			categories,
			uiSource,
		});
	}
	const { createPreferenceDraft } = await import('@inth/sdk/preference-draft');
	return createPreferenceDraft(kernel, { defaults }).save({
		categories,
		uiSource,
	});
};

/**
 * The save path stock controls and headless actions share.
 *
 * Inside a `ConsentDraftProvider` an omitted input saves the shared draft.
 * Outside one it saves what a fresh draft would show. Bulk (`'all'`,
 * `'none'`) and explicit inputs go straight to the kernel; a bulk one also
 * discards the shared draft's staged edits.
 *
 * @returns A function that saves and resolves with the kernel's result.
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useConsentSaveAction = function useConsentSaveAction(): (
	input?: SaveInput,
	uiSource?: SaveUISource
) => Promise<SaveResult> {
	const context = useConsentContext();
	const { kernel } = context;
	const shared = useContext(DraftContext);
	// A shared draft bound to another kernel belongs to an outer provider.
	const draft = shared?.kernel === kernel ? shared : null;
	const presentation = useResolvedPresentation();
	return (input, uiSource) => {
		const categories = context.runtime.consentCategories;
		const bulk = input === 'all' || input === 'none';
		if (draft && (bulk || input === undefined)) {
			return saveConsentSurface(
				kernel,
				() => draft.save({ categories, input, uiSource }),
				() => input !== undefined || !draft.getState().isDirty
			);
		}
		if (input === undefined) {
			return saveConsentSurface(kernel, () =>
				saveFreshDraft(
					kernel,
					presentation()?.preferences?.defaults,
					categories,
					uiSource
				)
			);
		}
		const saveContext: {
			categories?: readonly AllConsentNames[];
			uiSource?: SaveUISource;
		} = { categories };
		if (uiSource !== undefined) {
			saveContext.uiSource = uiSource;
		}
		return saveConsentSurfaceWithOptInCheck(
			kernel,
			input,
			() => kernel.commands.save(input, saveContext),
			{ categories }
		);
	};
};
