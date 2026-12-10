<script setup lang="ts">
/**
 * The policy's Notice at Collection footer link (such as California's CCPA
 * notice). Mounts the `noticeAtCollection` carrier so seeing the link
 * delivers the notice without a blocking banner.
 */
import { resolveSafeNoticeHref } from '@inth/sdk/ui/utils/envelope-surface';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { computed } from 'vue';

import { useConsentConfig } from '../composables/config';
import { useSessionRefs } from '../session-adapter';
import { useSessionSurface } from '../session-surface';

const props = defineProps<{
	href?: string;
}>();

const config = useConsentConfig();
const session = useSessionSurface();
const refs = useSessionRefs();

const resolvedHref = computed(() =>
	resolveSafeNoticeHref(
		props.href,
		session.value?.noticeHref,
		config.value.legalLinks?.privacyPolicy?.href
	)
);

const notice = computed(
	() => session.value?.persistent.noticeAtCollection ?? null
);

const label = computed(() => {
	const current = session.value;
	const control = notice.value;
	if (!(current && control)) {
		return null;
	}
	return current.text.persistentLinkLabelOf(control);
});

const labelSpan = computed(() => {
	const current = session.value;
	const own = label.value;
	if (!(current && own) || own.lang === current.text.language) {
		return null;
	}
	return { dir: getTextDirection(own.lang), lang: own.lang, text: own.text };
});

const noticeRef = computed(() => {
	const control = notice.value;
	return control ? refs.carrier('noticeAtCollection', control.id) : undefined;
});

const onClick = function onClick() {
	const current = session.value;
	const control = notice.value;
	if (current && control) {
		void current.persistent.actions.press(control.id);
	}
};
</script>

<template>
	<a
		v-if="notice"
		:ref="noticeRef"
		:href="resolvedHref"
		data-inth-carrier="noticeAtCollection"
		:data-inth-control="notice.id"
		:data-testid="`consent-control-${notice.id}`"
		@click="onClick"
	>
		<span
			v-if="labelSpan"
			:lang="labelSpan.lang"
			:dir="labelSpan.dir"
			>{{ labelSpan.text }}</span
		><template v-else>{{ label?.text ?? '' }}</template>
	</a>
</template>
