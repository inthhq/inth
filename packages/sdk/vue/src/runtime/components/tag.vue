<script setup lang="ts">
import brandingStyles from '@inth/sdk/ui/styles/components/branding';
import { resolveBrandingTag } from '@inth/sdk/ui/utils';
import type { BrandingSurface } from '@inth/sdk/ui/utils';

import '@inth/sdk/ui/styles/components/branding.css';
import { computed, onMounted, ref } from 'vue';

import { useConsentInit } from '#inth/composables';

import { useSurfaceTranslations } from '../composables/use-surface-translations';
import ConsentBrandingIcon from './branding-icon.vue';

const props = defineProps<{
	/** The surface the tag sits on. */
	surface: BrandingSurface;
}>();

const init = useConsentInit();
const translations = useSurfaceTranslations();

// Resolved after mount so server-rendered and hydrated HTML match — reading
// window.location during hydration produces a mismatch warning.
const hostname = ref('');
onMounted(() => {
	hostname.value = window.location.hostname;
});

const tag = computed(() =>
	resolveBrandingTag({
		branding: init.value?.branding,
		hostname: hostname.value,
		styles: brandingStyles,
		surface: props.surface,
	})
);

const securedBy = computed(() => translations.value.common.securedBy);
const brandName = computed(() =>
	tag.value?.brand === 'inth' ? 'Inth' : 'c15t'
);
</script>

<template>
	<a
		v-if="tag"
		:aria-label="`${securedBy} ${brandName}`"
		:class="tag.classes.root"
		:href="tag.href"
	>
		<span :class="tag.classes.content">
			<span :class="tag.classes.copy">
				<span :class="tag.classes.text"> {{ securedBy }} </span>
			</span>
			<span
				dir="ltr"
				:class="tag.classes.wordmark"
			>
				<ConsentBrandingIcon
					v-if="tag.brand === 'inth'"
					branding="inth"
				/>
				<template v-else>
					<span :class="tag.classes.mark">
						<ConsentBrandingIcon branding="c15t" />
					</span>
					<span :class="tag.classes.label">c15t</span>
				</template>
			</span>
		</span>
	</a>
</template>
