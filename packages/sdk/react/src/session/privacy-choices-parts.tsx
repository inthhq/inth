'use client';

/**
 * The contract-2 parts the Privacy Choices prompt and dialog render from
 * the envelope controller: footer buttons bound to their envelope controls,
 * and the category group and rights rows, drawn by the same views contract
 * 1 uses (`CategoryGroupView`, `RightsRowView`) from `envelopePanel`. So a
 * contract-2 banner and dialog have contract 1's DOM, classes and test ids.
 */

import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import {
	envelopePanel,
	pressPanelRight,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	PanelCategory,
	PanelText,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { forwardRef as createForwardRef, useMemo } from 'react';
import type { Ref } from 'react';

import { CategoryGroupView } from '~/components/parts/category-group';
import type { CategoryRowModel } from '~/components/parts/category-group';
import {
	rightsRowTestIds,
	RightsRowView,
} from '~/components/parts/sale-rights-row';
import {
	composeRefs,
	useComposedRefs,
} from '~/components/shared/libs/compose-refs';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import { useSessionSurface } from '~/context/session-surface-context';
import type {
	ElementRef,
	SessionActionButtonProps,
	SessionCategoryGroupProps,
	SessionRightsRowsProps,
	SessionSurface,
} from '~/context/session-surface-context';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';

import { ControlLabel, withoutName } from './parts';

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
			onWarm,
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
				onWarm={onWarm}
				{...withoutName(surface, control, props)}
			>
				{content}
			</ConsentButton>
		);
	}
);

SessionActionButton.displayName = 'SessionActionButton';

/**
 * One ref callback per control for as long as the surface binds the same
 * way, so a re-render never unbinds and rebinds an element.
 */
const useControlRefs = function useControlRefs(
	surface: SessionSurface | null,
	carriers = false
): (control: string) => ElementRef | undefined {
	const bindRef = surface?.bindRef;
	const carrierRef = surface?.carrierRef;
	// Every control the surface may show: the envelope's and the banner's.
	const ids = [
		...new Set(
			[
				...(surface?.envelope?.controls ?? []),
				...(surface?.banner?.view.envelope.controls ?? []),
			].map((c) => c.id)
		),
	].join(' ');
	const refs = useMemo(() => {
		const out = new Map<string, ElementRef>();
		if (!(bindRef && carrierRef)) {
			return out;
		}
		for (const control of ids.split(' ').filter(Boolean)) {
			out.set(
				control,
				carriers
					? composeRefs(bindRef(control), carrierRef(`objection:${control}`))
					: bindRef(control)
			);
		}
		return out;
	}, [bindRef, carrierRef, carriers, ids]);
	return (control) => refs.get(control);
};

const rowText = (text: PanelText | null) =>
	text ? { dir: text.dir, lang: text.lang, text: text.text } : null;

/** The stale note's test id on each surface. */
const STALE_TEST_IDS = {
	'consent-banner': 'consent-banner-stale',
	'consent-dialog': 'consent-dialog-stale',
} as const;

/**
 * The envelope's settings rows as the Privacy Choices category group
 * (impl/sdk.md §4.2): the always-on row, each purpose switch with its
 * operation, separate and step switches in its vendor table, then the
 * objection switches. Edits stage in the controller's draft until Save;
 * objection and step switches press at once. With `rows: 'first-layer'`,
 * the banner's own objection switches, which deliver their objection
 * route once visible (§4.6).
 */
