'use client';

/**
 * The contract-2 parts the Privacy Choices prompt and dialog render from
 * the envelope controller: footer buttons bound to their envelope controls
 * and the category rows. They keep the new components' markup and classes,
 * and the shared contract-2 test ids (`session-dom-contract`).
 */

import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import { forwardRef as createForwardRef, useMemo } from 'react';
import type { Ref } from 'react';

import { ChoiceSwitch } from '~/components/parts/choice-switch';
import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import { useSessionSurface } from '~/context/session-surface-context';
import type {
	SessionActionButtonProps,
	SessionCategoryRowsProps,
	SessionSurface,
} from '~/context/session-surface-context';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';

import { ControlLabel, withoutName } from './parts';

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

/**
 * A footer button of the Privacy Choices prompt or dialog under a
 * contract-2 session. It carries the envelope control its action presses
 * (`data-inth-control`) and joins the render check. Its text is the
 * pack's, always (§5).
 */
const SessionActionButton = createForwardRef<
	HTMLButtonElement,
	SessionActionButtonProps
>(
	(
		{
			action,
			layer,
			isPrimary,
			look,
			onClick,
			slotKey,
			baseClassName,
			...props
		},
		ref
	) => {
		const surface = useSessionSurface();
		const actions = layer === 'first' ? surface?.first : surface?.settings;
		const id = actions?.controls[action];
		const view =
			layer === 'first' ? surface?.banner?.view.envelope : surface?.envelope;
		// Save commits the draft; it is no envelope control of its own.
		const control = view?.controls.find((c) => c.id === id);
		const bindRef = surface?.bindRef;
		const controlId = control?.id;
		const controlRef = useMemo(
			() => (controlId ? bindRef?.(controlId) : undefined),
			[bindRef, controlId]
		);
		const composedRef = useComposedRefs(
			ref as Ref<HTMLButtonElement>,
			controlRef
		);
		// Every word is the pack's: the control's label, or Save's
		// (`control.save`), which is no envelope control of its own.
		const content =
			surface && control ? (
				<ControlLabel
					surface={surface}
					control={control}
				/>
			) : (
				(surface?.labels[action] ?? '')
			);
		return (
			<ConsentButton
				ref={composedRef}
				action="custom-consent"
				performDefaultAction={false}
				consentAction={action}
				earlyTap={layer === 'first'}
				isPrimary={isPrimary}
				slotKey={slotKey}
				{...(baseClassName ? { baseClassName } : undefined)}
				{...look}
				data-inth-control={controlId}
				onClick={onClick}
				{...withoutName(surface, control, props)}
			>
				{content}
			</ConsentButton>
		);
	}
);

SessionActionButton.displayName = 'SessionActionButton';

/** One envelope row in the Privacy Choices category markup, its nested rows under it. */
const SessionCategoryRow = ({
	surface,
	row,
	idPrefix,
	source,
	noStyle,
}: {
	surface: SessionSurface;
	row: SurfaceRowView;
	idPrefix: string;
	source: SessionCategoryRowsProps['source'];
	noStyle?: boolean;
}) => {
	const { bindRef } = surface;
	const ref = useMemo(() => bindRef(row.id), [bindRef, row.id]);
	const nameId = `${idPrefix}-row-${row.id.replace(/[^\w-]/gu, '-')}`;
	const descriptionId = `${nameId}-description`;
	const noteId = `${nameId}-note`;
	const describedBy =
		[row.description ? descriptionId : '', row.note ? noteId : '']
			.filter(Boolean)
			.join(' ') || undefined;
	const langOf = (lang: string | undefined) =>
		lang === undefined || lang === surface.text.language ? undefined : lang;
	const actions = source ? surface.actions.as(source) : surface.actions;
	return (
		<div
			className={cx(noStyle, styles.category)}
			data-category={row.id}
			data-testid={`consent-widget-accordion-item-${row.id}`}
		>
			<div className={cx(noStyle, styles.categoryRow)}>
				<div className={cx(noStyle, styles.categoryText)}>
					<span
						className={cx(noStyle, styles.categoryName)}
						id={nameId}
						lang={row.lang === surface.text.language ? undefined : row.lang}
					>
						{row.title}
					</span>
					{row.description ? (
						<span
							className={cx(noStyle, styles.categoryDescription)}
							id={descriptionId}
							lang={langOf(row.descriptionLang)}
							data-testid={`consent-widget-description-${row.id}`}
						>
							{row.description}
						</span>
					) : null}
					{row.note ? (
						<span
							className={cx(noStyle, styles.categoryDescription)}
							id={noteId}
							lang={langOf(row.noteLang)}
							data-testid={`consent-widget-note-${row.id}`}
						>
							{row.note}
						</span>
					) : null}
				</div>
				<ChoiceSwitch
					ref={ref}
					checked={row.checked}
					disabled={row.disabled}
					noStyle={noStyle}
					aria-label={row.title}
					aria-describedby={describedBy}
					data-inth-control={row.id}
					data-testid={`consent-widget-switch-${row.id}`}
					onCheckedChange={(value) => actions.toggle(row.id, value)}
				/>
			</div>
			{row.children.length > 0 ? (
				<div
					className={cx(noStyle, expandStyles.group)}
					data-testid={`consent-widget-nested-${row.id}`}
				>
					{row.children.map((child) => (
						<SessionCategoryRow
							key={child.id}
							surface={surface}
							row={child}
							idPrefix={idPrefix}
							source={source}
							noStyle={noStyle}
						/>
					))}
				</div>
			) : null}
		</div>
	);
};

/** The stale note and category group ids on each surface the rows render in. */
const SESSION_ROW_TEST_IDS = {
	'consent-banner': {
		group: 'consent-banner-category-group',
		stale: 'consent-banner-stale',
	},
	'consent-dialog': {
		group: 'consent-dialog-category-group',
		stale: 'consent-dialog-stale',
	},
} as const;

/**
 * The settings rows of a contract-2 envelope (impl/sdk.md §4.2) as the
 * Privacy Choices category group: purpose switches with their nested
 * operation, separate and step rows, then objection switches. Edits stage
 * in the controller's draft until Save; objection and step switches press
 * at once.
 */
const SessionCategoryRows = ({
	surface: testIdSurface,
	idPrefix,
	source,
	noStyle,
	stale,
	onReady,
}: SessionCategoryRowsProps) => {
	const surface = useSessionSurface();
	useBrowserLayoutEffect(() => {
		onReady?.();
	}, [onReady]);
	if (!surface) {
		return null;
	}
	const note =
		stale && surface.staleNote ? (
			<output
				className={cx(noStyle, styles.note)}
				data-testid={SESSION_ROW_TEST_IDS[testIdSurface].stale}
			>
				{surface.staleNote}
			</output>
		) : null;
	if (surface.rowViews.length === 0) {
		return note;
	}
	return (
		<div
			className={cx(noStyle, expandStyles.group)}
			data-testid={SESSION_ROW_TEST_IDS[testIdSurface].group}
		>
			{note}
			{surface.rowViews.map((row) => (
				<SessionCategoryRow
					key={row.id}
					surface={surface}
					row={row}
					idPrefix={idPrefix}
					source={source}
					noStyle={noStyle}
				/>
			))}
		</div>
	);
};

export { SessionActionButton, SessionCategoryRows };
