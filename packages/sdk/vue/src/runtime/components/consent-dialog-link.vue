<script setup lang="ts">
import { computed } from 'vue';

import {
	useConsentActiveUI,
	useHasConsentPreferences,
	usePolicyRule,
} from '../composables';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import { useSessionSurface } from '../session-surface';

const policy = usePolicyRule();
const activeUI = useConsentActiveUI();
const hasConsentPreferences = useHasConsentPreferences();
const session = useSessionSurface();
const hasConsentUi = computed(
	() => hasConsentPreferences.value || Boolean(session.value?.settings)
);
const translations = useSurfaceTranslations();
// Names what the link opens, in the visitor's language.
const label = computed(() => translations.value.consentManagerDialog.title);
</script>

<template>
	<button
		v-if="hasConsentUi"
		type="button"
		data-testid="consent-dialog-link"
		:data-inth-rights="policy.rights.join(' ')"
		@click="activeUI = 'manager'"
	>
		<slot>{{ label }}</slot>
	</button>
</template>
