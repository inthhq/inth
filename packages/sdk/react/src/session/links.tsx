'use client';

import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
import dialogStyles from '@inth/sdk/ui/styles/components/consent-dialog';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import type { Theme } from '@inth/sdk/ui/theme';
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import {
	panelClose,
	panelNoticeAction,
	panelVendorSheet,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { equalWeight as equalWeightBase } from '@inth/sdk/ui/utils/surface-parts';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { forwardRef as createForwardRef, useMemo } from 'react';
import type { MouseEvent, Ref } from 'react';

import {
	composeRefs,
	useComposedRefs,
} from '~/components/shared/libs/compose-refs';
import { Slot } from '~/components/shared/libs/slot';
import { Box } from '~/components/shared/primitives/box';
import type { BoxProps } from '~/components/shared/primitives/box';
import * as PreferenceItem from '~/components/shared/ui/preference-item';
import * as RadixSwitch from '~/components/shared/ui/switch';
import { useConsentTracking } from '~/context/consent-tracking-context';
import { useSessionSurface } from '~/context/session-surface-context';
import type {
	EqualWeight,
	SessionParts,
	SessionRightLinkProps,
	SessionRowProps,
	SessionSurface,
} from '~/context/session-surface-context';
import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/use-ui-config';
import { getSlotProps, mergeSlotProps } from '~/utils/merge-slot-props';

import { boundContent, ControlLabel, OptOutIcon, withoutName } from './parts';
import {
	SessionActionButton,
	SessionCategoryGroup,
	SessionRightsRows,
} from './privacy-choices-parts';

/**
 * A right link, the notice-at-collection link or close, bound to its
 * envelope control. A locked control renders the pack's text whatever
 * `children` or `aria-label` say (§4.2 locked controls).
 */
const SessionRightLink = createForwardRef<
	HTMLButtonElement,
	SessionRightLinkProps
>(
	(
		{
			control,
			controlRight,
			children,
			asChild,
			className,
			style,
			noStyle,
			onClick,
			right,
			layer,
			...props
		},
		ref
	) => {
		const session = useSessionSurface();
		const { components } = useUIConfig();
		const { noStyle: contextNoStyle } = useTheme();
		const { uiSource } = useConsentTracking();
		// The banner keeps showing what it opened with after delivery ends the first layer.
		const entry =
			session?.envelope?.controls.find((c) => c.id === control) ??
			session?.banner?.view.envelope.controls.find((c) => c.id === control);
		const bindRef = session?.bindRef;
		const entryId = entry?.id;
		const entryRef = useMemo(
			() => (entryId ? bindRef?.(entryId) : undefined),
			[bindRef, entryId]
		);
		const composedRef = useComposedRefs(
			ref as Ref<HTMLButtonElement>,
			entryRef
		);
		if (!(session && entry)) {
			return null;
		}
		const groupLabel = session.rightEntries.find(
			(e) => e.control.id === control && e.right === controlRight
		)?.label;
		const label = groupLabel ?? (
			<>
				<ControlLabel
					surface={session}
					control={entry}
				/>
				<OptOutIcon control={entry} />
			</>
		);
		const domProps = withoutName(session, entry, props);
		const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			const onBanner =
				layer === undefined ? uiSource === 'banner' : layer === 'first';
			const actions = onBanner
				? (session.banner?.actions ?? session.actions)
				: session.actions;
			if (entry.kind === 'right-link') {
				actions.pressRight(entry.id, session.host, controlRight);
			} else if (entry.kind === 'close') {
				actions.close();
			} else {
				void actions.press(entry.id);
			}
		};
		const Comp = asChild ? Slot : 'button';
		return (
			<Comp
				ref={composedRef}
				type={asChild ? undefined : 'button'}
				{...mergeSlotProps(getSlotProps(components, 'banner.rightLink'), {
					baseClassName: surfaceStyles.rightLink,
					className,
					noStyle: noStyle ?? contextNoStyle,
					style,
				})}
				data-action="right"
				data-right={right}
				data-inth-control={entry.id}
				data-inth-rights={
					entry.rights && entry.rights.length > 0
						? entry.rights.join(' ')
						: undefined
				}
				data-testid={`consent-banner-right-link-${entry.id}`}
				onClick={handleClick}
				{...domProps}
			>
				{boundContent(session, entry, children, asChild, label)}
			</Comp>
		);
	}
);

SessionRightLink.displayName = 'SessionRightLink';

