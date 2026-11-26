<script setup lang="ts">
/**
 * The statutory rights row: a segmented control for selling, sharing and
 * targeted ads, the confirmation that opting back in needs, and the GPC
 * note. Shared by the prompt's in-place options and the dialog.
 */
import {
	confirmSaleRightThen,
	pressSaleRight,
	resolveSaleRight,
} from '@inth/sdk/engine';
import type { RightOption, SaveUISource } from '@inth/sdk/engine';
import {
	resolvePrivacyChoicesCopy,
	resolveSaleAnnouncement,
	resolveSaleRightCopy,
} from '@inth/sdk/surface-state';
import type { SaleAnnouncementOutcome } from '@inth/sdk/surface-state';
import { computed } from 'vue';

import {
	useConsentKernel,
	useConsentSnapshot,
} from '../../composables/use-consent-kernel';
import { useSurfaceTranslations } from '../../composables/use-surface-translations';
import { rightsRowTestIds } from './category-group.model';
import RightsRowView from './rights-row-view.vue';
import {
	rightsBundleOf,
	useOptOutReceiptData,
	useSurfaceSession,
} from './use-surface-session';

/**
 * The sale row (LAW-01, RIGHT-01..06, GPC-03, GPC-04). Refusing applies in
 * one press; allowing a refusal, or any grant under opt-in, opens the
 * confirmation in place and records nothing until the visitor confirms
 * (LAW-02). Pressing Allow again while it is open nudges (RIGHT-04).
 *
 * Renders nothing when the policy has no category that decides sale.
 */
const props = defineProps<{
	/**
	 * Prefix for the row's element ids. Each layer that renders the row
	 * passes its own, so `aria-labelledby` never resolves into another
	 * layer (SR-05).
	 */
	idPrefix: string;
	/** The surface it renders on, which prefixes its test ids. */
	testIdPrefix: 'consent-banner' | 'consent-dialog';
	/** The site's name for `{business}`. */
	business?: string;
	/** Surface the recorded choice is attributed to. */
	uiSource?: SaveUISource;
	/** The `components` part that styles the row. */
	part?: object;
}>();

const emit = defineEmits<{
	/** After the row recorded a choice, for the dialog's "Saved" cue. */
	recorded: [];
}>();

const kernel = useConsentKernel();
const snapshot = useConsentSnapshot();
const translations = useSurfaceTranslations();
const { session, state } = useSurfaceSession();
const right = computed(() => resolveSaleRight(snapshot.value));
const open = computed(() => state.value.confirmation?.right === 'sale');
const nudges = computed(() =>
	open.value ? (state.value.confirmation?.nudges ?? 0) : 0
);

const receiptData = useOptOutReceiptData();
const bundle = computed(() =>
	rightsBundleOf(snapshot.value, receiptData.value)
);
const model = computed(() => snapshot.value.evaluationPolicy.model);
const copy = computed(() =>
	resolveSaleRightCopy(translations.value, {
		bundle: bundle.value,
		business: props.business,
		locked: right.value.locked,
		model: model.value,
		selected: right.value.selected,
		source: right.value.source,
	})
);

/** Say what was recorded, ending in "Saved." (LAW-04). */
const recorded = (outcome: SaleAnnouncementOutcome) => {
	session.announce(
		resolveSaleAnnouncement(translations.value, {
			bundle: bundle.value,
			model: model.value,
			outcome,
		})
	);
	emit('recorded');
};
const press = (option: RightOption) => {
	const { outcome } = pressSaleRight(kernel, option, {
		uiSource: props.uiSource,
	});
	if (outcome === 'nudge') {
		session.announce(resolvePrivacyChoicesCopy(translations.value).nudge);
	} else if (outcome === 'apply-protect') {
		recorded('protect');
	} else if (outcome === 'apply-allow') {
		recorded('allow');
	} else if (outcome === 'record-default') {
		recorded('recorded');
	}
};
const confirmAllow = () => {
	confirmSaleRightThen(
		kernel,
		{ translations: translations.value, uiSource: props.uiSource },
		() => recorded('allow')
	);
};
</script>

<template>
	<RightsRowView
		v-if="right.available && right.category !== null"
		:id-prefix="idPrefix"
		id-key="sale"
		:test-ids="rightsRowTestIds(testIdPrefix, 'sale')"
		:title="{ text: copy.title }"
		:description="{ text: copy.description }"
		:locked="right.locked"
		:selected="right.selected"
		:group-label="copy.groupLabel"
		:protect-label="copy.protect"
		:allow-label="copy.allow"
		:confirm="{
			allow: copy.confirmAllow,
			cancel: copy.confirmCancel,
			description: copy.confirmDescription,
			nudges,
			open,
			title: copy.confirmTitle,
		}"
		:part="part"
		@press="press"
		@confirm-cancel="session.closeConfirmation()"
		@confirm-allow="confirmAllow"
	/>
</template>
