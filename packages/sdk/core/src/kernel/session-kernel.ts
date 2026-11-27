/**
 * The contract-2 kernel (impl/sdk.md §3.2): the `ConsentKernel` shape over
 * a consent session, so framework adapters keep working. Its snapshot
 * carries the session's policy, view and gates; the contract-1 fields are
 * derived from them (`session-snapshot.model.ts`).
 *
 * Its static graph holds none of the rule evaluator. Like
 * `createConsentKernel`, construction has no side effects: the session,
 * which reads storage and listens to other tabs, is created by
 * `commands.init()`.
 */
import type { Control } from '@inth/policy-packs/envelope';
import { migratedDenial } from '@inth/policy-packs/gate';
import { restrictionCovers } from '@inth/policy-packs/state';
import type { OperationKey, Purpose } from '@inth/policy-packs/types';
import { isPurpose, syntheticKey } from '@inth/policy-packs/vocabulary';
import { isV3AgeRange } from '@inth/sdk-schema/v3';

import type {
	ConsentSnapshot,
	ConsentState,
	HydrationRecords,
	InitResult,
	KernelActiveUI,
	KernelConfig,
	KernelPrivacySignals,
	KernelTranslations,
	OptInResult,
	OptOutRecord,
	OptOutResult,
	RecordIssue,
	SaveResult,
	SaveUISource,
	SiteAge,
	TranslationsResponse,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { EMPTY_OPT_OUT_RECEIPT_DATA } from '../libs/opt-out-state.model';
import { pendingBootSnapshot } from '../runtime/pending-snapshot';
import { registerContractTwoHas } from '../session/contract-two-has';
import {
	seedSessionExperiment,
	validateSessionExperiment,
} from '../session/experiment';
import { normalizeSessionExternalPermissions } from '../session/external';
import { gateHas } from '../session/gate-has';
import type { V3OptOutRecord, V3Records } from '../session/legacy-import.model';
import type {
	ConsentSession,
	ConsentSessionOptions,
	PressOptions,
	PressResult,
	SessionView,
} from '../session/session';
import { createConsentSession } from '../session/session';
import { registerSessionKernel } from '../session/session-kernel-bridge';
import { readGpc } from '../session/signals/gpc';
import { registerContractTwoTap } from '../surface-actions/contract-two-tap';
import { contractTwoTapApplies } from '../surface-actions/contract-two-tap-applies';
import type { BrowserConsentRecords } from './account-layer';
import { createDispatcher, createListenerSet } from './create-dispatcher';
import { createEventBus } from './create-event-bus';
import type { InternalKernel } from './kernel-internals.model';
import {
	nextSessionSnapshot,
	sessionSnapshotChanged,
} from './session-snapshot.model';

export interface SessionKernelConfig extends KernelConfig {
	/** The session's options (`contract: 2` is implied). */
	session: Omit<ConsentSessionOptions, 'contract'>;
}

/** @internal */
export interface SessionKernelSeams {
	createSession?: (options: ConsentSessionOptions) => ConsentSession;
}

/** A session keeps no contract-1 browser records apart from an account layer. */
const EMPTY_BROWSER_RECORDS: BrowserConsentRecords = Object.freeze({
	choice: null,
	optOut: null,
	vendorChoice: null,
});

const noopSubscribe = (): (() => void) => () => undefined;

const privacySignalsOf = function privacySignalsOf(
	detected: boolean,
	override: boolean | undefined
): KernelPrivacySignals {
	return Object.freeze({
		gpc: Object.freeze({ active: override ?? detected, detected, override }),
	});
};

const sourceOf = function sourceOf(
	ui: SaveUISource | undefined
): NonNullable<PressOptions['source']> {
	return ui === 'banner' || ui === 'dialog' || ui === 'widget'
		? ui
		: 'custom-ui';
};

const sortedCategories = (
	categories: readonly AllConsentNames[]
): AllConsentNames[] | null =>
	categories.length > 0 ? [...new Set(categories)].sort() : null;

const sameCategories = (
	left: readonly AllConsentNames[] | null,
	right: readonly AllConsentNames[] | null
): boolean =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.length === right.length &&
		left.every((category, index) => category === right[index]));

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const mergeTranslationObjects = (
	base: Record<string, unknown>,
	override: Record<string, unknown>
): Record<string, unknown> => {
	const merged: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(override)) {
		if (value === undefined) {
			continue;
		}
		const current = merged[key];
		merged[key] =
			isPlainObject(current) && isPlainObject(value)
				? mergeTranslationObjects(current, value)
				: value;
	}
	return merged;
};

const readSlotText = (
	slots: unknown,
	key: string
): string | undefined => {
	if (Array.isArray(slots)) {
		for (const entry of slots) {
			if (
				Array.isArray(entry) &&
				entry[0] === key &&
				typeof entry[1] === 'string'
			) {
				return entry[1];
			}
		}
		return undefined;
	}
	if (isPlainObject(slots)) {
		const entry = slots[key];
		if (typeof entry === 'string') {
			return entry;
		}
		if (
			isPlainObject(entry) &&
			typeof (entry as { text?: unknown }).text === 'string'
		) {
			return (entry as { text: string }).text;
		}
	}
	return undefined;
};

type WordingLike = {
	readonly language?: string;
	readonly slots?: unknown;
} | null;

