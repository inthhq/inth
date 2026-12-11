<script setup lang="ts">
import type { ConsentLegalLinkKey } from '@inth/sdk/schema/config';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import legalStyles from '@inth/sdk/ui/styles/components/legal-links';

import '@inth/sdk/ui/styles/components/consent-surface.css';
import '@inth/sdk/ui/styles/components/legal-links.css';
import {
	legalLinkNewTabCue,
	resolveLegalLinkEntries,
} from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import { computed } from 'vue';

import { useConsentConfig } from '../../composables/config';
import { useSurfaceTranslations } from '../../composables/use-surface-translations';
import { slotAttrs } from '../../utils/slot-attrs';

/**
 * The policy links after the prompt's description, as React's
 * `InlineLegalLinks` renders them: a space first, and a comma inside every
 * link but the last. A link the config gives no `href` is skipped
 * (BNR-08).
 */
const props = defineProps<{
	links: readonly ConsentLegalLinkKey[];
	/**
	 * Contract 2: the links as the session shows them, labelled from the
	 * pack (`link.*`) at the URLs `/init` or the host gives. A host `label`
	 * never replaces the pack's.
	 */
	entries?: readonly LegalLinkEntry[];
}>();

const config = useConsentConfig();
const translations = useSurfaceTranslations();
const entries = computed(
	() =>
		props.entries ??
		resolveLegalLinkEntries(
			config.value.legalLinks,
			[...props.links],
			translations.value.legalLinks
		)
);
</script>

<!-- The tags sit tight against the text on purpose: a line break beside an interpolation would render as an extra space. -->
<template>
	<span
		v-if="entries.length > 0"
		v-bind="config.components?.['legal-links']?.root"
		>{{ ' '
		}}<span
			v-for="entry in entries"
			:key="entry.key"
			><a
				:href="entry.href"
				:target="entry.target"
				:rel="entry.rel"
				v-bind="
					slotAttrs(config.components?.link?.banner, legalStyles.legalLink)
				"
				:data-testid="`consent-banner-legal-link-${entry.key}`"
				>{{ entry.label
				}}<template v-if="entry.opensInNewTab"
					><span
						v-if="entry.separated"
						aria-hidden="true"
						>,</span
					><span :class="surfaceStyles.visuallyHidden">{{
						legalLinkNewTabCue(entry, translations.common.opensInNewTab)
					}}</span></template
				><template v-else>{{ entry.separated ? ',' : '' }}</template></a
			>{{ entry.separated ? ' ' : '' }}</span
		></span
	>
</template>
