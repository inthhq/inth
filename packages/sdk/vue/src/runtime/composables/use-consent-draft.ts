import type {
	AllConsentNames,
	ConsentState,
	SaveResult,
} from '@inth/sdk/engine';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { computed } from 'vue';

import { useSessionSurface } from '../session-surface';
import { useConsentKernel } from './use-consent-kernel';

const purposeOf = (control: SurfaceControl): AllConsentNames | null =>
	control.kind === 'purpose-switch' && control.purposes?.length === 1
		? (control.purposes[0] as AllConsentNames)
		: null;

/**
 * Editable choices staged on the policies session's shared settings draft.
 *
 * Writes to `values` stage on the session controller's draft; `save()`
 * commits staged changes (or `'all'` / `'none'`), and `reset()` discards
 * unsaved edits.
 */
export const useConsentDraft = function useConsentDraft() {
	const surface = useSessionSurface();
	const kernel = useConsentKernel();

	const purposeSwitches = computed(() =>
		(surface.value?.envelope?.controls ?? []).filter(
			(control) => purposeOf(control) !== null
		)
	);

	const displayedCategories = computed<AllConsentNames[]>(() => {
		const purposes: AllConsentNames[] = ['necessary'];
		for (const control of purposeSwitches.value) {
			const purpose = purposeOf(control);
			if (purpose && !purposes.includes(purpose)) {
				purposes.push(purpose);
			}
		}
		return purposes;
	});

	const rowChecked = (id: string, fallback: boolean): boolean => {
		const rows = surface.value?.rowViews ?? [];
		for (const row of rows) {
			if (row.id === id) {
				return row.checked;
			}
			for (const child of row.children) {
				if (child.id === id) {
					return child.checked;
				}
			}
		}
		return fallback;
	};

	const values = computed<Partial<ConsentState>>({
		get: () => {
			const result: Partial<ConsentState> = { necessary: true };
			for (const control of purposeSwitches.value) {
				const purpose = purposeOf(control);
				if (purpose) {
					result[purpose] = rowChecked(control.id, control.value === true);
				}
			}
			return result;
		},
		set: (next) => {
			const current = surface.value;
			if (!current) {
				return;
			}
			for (const control of purposeSwitches.value) {
				const purpose = purposeOf(control);
				if (
					purpose &&
					purpose !== 'necessary' &&
					!control.disabled &&
					typeof next[purpose] === 'boolean'
				) {
					const held = rowChecked(control.id, control.value === true);
					if (next[purpose] !== held) {
						current.actions.toggle(control.id, next[purpose] as boolean);
					}
				}
			}
		},
	});

	const vendors = computed<Record<string, boolean>>(() => {
		const out: Record<string, boolean> = {};
		for (const control of surface.value?.envelope?.controls ?? []) {
			if (control.kind === 'operation-switch' && control.operation) {
				out[control.operation] = rowChecked(control.id, control.value === true);
			}
		}
		return out;
	});

	return {
		displayedCategories,
		isDirty: computed(() => surface.value?.dirty ?? false),
		isStale: computed(() => Boolean(surface.value?.staleNote)),
		reset() {
			const current = surface.value;
			if (!current) {
				return;
			}
			current.controller.closeSettings({
				closeSettings: () => undefined,
				openSettings: () => undefined,
			});
		},
		async save(options?: { input?: 'all' | 'none' }): Promise<SaveResult> {
			const current = surface.value;
			if (options?.input === 'all' || options?.input === 'none') {
				return await kernel.commands.save(options.input);
			}
			if (!current) {
				return { ok: false };
			}
			const recorded = await current.actions.acted('save', current.host);
			return { ok: recorded };
		},
		setVendor(vendorId: string, granted: boolean) {
			const current = surface.value;
			if (!current) {
				return;
			}
			const control = current.envelope?.controls.find(
				(c) =>
					(c.kind === 'operation-switch' || c.kind === 'objection-switch') &&
					(c.operation === vendorId || c.vendor === vendorId)
			);
			if (control && !control.disabled) {
				current.actions.toggle(control.id, granted);
			}
		},
		values,
		vendors,
	};
};

/** What `useConsentDraft()` returns. */
export type ConsentDraft = ReturnType<typeof useConsentDraft>;
