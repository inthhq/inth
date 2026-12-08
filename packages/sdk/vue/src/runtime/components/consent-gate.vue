<script setup lang="ts">
import { contractTwoHas } from '@inth/sdk/engine';
import type { AllConsentNames, HasTarget } from '@inth/sdk/engine';
import { grantConsentGateCategory } from '@inth/sdk/surface-actions';
import gateStyles from '@inth/sdk/ui/styles/components/consent-gate';

import '@inth/sdk/ui/styles/components/consent-gate.css';
import { computed, watch } from 'vue';

import {
	useConsentActiveUI,
	useConsentKernel,
	useConsentSnapshot,
} from '../composables';
import { useConsentConfig } from '../composables/config';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import { useSessionSurface } from '../session-surface';
import { slotAttrs } from '../utils/slot-attrs';
import ConsentButton from './button.vue';

const props = defineProps<{
	category?: AllConsentNames;
	target?: HasTarget;
}>();
const snapshot = useConsentSnapshot();
const kernel = useConsentKernel();
const activeUI = useConsentActiveUI();
const translations = useSurfaceTranslations();
const config = useConsentConfig();
const session = useSessionSurface();

const effectiveTarget = computed<HasTarget>(
	() => props.target ?? props.category ?? 'necessary'
);

// The kernel's grant stands while the session catches up: a banner tap the
// page applied before the engine is in the kernel's snapshot before the
// session records it. Reading only the session then would close the gate
// for a moment and load its content again.
const allowed = computed(
	() =>
		contractTwoHas(snapshot.value, effectiveTarget.value) ||
		session.value?.session.has(effectiveTarget.value) === true
);

watch(
	() => props.category,
	(category) => {
		if (category) {
			kernel.set.registerConsentCategories([category]);
		}
	},
	{ immediate: true }
);

// The category the gate is on: a category `target`, or `category` when
// there is no target. A service or operation target has none. The label,
// the policy check and the button's grant all read it, so the button
// grants the category it names.
const gateCategory = computed<AllConsentNames | undefined>(() => {
	const gate = props.target ?? props.category;
	return typeof gate === 'string' ? gate : undefined;
});

const categoryTitle = computed(() => {
	const name =
		gateCategory.value ??
		(typeof props.target === 'object' ? props.target.service : '');
	const { consentTypes } = translations.value;
	return (
		consentTypes[name as keyof typeof consentTypes]?.title ??
		(name || 'this content')
	);
});

const policyBlocked = computed(() => {
	const category = gateCategory.value;
	if (!category || category === 'necessary') {
		return false;
	}
	const gate = snapshot.value.gates?.get(`purpose:${category}`);
	return gate?.reasons?.some((r) => r.kind === 'prohibited') === true;
});

const title = computed(() => {
	const { consentGate } = translations.value;
	if (policyBlocked.value) {
		return consentGate.policyBlocked;
	}
	return consentGate.title.replace('{category}', categoryTitle.value);
});
const actionLabel = computed(() =>
	translations.value.consentGate.actionButton.replace(
		'{category}',
		categoryTitle.value
	)
);

// Grants the category alone. A gate on a service or operation `target`, or
// a grant the policy can't take on its own, opens the consent dialog
// instead.
const grantCategory = async function grantCategory() {
	const category = gateCategory.value;
	const granted =
		category !== undefined &&
		(await grantConsentGateCategory(kernel, category));
	if (!granted) {
		activeUI.value = 'dialog';
	}
};
</script>

<template>
	<slot v-if="allowed" />
	<slot
		v-else
		name="placeholder"
	>
		<div
			v-bind="
				slotAttrs(
					config.components?.['consent-gate']?.root,
					gateStyles.placeholder
				)
			"
			data-testid="consent-gate-placeholder"
		>
			<div
				v-bind="
					slotAttrs(
						config.components?.['consent-gate']?.title,
						gateStyles.title
					)
				"
				data-testid="consent-gate-title"
			>
				{{ title }}
			</div>
			<ConsentButton
				v-if="!policyBlocked"
				v-bind="config.components?.['consent-gate']?.button"
				variant="primary"
				mode="stroke"
				size="small"
				data-testid="consent-gate-button"
				@click="grantCategory"
			>
				{{ actionLabel }}
			</ConsentButton>
		</div>
	</slot>
</template>