const wordingToTranslations = (
	wording: WordingLike
): Record<string, unknown> => {
	const slots = wording?.slots;
	if (!slots) {
		return {};
	}
	const out: Record<string, unknown> = {};
	const setPath = (
		section: string,
		field: string,
		value: string | undefined
	) => {
		if (value === undefined) {
			return;
		}
		const bucket = (out[section] as Record<string, unknown> | undefined) ?? {};
		bucket[field] = value;
		out[section] = bucket;
	};
	setPath('cookieBanner', 'title', readSlotText(slots, 'firstLayer.title'));
	setPath(
		'cookieBanner',
		'description',
		readSlotText(slots, 'firstLayer.body')
	);
	setPath('consentManagerDialog', 'title', readSlotText(slots, 'dialog.title'));
	setPath(
		'consentManagerDialog',
		'description',
		readSlotText(slots, 'dialog.intro')
	);
	setPath('common', 'acceptAll', readSlotText(slots, 'control.accept-all'));
	setPath('common', 'rejectAll', readSlotText(slots, 'control.reject-all'));
	setPath('common', 'customize', readSlotText(slots, 'control.settings-link'));
	setPath('common', 'save', readSlotText(slots, 'control.save'));
	setPath('common', 'close', readSlotText(slots, 'control.close'));
	const necessaryTitle = readSlotText(slots, 'necessary.title');
	const necessaryDesc = readSlotText(slots, 'necessary.description');
	if (necessaryTitle !== undefined || necessaryDesc !== undefined) {
		const necessary: Record<string, unknown> = {};
		if (necessaryTitle !== undefined) {
			necessary.title = necessaryTitle;
		}
		if (necessaryDesc !== undefined) {
			necessary.description = necessaryDesc;
		}
		out.consentTypes = { necessary };
	}
	return out;
};

const normalizeLanguageKey = (language: string): string =>
	language.trim().toLowerCase().split('-')[0] ?? language;

const findTranslationOverride = (
	overrides: KernelConfig['translationOverrides'],
	language: string
): Record<string, unknown> | undefined => {
	if (!overrides) {
		return undefined;
	}
	const exact = overrides[language];
	if (isPlainObject(exact)) {
		return exact;
	}
	const base = normalizeLanguageKey(language);
	const byBase = overrides[base];
	return isPlainObject(byBase) ? byBase : undefined;
};

const buildSessionTranslations = (input: {
	baseInitial?: KernelTranslations;
	explicitInitialLanguage: string | undefined;
	overrideLanguage: string | undefined;
	translationOverrides: KernelConfig['translationOverrides'];
	wording: WordingLike;
}): KernelTranslations | null => {
	const {
		baseInitial,
		explicitInitialLanguage,
		overrideLanguage,
		translationOverrides,
		wording,
	} = input;
	const language =
		overrideLanguage ??
		explicitInitialLanguage ??
		wording?.language ??
		baseInitial?.language;
	if (!language) {
		return null;
	}
	const baseFromInitial =
		baseInitial &&
		normalizeLanguageKey(baseInitial.language) ===
			normalizeLanguageKey(language) &&
		isPlainObject(baseInitial.translations)
			? (baseInitial.translations as unknown as Record<string, unknown>)
			: {};
	const baseFromWording =
		wording?.language &&
		normalizeLanguageKey(wording.language) === normalizeLanguageKey(language)
			? wordingToTranslations(wording)
			: {};
	const appOverride = findTranslationOverride(translationOverrides, language);
	const combined = mergeTranslationObjects(
		mergeTranslationObjects(baseFromInitial, baseFromWording),
		appOverride ?? {}
	);
	return Object.freeze({
		language,
		translations: combined as unknown as TranslationsResponse,
	});
};

const createSessionTranslationTracker = (config: SessionKernelConfig) => {
	const { initialTranslations, translationOverrides } = config;
	const explicitInitialLanguage = initialTranslations?.language;
	let lastWording: WordingLike = null;
	let lastTranslationLanguage: string | undefined = explicitInitialLanguage;
	return {
		initial: buildSessionTranslations({
			baseInitial: initialTranslations,
			explicitInitialLanguage,
			overrideLanguage: config.initialOverrides?.language,
			translationOverrides,
			wording: null,
		}),
		patch(
			currentPatch: NonNullable<Parameters<typeof nextSessionSnapshot>[2]>,
			currentWording: WordingLike,
			snapshotLanguage: string | undefined
		): NonNullable<Parameters<typeof nextSessionSnapshot>[2]> {
			if (currentPatch.translations !== undefined) {
				return currentPatch;
			}
			const overrideLanguage =
				currentPatch.overrides?.language ?? snapshotLanguage;
			const nextLanguage =
				overrideLanguage ?? explicitInitialLanguage ?? currentWording?.language;
			if (
				currentWording === lastWording &&
				nextLanguage === lastTranslationLanguage
			) {
				return currentPatch;
			}
			lastWording = currentWording;
			lastTranslationLanguage = nextLanguage;
			const nextTranslations = buildSessionTranslations({
				baseInitial: currentWording ? undefined : initialTranslations,
				explicitInitialLanguage,
				overrideLanguage,
				translationOverrides,
				wording: currentWording,
			});
			return nextTranslations === null
				? currentPatch
				: { ...currentPatch, translations: nextTranslations };
		},
	};
};

/** The records a contract-2 kernel hydrates may also hold a v3 opt-out record (§3.8). */
type SessionHydrationRecords = HydrationRecords & {
	optOut?: V3OptOutRecord | null;
};

/** Internal kernel returned by {@link createSessionKernel}. @internal */
export interface SessionInternalKernel extends InternalKernel {
	getSession: () => ConsentSession | null;
}

/** Whether the page starts with a Global Privacy Control signal, from the browser or the server's first paint. */
const initialGpc = (config: SessionKernelConfig): boolean =>
	config.initialPrivacySignals?.gpc === true ||
	config.initialFirstPaint?.gpc === true;

