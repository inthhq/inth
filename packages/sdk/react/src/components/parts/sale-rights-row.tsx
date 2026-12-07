'use client';

/**
 * The statutory rights row: a segmented control for selling, sharing and
 * targeted ads, the confirmation that opting back in needs, and the GPC
 * note. Shared by the Privacy Choices banner panels and the dialog.
 */

import {
	confirmSaleRightThen,
	pressSaleRight,
	resolveSaleRight,
} from '@inth/sdk/engine';
import type { RightOption, SaveUISource } from '@inth/sdk/engine';
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import {
	resolvePrivacyChoicesCopy,
	resolveSaleAnnouncement,
	resolveSaleRightCopy,
} from '@inth/sdk/surface-state';
import type { SaleAnnouncementOutcome } from '@inth/sdk/surface-state';

import { useTranslations } from '~/component-hooks/use-translations';
import { useSnapshot } from '~/hooks';
import { useKernel } from '~/use-kernel';

import { RightsRowView, rightsRowTestIds } from './rights-row-view';
import type {
	RightsRowTestIds,
	RightsRowText,
	RightsRowViewProps,
} from './rights-row-view';
import {
	rightsBundleOf,
	useOptOutReceiptData,
	useSurfaceSession,
} from './use-surface-session';

export { RightsRowView, rightsRowTestIds };
export type { RightsRowTestIds, RightsRowText, RightsRowViewProps };

/** Surfaces that render the rights row, by their test-id prefix. */
export type RightsRowSurface = 'consent-banner' | 'consent-dialog';

/**
 * The row's test ids on each surface, spelled out so each one matches
 * `internals/conformance/src/contract/test-ids.ts`.
 */
const ROW_TEST_IDS = {
	'consent-banner': {
		allow: 'consent-banner-right-option-sale-allow',
		confirm: 'consent-banner-confirm',
		confirmAllow: 'consent-banner-confirm-allow',
		confirmCancel: 'consent-banner-confirm-cancel',
		protect: 'consent-banner-right-option-sale-protect',
		row: 'consent-banner-rights-row-sale',
	},
	'consent-dialog': {
		allow: 'consent-dialog-right-option-sale-allow',
		confirm: 'consent-dialog-confirm',
		confirmAllow: 'consent-dialog-confirm-allow',
		confirmCancel: 'consent-dialog-confirm-cancel',
		protect: 'consent-dialog-right-option-sale-protect',
		row: 'consent-dialog-rights-row-sale',
	},
} as const satisfies Record<RightsRowSurface, Record<string, string>>;

/** Props for {@link SaleRightsRow}. */
export interface SaleRightsRowProps {
	/**
	 * Prefix for the row's element ids. Each layer that renders the row
	 * passes its own, so `aria-labelledby` never resolves into another
	 * layer (SR-05).
	 */
	idPrefix: string;
	/** The surface it renders on, which prefixes its test ids. */
	testIdPrefix: RightsRowSurface;
	/** The site's name for `{business}`. */
	business?: string;
	/** Surface the recorded choice is attributed to. */
	uiSource?: SaveUISource;
	/** The `components` part that styles the row. */
	slotKey?: ConsentComponentSlotKey;
	noStyle?: boolean;
	/** Called after the row recorded a choice, for the dialog's "Saved" cue. */
	onRecorded?: () => void;
}

/**
 * The sale row (LAW-01, RIGHT-01..06, GPC-03, GPC-04). Refusing applies in
 * one press; allowing a refusal, or any grant under opt-in, opens the
 * confirmation in place and records nothing until the visitor confirms
 * (LAW-02). Pressing Allow again while it is open nudges (RIGHT-04).
 *
 * Renders nothing when the policy has no category that decides sale.
 *
 * @internal
 */
export const SaleRightsRow = ({
	idPrefix,
	testIdPrefix,
	business,
	uiSource,
	slotKey,
	noStyle,
	onRecorded,
}: SaleRightsRowProps) => {
	const kernel = useKernel();
	const snapshot = useSnapshot();
	const translations = useTranslations();
	const { session, state } = useSurfaceSession();
	const receiptData = useOptOutReceiptData();
	const right = resolveSaleRight(snapshot);
	const open = state.confirmation?.right === 'sale';
	const nudges = open ? (state.confirmation?.nudges ?? 0) : 0;

	if (!right.available || right.category === null) {
		return null;
	}

	const { model } = snapshot.evaluationPolicy;
	const bundle = rightsBundleOf(snapshot, receiptData);
	const copy = resolveSaleRightCopy(translations, {
		bundle,
		business,
		locked: right.locked,
		model,
		selected: right.selected,
		source: right.source,
	});
	const { nudge } = resolvePrivacyChoicesCopy(translations);
	/** Say what was recorded, ending in "Saved." (LAW-04). */
	const recorded = (outcome: SaleAnnouncementOutcome) => {
		session.announce(
			resolveSaleAnnouncement(translations, { bundle, model, outcome })
		);
		onRecorded?.();
	};
	const press = (option: RightOption) => {
		const { outcome } = pressSaleRight(kernel, option, { uiSource });
		if (outcome === 'nudge') {
			session.announce(nudge);
		} else if (outcome === 'apply-protect') {
			recorded('protect');
		} else if (outcome === 'apply-allow') {
			recorded('allow');
		} else if (outcome === 'record-default') {
			recorded('recorded');
		}
	};

	return (
		<RightsRowView
			idPrefix={idPrefix}
			idKey="sale"
			testIds={ROW_TEST_IDS[testIdPrefix]}
			title={{ text: copy.title }}
			description={{ text: copy.description }}
			locked={right.locked}
			selected={right.selected}
			groupLabel={copy.groupLabel}
			protectLabel={copy.protect}
			allowLabel={copy.allow}
			confirm={{
				allow: copy.confirmAllow,
				cancel: copy.confirmCancel,
				description: copy.confirmDescription,
				nudges,
				onAllow: () => {
					confirmSaleRightThen(kernel, { translations, uiSource }, () =>
						recorded('allow')
					);
				},
				onCancel: () => session.closeConfirmation(),
				open,
				title: copy.confirmTitle,
			}}
			onPress={press}
			slotKey={slotKey}
			noStyle={noStyle}
		/>
	);
};
