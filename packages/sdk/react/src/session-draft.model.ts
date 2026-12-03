/**
 * Session-backed `PreferenceDraft` for contract-2 policies kernels so
 * `useConsentDraft()`, `useVendorDraft()`, and `useConsentSaveAction()`
 * read real policy purposes, session gates, and declared services rather than
 * contract-1 `evaluationPolicy` / `explicitChoice` / `vendors` stubs.
 *
 * @internal
 */
import type {
	AllConsentNames,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	SaveResult,
	Unsubscribe,
} from '@inth/sdk/engine';
import { getKernelSession, onKernelSession } from '@inth/sdk/iab-support';
import type {
	PreferenceDraft,
	PreferenceDraftOptions,
	PreferenceDraftSaveInput,
	PreferenceDraftSaveOptions,
	PreferenceDraftState,
} from '@inth/sdk/preference-draft';
import {
	resolveSessionDeclaredVendors,
	resolveSessionVendorChoice,
} from '@inth/sdk/session';
import type { ConsentSession } from '@inth/sdk/session';

type Grants = Record<string, boolean>;

const CANONICAL_ORDER: readonly AllConsentNames[] = [
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

const OPTIONAL_SET = new Set<string>([
	'functionality',
	'experience',
	'measurement',
	'marketing',
]);

const DENIED_BASE: Readonly<ConsentState> = Object.freeze({
	experience: false,
	functionality: false,
	marketing: false,
	measurement: false,
	necessary: true,
});

const keep = <Value>(previous: Value, next: Value): Value =>
	JSON.stringify(previous) === JSON.stringify(next) ? previous : next;

const displayedOf = (
	session: ConsentSession | null,
	snapshot: ConsentSnapshot
): readonly AllConsentNames[] => {
	const found = new Set<AllConsentNames>(['necessary']);
	const envelope = session?.envelope;
	if (envelope !== undefined && envelope !== null) {
		for (const control of envelope.controls) {
			if (control.kind === 'purpose-switch' && control.disabled !== true) {
				const purpose = control.purposes?.[0];
				if (purpose && OPTIONAL_SET.has(purpose)) {
					found.add(purpose as AllConsentNames);
				}
			}
		}
	} else if (snapshot.policy?.operations) {
		for (const op of snapshot.policy.operations) {
			for (const purpose of op.purposes) {
				if (OPTIONAL_SET.has(purpose)) {
					found.add(purpose as AllConsentNames);
				}
			}
		}
	} else {
		for (const cat of snapshot.consentCategories ?? []) {
			if (OPTIONAL_SET.has(cat)) {
				found.add(cat);
			}
		}
	}
	return CANONICAL_ORDER.filter((cat) => found.has(cat));
};

const hasRecordedState = (session: ConsentSession | null): boolean => {
	if (!session) {
		return false;
	}
	const { state } = session;
	return (
		state.grants.length > 0 ||
		state.refusals.length > 0 ||
		state.objections.length > 0 ||
		state.rights.length > 0 ||
		state.signals.some((signal) => signal.liftedAt === undefined)
	);
};

const baselineValues = (
	session: ConsentSession | null,
	snapshot: ConsentSnapshot,
	displayed: readonly AllConsentNames[],
	defaults: Partial<ConsentState> | undefined
): ConsentState => {
	const recorded = hasRecordedState(session);
	const values: ConsentState = { ...DENIED_BASE };
	for (const cat of displayed) {
		if (cat === 'necessary') {
			values.necessary = true;
			continue;
		}
		const restrictions = snapshot.restrictions[cat];
		if (restrictions?.includes('gpc')) {
			values[cat] = false;
		} else if (!recorded && defaults?.[cat] !== undefined) {
			values[cat] = defaults[cat];
		} else {
			values[cat] = snapshot.effectivePermissions[cat] === true;
		}
	}
	return values;
};

const baselineVendors = (
	session: ConsentSession | null,
	snapshot: ConsentSnapshot
): { grants: Grants; surface: string; toggleable: Set<string> } => {
	const isIab =
		snapshot.policy?.adapters?.some((adapter) => adapter.kind === 'iab-tcf') ===
		true;
	if (isIab) {
		return { grants: {}, surface: '', toggleable: new Set() };
	}
	const declared = resolveSessionDeclaredVendors(session, snapshot);
	const choice = resolveSessionVendorChoice(session, snapshot);
	const denied = new Set(choice ? choice.denied : undefined);
	const grants: Grants = {};
	const toggleable = new Set<string>();
	for (const vendor of declared) {
		const canToggle = vendor.disabled !== true;
		const categoryAllowed =
			typeof vendor.category === 'string' &&
			snapshot.effectivePermissions[vendor.category as AllConsentNames] ===
				true;
		const granted =
			!canToggle ||
			(!denied.has(vendor.id) &&
				(!categoryAllowed || !session || session.has({ service: vendor.id })));
		Object.defineProperty(grants, vendor.id, {
			configurable: true,
			enumerable: true,
			value: granted,
			writable: true,
		});
		if (canToggle) {
			toggleable.add(vendor.id);
		}
	}
	const surface = JSON.stringify(
		declared.map((vendor) => [
			vendor.id,
			vendor.disabled === true,
			vendor.category,
		])
	);
	return { grants, surface, toggleable };
};

const pruneStaged = (
	staged: Map<AllConsentNames, boolean>,
	stagedVendors: Map<string, boolean>,
	baseline: ConsentState,
	displayed: readonly AllConsentNames[],
	seeded: Grants,
	toggleable: ReadonlySet<string>
): void => {
	for (const [cat, val] of staged) {
		if (baseline[cat] === val || !displayed.includes(cat)) {
			staged.delete(cat);
		}
	}
	for (const [id, val] of stagedVendors) {
		if (seeded[id] === val || !toggleable.has(id)) {
			stagedVendors.delete(id);
		}
	}
};

const overlayDraftValues = (
	baseline: ConsentState,
	staged: ReadonlyMap<AllConsentNames, boolean>,
	displayed: readonly AllConsentNames[],
	seeded: Grants,
	stagedVendors: ReadonlyMap<string, boolean>,
	toggleable: ReadonlySet<string>
): { values: ConsentState; vendors: Grants } => {
	const values: ConsentState = { ...baseline };
	for (const [cat, val] of staged) {
		if (displayed.includes(cat)) {
			values[cat] = val;
		}
	}
	const vendors: Grants = { ...seeded };
	for (const [id, val] of stagedVendors) {
		if (toggleable.has(id)) {
			Object.defineProperty(vendors, id, {
				configurable: true,
				enumerable: true,
				value: val,
				writable: true,
			});
		}
	}
	return { values, vendors };
};

/**
 * Create a session-backed `PreferenceDraft` over a contract-2 kernel.
 */
// oxlint-disable-next-line max-lines-per-function -- Single closure matching createPreferenceDraft's state model.
export const createSessionPreferenceDraft =
	function createSessionPreferenceDraft(
		kernel: ConsentKernel,
		options: PreferenceDraftOptions = {}
	): PreferenceDraft {
		let { defaults } = options;
		let shownDefaults = defaults;
		const staged = new Map<AllConsentNames, boolean>();
		const stagedVendors = new Map<string, boolean>();
		let seen = '';
		let derivedFrom: ConsentSnapshot | null = null;
		let derivedSession: ConsentSession | null = null;
		let baseline: ConsentState = { ...DENIED_BASE };
		let seeded: Grants = {};
		let toggleable = new Set<string>();
		const listeners = new Set<() => void>();
		let stopFollowing: Unsubscribe | null = null;

		const derive = (
			previous: PreferenceDraftState | null
		): PreferenceDraftState => {
			const snapshot = kernel.getSnapshot();
			const session = getKernelSession(kernel) as ConsentSession | null;
			derivedFrom = snapshot;
			derivedSession = session;
			const displayedCategories = displayedOf(session, snapshot);
			const isClean = () => staged.size === 0 && stagedVendors.size === 0;
			if (isClean()) {
				shownDefaults = defaults;
			}
			baseline = baselineValues(
				session,
				snapshot,
				displayedCategories,
				shownDefaults
			);
			const vendorInfo = baselineVendors(session, snapshot);
			({ grants: seeded, toggleable } = vendorInfo);

			pruneStaged(
				staged,
				stagedVendors,
				baseline,
				displayedCategories,
				seeded,
				toggleable
			);
			if (isClean() && shownDefaults !== defaults) {
				shownDefaults = defaults;
				baseline = baselineValues(
					session,
					snapshot,
					displayedCategories,
					shownDefaults
				);
			}

			const isDirty = !isClean();
			const policyKey =
				session?.view?.hashes.policy ?? snapshot.session?.policy ?? '';
			const review = [
				policyKey,
				displayedCategories.join(','),
				vendorInfo.surface,
			].join('|');
			if (!isDirty) {
				seen = review;
			}

			const { values, vendors } = overlayDraftValues(
				baseline,
				staged,
				displayedCategories,
				seeded,
				stagedVendors,
				toggleable
			);

			const isStale = isDirty && seen !== review;
			const hasEffectiveChanges =
				isDirty &&
				(displayedCategories.some((cat) => values[cat] !== baseline[cat]) ||
					[...toggleable].some((id) => vendors[id] !== seeded[id]));

			if (!previous) {
				return {
					displayedCategories,
					hasEffectiveChanges,
					isDirty,
					isStale,
					values,
					vendors,
				};
			}
			return keep(previous, {
				displayedCategories: keep(
					previous.displayedCategories,
					displayedCategories
				),
				hasEffectiveChanges,
				isDirty,
				isStale,
				values: keep(previous.values, values),
				vendors: keep(previous.vendors, vendors),
			});
		};

		let state = derive(null);

		const refresh = (): PreferenceDraftState => {
			const next = derive(state);
			if (next !== state) {
				state = next;
				for (const listener of [...listeners]) {
					listener();
				}
			}
			return state;
		};

		const current = (): PreferenceDraftState => {
			const session = getKernelSession(kernel) as ConsentSession | null;
			return derivedFrom === kernel.getSnapshot() && derivedSession === session
				? state
				: refresh();
		};

		const follow = (): void => {
			if (stopFollowing) {
				return;
			}
			let unsubSession: (() => void) | undefined;
			const attachSession = () => {
				unsubSession?.();
				const session = getKernelSession(kernel) as ConsentSession | null;
				unsubSession = session?.subscribe(() => {
					refresh();
				});
			};
			attachSession();
			const unsubBridge = onKernelSession(kernel, () => {
				attachSession();
				refresh();
			});
			const unsubKernel = kernel.subscribe(() => {
				refresh();
			});
			stopFollowing = () => {
				unsubSession?.();
				unsubBridge();
				unsubKernel();
			};
		};

		const toSaveInput = (
			categories?: readonly AllConsentNames[]
		): PreferenceDraftSaveInput | null => {
			const snap = current();
			if (snap.isStale) {
				return null;
			}
			const hasOptional = categories?.some((cat) => cat !== 'necessary');
			const allowed =
				hasOptional && categories
					? snap.displayedCategories.filter((cat) => categories.includes(cat))
					: snap.displayedCategories;
			const input: PreferenceDraftSaveInput = {};
			for (const cat of allowed) {
				if (cat !== 'necessary') {
					input[cat] = snap.values[cat];
				}
			}
			if (stagedVendors.size > 0) {
				const moved: Grants = {};
				for (const [id, val] of stagedVendors) {
					if (toggleable.has(id)) {
						Object.defineProperty(moved, id, {
							configurable: true,
							enumerable: true,
							value: val,
							writable: true,
						});
					}
				}
				if (Object.keys(moved).length > 0) {
					input.vendors = moved;
				}
			}
			return input;
		};

		return {
			acceptAll() {
				const snap = current();
				for (const cat of snap.displayedCategories) {
					if (cat !== 'necessary') {
						if (baseline[cat] === true) {
							staged.delete(cat);
						} else {
							staged.set(cat, true);
						}
					}
				}
				for (const id of toggleable) {
					if (seeded[id] === true) {
						stagedVendors.delete(id);
					} else {
						stagedVendors.set(id, true);
					}
				}
				refresh();
			},
			getState: current,
			kernel,
			rejectAll() {
				const snap = current();
				for (const cat of snap.displayedCategories) {
					if (cat !== 'necessary') {
						if (baseline[cat] === false) {
							staged.delete(cat);
						} else {
							staged.set(cat, false);
						}
					}
				}
				stagedVendors.clear();
				refresh();
			},
			reset() {
				staged.clear();
				stagedVendors.clear();
				refresh();
			},
			async save(
				saveOptions: PreferenceDraftSaveOptions = {}
			): Promise<SaveResult> {
				const context: {
					categories?: readonly AllConsentNames[];
					uiSource?: PreferenceDraftSaveOptions['uiSource'];
				} = {};
				if (saveOptions.categories) {
					context.categories = saveOptions.categories;
				}
				if (saveOptions.uiSource) {
					context.uiSource = saveOptions.uiSource;
				}
				if (saveOptions.input === 'all' || saveOptions.input === 'none') {
					staged.clear();
					stagedVendors.clear();
					refresh();
					const result = await kernel.commands.save(saveOptions.input, context);
					refresh();
					return result;
				}
				const payload = toSaveInput(saveOptions.categories);
				if (!payload) {
					return { ok: false };
				}
				const result = await kernel.commands.save(payload, context);
				refresh();
				return result;
			},
			set(category, value) {
				const snap = current();
				if (
					category === 'necessary' ||
					!snap.displayedCategories.includes(category)
				) {
					return;
				}
				if (baseline[category] === value) {
					staged.delete(category);
				} else {
					staged.set(category, value);
				}
				refresh();
			},
			setDefaults(next) {
				defaults = next;
				refresh();
			},
			setVendor(vendorId, granted) {
				current();
				if (!toggleable.has(vendorId)) {
					return;
				}
				if (seeded[vendorId] === granted) {
					stagedVendors.delete(vendorId);
				} else {
					stagedVendors.set(vendorId, granted);
				}
				refresh();
			},
			subscribe(listener) {
				listeners.add(listener);
				follow();
				return () => {
					listeners.delete(listener);
					if (listeners.size === 0 && stopFollowing) {
						stopFollowing();
						stopFollowing = null;
					}
				};
			},
			toSaveInput,
			update(patch) {
				const snap = current();
				for (const [key, value] of Object.entries(patch)) {
					const cat = key as AllConsentNames;
					if (
						value === undefined ||
						cat === 'necessary' ||
						!snap.displayedCategories.includes(cat)
					) {
						continue;
					}
					if (baseline[cat] === value) {
						staged.delete(cat);
					} else {
						staged.set(cat, value);
					}
				}
				refresh();
			},
		};
	};
