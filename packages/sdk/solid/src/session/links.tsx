/**
 * The envelope's links on a surface: right links on the banner and in
 * settings, first-layer objection switches and the two-step lift's
 * confirmation. The markup is React's `session/links.tsx`, element for
 * element.
 */
import dialogStyles from '@inth/sdk/ui/styles/components/consent-dialog';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import type {
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { equalWeight } from '@inth/sdk/ui/utils/surface-parts';
import type { EqualWeight } from '@inth/sdk/ui/utils/surface-parts';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import type { JSX } from '@solidjs/web';
import { children, createMemo, For, omit, Show } from 'solid-js';
import type { Accessor, Component } from 'solid-js';

import { Box } from '../components/box';
import type { BoxProps } from '../components/box';
import { useConsentTracking } from '../context/consent-tracking-context';
import { useSessionSurface } from '../hooks';
import { useSlotProps } from '../hooks/use-slot-props';
import { useTheme } from '../hooks/use-theme';
import { applyRef, callHandler } from '../primitives/dom-props';
import { SwitchRoot } from '../primitives/switch/switch-root';
import type { SessionSurface } from '../runtime/session-surface';
import { useSessionRefs } from './element-refs';
import { ControlLabel, OptOutIcon, useLockedControl } from './parts';

/** Props for {@link SessionRightLink}. */
export interface SessionRightLinkProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'type'
> {
	/** The envelope control id of the link. */
	control: string;
	/** One right of an alternative group, as settings list them. */
	controlRight?: string | undefined;
	/** Written to `data-right`. */
	right?: string;
	/**
	 * The surface's links group it sits in; left out, the nearest surface
	 * root's `uiSource` decides.
	 */
	layer?: 'first' | 'settings';
	/** Drop the stock class. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * A right link, the notice-at-collection link or close, bound to its
 * envelope control. A locked control renders the pack's text whatever
 * `children` or `aria-label` say. A control the envelope does not offer
 * renders nothing.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <SessionRightLink control="right:opt-out" layer="first" />
 * ```
 */
export const SessionRightLink: Component<SessionRightLinkProps> = (props) => {
	const surface = useSessionSurface();
	const theme = useTheme();
	const tracking = useConsentTracking();
	const refs = useSessionRefs();
	// The banner keeps showing what it opened with after delivery ends the
	// first layer.
	const entry = createMemo(() => {
		const current = surface();
		return (
			current?.envelope?.controls.find((c) => c.id === props.control) ??
			current?.banner?.view.envelope.controls.find(
				(c) => c.id === props.control
			)
		);
	});
	const own = children(() => props.children);
	const hasOwn = () => own() !== undefined && own() !== null;
	const name = useLockedControl(surface, entry, props, hasOwn);
	const bindControl = refs.bind(() => entry()?.id);
	const groupLabel = () =>
		surface()?.rightEntries.find(
			(candidate) =>
				candidate.control.id === props.control &&
				candidate.right === props.controlRight
		)?.label;
	const slot = useSlotProps(
		() => 'banner.rightLink',
		() => ({
			baseClass: surfaceStyles.rightLink,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const rest = omit(
		props,
		'aria-label',
		'aria-labelledby',
		'children',
		'class',
		'control',
		'controlRight',
		'layer',
		'noStyle',
		'onClick',
		'ref',
		'right',
		'style'
	);

	return (
		<Show when={surface() ? entry() : undefined}>
			{(control) => (
				<button
					ref={(node) => {
						bindControl(node);
						applyRef(props.ref, node);
					}}
					type="button"
					{...slot()}
					data-action="right"
					data-right={props.right}
					data-inth-control={control().id}
					data-inth-rights={
						(control().rights?.length ?? 0) > 0
							? control().rights?.join(' ')
							: undefined
					}
					data-testid={`consent-banner-right-link-${control().id}`}
					onClick={(event) => {
						callHandler(props.onClick, event);
						const current = surface();
						if (event.defaultPrevented || !current) {
							return;
						}
						const onBanner =
							props.layer === undefined
								? tracking.uiSource === 'banner'
								: props.layer === 'first';
						const actions = onBanner
							? (current.banner?.actions ?? current.actions)
							: current.actions;
						const pressed = control();
						if (pressed.kind === 'right-link') {
							actions.pressRight(pressed.id, current.host, props.controlRight);
						} else if (pressed.kind === 'close') {
							actions.close();
						} else {
							void actions.press(pressed.id);
						}
					}}
					{...rest}
					aria-label={name.label()}
					aria-labelledby={name.labelledBy()}
				>
					<Show
						when={name.locked() || !(hasOwn() || groupLabel())}
						fallback={hasOwn() ? own() : groupLabel()}
					>
						<Show when={surface()}>
							{(current) => (
								<ControlLabel
									surface={current()}
									control={control()}
								/>
							)}
						</Show>
						<OptOutIcon control={control()} />
					</Show>
				</button>
			)}
		</Show>
	);
};

/**
 * A first-layer objection switch. Once visible, it delivers its objection
 * route.
 */
const SessionObjection: Component<{
	surface: SessionSurface;
	control: SurfaceControl;
}> = (props) => {
	const refs = useSessionRefs();
	const bindSwitch = refs.carrier(
		() => `objection:${props.control.id}` as const,
		() => props.control.id
	);

	return (
		<SwitchRoot
			ref={bindSwitch}
			aria-label={props.surface.text.label(props.control)}
			checked={props.control.value === true}
			disabled={props.control.disabled === true}
			data-inth-carrier={`objection:${props.control.id}`}
			data-inth-control={props.control.id}
			data-testid={`consent-banner-objection-${props.control.id}`}
			onCheckedChange={(value) => {
				void props.surface.banner?.actions.press(props.control.id, { value });
			}}
			size="small"
		/>
	);
};

/** The two-step lift's confirmation, open until the deadline. */
const LiftConfirmation: Component<{
	surface: SessionSurface;
	noStyle: boolean;
}> = (props) => {
	const deadline = () =>
		props.surface.confirm ? new Date(props.surface.confirm.deadline) : null;

	return (
		<Show when={deadline()}>
			{(until) => (
				<output
					role="alert"
					class={props.noStyle ? undefined : dialogStyles.confirm}
					data-deadline={until().toISOString()}
					data-testid="consent-widget-confirm-opt-back-in"
				>
					{props.surface.confirmText}{' '}
					<time datetime={until().toISOString()}>
						{until().toLocaleTimeString(props.surface.text.language, {
							hour: '2-digit',
							minute: '2-digit',
						})}
					</time>
					<button
						type="button"
						class={props.noStyle ? undefined : dialogStyles.textButton}
						data-testid="consent-widget-confirm-opt-back-in-yes"
						onClick={() => {
							void props.surface.controller.confirmOptBackIn();
						}}
					>
						{props.surface.confirmYesText}
					</button>
					<button
						type="button"
						class={props.noStyle ? undefined : dialogStyles.textButton}
						data-testid="consent-widget-confirm-opt-back-in-cancel"
						onClick={() => props.surface.controller.cancelOptBackIn()}
					>
						{props.surface.cancelText}
					</button>
				</output>
			)}
		</Show>
	);
};

interface LinkEntry {
	readonly key: string;
	readonly control: SurfaceControl;
	readonly exercised: boolean;
	/** Why "allow again" is refused now, in the visitor's words. */
	readonly liftNote: string | undefined;
	readonly right: string | undefined;
}

/** Props for {@link SessionLinks}. */
export interface SessionLinksProps extends Omit<BoxProps, 'slotKey'> {
	/** The banner's first-layer links, or every right in settings. */
	layer: 'first' | 'settings';
}

/**
 * The envelope's links on a surface. The banner shows its first-layer
 * rights and objection switches (never Close: the stock first layer ends
 * with its decision or acknowledgement). Settings list each right with its
 * status, a separate "allow again" and the two-step confirmation. The
 * links required on every page are the provider's own region.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <SessionLinks layer="first" />
 * ```
 */
export const SessionLinks: Component<SessionLinksProps> = (props) => {
	const surface = useSessionSurface();
	const theme = useTheme();
	const noStyle = () => theme().noStyle === true;
	const settings = () => props.layer === 'settings';
	const rights = createMemo<readonly LinkEntry[]>(() => {
		const current = surface();
		if (!current) {
			return [];
		}
		return settings()
			? current.rightEntries.map(({ control, exercised, liftNote, right }) => ({
					control,
					exercised,
					key: `${control.id}:${right ?? ''}`,
					liftNote,
					right: right as string | undefined,
				}))
			: (current.banner?.rights ?? []).map((control) => ({
					control,
					exercised: (control.exercised?.length ?? 0) > 0,
					key: `${control.id}:`,
					liftNote: undefined,
					right: undefined,
				}));
	});
	const objections = createMemo<readonly SurfaceControl[]>(() =>
		settings() ? [] : (surface()?.banner?.objections ?? [])
	);
	const hasBox = () =>
		rights().length + objections().length > 0 || Boolean(surface()?.confirm);
	const rest = omit(props, 'layer');
	const cx = (name: string | undefined) => (noStyle() ? undefined : name);

	return (
		<Show when={surface()}>
			{(current) => (
				<>
					<Show when={settings() && current().staleNote}>
						<output
							class={cx(dialogStyles.note)}
							data-testid="consent-dialog-stale"
						>
							{current().staleNote}
						</output>
					</Show>
					<Show when={hasBox()}>
						<Box
							slotKey="banner.rights"
							data-testid={`consent-${settings() ? 'dialog' : 'banner'}-links`}
							{...rest}
						>
							<For
								each={rights()}
								keyed={(entry) => entry.key}
							>
								{(entry) => (
									<span class={settings() ? cx(dialogStyles.right) : undefined}>
										<SessionRightLink
											control={entry().control.id}
											controlRight={entry().right}
											layer={props.layer}
										/>
										<Show when={entry().exercised}>
											<output
												data-testid={`consent-control-status-${entry().control.id}`}
											>
												{' '}
												{current().exercisedText}
											</output>
										</Show>
										<Show when={entry().exercised && settings()}>
											<button
												type="button"
												class={cx(dialogStyles.textButton)}
												data-testid={`consent-control-opt-back-in-${entry().right ?? entry().control.id}`}
												// Held by a live signal: shown, not pressable, and it says why.
												aria-disabled={entry().liftNote ? 'true' : undefined}
												aria-describedby={
													entry().liftNote
														? `consent-lift-note-${entry().right ?? entry().control.id}`
														: undefined
												}
												onClick={() =>
													current().actions.lift(
														entry().control.id,
														entry().right
													)
												}
											>
												{current().liftText}
											</button>
										</Show>
										<Show
											when={entry().exercised && settings() && entry().liftNote}
										>
											<span
												id={`consent-lift-note-${entry().right ?? entry().control.id}`}
												class={cx(dialogStyles.note)}
												data-testid={`consent-control-opt-back-in-note-${entry().right ?? entry().control.id}`}
											>
												{' '}
												{entry().liftNote}
											</span>
										</Show>
									</span>
								)}
							</For>
							<For
								each={objections()}
								keyed={(control) => control.id}
							>
								{(control) => (
									<SessionObjection
										surface={current()}
										control={control()}
									/>
								)}
							</For>
							<Show when={settings()}>
								<LiftConfirmation
									surface={current()}
									noStyle={noStyle()}
								/>
							</Show>
						</Box>
					</Show>
				</>
			)}
		</Show>
	);
};

/**
 * First-layer text: the pack's `firstLayer.title` or `firstLayer.body`,
 * with `lang` and `dir` for text kept in another language than the
 * surface. Host props never replace it. The banner keeps the text it
 * opened with after delivery ends the first layer.
 *
 * @param surface - The session surface.
 * @param which - The title or the body.
 */
export const bannerText = function bannerText(
	surface: SessionSurface,
	which: 'title' | 'body'
): { content: string; lang?: string; dir?: 'ltr' | 'rtl' } {
	const shown: SurfaceLabel | null | undefined = surface.banner?.[which];
	const content =
		shown?.text ?? (which === 'title' ? surface.title : surface.description);
	return shown && shown.lang !== surface.text.language
		? {
				content: content ?? '',
				dir: getTextDirection(shown.lang),
				lang: shown.lang,
			}
		: { content: content ?? '' };
};

/**
 * One look for a `weight: 'equal'` group: the lead action's variant and
 * mode for every action in it, and the class that sizes them alike.
 *
 * @param state - Returns the footer's `equal` and `primaryActions`.
 * @returns An accessor of the group's look.
 */
export const useEqualWeight = function useEqualWeight(
	state: () => Parameters<typeof equalWeight>[0]
): Accessor<EqualWeight> {
	const theme = useTheme();
	return createMemo(() => equalWeight(state(), theme().theme));
};
