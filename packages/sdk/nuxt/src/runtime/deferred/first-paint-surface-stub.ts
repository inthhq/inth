/**
 * Lightweight synchronous `SessionSurface` stub over `NuxtFirstPaint` used
 * before the deferred consent engine chunk loads.
 *
 * Keeps `<PrivacyChoicesLink />`, `<NoticeAtCollectionLink />`,
 * `<ConsentBannerTrigger />`, and early right presses hydrating identically to
 * SSR without importing `envelope-controller`, `surface-slots`,
 * `envelope-surface`, `surface-parts`, or the English fallback dictionary into
 * the initial Nuxt client bundle.
 *
 * @packageDocumentation
 * @internal
 */

import { contractTwoHas } from '@inth/sdk/engine';
import type {
	ConsentSnapshot,
	HasTarget,
	LegacyCondition,
} from '@inth/sdk/engine';
import type {
	SurfaceBoundActions,
	SurfaceHost,
	SurfaceRightEntry,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import type { HeldRightPresses } from '@inth/sdk/ui/utils/held-right-presses';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import type { NuxtFirstPaint } from '@inth/vue/runtime/first-paint-snapshot.model.js';
import type { SessionSurface } from '@inth/vue/runtime/session-surface.js';

const controlSlotId = (
	control: Pick<SurfaceControl, 'id' | 'kind'>
): string => {
	if (control.kind === 'notice-at-collection-link') {
		return 'noticeAtCollection.title';
	}
	return control.id === 'links:settings'
		? 'settingsLink.label'
		: `control.${control.id}`;
};

const createStubText = (
	language: string,
	slotsMap: ReadonlyMap<string, SurfaceLabel>
) => {
	const titleOf = (control: SurfaceControl): SurfaceLabel | null => {
		const titles = control.titles ?? {};
		const lang =
			titles[language] === undefined ? Object.keys(titles)[0] : language;
		return lang !== undefined && titles[lang] !== undefined
			? { lang, locked: true, text: titles[lang] }
			: null;
	};
	const labelOf = (control: SurfaceControl): SurfaceLabel | null =>
		slotsMap.get(controlSlotId(control)) ?? titleOf(control);
	const persistentLinkLabelOf = (
		control: SurfaceControl
	): SurfaceLabel | null => {
		const own = labelOf(control);
		return own !== null && own.text === '' ? (titleOf(control) ?? own) : own;
	};
	return {
		descriptionOf: () => null,
		dir: getTextDirection(language),
		label: (control: SurfaceControl) => labelOf(control)?.text ?? '',
		labelOf,
		language,
		noteOf: () => null,
		panel: () => '',
		panelOf: () => ({ lang: language, locked: false, text: '' }),
		persistentLinkLabel: (control: SurfaceControl) =>
			persistentLinkLabelOf(control)?.text ?? '',
		persistentLinkLabelOf,
		slot: (id: string) => slotsMap.get(id) ?? null,
		ui: (id: string) => slotsMap.get(id)?.text ?? '',
		uiOf: (id: string) =>
			slotsMap.get(id) ?? { lang: language, locked: false, text: '' },
	};
};

const createStubActions = (
	heldRights: HeldRightPresses,
	host: SurfaceHost,
	onWake: () => void
): SurfaceBoundActions => {
	const wakeFalse = () => {
		onWake();
		return Promise.resolve(false);
	};
	const wakeRefused = () => {
		onWake();
		return Promise.resolve({
			ok: false as const,
			reason: 'first-paint' as const,
		});
	};
	const actions: SurfaceBoundActions = {
		act: () => {
			onWake();
		},
		acted: wakeFalse,
		as: () => actions,
		close: () => {
			onWake();
		},
		closed: wakeFalse,
		continue: () => {
			onWake();
		},
		lift: () => {
			onWake();
		},
		press: wakeRefused,
		pressRight: (control, targetHost, right) => {
			heldRights.hold(control, targetHost ?? host, right);
		},
		source: 'widget',
		toggle: onWake,
	};
	return actions;
};

const projectRightEntries = (
	rightControls: readonly SurfaceControl[],
	slotsMap: ReadonlyMap<string, SurfaceLabel>,
	labelOf: (control: SurfaceControl) => SurfaceLabel | null
): SurfaceRightEntry[] =>
	rightControls.flatMap((control) =>
		(control.rights ?? []).map((right) => ({
			control,
			exercised: control.exercised?.includes(right) ?? false,
			label:
				(control.rights?.length ?? 0) > 1
					? (slotsMap.get(`control.right:${right}`)?.text ??
						labelOf(control)?.text ??
						'')
					: (labelOf(control)?.text ?? ''),
			liftNote: undefined,
			liftRefusal: undefined,
			right,
		}))
	);

const projectStubLinks = (
	controls: readonly SurfaceControl[],
	policyRights: readonly {
		readonly id: string;
		readonly placement: readonly string[];
	}[],
	slotsMap: ReadonlyMap<string, SurfaceLabel>,
	labelOf: (control: SurfaceControl) => SurfaceLabel | null,
	legalLinks: Readonly<Record<string, string | undefined>>
) => {
	const rightControls = controls.filter((c) => c.kind === 'right-link');
	const noticeAtCollection = controls.find(
		(c) => c.kind === 'notice-at-collection-link'
	);
	const signalControl = controls.find((c) => c.kind === 'signal-status');
	const settingsControl = controls.find((c) => c.id === 'links:settings');
	const purposeSwitches = controls.filter((c) => c.kind === 'purpose-switch');
	const hasSettingsContent =
		purposeSwitches.length > 0 ||
		controls.some((c) => c.kind === 'objection-switch');
	const rightEntries = projectRightEntries(rightControls, slotsMap, labelOf);
	const persistentRights = rightControls.filter((control) =>
		(control.rights ?? []).some((id) =>
			policyRights
				.find((right) => right.id === id)
				?.placement.includes('persistent-link')
		)
	);
	const signalStatus =
		rightEntries.length === 0 || rightEntries.some((entry) => entry.exercised)
			? signalControl
			: undefined;
	const noticeHref =
		(noticeAtCollection ? legalLinks[noticeAtCollection.id] : undefined) ??
		legalLinks.privacyPolicy ??
		'#';
	return {
		hasSettingsContent,
		noticeAtCollection,
		noticeHref,
		persistentRights,
		purposeSwitches,
		rightEntries,
		settingsControl,
		signalStatus,
	};
};

const readSlotsMap = (
	wording: NuxtFirstPaint['init']['wording']
): Map<string, SurfaceLabel> => {
	const slotsMap = new Map<string, SurfaceLabel>();
	for (const [id, text, locked, lang] of wording?.slots ?? []) {
		slotsMap.set(id, { lang, locked, text });
	}
	return slotsMap;
};

const readNamedSlots = (slotsMap: ReadonlyMap<string, SurfaceLabel>) => ({
	'link.privacy-choices':
		slotsMap.get('link.privacy-choices')?.text ?? 'Your Privacy Choices',
	'links.label': slotsMap.get('links.label')?.text ?? 'Privacy links',
	'settingsLink.label':
		slotsMap.get('settingsLink.label')?.text ?? 'Privacy settings',
	'trigger.label': slotsMap.get('trigger.label')?.text ?? '',
});

/**
 * Builds the minimal synchronous `SessionSurface` that pre-engine components
 * read during Nuxt hydration.
 *
 * @internal
 */
export const createDeferredFirstPaintStub =
	function createDeferredFirstPaintStub(input: {
		firstPaint: NuxtFirstPaint;
		heldRights: HeldRightPresses;
		host: SurfaceHost;
		initialSnapshot: ConsentSnapshot;
		onWake: () => void;
	}): SessionSurface {
		const { firstPaint, heldRights, host, initialSnapshot, onWake } = input;
		const { wording } = firstPaint.init;
		const language = wording?.language ?? 'en';
		const slotsMap = readSlotsMap(wording);
		const text = createStubText(language, slotsMap);
		const { controls } = firstPaint.envelope as unknown as SurfaceEnvelope;
		const links = projectStubLinks(
			controls,
			firstPaint.init.policy.rights ?? [],
			slotsMap,
			text.labelOf,
			firstPaint.init.envelopeInputs.legalLinks ?? {}
		);

		const refused = () => {
			onWake();
			return Promise.resolve({ ok: false, reason: 'first-paint' as const });
		};
		const persistentActions = createStubActions(heldRights, host, onWake);
		const slots = readNamedSlots(slotsMap);

		const stub = {
			actions: persistentActions,
			appearance: firstPaint.init.policy.presentation.appearance,
			banner: initialSnapshot.activeUI === 'banner' ? {} : null,
			bannerOpen: false,
			blocking: false,
			canSave: false,
			container: firstPaint.init.policy.presentation.container ?? null,
			controller: {
				closeSettings: () => undefined,
				dispose: () => undefined,
				getState: () => stub,
				observe: () => () => undefined,
				replayTap: () => false,
				settingsOpened: () => undefined,
				subscribe: () => () => undefined,
			},
			dialog: null,
			dirty: false,
			envelope: null,
			exercisedText: slotsMap.get('status.exercised')?.text ?? '',
			first: null,
			host,
			layout: null,
			noticeHref: links.noticeHref,
			openSettings: host.openSettings,
			parts: null,
			persistent: {
				actions: persistentActions,
				label: slots['links.label'],
				noticeAtCollection: links.noticeAtCollection,
				rights: links.persistentRights,
				settings: links.settingsControl,
				signalStatus: links.signalStatus,
			},
			rightEntries: links.rightEntries,
			rowViews: links.purposeSwitches.map((control) => ({
				checked: control.value === true,
				children: [],
				control,
				disabled: control.disabled === true,
				label: text.label(control),
			})),
			session: {
				acknowledge: refused,
				cancel: () => undefined,
				capture: () => null,
				confirm: refused,
				dismiss: refused,
				envelope: null,
				has: (target: unknown) =>
					contractTwoHas(
						initialSnapshot,
						target as HasTarget | LegacyCondition
					),
				markDelivered: () => undefined,
				pendingOptBackIns: [],
				press: refused,
				save: refused,
				slotText: (id: string) => slotsMap.get(id) ?? null,
				subscribe: () => () => undefined,
				view: null,
			},
			settings: links.hasSettingsContent ? { orderedActions: ['save'] } : null,
			slots,
			text,
		};

		return stub as unknown as SessionSurface;
	};