const SessionCategoryGroup = ({
	surface: testIdSurface,
	idPrefix,
	source,
	noStyle,
	stale,
	rows: which = 'settings',
	vendors,
	slotKey,
	vendorTableSlotKey,
	onReady,
}: SessionCategoryGroupProps) => {
	const surface = useSessionSurface();
	const refOf = useControlRefs(surface);
	const carrierRefOf = useControlRefs(surface, true);
	useBrowserLayoutEffect(() => {
		onReady?.();
	}, [onReady]);
	if (!surface) {
		return null;
	}
	const panel = envelopePanel(
		surface,
		testIdSurface === 'consent-banner' ? 'banner' : 'dialog'
	);
	const actions = source ? surface.actions.as(source) : surface.actions;
	const shown: readonly PanelCategory[] =
		which === 'first-layer' ? panel.firstLayerObjections : panel.categories;
	// A first-layer objection presses on the banner's own view, and
	// delivers its objection route once visible (§4.6).
	const firstLayer = new Set(
		panel.firstLayerObjections.flatMap((c) => (c.control ? [c.control.id] : []))
	);
	const toggle = (control: string, on: boolean) => {
		if (firstLayer.has(control)) {
			void surface.banner?.actions.press(control, { value: on });
		} else {
			actions.toggle(control, on);
		}
	};
	const rows = shown.map((category): CategoryRowModel => ({
		alwaysOn: category.alwaysOn,
		checked: category.checked,
		description: rowText(category.description),
		disabled: category.disabled,
		key: category.key,
		note: rowText(category.note),
		onToggle: (on) => {
			if (category.control) {
				toggle(category.control.id, on);
			}
		},
		switchProps: category.control
			? {
					'data-inth-carrier': firstLayer.has(category.control.id)
						? `objection:${category.control.id}`
						: undefined,
					'data-inth-control': category.control.id,
				}
			: undefined,
		switchRef: category.control
			? (firstLayer.has(category.control.id) ? carrierRefOf : refOf)(
					category.control.id
				)
			: undefined,
		title: rowText(category.title) ?? { text: '' },
		titleText: category.title.text,
		vendors: category.vendors.map((vendor) => ({
			checked: vendor.checked,
			description: vendor.purpose?.text,
			descriptionLang: vendor.purpose?.lang,
			disabled: vendor.disabled,
			id: vendor.key,
			name: rowText(vendor.name) ?? { text: '' },
			onToggle: (on) => toggle(vendor.control.id, on),
			switchProps: { 'data-inth-control': vendor.control.id },
			switchRef: refOf(vendor.control.id),
			toggleable: true,
		})),
	}));
	const note =
		stale && surface.staleNote ? (
			<output
				className={noStyle ? undefined : styles.note}
				data-testid={STALE_TEST_IDS[testIdSurface]}
			>
				{surface.staleNote}
			</output>
		) : null;
	if (rows.length === 0) {
		return note;
	}
	return (
		<>
			{note}
			<CategoryGroupView
				rows={rows}
				idPrefix={idPrefix}
				testIdPrefix={testIdSurface}
				copy={{
					alwaysOn: panel.copy.alwaysOn,
					vendors: panel.copy.vendors,
				}}
				noStyle={noStyle}
				vendors={vendors}
				slotKey={slotKey}
				vendorTableSlotKey={vendorTableSlotKey}
			/>
		</>
	);
};

/**
 * The envelope's right links as Privacy Choices rights rows (§4.2, §10.7):
 * Opt out exercises the right at once; Allow on an exercised right asks
 * for the two-step lift, whose confirmation opens in the row.
 */
const SessionRightsRows = ({
	surface: testIdSurface,
	idPrefix,
	source,
	noStyle,
	slotKey,
	onRecorded,
}: SessionRightsRowsProps) => {
	const surface = useSessionSurface();
	const refOf = useControlRefs(surface);
	if (!surface) {
		return null;
	}
	const panel = envelopePanel(
		surface,
		testIdSurface === 'consent-banner' ? 'banner' : 'dialog'
	);
	const actions = source ? surface.actions.as(source) : surface.actions;
	const { copy } = panel;
	return (
		<>
			{panel.rights.map((right) => (
				<RightsRowView
					key={`${right.control.id}:${right.key}`}
					idPrefix={idPrefix}
					idKey={`right-${right.key}`.replace(/[^\w-]/gu, '-')}
					testIds={rightsRowTestIds(testIdSurface, right.key)}
					title={rowText(right.title) ?? { text: '' }}
					description={
						right.note ??
						(right.selected === 'protect'
							? { text: surface.exercisedText }
							: null)
					}
					locked={right.locked}
					selected={right.selected}
					groupLabel={right.title.text}
					protectLabel={copy.protect}
					allowLabel={copy.allow}
					confirm={{
						allow: copy.confirmAllow,
						cancel: copy.confirmCancel,
						nudges: 0,
						onAllow: async () => {
							const result = await surface.controller.confirmLift(
								source ?? 'dialog'
							);
							if (result.ok) {
								onRecorded?.();
							}
						},
						onCancel: () => surface.controller.cancelLift(),
						open: right.confirming,
						title: copy.confirmTitle,
					}}
					onPress={(option) => {
						if (
							pressPanelRight(actions, surface.host, right, option) ===
							'protect'
						) {
							onRecorded?.();
						}
					}}
					rowRef={refOf(right.control.id)}
					rowProps={{ 'data-inth-control': right.control.id }}
					slotKey={slotKey}
					noStyle={noStyle}
				/>
			))}
		</>
	);
};

export { SessionActionButton, SessionCategoryGroup, SessionRightsRows };
