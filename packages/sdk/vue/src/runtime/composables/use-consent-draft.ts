import type {
	AllConsentNames,
	ConsentState,
	SaveResult,
} from '@inth/sdk/engine';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { computed, ref, watch } from 'vue';

import { useSessionSurface } from '../session-surface';
import { useConsentKernel } from './use-consent-kernel';

const CANONICAL_PURPOSES: readonly AllConsentNames[] = [
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

const purposeOf = (control: SurfaceControl): AllConsentNames | null =>
	control.kind === 'purpose-switch' && control.purposes?.length === 1
		? (control.purposes[0] as AllConsentNames)
		: null;

const isVendorSwitch = (control: SurfaceControl): boolean =>
	control.kind === 'operation-switch' || control.kind === 'objection-switch';

/**
 * Editable choices staged on the policies session's shared settings draft.
 *
 * Writes to `values` (including direct property writes via `v-model`) stage on
 * the session controller's draft; refused writes (such as turning `necessary`
 * off) snap back. `save()` commits staged changes (or `'all'` / `'none'`),
 * and `reset()` discards unsaved edits.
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
		const present = new Set<AllConsentNames>(['necessary']);
		for (const control of purposeSwitches.value) {
			const purpose = purposeOf(control);
			if (purpose) {
				present.add(purpose);
			}
		}
		return CANONICAL_PURPOSES.filter((category) => present.has(category));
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

	const readValues = (): Partial<ConsentState> => {
		const result: Partial<ConsentState> = { necessary: true };
		for (const control of purposeSwitches.value) {
			const purpose = purposeOf(control);
			if (purpose) {
				result[purpose] = rowChecked(control.id, control.value === true);
			}
		}
		return result;
	};

	const values = ref<Partial<ConsentState>>(readValues());
	const syncGuard = { active: false };

	const syncFromSurface = () => {
		const held = readValues();
		const current = values.value;
		const heldEntries = Object.entries(held);
		if (
			Object.keys(current).length === heldEntries.length &&
			heldEntries.every(
				([key, val]) => current[key as keyof ConsentState] === val
			)
		) {
			return;
		}
		syncGuard.active = true;
		values.value = held;
		syncGuard.active = false;
	};

	watch(
		() => surface.value,
		() => {
			syncFromSurface();
		},
		{ flush: 'sync' }
	);

	watch(
		values,
		(next) => {
			if (syncGuard.active) {
				return;
			}
			const current = surface.value;
			if (current) {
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
			}
			// Any refused write (such as `necessary = false` or an undisplayed
			// category) snaps back to what the draft holds.
			syncFromSurface();
		},
		{ deep: true, flush: 'sync' }
	);

	const vendors = computed<Record<string, boolean>>(() => {
		const out: Record<string, boolean> = {};
		for (const control of surface.value?.envelope?.controls ?? []) {
			if (!isVendorSwitch(control)) {
				continue;
			}
			const checked = rowChecked(control.id, control.value === true);
			if (control.operation) {
				out[control.operation] = checked;
			}
			if (control.vendor && !(control.vendor in out)) {
				out[control.vendor] = checked;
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
			syncFromSurface();
		},
		async save(options?: { input?: 'all' | 'none' }): Promise<SaveResult> {
			const current = surface.value;
			if (options?.input === 'all' || options?.input === 'none') {
				const result = await kernel.commands.save(options.input);
				syncFromSurface();
				return result;
			}
			if (!current) {
				return { ok: false };
			}
			const recorded = await current.actions.acted('save', current.host);
			syncFromSurface();
			return { ok: recorded };
		},
		setVendor(vendorId: string, granted: boolean) {
			const current = surface.value;
			if (!current) {
				return;
			}
			const control = current.envelope?.controls.find(
				(c) =>
					isVendorSwitch(c) &&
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
