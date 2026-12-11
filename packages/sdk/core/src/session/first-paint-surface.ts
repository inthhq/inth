/**
 * Serializable surface projection data carried on `FirstPaintPayload` so
 * server-rendered frameworks can paint the exact envelope and hydrate
 * without a flash before the browser session finishes `/init`.
 */

import type { GateResult } from '@inth/policies/gate';
import type { OperationKey } from '@inth/policies/types';
import { PURPOSES, syntheticKey } from '@inth/policies/vocabulary';

import type {
	FirstPaintJson,
	FirstPaintNoticeAtCollection,
	FirstPaintPayload,
	FirstPaintPrivacyChoicesLink,
	FirstPaintSignalStatus,
	FirstPaintSurfaceData,
	SnapshotAdapter,
	SnapshotPolicy,
	SnapshotPolicyAppearance,
} from '../consent-kernel.model';
import type { FirstPaint } from './server';
import type { ServerInit } from './server-init';
import type { SessionGateResult } from './session';

const OPT_OUT_ICON_KIND = 'ca-privacy-options';

const fallbackPrivacyLabel = function fallbackPrivacyLabel(
	slots: ReadonlyMap<string, string>,
	hasRights: boolean
): string {
	return (
		slots.get(hasRights ? 'link.privacy-choices' : 'settingsLink.label') ?? ''
	);
};

const localizedRightTitle = function localizedRightTitle(
	titles: Readonly<Record<string, string>> | undefined,
	language: string
): { readonly lang: string; readonly text: string } | undefined {
	if (!titles) {
		return undefined;
	}
	const lang =
		titles[language] === undefined ? Object.keys(titles)[0] : language;
	if (lang === undefined) {
		return undefined;
	}
	const text = titles[lang];
	return text === undefined ? undefined : { lang, text };
};

const firstPaintNoticeAtCollection = function firstPaintNoticeAtCollection(
	controls: FirstPaint['envelope']['controls'],
	slots: ReadonlyMap<string, string>,
	slotLangs: ReadonlyMap<string, string>,
	legalLinks: Readonly<Record<string, string>>,
	wordingLang: string
): FirstPaintNoticeAtCollection | undefined {
	const control = controls.find(
		(item) => item.kind === 'notice-at-collection-link'
	);
	if (!control) {
		return undefined;
	}
	const slotLabel = slots.get('noticeAtCollection.title');
	let label: string | undefined;
	let lang: string | undefined;
	if (slotLabel) {
		label = slotLabel;
		lang = slotLangs.get('noticeAtCollection.title');
	} else {
		const fallbackTitle = localizedRightTitle(control.titles, wordingLang);
		label = fallbackTitle?.text;
		lang = fallbackTitle?.lang;
	}
	if (!label) {
		return undefined;
	}
	const href = legalLinks[control.id] ?? legalLinks.privacyPolicy ?? '#';
	return lang && lang !== wordingLang
		? { control: control.id, href, label, lang }
		: { control: control.id, href, label };
};

const firstPaintSignalStatus = function firstPaintSignalStatus(
	controls: FirstPaint['envelope']['controls'],
	entryRights: FirstPaint['envelope']['controls'],
	slots: ReadonlyMap<string, string>,
	slotLangs: ReadonlyMap<string, string>,
	wordingLang: string
): FirstPaintSignalStatus | undefined {
	const control = controls.find((item) => item.kind === 'signal-status');
	const show =
		control !== undefined &&
		(entryRights.length === 0 ||
			entryRights.some((item) => (item.exercised?.length ?? 0) > 0));
	if (!show) {
		return undefined;
	}
	const key = `control.${control.id}`;
	const label = slots.get(key);
	if (!label) {
		return undefined;
	}
	const lang = slotLangs.get(key);
	return lang && lang !== wordingLang
		? { control: control.id, label, lang }
		: { control: control.id, label };
};

