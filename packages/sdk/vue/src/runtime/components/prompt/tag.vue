<script setup lang="ts">
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import { brandingTagHiddenText } from '@inth/sdk/ui/utils';
import type { BrandingTag } from '@inth/sdk/ui/utils';

import { useSurfaceTranslations } from '../../composables/use-surface-translations';
import BrandingIcon from '../branding-icon.vue';

/** The "Consent by [INTH]" tag on the consent prompt (BNR-11, §5). */
defineProps<{
	tag: BrandingTag;
	/** The container sheet's own `.tag` class, which places it. */
	className?: string;
}>();

const translations = useSurfaceTranslations();
</script>

<template>
	<a
		:class="[surfaceStyles.tag, className]"
		:href="tag.href"
		target="_blank"
		rel="noreferrer"
	>
		<span>{{ translations.common.securedBy }}</span>
		<BrandingIcon
			:branding="tag.brand === 'inth' ? 'inth' : 'c15t'"
			:class="surfaceStyles.tagMark"
		/>
		<span :class="surfaceStyles.visuallyHidden">{{
			brandingTagHiddenText(tag.brand, translations.common.opensInNewTab)
		}}</span>
	</a>
</template>
