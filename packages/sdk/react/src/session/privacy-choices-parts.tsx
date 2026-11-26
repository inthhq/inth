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
import { useSurfaceSession } from '~/components/parts/use-surface-session';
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
			earlyTap,
			disabled,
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
				earlyTap={earlyTap ?? layer === 'first'}
				isPrimary={isPrimary}
				slotKey={slotKey}
				{...(baseClassName ? { baseClassName } : undefined)}
				{...(disabled === undefined ? undefined : { disabled })}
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

/** Ref callbacks by the surface's `bindRef`, which lives as long as its controller. */
const controlRefs = new WeakMap<object, Map<string, ElementRef>>();

/**
 * The ref callback that binds `control`'s element on `place`, the same one
 * on every render, so a re-render never unbinds and rebinds an element and
 * a change to one control leaves the others bound. With `carrier`, it also
 * delivers the control's objection route once visible (§4.6).
 */
const boundRef = function boundRef(
	surface: SessionSurface,
	place: string,
	control: string,
	carrier = false
): ElementRef {
	let refs = controlRefs.get(surface.bindRef);
	if (!refs) {
		refs = new Map();
		controlRefs.set(surface.bindRef, refs);
	}
	const key = `${place}\n${carrier ? 'carrier' : 'control'}\n${control}`;
	let ref = refs.get(key);
	if (!ref) {
		ref = carrier
			? composeRefs(
					surface.bindRef(control),
					surface.carrierRef(`objection:${control}`)
				)
			: surface.bindRef(control);
		refs.set(key, ref);
	}
	return ref;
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
 * objection and step switches press at once. A first-layer objection
 * delivers its objection route once visible (§4.6). With
 * `rows: 'first-layer'`, only the banner's own objection switches.
 */
const SessionCategoryGroup = ({
	surface: testIdSurface,
	idPrefix,
	source,
	noStyle,
	stale,
	rows: which = 'settings',
	vendors,
	only,
	onOpenVendors,
	slotKey,
	vendorTableSlotKey,
}: SessionCategoryGroupProps) => {
	const surface = useSessionSurface();
	if (!surface) {
		return null;
	}
	// One set of refs per place the group renders in: the banner, the
	// dialog, and the dialog's vendor sheet.
	const place = `${testIdSurface}:${idPrefix}`;
	const panel = envelopePanel(
		surface,
		testIdSurface === 'consent-banner' ? 'banner' : 'dialog'
	);
	const actions = source ? surface.actions.as(source) : surface.actions;
	const listed: readonly PanelCategory[] =
		which === 'first-layer' ? panel.firstLayerObjections : panel.categories;
	const shown =
		only === undefined ? listed : listed.filter((c) => c.key === only);
	// A first-layer objection presses on the banner's own view.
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
	const rows = shown.map((category): CategoryRowModel => {
		const id = category.control?.id;
		const carries = id !== undefined && firstLayer.has(id);
		return {
			alwaysOn: category.alwaysOn,
			checked: category.checked,
			description: rowText(category.description),
			disabled: category.disabled,
			key: category.key,
			note: rowText(category.note),
			onToggle: (on) => {
				if (id !== undefined) {
					toggle(id, on);
				}
			},
			switchProps:
				id === undefined
					? undefined
					: {
							'data-inth-carrier': carries ? `objection:${id}` : undefined,
							'data-inth-control': id,
						},
			switchRef:
				id === undefined ? undefined : boundRef(surface, place, id, carries),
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
				privacyPolicyUrl: vendor.policyUrl,
				switchProps: { 'data-inth-control': vendor.control.id },
				switchRef: boundRef(surface, place, vendor.control.id),
				toggleable: true,
			})),
		};
	});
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
				onOpenVendors={onOpenVendors}
				slotKey={slotKey}
				vendorTableSlotKey={vendorTableSlotKey}
			/>
		</>
	);
};

/**
 * The envelope's right links as Privacy Choices rights rows (§4.2, §10.7):
 * Opt out exercises the right at once; Allow on an exercised right asks
 * for the two-step lift, whose confirmation opens in the row. Pressing
 * Allow again while it is open nudges it, and each recorded choice is
 * announced, as contract 1's row does (RIGHT-04, LAW-04).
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
	const { session: layer } = useSurfaceSession();
	if (!surface) {
		return null;
	}
	const panel = envelopePanel(
		surface,
		testIdSurface === 'consent-banner' ? 'banner' : 'dialog'
	);
	const actions = source ? surface.actions.as(source) : surface.actions;
	const { copy } = panel;
	/** Say what was recorded, and show the dialog's "Saved" cue. */
	const recorded = () => {
		layer.announce(surface.slots['announce.saved']);
		onRecorded?.();
	};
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
						right.description ??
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
						description: copy.confirmDescription,
						nudges: right.nudges,
						onAllow: async () => {
							const result = await surface.controller.confirmLift(
								source ?? 'dialog'
							);
							if (result.ok) {
								recorded();
							}
						},
						onCancel: () => surface.controller.cancelLift(),
						open: right.confirming,
						title: copy.confirmTitle,
					}}
					onPress={async (option) => {
						const asked = right.confirming;
						const press = pressPanelRight(actions, right, option);
						if (press.outcome === 'cancel') {
							// Opt out with the question open: it stays opted out.
							surface.controller.cancelLift();
							return;
						}
						if (press.outcome === 'confirm' && asked) {
							// Asked again with the question open: say it again.
							layer.announce(copy.confirmTitle);
						}
						// Say "saved" once core has recorded the opt-out, never
						// for a press it refused.
						if (press.recorded && (await press.recorded)) {
							recorded();
						}
					}}
					// One ref per row: the rows of a multi-right control bind the
					// same control, each with its own element.
					rowRef={boundRef(
						surface,
						`${testIdSurface}:${idPrefix}:right:${right.key}`,
						right.control.id
					)}
					rowProps={{ 'data-inth-control': right.control.id }}
					slotKey={slotKey}
					noStyle={noStyle}
				/>
			))}
		</>
	);
};

export { SessionActionButton, SessionCategoryGroup, SessionRightsRows };