const withLinkExtras = function withLinkExtras(
	base: FirstPaintPrivacyChoicesLink,
	noticeAtCollection: FirstPaintNoticeAtCollection | undefined,
	signalStatus: FirstPaintSignalStatus | undefined
): FirstPaintPrivacyChoicesLink {
	const out: {
		-readonly [
			Key in keyof FirstPaintPrivacyChoicesLink
		]: FirstPaintPrivacyChoicesLink[Key];
	} = { ...base };
	if (noticeAtCollection) {
		out.noticeAtCollection = noticeAtCollection;
	}
	if (signalStatus) {
		out.signalStatus = signalStatus;
	}
	return out;
};

const selectPrimaryRight = function selectPrimaryRight(
	persistentRights: FirstPaint['envelope']['controls'],
	entryRights: FirstPaint['envelope']['controls']
) {
	const marked = [...persistentRights, ...entryRights].find(
		(control) => control.icon === OPT_OUT_ICON_KIND
	);
	let primaryRight = marked;
	if (primaryRight === undefined) {
		if (persistentRights.length === 1) {
			[primaryRight] = persistentRights;
		} else if (persistentRights.length === 0 && entryRights.length === 1) {
			[primaryRight] = entryRights;
		}
	}
	return { icon: marked !== undefined, primaryRight };
};

/**
 * Project the `PrivacyChoicesLink` state from a resolved first paint so
 * deferred roots hydrating without `ServerBootData` match the server's link
 * without importing the full surface controller.
 */
export const firstPaintPrivacyChoicesLink =
	function firstPaintPrivacyChoicesLink(
		paint: FirstPaint
	): FirstPaintPrivacyChoicesLink | undefined {
		const { controls } = paint.envelope;
		const hasControls = controls.some(
			(control) =>
				(control.kind === 'right-link' && (control.rights?.length ?? 0) > 0) ||
				control.kind === 'purpose-switch' ||
				control.kind === 'objection-switch' ||
				control.kind === 'accept-all' ||
				control.kind === 'reject-all' ||
				(control.layer === 'settings' && control.kind.endsWith('-switch'))
		);
		const { wording } = paint.init;
		const wordingLang = wording?.language ?? 'en';
		const slots = new Map<string, string>();
		const slotLangs = new Map<string, string>();
		for (const [id, text, _locked, lang] of wording?.slots ?? []) {
			slots.set(id, text);
			if (lang !== undefined) {
				slotLangs.set(id, lang);
			}
		}
		const persistentRightIds = new Set(
			paint.init.policy.rights
				.filter((right) => right.placement.includes('persistent-link'))
				.map((right) => right.id)
		);
		const rightLinks = controls.filter(
			(control) => control.kind === 'right-link'
		);
		const persistentRights = rightLinks.filter((control) =>
			(control.rights ?? []).some((id) => persistentRightIds.has(id))
		);
		const entryRights = rightLinks.filter(
			(control) => (control.rights?.length ?? 0) > 0
		);
		const legalLinks = paint.init.envelopeInputs.legalLinks ?? {};
		const noticeAtCollection = firstPaintNoticeAtCollection(
			controls,
			slots,
			slotLangs,
			legalLinks,
			wordingLang
		);
		const signalStatus = firstPaintSignalStatus(
			controls,
			entryRights,
			slots,
			slotLangs,
			wordingLang
		);
		if (!hasControls) {
			if (!(noticeAtCollection || signalStatus)) {
				return undefined;
			}
			return withLinkExtras(
				{ hidden: true, icon: false, label: '' },
				noticeAtCollection,
				signalStatus
			);
		}
		const { icon, primaryRight } = selectPrimaryRight(
			persistentRights,
			entryRights
		);
		const fallbackLabel = fallbackPrivacyLabel(slots, rightLinks.length > 0);
		if (!primaryRight) {
			return withLinkExtras(
				{ icon, label: fallbackLabel },
				noticeAtCollection,
				signalStatus
			);
		}
		// Use the right's own title when present: § 7015 reserves "Your Privacy
		// Choices" for a link that also offers the right to limit and carries
		// the opt-out icon, and non-CA states specify their own statutory wording.
		const label =
			slots.get(`control.${primaryRight.id}`) ||
			localizedRightTitle(primaryRight.titles, wordingLang)?.text;
		if (!label) {
			return withLinkExtras(
				{ icon, label: fallbackLabel },
				noticeAtCollection,
				signalStatus
			);
		}
		// A link named after a right exercises it, and shows its status once
		// it is exercised, as the server's session surface renders it.
		const status =
			(primaryRight.exercised?.length ?? 0) > 0
				? slots.get('status.exercised')
				: undefined;
		return withLinkExtras(
			status
				? { icon, label, right: primaryRight.id, status }
				: { icon, label, right: primaryRight.id },
			noticeAtCollection,
			signalStatus
		);
	};