/** A first-layer objection switch; visible, it delivers its objection route (§4.6). */
const SessionObjection = ({
	session,
	control,
}: {
	session: SessionSurface;
	control: SurfaceControl;
}) => {
	const { bindRef, carrierRef } = session;
	const ref = useMemo(
		() =>
			composeRefs(bindRef(control.id), carrierRef(`objection:${control.id}`)),
		[bindRef, carrierRef, control.id]
	);
	return (
		<RadixSwitch.Root
			ref={ref}
			aria-label={session.text.label(control)}
			checked={control.value === true}
			disabled={control.disabled === true}
			data-inth-carrier={`objection:${control.id}`}
			data-inth-control={control.id}
			data-testid={`consent-banner-objection-${control.id}`}
			onCheckedChange={(value: boolean) => {
				void session.banner?.actions.press(control.id, { value });
			}}
			size="small"
		/>
	);
};

/** The two-step lift's confirmation, open until the deadline (§10.7). */
const LiftConfirmation = ({
	session,
	noStyle,
}: {
	session: SessionSurface;
	noStyle: boolean;
}) => {
	const { confirm } = session;
	if (!confirm) {
		return null;
	}
	const deadline = new Date(confirm.deadline);
	return (
		<output
			role="alert"
			className={noStyle ? undefined : dialogStyles.confirm}
			data-deadline={deadline.toISOString()}
			data-testid="consent-widget-confirm-lift"
		>
			{session.confirmText}{' '}
			<time dateTime={deadline.toISOString()}>
				{deadline.toLocaleTimeString(session.text.language, {
					hour: '2-digit',
					minute: '2-digit',
				})}
			</time>
			<button
				type="button"
				className={noStyle ? undefined : dialogStyles.textButton}
				data-testid="consent-widget-confirm-lift-yes"
				onClick={() => {
					void session.controller.confirmLift();
				}}
			>
				{session.confirmYesText}
			</button>
			<button
				type="button"
				className={noStyle ? undefined : dialogStyles.textButton}
				data-testid="consent-widget-confirm-lift-cancel"
				onClick={() => session.controller.cancelLift()}
			>
				{session.cancelText}
			</button>
		</output>
	);
};

/**
 * The envelope's links on a surface (impl/sdk.md §4.2), composed from the
 * right-link part. The banner shows its first-layer rights and objection
 * switches (never Close: the stock first layer ends with its decision or
 * acknowledgement); settings list each right with its status, a separate
 * "allow again" and the two-step confirmation. The links required on every
 * page are `ConsentSessionProvider`'s own region.
 */
const SessionLinks = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'> & { layer: 'first' | 'settings' }
>(({ layer, ...props }, ref) => {
	const session = useSessionSurface();
	const noStyle = useTheme().noStyle === true;
	if (!session) {
		return null;
	}
	const shown = layer === 'first' ? session.banner : null;
	const rights =
		layer === 'first'
			? (shown?.rights ?? []).map((control) => ({
					control,
					exercised: (control.exercised?.length ?? 0) > 0,
					liftNote: undefined as string | undefined,
					right: undefined as string | undefined,
				}))
			: session.rightEntries.map(({ control, exercised, liftNote, right }) => ({
					control,
					exercised,
					liftNote,
					right: right as string | undefined,
				}));
	const objections = shown?.objections ?? [];
	const settings = layer === 'settings';
	const stale =
		settings && session.staleNote ? (
			<output
				className={noStyle ? undefined : dialogStyles.note}
				data-testid="consent-dialog-stale"
			>
				{session.staleNote}
			</output>
		) : null;
	if (rights.length + objections.length === 0 && !session.confirm) {
		return stale;
	}
	return (
		<>
			{stale}
			<Box
				ref={ref}
				data-testid={`consent-${layer === 'first' ? 'banner' : 'dialog'}-links`}
				slotKey="banner.rights"
				{...props}
			>
				{rights.map(({ control: c, right, exercised, liftNote }) => (
					<span
						key={`${c.id}:${right ?? ''}`}
						className={settings && !noStyle ? dialogStyles.right : undefined}
					>
						<SessionRightLink
							control={c.id}
							controlRight={right}
							layer={layer}
						/>
						{exercised ? (
							<output data-testid={`consent-control-status-${c.id}`}>
								{' '}
								{session.exercisedText}
							</output>
						) : null}
						{exercised && layer === 'settings' ? (
							<button
								type="button"
								className={noStyle ? undefined : dialogStyles.textButton}
								data-testid={`consent-control-lift-${right ?? c.id}`}
								// Held by a live signal: shown, not pressable, and it says why.
								aria-disabled={liftNote ? true : undefined}
								aria-describedby={
									liftNote ? `consent-lift-note-${right ?? c.id}` : undefined
								}
								onClick={() => session.actions.lift(c.id, right)}
							>
								{session.liftText}
							</button>
						) : null}
						{exercised && layer === 'settings' && liftNote ? (
							<span
								id={`consent-lift-note-${right ?? c.id}`}
								className={noStyle ? undefined : dialogStyles.note}
								data-testid={`consent-control-lift-note-${right ?? c.id}`}
							>
								{' '}
								{liftNote}
							</span>
						) : null}
					</span>
				))}
				{objections.map((c) => (
					<SessionObjection
						key={c.id}
						session={session}
						control={c}
					/>
				))}
				{settings ? (
					<LiftConfirmation
						session={session}
						noStyle={noStyle}
					/>
				) : null}
			</Box>
		</>
	);
});

