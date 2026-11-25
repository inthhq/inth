/**
 * The contract-2 markup the stock components share under a session
 * (impl/sdk.md §4.2), as render functions over the controller's state:
 * control labels, the CPPA icon, the envelope's links on the banner and in
 * settings, the two-step lift's confirmation and the links required on
 * every page. The markup is React's `session/links.tsx` and
 * `session/required-links.tsx`, element for element.
 */
import bannerStyles from '@inth/sdk/ui/styles/components/consent-banner';

import '@inth/sdk/ui/styles/components/consent-banner.css';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { ConsentActionKey, Theme } from '@inth/sdk/ui/theme';
import {
	BANNER_OPEN_ATTRIBUTE,
	SESSION_CLASSES,
	SESSION_CSS,
} from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceActions,
	SurfaceControl,
} from '@inth/sdk/ui/utils/envelope-surface';
import {
	OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import {
	defineComponent,
	Fragment,
	h,
	mergeProps,
	onBeforeUnmount,
	watch,
} from 'vue';
import type { Component, PropType, Ref, VNode, VNodeChild } from 'vue';

import type { ConsentConfig } from './config';
import { createSessionRefs } from './session-adapter';
import type { SessionRefs } from './session-adapter';
import type { SessionRef, SessionSurface } from './session-surface';
import { slotAttrs } from './utils/slot-attrs';

/** Replaced by the app's bundler. */
declare const process: { env: { NODE_ENV?: string } };
const reported = new Set<string>();

/**
 * Reports, once per control, a prop that tried to replace a locked label
 * (§4.2 locked controls, §5.3): an error in development, ignored either way.
 */
export const refuseOverride = function refuseOverride(
	control: SurfaceControl,
	what: string
): void {
	const key = `${control.id}:${what}`;
	if (process.env.NODE_ENV !== 'production' && !reported.has(key)) {
		reported.add(key);
		console.error(
			`@inth/vue: ${control.id} is locked; its ${what} comes from the pack and the override is ignored.`
		);
	}
};

/** A control's label, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export const controlLabel = function controlLabel(
	surface: SessionSurface,
	control: SurfaceControl,
	fallback?: string
): VNodeChild {
	const label = surface.text.labelOf(control, fallback);
	if (!label) {
		return null;
	}
	return label.lang === surface.text.language
		? label.text
		: h(
				'span',
				{ dir: getTextDirection(label.lang), lang: label.lang },
				label.text
			);
};

/** The CPPA opt-out icon in its official colours, for right links that ask for it (§4.6 icon). */
export const optOutIcon = (control: SurfaceControl): VNode | null =>
	control.icon === OPT_OUT_ICON_KIND
		? h(
				'svg',
				{
					'aria-hidden': 'true',
					class: SESSION_CLASSES.optOutIcon,
					'data-testid': 'consent-opt-out-icon',
					focusable: 'false',
					height: OPT_OUT_ICON.height,
					viewBox: OPT_OUT_ICON.viewBox,
					width: OPT_OUT_ICON.width,
				},
				OPT_OUT_ICON.paths.map(({ d, fill }) => h('path', { d, fill }))
			)
		: null;

/** A locked control's label and icon, which nothing a caller passes replaces. */
export const lockedContent = (
	surface: SessionSurface,
	control: SurfaceControl
): VNodeChild[] => [controlLabel(surface, control), optOutIcon(control)];

/** One look and one size for a `weight: 'equal'` group (§4.6). */
export interface EqualWeight {
	/** The class that sizes a group holding equal actions alike. */
	groupClass: (group: readonly string[]) => string | undefined;
	/** The variant and mode every equal action renders with. */
	shared: (action: string) =>
		| {
				mode: ReturnType<typeof resolveActionAppearance>['mode'];
				variant: 'primary' | 'neutral';
		  }
		| undefined;
}

/** The lead action's appearance for every action of a `weight: 'equal'` group (§4.6). */
export const equalWeight = function equalWeight(
	actions: Pick<SurfaceActions, 'equal' | 'primaryActions'> | null | undefined,
	theme: Theme | undefined
): EqualWeight {
	const equal: readonly string[] = actions?.equal ?? [];
	const [lead] = equal;
	if (lead === undefined) {
		return { groupClass: () => undefined, shared: () => undefined };
	}
	const appearance = resolveActionAppearance(
		theme,
		lead as ConsentActionKey,
		actions?.primaryActions.includes(lead as never) ?? false
	);
	const look = {
		mode: appearance.mode,
		variant:
			appearance.variant === 'primary'
				? ('primary' as const)
				: ('neutral' as const),
	};
	return {
		groupClass: (group) =>
			group.some((a) => equal.includes(a))
				? SESSION_CLASSES.equalWeight
				: undefined,
		shared: (action) => (equal.includes(action) ? look : undefined),
	};
};

/** Template refs for the calling component, as `useSessionRefs()` returns them. */
interface PartsRefs {
	bind: (control: string, key?: string) => SessionRef | undefined;
	carrier: (carrier: CarrierId, control?: string) => SessionRef | undefined;
}

interface PartsContext {
	surface: SessionSurface;
	refs: PartsRefs;
	components: ConsentConfig['components'];
	/** The policy's rights, stamped as `data-inth-rights` on right links. */
	rights: readonly string[];
	/** The stock switch, for first-layer objection switches. */
	Switch?: Component;
}

/**
 * A right link, the notice-at-collection link or close, bound to its
 * envelope control. A locked control renders the pack's text.
 */
const rightLink = function rightLink(
	{ surface, refs, components, rights }: PartsContext,
	control: string,
	layer: 'first' | 'settings',
	controlRight?: string
): VNode | null {
	// The banner keeps showing what it opened with after delivery ends the first layer.
	const entry =
		surface.envelope?.controls.find((c) => c.id === control) ??
		surface.banner?.view.envelope.controls.find((c) => c.id === control);
	if (!entry) {
		return null;
	}
	const groupLabel = surface.rightEntries.find(
		(e) => e.control.id === control && e.right === controlRight
	)?.label;
	return h(
		'button',
		mergeProps(
			slotAttrs(components?.banner?.rightLink, bannerStyles.rightLink),
			{
				'data-action': 'right',
				'data-inth-control': entry.id,
				'data-inth-rights': rights.join(' '),
				'data-testid': `consent-banner-right-link-${entry.id}`,
				onClick: (event: MouseEvent) => {
					if (event.defaultPrevented) {
						return;
					}
					const actions =
						layer === 'first'
							? (surface.banner?.actions ?? surface.actions)
							: surface.actions;
					if (entry.kind === 'right-link') {
						actions.pressRight(entry.id, surface.host, controlRight);
					} else if (entry.kind === 'close') {
						actions.close();
					} else {
						void actions.press(entry.id);
					}
				},
				ref: refs.bind(entry.id, `${entry.id}:${controlRight ?? ''}`),
				type: 'button',
			}
		),
		groupLabel ?? [
			controlLabel(
				surface,
				entry,
				entry.kind === 'close' ? surface.closeText : undefined
			),
			optOutIcon(entry),
		]
	);
};

/** The two-step lift's confirmation, open until the deadline (§10.7). */
const liftConfirmation = function liftConfirmation(
	surface: SessionSurface
): VNode | null {
	const { confirm } = surface;
	if (!confirm) {
		return null;
	}
	const deadline = new Date(confirm.deadline).toISOString();
	return h(
		'output',
		{
			'data-deadline': deadline,
			'data-testid': 'consent-widget-confirm-lift',
			role: 'alert',
		},
		[
			`${surface.confirmText} `,
			h(
				'time',
				{ datetime: deadline },
				new Date(confirm.deadline).toLocaleTimeString(surface.text.language, {
					hour: '2-digit',
					minute: '2-digit',
				})
			),
			h(
				'button',
				{
					'data-testid': 'consent-widget-confirm-lift-yes',
					onClick: () => {
						void surface.controller.confirmLift();
					},
					type: 'button',
				},
				surface.confirmYesText
			),
			h(
				'button',
				{
					'data-testid': 'consent-widget-confirm-lift-cancel',
					onClick: () => surface.controller.cancelLift(),
					type: 'button',
				},
				surface.cancelText
			),
		]
	);
};

/** A first-layer objection switch; visible, it delivers its objection route (§4.6). */
const objectionSwitch = (
	{ surface, refs, Switch }: PartsContext,
	control: SurfaceControl
): VNode | null =>
	Switch === undefined
		? null
		: h(Switch, {
				ariaLabel: surface.text.label(control),
				'data-inth-carrier': `objection:${control.id}`,
				'data-inth-control': control.id,
				disabled: control.disabled === true,
				key: control.id,
				modelValue: control.value === true,
				'onUpdate:modelValue': (value: boolean) => {
					void surface.banner?.actions.press(control.id, { value });
				},
				ref: refs.carrier(`objection:${control.id}`, control.id),
				size: 'small',
				testId: `consent-banner-objection-${control.id}`,
			});

/**
 * The envelope's links on a surface (impl/sdk.md §4.2), in the right-link
 * markup. The banner shows its first-layer rights, objection switches and
 * close; settings list each right with its status, a separate "allow
 * again" and the two-step confirmation. The links required on every page
 * are the provider's own region.
 */
export const sessionLinks = function sessionLinks(
	context: PartsContext,
	layer: 'first' | 'settings'
): VNode | null {
	const { surface, components } = context;
	const shown = layer === 'first' ? surface.banner : null;
	const rights =
		layer === 'first'
			? (shown?.rights ?? []).map((control) => ({
					control,
					exercised: (control.exercised?.length ?? 0) > 0,
					right: undefined as string | undefined,
				}))
			: surface.rightEntries;
	const objections = shown?.objections ?? [];
	const close = shown?.close;
	const stale =
		layer === 'settings' && surface.staleNote
			? h(
					'output',
					{ 'data-testid': 'consent-dialog-stale' },
					surface.staleNote
				)
			: null;
	if (rights.length + objections.length === 0 && !(close || surface.confirm)) {
		return stale;
	}
	const box = h(
		'div',
		mergeProps(slotAttrs(components?.banner?.rights, bannerStyles.rights), {
			'data-testid': `consent-${layer === 'first' ? 'banner' : 'dialog'}-links`,
		}),
		[
			...rights.map(({ control: c, right, exercised }) =>
				h('span', { key: `${c.id}:${right ?? ''}` }, [
					rightLink(context, c.id, layer, right),
					exercised
						? h(
								'output',
								{ 'data-testid': `consent-control-status-${c.id}` },
								` ${surface.exercisedText}`
							)
						: null,
					exercised && layer === 'settings'
						? h(
								'button',
								{
									'data-testid': `consent-control-lift-${right ?? c.id}`,
									onClick: () => surface.actions.lift(c.id, right),
									type: 'button',
								},
								surface.liftText
							)
						: null,
				])
			),
			...objections.map((c) => objectionSwitch(context, c)),
			close ? rightLink(context, close.id, layer) : null,
			layer === 'settings' ? liftConfirmation(surface) : null,
		]
	);
	return stale ? h(Fragment, [stale, box]) : box;
};

/** One link of the required region, bound and, for a notice carrier, delivering (§4.6). */
const requiredLink = function requiredLink(
	surface: SessionSurface,
	refs: SessionRefs,
	control: SurfaceControl,
	onClick: () => void,
	options: { carrier?: 'settingsLink' | 'noticeAtCollection'; href?: string }
): VNode {
	const { carrier, href } = options;
	return h(
		href === undefined ? 'button' : 'a',
		{
			class: bannerStyles.rightLink,
			'data-inth-carrier': carrier,
			'data-inth-control': control.id,
			'data-testid': `consent-control-${control.id}`,
			href,
			onClick,
			ref: carrier ? refs.carrier(carrier, control.id) : refs.bind(control.id),
			type: href === undefined ? 'button' : undefined,
		},
		[controlLabel(surface, control), optOutIcon(control)]
	);
};

/**
 * The links the envelope requires on every page (§4.2): the settings link
 * carrying an objectable notice, rights placed as persistent links with
 * their status, the notice at collection and the signal line, with the
 * contract-2 stylesheet. The provider mounts it on its own, so no banner,
 * dialog or trigger setting can remove it.
 */
export const SessionRequiredLinks = defineComponent({
	name: 'InthSessionRequiredLinks',
	props: {
		nonce: { default: undefined, type: String },
		surface: {
			required: true,
			type: Object as PropType<Readonly<Ref<SessionSurface | null>>>,
		},
	},
	setup(props) {
		let refs: SessionRefs | undefined;
		watch(
			() => props.surface.value?.controller,
			(controller) => {
				refs?.release();
				refs = controller ? createSessionRefs(controller) : undefined;
			},
			{ immediate: true }
		);
		onBeforeUnmount(() => refs?.release());
		const region = function region(surface: SessionSurface): VNode | null {
			const { persistent, text } = surface;
			const {
				settings,
				noticeAtCollection: nac,
				signalStatus: signal,
			} = persistent;
			if (
				!(refs && (settings || nac || signal || persistent.rights.length > 0))
			) {
				return null;
			}
			const bound = refs;
			return h(
				'nav',
				{
					'aria-label': persistent.label,
					class: `${SESSION_CLASSES.persistentLinks} ${bannerStyles.rights}`,
					'data-testid': 'consent-persistent-links',
					dir: text.dir,
					lang: text.language,
					...{
						[BANNER_OPEN_ATTRIBUTE]: surface.banner === null ? undefined : '',
					},
				},
				[
					settings
						? requiredLink(
								surface,
								bound,
								settings,
								() => surface.openSettings(),
								{ carrier: 'settingsLink' }
							)
						: null,
					...persistent.rights.map((right) =>
						h('span', { key: right.id }, [
							requiredLink(
								surface,
								bound,
								right,
								() =>
									surface.persistent.actions.pressRight(right.id, surface.host),
								{}
							),
							(right.exercised?.length ?? 0) > 0
								? h(
										'output',
										{ 'data-testid': `consent-control-status-${right.id}` },
										` ${surface.exercisedText}`
									)
								: null,
						])
					),
					nac
						? requiredLink(
								surface,
								bound,
								nac,
								() => {
									void surface.persistent.actions.press(nac.id);
								},
								{ carrier: 'noticeAtCollection', href: surface.noticeHref }
							)
						: null,
					signal
						? h(
								'output',
								{
									'data-inth-control': signal.id,
									'data-testid': 'consent-control-signal-status',
									ref: bound.bind(signal.id),
								},
								[controlLabel(surface, signal)]
							)
						: null,
				]
			);
		};
		return function render() {
			const surface = props.surface.value;
			return surface
				? [h('style', { nonce: props.nonce }, SESSION_CSS), region(surface)]
				: null;
		};
	},
});

/** The contract-2 renderers the provider hands the stock components, so a contract-1 page loads none of them. */
export const sessionParts = {
	controlLabel,
	equalWeight,
	links: sessionLinks,
	lockedContent,
	refuseOverride,
};

export type SessionParts = typeof sessionParts;
export type SessionPartsContext = PartsContext;