/** Extract the JSON-serializable surface view `projectFirstPaint` needs from a resolved first paint. */
export const firstPaintSurfaceOf = function firstPaintSurfaceOf(
	paint: FirstPaint
): FirstPaintSurfaceData {
	const policy: {
		adapters?: readonly FirstPaintJson[];
		appearance?: FirstPaintJson;
		settings: Readonly<Record<string, FirstPaintJson | undefined>>;
		hash: string;
		notices: readonly FirstPaintJson[];
		rights: readonly FirstPaintJson[];
	} = {
		hash: paint.init.policy.hash,
		notices: paint.init.policy.notices as unknown as readonly FirstPaintJson[],
		rights: paint.init.policy.rights as unknown as readonly FirstPaintJson[],
		settings: paint.init.policy.settings as unknown as Readonly<
			Record<string, FirstPaintJson | undefined>
		>,
	};
	if (paint.init.policy.adapters) {
		policy.adapters = paint.init.policy
			.adapters as unknown as readonly FirstPaintJson[];
	}
	if (paint.init.policy.presentation.appearance !== undefined) {
		policy.appearance = paint.init.policy.presentation
			.appearance as unknown as FirstPaintJson;
	}
	// The page renders the first layer of the answered state. The hash is
	// of the envelope as built, so it stays only while the two agree: a
	// browser session reuses it for an envelope with this body.
	const envelope: Omit<FirstPaint['envelope'], 'hash'> & { hash?: string } = {
		...paint.envelope,
		firstLayer: paint.firstLayer,
	};
	if (paint.envelope.firstLayer !== paint.firstLayer) {
		delete envelope.hash;
	}
	return {
		envelope: envelope as unknown as FirstPaintJson,
		view: {
			legalLinks: paint.init.envelopeInputs.legalLinks,
			policy,
			services: paint.init.envelopeInputs
				.services as unknown as readonly FirstPaintJson[],
			wording: paint.init.wording as unknown as FirstPaintJson,
		},
	};
};

const OPEN_GATE: SessionGateResult = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([]),
});

const CLOSED_GATE: SessionGateResult = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([]),
});

/** Build the session kernel's initial gate map from a server `FirstPaintPayload`. */
export const firstPaintGates = function firstPaintGates(
	paint: FirstPaintPayload
): ReadonlyMap<OperationKey, SessionGateResult> {
	const open = new Set(paint.open);
	const gates = new Map<OperationKey, SessionGateResult>();
	const keys = new Set<string>([
		...(paint.operations ?? []),
		...(paint.open ?? []),
		...PURPOSES.map((purpose) => syntheticKey(purpose)),
	]);
	const openGate: SessionGateResult =
		paint.nextChangeAt === null
			? OPEN_GATE
			: Object.freeze({
					nextChangeAt: paint.nextChangeAt,
					open: true,
					reasons: Object.freeze([]),
				});
	for (const key of keys) {
		gates.set(key as OperationKey, open.has(key) ? openGate : CLOSED_GATE);
	}
	return gates;
};