SessionLinks.displayName = 'SessionLinks';

/** `lang` for text in another language than the surface (§5.4), else nothing. */
const langOf = (surface: SessionSurface, lang: string | undefined) =>
	lang === undefined || lang === surface.text.language ? undefined : lang;

/**
 * An envelope row (impl/sdk.md §4.2) in the category row's markup. Its note
 * and nested operation, separate and step rows sit under the switch row,
 * always visible, so the render check finds every control.
 */
const SessionRow = ({ row, noStyle, Trigger, Switch }: SessionRowProps) => {
	const session = useSessionSurface();
	const bindRef = session?.bindRef;
	const ref = useMemo(() => bindRef?.(row.id), [bindRef, row.id]);
	if (!session) {
		return null;
	}
	return (
		<PreferenceItem.Root
			className={noStyle ? undefined : accordionStyles.item}
			data-testid={`consent-widget-accordion-item-${row.id}`}
			disabled={row.disabled}
			noStyle
			slotKey="accordion-item.root"
		>
			<Trigger slotKey="accordion.triggerRow">
				<PreferenceItem.Header
					noStyle
					slotKey="accordion.header"
				>
					<PreferenceItem.Title
						className={noStyle ? undefined : accordionStyles.title}
						lang={row.lang === session.text.language ? undefined : row.lang}
						noStyle
						slotKey="accordion.title"
					>
						{row.title}
					</PreferenceItem.Title>
				</PreferenceItem.Header>
				<PreferenceItem.Control
					className={noStyle ? undefined : accordionStyles.control}
					noStyle
					slotKey="accordion.control"
				>
					<Switch
						ref={ref}
						aria-label={row.title}
						checked={row.checked}
						data-inth-control={row.id}
						data-testid={`consent-widget-switch-${row.id}`}
						disabled={row.disabled}
						onCheckedChange={(value: boolean) =>
							session.actions.toggle(row.id, value)
						}
						size="small"
					/>
				</PreferenceItem.Control>
			</Trigger>
			{row.description || row.note || row.children.length > 0 ? (
				<div
					className={noStyle ? undefined : accordionStyles.list}
					data-testid={`consent-widget-nested-${row.id}`}
				>
					{row.description ? (
						<p
							lang={langOf(session, row.descriptionLang)}
							data-testid={`consent-widget-description-${row.id}`}
						>
							{row.description}
						</p>
					) : null}
					{row.note ? (
						<p
							lang={langOf(session, row.noteLang)}
							data-testid={`consent-widget-note-${row.id}`}
						>
							{row.note}
						</p>
					) : null}
					{row.children.map((child: SurfaceRowView) => (
						<SessionRow
							key={child.id}
							row={child}
							noStyle={noStyle}
							Trigger={Trigger}
							Switch={Switch}
						/>
					))}
				</div>
			) : null}
		</PreferenceItem.Root>
	);
};

/** A `weight: 'equal'` group's one look (§4.6): the lead action's appearance for every action in it. */
const equalWeight = function equalWeight(
	state: { equal?: readonly string[]; primaryActions: readonly string[] },
	theme: Theme | undefined
): EqualWeight {
	return equalWeightBase(
		state as Parameters<typeof equalWeightBase>[0],
		theme
	) as EqualWeight;
};

/**
 * First-layer text: the pack's `firstLayer.title` or `firstLayer.body`,
 * with `lang` and `dir` for text kept in another language (§5.4). Host
 * props never replace it under contract 2.
 */
const bannerText = function bannerText(
	session: SessionSurface,
	which: 'title' | 'body'
): { content: string; lang?: string; dir?: 'ltr' | 'rtl' } {
	const shown: SurfaceLabel | null | undefined = session.banner?.[which];
	const content =
		shown?.text ?? (which === 'title' ? session.title : session.description);
	return shown && shown.lang !== session.text.language
		? {
				content: content ?? '',
				dir: getTextDirection(shown.lang),
				lang: shown.lang,
			}
		: { content: content ?? '' };
};

/** The contract-2 renderers the stock components hand over to under `ConsentSessionProvider`. */
export const sessionParts: SessionParts = {
	ActionButton: SessionActionButton,
	CategoryGroup: SessionCategoryGroup,
	Links: SessionLinks,
	RightLink: SessionRightLink,
	RightsRows: SessionRightsRows,
	Row: SessionRow,
	bannerText,
	close: panelClose,
	equalWeight,
	noticeAction: panelNoticeAction,
	vendorSheet: panelVendorSheet,
};