/**
 * Create a contract-2 kernel. Pure: no I/O until `commands.init()`.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure keeps the kernel's state private, as `createKernel` does.
export const createSessionKernel = function createSessionKernel(
	config: SessionKernelConfig,
	seams: SessionKernelSeams = {}
): SessionInternalKernel {
	registerContractTwoHas(gateHas);
	registerContractTwoTap(contractTwoTapApplies);
	if (config.session.experiment !== undefined) {
		validateSessionExperiment(config.session.experiment);
	}
	const seededExperiment =
		config.session.experiment === undefined
			? null
			: seedSessionExperiment(
					config.session.experiment,
					config.session.initialExperiment ?? config.initialExperiment
				);
	const createSession = seams.createSession ?? createConsentSession;
	const dispatcher = createDispatcher();
	const listeners = createListenerSet<ConsentSnapshot>();
	const eventBus = createEventBus(dispatcher);
	const codeServices = config.session.codeServices ?? null;

	let privacySignals = privacySignalsOf(
		initialGpc(config),
		config.initialOverrides?.gpc
	);
	let externalPermissions: Readonly<ConsentState> | undefined =
		config.initialExternalPermissions === undefined
			? undefined
			: normalizeSessionExternalPermissions(config.initialExternalPermissions);
	const hasPolicyBackend = Boolean(
		config.session.backendURL ||
		config.session.transport ||
		config.session.policy
	);
	let session: ConsentSession | null = null;
	let view: SessionView | null = null;
	let activeUI: KernelActiveUI | undefined;
	let starting: Promise<void> | null = null;
	let unsubscribeSession: (() => void) | null = null;
	let provisionalSubject: string | null = null;
	/** An age set before `init()` created the session. */
	let pendingAge: SiteAge | undefined;
	/** v3 records hydrated before `init()` created the session, which imports them (§3.8). */
	const pendingV3: V3Records = {};
	/** A recorded subject id hydrated or set before `init()` created the session. */
	let pendingSubjectId: string | undefined;
	/**
	 * Identity token queued before `init()` created the session: `undefined`
	 * keeps `config.session.identityToken`, `null` stays on device scope, and a
	 * non-empty string starts the session signed in.
	 */
	let pendingIdentityToken: string | null | undefined =
		config.initialUser === undefined
			? undefined
			: config.initialUser.identityToken || null;
	let disposed = false;
	let commandsUnconfigured = false;
	let now = config.now ?? Date.now();
	const translationTracker = createSessionTranslationTracker(config);
	const revocationListeners = new Set<
		(flushing: Promise<void> | null) => void
	>();

	const input = () => ({
		activeUI,
		codeServices,
		externalPermissions,
		firstPaint: config.initialFirstPaint,
		hasPolicyBackend,
		now,
		privacySignals,
		session,
		view,
	});
	const boot = pendingBootSnapshot({
		consentCategories: [
			...(config.consentCategories ?? []),
			...(config.inferredConsentCategories ?? []),
		],
		gpc: privacySignals.gpc.detected,
		overrides: config.initialOverrides,
	});
	let snapshot: ConsentSnapshot = Object.freeze({
		...nextSessionSnapshot(boot, input(), {
			experiment: seededExperiment,
			experimentPending:
				config.session.experiment !== undefined && seededExperiment === null,
			translations: translationTracker.initial,
			user: config.initialUser ? { ...config.initialUser } : null,
		}),
		revision: 0,
	});
	const translationsForLanguage = (
		code: string
	): ConsentSnapshot['translations'] => {
		const overrides = config.translationOverrides;
		if (!overrides) {
			return snapshot.translations
				? { ...snapshot.translations, language: code }
				: null;
		}
		const primary = code.split('-')[0] ?? code;
		const selected = overrides[code] ?? overrides[primary] ?? overrides.en;
		return {
			language: code,
			translations: (selected ?? {}) as NonNullable<
				ConsentSnapshot['translations']
			>['translations'],
		};
	};
	const serverSnapshot = snapshot;
	let bannerShown = false;
	const commit = function commit(
		patch: Parameters<typeof nextSessionSnapshot>[2] = {}
	): void {
		const previous = snapshot;
		const next = nextSessionSnapshot(
			snapshot,
			input(),
			translationTracker.patch(
				patch,
				(session?.view?.wording ?? null) as WordingLike,
				snapshot.overrides.language
			)
		);
		if (sessionSnapshotChanged(snapshot, next)) {
			snapshot = next;
			dispatcher.deliver(listeners, snapshot);
			if (previous.effectivePermissions !== next.effectivePermissions) {
				eventBus.emit({
					previous: previous.effectivePermissions,
					snapshot: next,
					type: 'permissions:changed',
				});
			}
			let shownSurface: 'banner' | 'dialog' | null = null;
			if (
				!bannerShown &&
				previous.activeUI !== 'banner' &&
				next.activeUI === 'banner'
			) {
				shownSurface = 'banner';
				bannerShown = true;
			} else if (previous.activeUI !== 'dialog' && next.activeUI === 'dialog') {
				shownSurface = 'dialog';
			}
			if (shownSurface !== null) {
				const shownEvent: Extract<
					Parameters<typeof eventBus.emit>[0],
					{ type: 'surface:shown' }
				> = {
					shownAt:
						config.now !== undefined && config.now > 0
							? config.now
							: Date.now(),
					snapshot: next,
					surface: shownSurface,
					type: 'surface:shown',
				};
				if (next.experiment) {
					shownEvent.experiment = next.experiment;
				}
				eventBus.emit(shownEvent);
			}
		}
	};

	/** Gates read the signal again before the flag is published, so both change in one snapshot. */
	const observeSignals = function observeSignals(): void {
		if (session) {
			session.observeSignals();
		} else {
			commit();
		}
	};

	const purposeSwitches = (current: ConsentSession | null = session) =>
		(current?.envelope?.controls ?? []).filter(
			(c) =>
				c.kind === 'purpose-switch' &&
				c.purposes?.length === 1 &&
				c.disabled !== true
		);

	const hasOperation = (current: ConsentSession, op: OperationKey): boolean => {
		const slash = op.indexOf('/');
		if (slash !== -1) {
			return current.has({
				operation: op.slice(slash + 1),
				service: op.slice(0, slash),
			});
		}
		return current.has({ service: op });
	};

	/** Resolve a vendor key against offered enabled switches by operation key or vendor id. */
	const resolveVendorControls = (
		current: ConsentSession,
		vendorKey: string
	):
		| { ok: true; controls: Control[]; operation: OperationKey }
		| { ok: false; code: RecordIssue['code']; message: string } => {
		const enabled = (current.envelope?.controls ?? []).filter(
			(c) =>
				(c.kind === 'operation-switch' || c.kind === 'objection-switch') &&
				c.disabled !== true &&
				c.operation !== undefined
		);
		const seen = new Set<string>();
		const matched: Control[] = [];
		for (const control of enabled) {
			if (
				(control.operation === vendorKey || control.vendor === vendorKey) &&
				!seen.has(control.id)
			) {
				seen.add(control.id);
				matched.push(control);
			}
		}
		if (matched.length === 0) {
			return {
				code: 'out-of-scope',
				message: `Cannot save decision for vendor "${vendorKey}": the active policy has no individual control for it.`,
				ok: false,
			};
		}
		const operations = [
			...new Set(
				matched
					.map((c) => c.operation)
					.filter((op): op is OperationKey => op !== undefined)
			),
		];
		const [onlyOperation] = operations;
		if (!onlyOperation || operations.length > 1) {
			return {
				code: 'invalid-value',
				message: `Cannot save decision for vendor "${vendorKey}": ambiguous across multiple controls (${operations.join(', ')}).`,
				ok: false,
			};
		}
		return { controls: matched, ok: true, operation: onlyOperation };
	};

	/** Stages purpose values on the envelope's purpose switches. */
	const stage = function stage(values: Partial<ConsentState>): void {
		const switches = purposeSwitches();
		for (const [purpose, value] of Object.entries(values)) {
			if (!isPurpose(purpose) || typeof value !== 'boolean') {
				continue;
			}
			const control = switches.find((c) => c.purposes?.[0] === purpose);
			if (control) {
				session?.set(control.id, value);
			}
		}
	};

	type PlannedSave =
		| {
				ok: true;
				draft: Map<string, boolean>;
				overlappingObjectOff: Control[];
				expectedPurposes: Map<Purpose, boolean>;
				expectedVendors: Map<
					string,
					{ operation: OperationKey; value: boolean }
				>;
				deniedOperations: Set<OperationKey>;
		  }
		| { ok: false; error: Error; issues: RecordIssue[] };

	/**
	 * Validate and translate purpose and vendor decisions into a save plan
	 * before anything is staged. Fails atomically with issues naming every key
	 * that cannot take effect.
	 */
	// oxlint-disable-next-line complexity, max-lines-per-function -- Validates purposes, vendors, conflicts and objection ordering atomically.
	const planSaveDraft = function planSaveDraft(
		current: ConsentSession,
		values: Partial<ConsentState> | undefined,
		vendors: Readonly<Record<string, boolean>> | undefined
	): PlannedSave {
		const issues: RecordIssue[] = [];
		const messages: string[] = [];
		const draft = new Map<string, boolean>();
		const expectedPurposes = new Map<Purpose, boolean>();
		const expectedVendors = new Map<
			string,
			{ operation: OperationKey; value: boolean }
		>();
		const deniedOperations = new Set<OperationKey>();
		const refusedPurposes = new Set<Purpose>();
		const grantedPurposes = new Set<Purpose>();
		const { policy } = current;

		if (values) {
			const switches = purposeSwitches(current);
			for (const [key, value] of Object.entries(values)) {
				if (key === 'vendors' || value === undefined) {
					continue;
				}
				if (typeof value !== 'boolean') {
					issues.push({ code: 'invalid-boolean', path: key });
					messages.push(`Invalid boolean for purpose "${key}".`);
					continue;
				}
				if (!isPurpose(key)) {
					issues.push({ code: 'unknown-key', path: key });
					messages.push(`Unknown purpose "${key}".`);
					continue;
				}
				if (key === 'necessary') {
					if (value && current.has('necessary')) {
						expectedPurposes.set('necessary', true);
						continue;
					}
					issues.push({ code: 'out-of-scope', path: 'necessary' });
					messages.push('Cannot turn off strictly necessary purpose.');
					continue;
				}
				const control = switches.find((c) => c.purposes?.[0] === key);
				if (!control) {
					issues.push({ code: 'out-of-scope', path: key });
					messages.push(
						`Cannot save decision for purpose "${key}": the active policy has no enabled switch for it.`
					);
					continue;
				}
				draft.set(control.id, value);
				expectedPurposes.set(key, value);
				if (value) {
					grantedPurposes.add(key);
				} else {
					refusedPurposes.add(key);
				}
			}
		}

		const vendorControlTargets = new Map<
			string,
			{ control: Control; value: boolean; vendorKey: string }
		>();
		const objectionOffControls: Control[] = [];
		const expandingVendorOps: OperationKey[] = [];

		if (vendors) {
			for (const [vendorKey, value] of Object.entries(vendors)) {
				if (value === undefined) {
					continue;
				}
				if (typeof value !== 'boolean') {
					issues.push({
						code: 'invalid-boolean',
						path: `vendors.${vendorKey}`,
					});
					messages.push(`Invalid boolean for vendor "${vendorKey}".`);
					continue;
				}
				const resolved = resolveVendorControls(current, vendorKey);
				if (!resolved.ok) {
					issues.push({ code: resolved.code, path: `vendors.${vendorKey}` });
					messages.push(resolved.message);
					continue;
				}
				let blockedByPurpose = false;
				if (value) {
					for (const control of resolved.controls) {
						const { operation } = control;
						if (control.kind !== 'operation-switch' || !operation) {
							continue;
						}
						const covered = [...refusedPurposes].some((p) =>
							policy
								? restrictionCovers(policy, syntheticKey(p), operation)
								: control.purposes?.includes(p) === true
						);
						if (covered) {
							blockedByPurpose = true;
							break;
						}
					}
				}
				if (blockedByPurpose) {
					issues.push({ code: 'invalid-value', path: `vendors.${vendorKey}` });
					messages.push(
						`Cannot grant vendor "${vendorKey}" while its purpose is refused in the same save.`
					);
					continue;
				}
				let conflict = false;
				for (const control of resolved.controls) {
					const existing = vendorControlTargets.get(control.id);
					if (existing && existing.value !== value) {
						conflict = true;
						break;
					}
				}
				if (conflict) {
					issues.push({ code: 'invalid-value', path: `vendors.${vendorKey}` });
					messages.push(`Conflicting decisions for vendor "${vendorKey}".`);
					continue;
				}
				expectedVendors.set(vendorKey, {
					operation: resolved.operation,
					value,
				});
				if (!value) {
					deniedOperations.add(resolved.operation);
				}
				for (const control of resolved.controls) {
					vendorControlTargets.set(control.id, { control, value, vendorKey });
					draft.set(control.id, value);
					if (control.kind === 'objection-switch' && !value) {
						objectionOffControls.push(control);
					}
					if (
						control.kind === 'operation-switch' &&
						value &&
						control.operation
					) {
						expandingVendorOps.push(control.operation);
					}
				}
			}
		}

		if (issues.length > 0) {
			return {
				error: new Error(messages.join(' ')),
				issues,
				ok: false,
			};
		}

		// Order an objection before an overlapping grant of the same purpose so
		// the grant sees the objection in `observed.pending` / revision instead
		// of failing locally with `revision-conflict`. Keep non-overlapping work
		// in one request.
		const overlappingObjectOff: Control[] = [];
		if (policy && objectionOffControls.length > 0) {
			const expandingTargets: OperationKey[] = [
				...[...grantedPurposes].map((p) => syntheticKey(p)),
				...expandingVendorOps,
			];
			for (const control of objectionOffControls) {
				const { operation } = control;
				if (
					operation === undefined ||
					control.value === false ||
					expandingTargets.length === 0
				) {
					continue;
				}
				const overlaps = expandingTargets.some((target) =>
					restrictionCovers(policy, operation, target)
				);
				if (overlaps) {
					overlappingObjectOff.push(control);
					draft.delete(control.id);
				}
			}
		}

		return {
			deniedOperations,
			draft,
			expectedPurposes,
			expectedVendors,
			ok: true,
			overlappingObjectOff,
		};
	};

	/**
	 * `save('all' | 'none')`: the first layer's accept-all or reject-all
	 * while it shows, else every enabled purpose switch on or off using its
	 * own draft (never the session's shared draft). Fails when there are no
	 * switches at all.
	 */
	const saveAll = function saveAll(
		current: ConsentSession,
		value: boolean,
		options: PressOptions
	): Promise<PressResult> {
		const kind = value ? 'accept-all' : 'reject-all';
		const control = current.envelope?.controls.find(
			(c) => c.kind === kind && c.disabled !== true
		);
		if (control) {
			return current.press(control.id, options);
		}
		const switches = purposeSwitches(current);
		if (switches.length === 0) {
			return Promise.resolve({ ok: false, reason: 'not-in-envelope' });
		}
		const draft = new Map<string, boolean>();
		for (const c of switches) {
			draft.set(c.id, value);
		}
		return current.save({ ...options, draft });
	};

	let notifySessionCreated: ((created: ConsentSession) => void) | null = null;
	const ensureSession = function ensureSession(): ConsentSession {
		if (session) {
			return session;
		}
		if (config.initialPrivacySignals?.gpc === undefined && readGpc()) {
			privacySignals = privacySignalsOf(true, privacySignals.gpc.override);
		}
		const sessionConfig: ConsentSessionOptions = {
			...config.session,
			age: pendingAge ?? config.session.age,
			contract: 2,
			identityToken:
				pendingIdentityToken === undefined
					? config.session.identityToken
					: pendingIdentityToken,
			initialExperiment:
				config.session.initialExperiment ??
				config.initialExperiment ??
				seededExperiment,
			language: config.session.language ?? config.initialOverrides?.language,
			onDiagnostic: (code, detail) => {
				config.session.onDiagnostic?.(code, detail);
				if (disposed) {
					return;
				}
				if (code === 'act-rejected') {
					if (commandsUnconfigured) {
						return;
					}
					const reason =
						typeof (detail as { code?: unknown } | undefined)?.code === 'string'
							? (detail as { code: string }).code
							: 'rejected';
					eventBus.emit({
						command: 'save',
						error: new Error(`Consent command rejected: ${reason}`),
						type: 'command:error',
					});
				} else if (code === 'act-undelivered') {
					const reason =
						typeof (detail as { reason?: unknown } | undefined)?.reason ===
						'string'
							? (detail as { reason: string }).reason
							: 'undelivered';
					eventBus.emit({
						command: 'save',
						error: new Error(`Consent command undelivered: ${reason}`),
						type: 'command:error',
					});
				} else if (code === 'revocation-not-durable') {
					eventBus.emit({
						command: 'save',
						error: new Error(
							'Consent revocation could not be stored locally or delivered to the server.'
						),
						type: 'command:error',
					});
				} else if (
					code === 'policies-not-configured' &&
					(detail as { route?: unknown } | undefined)?.route === 'commands'
				) {
					commandsUnconfigured = true;
					const message =
						typeof (detail as { message?: unknown } | undefined)?.message ===
						'string'
							? (detail as { message: string }).message
							: 'policies-not-configured';
					eventBus.emit({
						command: 'save',
						error: new Error(message),
						type: 'command:error',
					});
				}
			},
			onRevocation: (flushing) => {
				config.session.onRevocation?.(flushing);
				if (disposed) {
					return;
				}
				commit();
				for (const listener of revocationListeners) {
					listener(flushing);
				}
			},
			readGpc: config.session.readGpc ?? (() => privacySignals.gpc.active),
			subjectId: pendingSubjectId ?? config.session.subjectId,
			v3: { ...config.session.v3, ...pendingV3 },
		};
		if (externalPermissions !== undefined) {
			sessionConfig.externalPermissions = externalPermissions;
		}
		const created = createSession(sessionConfig);
		session = created;
		unsubscribeSession = created.subscribe((next) => {
			// An open dialog survives the first layer arriving after `/init`, and
			// a notice being delivered behind it. A choice answered from the
			// dialog still closes it.
			const keepsDialog =
				activeUI === 'dialog' &&
				(view === null ||
					(view.firstLayer === 'notice' && next.firstLayer === 'none'));
			if (
				next.firstLayer !== view?.firstLayer &&
				!keepsDialog
			) {
				activeUI = undefined;
			}
			view = next;
			now = Date.now();
			commit();
		});
		commit({
			experiment: created.experiment,
			experimentPending: false,
		});
		notifySessionCreated?.(created);
		return created;
	};

	const init = async function init(): Promise<InitResult> {
		if (disposed) {
			return { error: new Error('The kernel was disposed'), ok: false };
		}
		if (externalPermissions !== undefined && !hasPolicyBackend) {
			commit();
			eventBus.emit({ snapshot, type: 'init:applied' });
			return { ok: true };
		}
		if (
			!seams.createSession &&
			!config.session.backendURL &&
			!config.session.transport &&
			!config.session.policy
		) {
			const error = new Error(
				'Inth: `projectUrl` is required for a policies session.'
			);
			eventBus.emit({ command: 'init', error, type: 'command:error' });
			return { error, ok: false };
		}
		const current = ensureSession();
		let run = starting;
		if (run === null) {
			let attempt: Promise<void> | null = null;
			attempt = (async () => {
				try {
					await current.start();
				} finally {
					if (starting === attempt && current.status === 'failed') {
						starting = null;
					}
				}
				if (disposed) {
					return;
				}
				now = Date.now();
				commit();
				if (current.status === 'failed') {
					eventBus.emit({
						command: 'init',
						error: new Error('Consent init failed'),
						type: 'command:error',
					});
				} else {
					eventBus.emit({ snapshot, type: 'init:applied' });
				}
			})();
			starting = attempt;
			run = attempt;
		}
		await run;
		now = Date.now();
		commit();
		return current.status === 'failed'
			? { error: new Error('Consent init failed'), ok: false }
			: { ok: true };
	};

	const flushQuietly = async function flushQuietly(): Promise<void> {
		try {
			await session?.flush();
		} catch {
			// The session retries a failed batch with backoff.
		}
	};

	/** The envelope's right links, with the rights each still offers or holds. */
	const rightLinks = () =>
		session?.envelope?.controls.filter((c) => c.kind === 'right-link') ?? [];

	/**
	 * `optOut()` under contract 2: exercise every right a right link offers
	 * and the person has not exercised yet. The session's restrictions are
	 * the record; the returned one names no rights, as a local record does
	 * before the backend answers.
	 */
	const optOutAll = async function optOutAll(context: {
		uiSource?: SaveUISource;
		actionAt?: number;
	}): Promise<OptOutResult> {
		if (externalPermissions !== undefined) {
			throw new Error(
				'Consent is owned by an external CMP. Save through that provider.'
			);
		}
		const links = rightLinks();
		if (!session || links.length === 0) {
			return { ok: false, reason: 'not-available' };
		}
		const options: PressOptions = {
			actionAt: context.actionAt,
			source: sourceOf(context.uiSource ?? snapshot.activeUI),
		};
		let changed = false;
		for (const link of links) {
			for (const right of link.rights ?? []) {
				if (link.exercised?.includes(right) || link.disabled === true) {
					continue;
				}
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(link.id, { ...options, right });
				changed ||= result.ok && result.acts.length > 0;
			}
		}
		commit();
		const optOut: OptOutRecord = {
			heldBy: 'device',
			method: 'button',
			recordedAt: context.actionAt ?? Date.now(),
			rights: [],
		};
		return { changed, ok: true, optOut };
	};

	/**
	 * `optIn()` under contract 2: lift every exercised right. The caller has
	 * shown the opt-in confirmation (the two-step lift's second step), so a
	 * lift that asks for confirmation is confirmed here.
	 */
	const optInAll = async function optInAll(context: {
		uiSource?: SaveUISource;
		actionAt?: number;
	}): Promise<OptInResult> {
		if (externalPermissions !== undefined) {
			throw new Error(
				'Consent is owned by an external CMP. Save through that provider.'
			);
		}
		const held = rightLinks().filter((c) => (c.exercised?.length ?? 0) > 0);
		if (!session || held.length === 0) {
			return { ok: false, reason: 'not-opted-out' };
		}
		if (held.some((c) => c.lockReason === 'signal-active')) {
			return { ok: false, reason: 'gpc-active' };
		}
		const options: PressOptions = {
			actionAt: context.actionAt,
			source: sourceOf(context.uiSource ?? snapshot.activeUI),
		};
		for (const link of held) {
			for (const right of link.exercised ?? []) {
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(link.id, {
					...options,
					lift: true,
					right,
				});
				if (result.ok && result.confirmationRequired) {
					// oxlint-disable-next-line no-await-in-loop -- Step 2 follows step 1.
					await session.confirm(result.confirmationRequired.requestId, options);
				}
			}
		}
		commit();
		return rightLinks().some((c) => (c.exercised?.length ?? 0) > 0)
			? { ok: false, reason: 'held-by-account' }
			: { ok: true, optOut: null };
	};

	const localRefusalReason = (result: PressResult): string | null => {
		if (!result.ok) {
			return result.reason ?? 'unknown';
		}
		for (const act of result.acts) {
			if (act.effective === false || act.localReason !== undefined) {
				return act.localReason ?? 'rejected';
			}
		}
		return null;
	};

	const unmetSaveIssues = (
		current: ConsentSession | null,
		planned: Extract<PlannedSave, { ok: true }>
	): RecordIssue[] => {
		if (!current) {
			return [];
		}
		const issues: RecordIssue[] = [];
		const { policy } = current;
		const controls = current.envelope?.controls ?? [];
		for (const [vendorKey, { operation, value }] of planned.expectedVendors) {
			if (hasOperation(current, operation) !== value) {
				issues.push({ code: 'invalid-value', path: `vendors.${vendorKey}` });
			}
		}
		for (const [purpose, value] of planned.expectedPurposes) {
			if (purpose === 'necessary') {
				if (current.has('necessary') !== value) {
					issues.push({ code: 'invalid-value', path: 'necessary' });
				}
				continue;
			}
			const parentId = syntheticKey(purpose);
			const nestedOps = controls.filter(
				(c) =>
					c.kind === 'operation-switch' &&
					c.parent === parentId &&
					c.disabled !== true &&
					c.operation !== undefined
			);
			if (!value) {
				const openNested = nestedOps.some(
					(c) => c.operation !== undefined && hasOperation(current, c.operation)
				);
				if (current.has(purpose) || openNested) {
					issues.push({ code: 'invalid-value', path: purpose });
				}
				continue;
			}
			if (nestedOps.length > 0) {
				const missed = nestedOps.some((c) => {
					const op = c.operation;
					if (op === undefined || planned.deniedOperations.has(op)) {
						return false;
					}
					if (policy) {
						const resolved = policy.operations.find((o) => o.key === op);
						if (
							resolved &&
							migratedDenial(
								current.state,
								resolved,
								policy.constraints.filter((x) => x.operation === op)
							)
						) {
							return false;
						}
					}
					if (hasOperation(current, op)) {
						return false;
					}
					const reasons = current.gates.get(op)?.reasons;
					return !(
						reasons !== undefined &&
						reasons.length > 0 &&
						reasons.every((r) => r.kind === 'objected')
					);
				});
				if (missed) {
					issues.push({ code: 'invalid-value', path: purpose });
				}
			} else if (!current.has(purpose)) {
				issues.push({ code: 'invalid-value', path: purpose });
			}
		}
		return issues;
	};

	const currentSubjectId = (): string | undefined => session?.subjectId;

	const failSave = (reason: string, issues?: RecordIssue[]): SaveResult => {
		commit();
		const error = new Error(`Consent save rejected: ${reason}`);
		eventBus.emit({ command: 'save', error, type: 'command:error' });
		return issues && issues.length > 0
			? { error, issues, ok: false, subjectId: session?.subjectId }
			: { error, ok: false, subjectId: session?.subjectId };
	};

	const pressResult = function pressResult(
		result: PressResult,
		issues?: RecordIssue[]
	): SaveResult {
		const refused = localRefusalReason(result);
		if (refused !== null) {
			return failSave(refused, issues);
		}
		commit();
		return { ok: true, subjectId: session?.subjectId };
	};

	const kernel: SessionInternalKernel = {
		adoptInit() {
			// Contract 2 ignores contract-1 prefetches and reads `/v1/consent/init` itself.
		},
		bumpAccountSyncGeneration: () => 0,
		clearIdentity() {
			pendingIdentityToken = null;
			session?.clearIdentity();
			if (snapshot.user) {
				commit({ user: null });
			} else if (session) {
				commit();
			}
		},
		commands: {
			async dismissNotice(context = {}) {
				if (!session || snapshot.firstLayer !== 'notice') {
					return { ok: false, reason: 'not-required' };
				}
				const result = await session.acknowledge({
					actionAt: context.actionAt,
					source: 'banner',
				});
				commit();
				return result.ok
					? {
							dismissal: {
								dismissedAt: context.actionAt ?? Date.now(),
								fingerprint: view?.policy ?? '',
								version: 1,
							},
							ok: true,
						}
					: { ok: false, reason: 'not-required' };
			},
			async identify(user) {
				if (externalPermissions !== undefined) {
					return;
				}
				commit({ user: { ...user } });
				if (session) {
					if (user.identityToken) {
						await session.identify(user.identityToken);
					} else {
						session.clearIdentity();
					}
					commit();
				} else {
					pendingIdentityToken = user.identityToken || null;
				}
			},
			init,
			optIn: (context = {}) => optInAll(context),
			optOut: (context = {}) => optOutAll(context),
			async save(saveInput, context = {}) {
				if (externalPermissions !== undefined) {
					throw new Error(
						'Consent is owned by an external CMP. Save through that provider.'
					);
				}
				if (!session) {
					const error = new Error('Consent save rejected: policy-pending');
					eventBus.emit({ command: 'save', error, type: 'command:error' });
					return { error, ok: false };
				}
				const options: PressOptions = {
					actionAt: context.actionAt,
					source: sourceOf(context.uiSource ?? snapshot.activeUI),
				};
				if (saveInput === 'all' || saveInput === 'none') {
					return pressResult(
						await saveAll(session, saveInput === 'all', options)
					);
				}
				const vendors =
					saveInput?.vendors || context.vendors
						? { ...saveInput?.vendors, ...context.vendors }
						: undefined;
				if (saveInput || vendors) {
					const planned = planSaveDraft(session, saveInput, vendors);
					if (!planned.ok) {
						eventBus.emit({
							command: 'save',
							error: planned.error,
							type: 'command:error',
						});
						return {
							error: planned.error,
							issues: planned.issues,
							ok: false,
							subjectId: session.subjectId,
						};
					}
					for (const control of planned.overlappingObjectOff) {
						// oxlint-disable-next-line no-await-in-loop -- Objections land before overlapping grants.
						const step = await session.press(control.id, {
							...options,
							value: false,
						});
						const refused = localRefusalReason(step);
						if (refused !== null) {
							return failSave(refused, unmetSaveIssues(session, planned));
						}
					}
					if (planned.overlappingObjectOff.length > 0) {
						await flushQuietly();
					}
					if (planned.draft.size > 0) {
						const main = await session.save({
							...options,
							draft: planned.draft,
						});
						const refused = localRefusalReason(main);
						if (refused !== null) {
							return failSave(refused, unmetSaveIssues(session, planned));
						}
					}
					commit();
					const unmet = unmetSaveIssues(session, planned);
					if (unmet.length > 0) {
						return failSave(unmet.map((issue) => issue.path).join(', '), unmet);
					}
					return { ok: true, subjectId: currentSubjectId() };
				}
				return pressResult(await session.save(options));
			},
		},
		dispose() {
			disposed = true;
			revocationListeners.clear();
			unsubscribeSession?.();
			unsubscribeSession = null;
			session?.dispose();
			session = null;
		},
		events: {
			emit: (event) => eventBus.emit(event),
			on: (type, listener) => eventBus.on(type, listener),
		},
		getAccountLayer: () => null,
		getAccountLayerSource: () => 'incoming',
		getAccountSyncGeneration: () => 0,
		getBrowserRecords: () => EMPTY_BROWSER_RECORDS,
		getOptOutReceiptData: () => EMPTY_OPT_OUT_RECEIPT_DATA,
		getOptOutRequestsInFlight: () => 0,
		getProvisionalSubject: () => provisionalSubject,
		getRecordsGeneration: () => 0,
		getSavesHold: () => undefined,
		getServerOptOutReceiptData: () => EMPTY_OPT_OUT_RECEIPT_DATA,
		getServerSnapshot: () => serverSnapshot,
		getSession: () => session,
		getSnapshot: () => snapshot,
		holdSaves() {
			// Contract-1 save hold has no session equivalent.
		},
		hydrate(records: SessionHydrationRecords) {
			// The session imports v3 records once, when it is created; later reads also see the v3 projection it writes.
			if (session) {
				return { changed: false, ok: true };
			}
			if (records.choice !== undefined) {
				pendingV3.envelope = records.choice;
			}
			if (records.vendorChoice !== undefined) {
				pendingV3.vendors = records.vendorChoice;
			}
			if (records.optOut !== undefined) {
				pendingV3.optOut = records.optOut;
			}
			const id = records.subject?.subjectId;
			// A provisional id is not recorded: a new device asks no `/state` (§2.3 case 1).
			if (records.subject !== undefined && id !== provisionalSubject) {
				pendingSubjectId = id;
			}
			return { changed: false, ok: true };
		},
		isOptOutGpcReported: () => false,
		markLive() {
			// The runtime marks a kernel live in place of `init()` when a server
			// prefetch answered it. That is a contract-1 answer, not a contract-2
			// `/init` answer: ask `/init`.
			void init();
		},
		markProvisionalSubject(id) {
			provisionalSubject = id;
		},
		onAccountLayerChange: noopSubscribe,
		onOptOutGpcReportedChange: noopSubscribe,
		onOptOutReceiptDataChange: noopSubscribe,
		onOptOutRequestsChange: noopSubscribe,
		onSessionRevocation(listener) {
			revocationListeners.add(listener);
			return () => {
				revocationListeners.delete(listener);
			};
		},
		refresh(at = Date.now()) {
			now = at;
			observeSignals();
			return snapshot;
		},
		replaySaves() {
			void flushQuietly();
		},
		set: {
			activeUI(ui) {
				if (externalPermissions !== undefined) {
					if (ui === 'dialog') {
						eventBus.emit({ type: 'preferences:requested' });
					}
					return;
				}
				activeUI = ui ?? undefined;
				commit();
			},
			age(age) {
				if (age !== 'unknown' && !isV3AgeRange(age)) {
					throw new RangeError('Age must be whole years with a bound');
				}
				pendingAge = age;
				void session?.setAge(age);
			},
			consentCategories(categories) {
				const next = sortedCategories(categories ?? []);
				if (!sameCategories(snapshot.consentCategories, next)) {
					commit({ consentCategories: next });
				}
			},
			draft(values) {
				stage(values);
			},
			experiment(assignment) {
				commit({
					experiment: assignment ? { ...assignment } : null,
					experimentPending: false,
				});
			},
			externalPermissions(permissions) {
				if (config.initialExternalPermissions === undefined) {
					throw new Error(
						'Configure external consent authority before updating its permissions.'
					);
				}
				externalPermissions = normalizeSessionExternalPermissions(permissions);
				if (session) {
					session.setExternalPermissions(permissions);
				} else {
					commit();
				}
			},
			iab() {
				// TCF runs on contract 1 only (impl/sdk.md §3.11).
			},
			language(code) {
				commit({
					overrides: { ...snapshot.overrides, language: code },
					translations: translationsForLanguage(code),
				});
				void session?.setLanguage(code);
			},
			overrides(overrides) {
				const languageChanged =
					overrides.language !== undefined &&
					overrides.language !== snapshot.overrides.language;
				privacySignals = privacySignalsOf(
					privacySignals.gpc.detected,
					overrides.gpc
				);
				observeSignals();
				const patch: Parameters<typeof nextSessionSnapshot>[2] = {
					overrides: { ...overrides },
				};
				if (languageChanged && overrides.language) {
					patch.translations = translationsForLanguage(overrides.language);
				}
				commit(patch);
				if (languageChanged && overrides.language) {
					void session?.setLanguage(overrides.language);
				}
			},
			privacySignals(signals) {
				privacySignals = privacySignalsOf(
					signals.gpc === true,
					privacySignals.gpc.override
				);
				observeSignals();
			},
			registerConsentCategories(categories) {
				if (categories.length === 0) {
					return;
				}
				const next = sortedCategories([
					...(snapshot.consentCategories ?? []),
					...categories,
				]);
				if (!sameCategories(snapshot.consentCategories, next)) {
					commit({ consentCategories: next });
				}
			},
			subjectId(id) {
				// The session owns the subject id once it is created.
				if (!session) {
					pendingSubjectId = id ?? undefined;
				}
			},
			user(user) {
				if (!session) {
					pendingIdentityToken = user?.identityToken || null;
				} else if (!user) {
					session.clearIdentity();
				}
				if (user !== snapshot.user) {
					commit({ user: user ? { ...user } : null });
				}
			},
			vendors() {
				// Services come from the policy under contract 2.
			},
		},
		setUserConsentPending() {
			// Contract-1 account sync has no session equivalent.
		},
		setUserWithPending(user) {
			if (!session) {
				pendingIdentityToken = user?.identityToken || null;
			} else if (!user) {
				session.clearIdentity();
			}
			if (user !== snapshot.user) {
				commit({ user: user ? { ...user } : null });
			}
		},
		settleUserConsent: () => false,
		subscribe: (listener) => listeners.add(listener),
		syncUserConsent: () => false,
	};
	notifySessionCreated = registerSessionKernel(kernel, () => session);
	return kernel;
};
