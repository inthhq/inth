<script setup lang="ts">
/**
 * The widget's "Do Not Sell or Share" block, as React's `ConsentWidgetOptOut`.
 * Under an opt-out policy it offers a one-step opt-out and, once one is held,
 * its status, receipt and an "Opt back in…" link, unless GPC holds it.
 *
 * California rules state: "A notification or tool regarding cookies, such as
 * a cookie banner or cookie controls, is not by itself an acceptable method
 * for submitting requests to opt-out of sale/sharing ... An acceptable method
 * for submitting requests to opt-out of sale/sharing must address the sale
 * and sharing of personal information." (11 CCR §7026(a)(4)).
 *
 * Under any other policy it shows only the status line of a held opt-out.
 */
import { optInConsentSurface } from '@inth/sdk/surface-actions';
import {
	resolveOptOutBlockHeading,
	resolveOptOutCopy,
	resolveOptOutReceiptSentence,
} from '@inth/sdk/surface-state';
import buttonStyles from '@inth/sdk/ui/styles/components/button';

import '@inth/sdk/ui/styles/components/button.css';
import managerStyles from '@inth/sdk/ui/styles/components/consent-manager';

import '@inth/sdk/ui/styles/components/consent-manager.css';
import optOutConfirmationStyles from '@inth/sdk/ui/styles/components/opt-out-confirmation';

import '@inth/sdk/ui/styles/components/opt-out-confirmation.css';
import { computed, useId } from 'vue';

import { useConsentConfig } from '../composables';
import {
	useConsentKernel,
	useOptOut,
	useOptOutState,
} from '../composables/use-consent-kernel';
import { useResolvedPresentation } from '../composables/use-experiment';
import { useSurfaceTranslations } from '../composables/use-surface-translations';
import { slotAttrs } from '../utils/slot-attrs';
import OptOutReceiptDetails from './opt-out-receipt-details.vue';

const props = withDefaults(defineProps<{ noStyle?: boolean }>(), {
	noStyle: false,
});

const config = useConsentConfig();
const kernel = useConsentKernel();
const optOut = useOptOut();
const optOutState = useOptOutState();
const presentation = useResolvedPresentation();
const translations = useSurfaceTranslations();
const headingId = useId();

const copy = computed(() => resolveOptOutCopy(translations.value));
const heading = computed(() =>
	resolveOptOutBlockHeading(
		translations.value,
		optOutState.value,
		presentation.value?.optOutLink
	)
);
const receiptSentence = computed(() =>
	resolveOptOutReceiptSentence(translations.value, optOutState.value)
);
const statusText = computed(() =>
	optOutState.value.via === 'signal'
		? copy.value.statusSignal
		: copy.value.statusRequest
);

const style = (name: string | undefined) => (props.noStyle ? undefined : name);

const onOptOut = () => {
	void optOut({ uiSource: 'widget' });
};

const onOptIn = () => {
	optInConsentSurface(kernel, { uiSource: 'widget' });
};
</script>

<template>
	<section
		v-if="optOutState.available"
		v-bind="
			slotAttrs(config.components?.manager?.optOut, style(managerStyles.optOut))
		"
		:aria-labelledby="headingId"
		data-testid="consent-widget-opt-out"
	>
		<h3
			:id="headingId"
			:class="style(managerStyles.optOutHeading)"
			data-testid="consent-widget-opt-out-heading"
		>
			{{ heading }}
		</h3>
		<template v-if="optOutState.honored">
			<p
				v-bind="
					slotAttrs(
						config.components?.manager?.optOutStatus,
						style(managerStyles.optOutStatus)
					)
				"
				data-testid="consent-widget-opt-out-status"
				role="status"
			>
				{{ statusText }}
			</p>
			<p
				:class="style(optOutConfirmationStyles.description)"
				data-testid="consent-widget-opt-out-description"
			>
				{{ receiptSentence }}
			</p>
			<OptOutReceiptDetails
				:no-style="noStyle"
				recorded-at-test-id="consent-widget-opt-out-recorded-at"
				reference-test-id="consent-widget-opt-out-reference"
				test-id="consent-widget-opt-out-receipt"
			/>
			<button
				v-if="optOutState.lock !== 'gpc-active'"
				type="button"
				:class="style(managerStyles.optInLink)"
				data-testid="consent-widget-opt-in-link"
				@click="onOptIn"
			>
				{{ copy.optInLink }}
			</button>
		</template>
		<template v-else>
			<p
				:class="style(managerStyles.optOutDescription)"
				data-testid="consent-widget-opt-out-description"
			>
				{{ copy.notOptedOut }}
			</p>
			<div :class="style(managerStyles.optOutActions)">
				<button
					type="button"
					:data-mode="style('filled')"
					:data-size="style('small')"
					:data-variant="style('primary')"
					v-bind="
						slotAttrs(
							config.components?.button?.primary,
							style(buttonStyles.button)
						)
					"
					data-testid="consent-widget-opt-out-button"
					@click="onOptOut"
				>
					{{ copy.action }}
				</button>
			</div>
		</template>
	</section>
	<p
		v-else-if="optOutState.honored"
		v-bind="
			slotAttrs(
				config.components?.manager?.optOutStatus,
				style(managerStyles.optOutStatus)
			)
		"
		data-testid="consent-widget-opt-out-status"
		role="status"
	>
		{{ statusText }}
	</p>
</template>