/** Minimal `SnapshotPolicy` derived from `FirstPaintPayload` so `hasIn()` resolves operations before `/init`. */
export const firstPaintPolicy = function firstPaintPolicy(
	paint: FirstPaintPayload
): SnapshotPolicy {
	const initPolicy = (
		paint.init?.view as
			| {
					policy?: {
						adapters?: readonly SnapshotAdapter[];
						presentation?: { appearance?: SnapshotPolicyAppearance };
						settings?: { consentMax?: readonly string[] };
					};
			  }
			| undefined
	)?.policy;
	const adapters =
		(paint.surface?.view?.policy?.adapters as
			| readonly SnapshotAdapter[]
			| undefined) ?? initPolicy?.adapters;
	const appearance =
		(paint.surface?.view?.policy?.appearance as
			| SnapshotPolicyAppearance
			| undefined) ?? initPolicy?.presentation?.appearance;
	const consentMax = initPolicy?.settings?.consentMax;
	const operations = Object.freeze(
		paint.operations.map((key) => {
			const isSynth = key.startsWith('purpose:');
			return Object.freeze({
				key,
				purposes: isSynth ? [key.slice('purpose:'.length)] : [],
				service: isSynth ? null : (key.split('/')[0] ?? null),
			});
		})
	);
	const policy: {
		adapters?: readonly SnapshotAdapter[];
		appearance?: SnapshotPolicyAppearance;
		engine: string;
		operations: typeof operations;
		settings?: { readonly consentMax?: readonly string[] };
	} = {
		engine: 'e1',
		operations,
	};
	if (adapters) {
		policy.adapters = adapters;
	}
	if (appearance) {
		policy.appearance = appearance;
	}
	if (consentMax) {
		policy.settings = Object.freeze({ consentMax });
	}
	return Object.freeze(policy);
};

/** Sorted operation keys whose gate is open. */
export const openKeys = (
	gates: ReadonlyMap<OperationKey, GateResult>
): OperationKey[] =>
	[...gates]
		.filter(([, g]) => g.open)
		.map(([key]) => key)
		.sort();

/**
 * The render's `/init` answer and the query it asked, for the browser
 * session's first `/init` (`FirstPaintPayload.init`, or the `serverInit`
 * session option). `undefined` for a signed test context. Hand it only to
 * the visitor whose request the render resolved, never to a shared or
 * prerendered page.
 */
export const serverInitOf = function serverInitOf(
	paint: FirstPaint
): ServerInit | undefined {
	return paint.initQuery
		? {
				query: paint.initQuery,
				view: paint.init as unknown as FirstPaintJson,
			}
		: undefined;
};

/** The first paint as the page payload carries it (`KernelConfig.initialFirstPaint`). */
export const firstPaintPayload = function firstPaintPayload(
	paint: FirstPaint
): FirstPaintPayload {
	const open = openKeys(paint.gates);
	let nextChangeAt: string | null = null;
	for (const key of open) {
		const at = paint.gates.get(key)?.nextChangeAt ?? null;
		if (
			at !== null &&
			(nextChangeAt === null || Date.parse(at) < Date.parse(nextChangeAt))
		) {
			nextChangeAt = at;
		}
	}
	const payload: {
		-readonly [Key in keyof FirstPaintPayload]: FirstPaintPayload[Key];
	} = {
		contract: 2,
		cookie: paint.cookie,
		firstLayer: paint.firstLayer,
		gpc: paint.gpc,
		instantOutcomes: paint.instantOutcomes,
		nextChangeAt,
		open,
		operations: paint.policy.operations.map((op) => op.key),
		property: paint.property,
		registration: paint.init.resolution.registration,
		surface: firstPaintSurfaceOf(paint),
	};
	if (paint.choicePurposes !== undefined) {
		payload.choicePurposes = paint.choicePurposes;
	}
	if (paint.claimedOpen && paint.claimedOpen.length > 0) {
		payload.claimedOpen = paint.claimedOpen;
	}
	const privacyChoicesLink = firstPaintPrivacyChoicesLink(paint);
	if (privacyChoicesLink) {
		payload.privacyChoicesLink = privacyChoicesLink;
	}
	if (paint.experiment !== undefined) {
		payload.experiment = paint.experiment
			? {
					arm: paint.experiment.arm,
					id: paint.experiment.id,
				}
			: null;
	}
	if (paint.init.scriptRegistry) {
		payload.scriptRegistry = paint.init
			.scriptRegistry as FirstPaintPayload['scriptRegistry'];
	}
	if (paint.init.branding !== undefined) {
		payload.branding = paint.init.branding;
	}
	return payload;
};
