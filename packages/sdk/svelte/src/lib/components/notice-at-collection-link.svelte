<script lang="ts">
	/**
	 * `NoticeAtCollectionLink`: the policy's Notice at Collection footer link
	 * (such as California's CCPA notice). Mounts the `noticeAtCollection`
	 * carrier so seeing the link delivers the notice without a blocking banner.
	 */
	import { resolveSafeNoticeHref } from '@inth/sdk/ui/utils/envelope-surface';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

	import { getOptionalRawConsentContext } from '../consent-context-key';
	import { getSessionSurface, sessionControl } from '../session-binding';

	let {
		href,
		onclick,
		...restProps
	}: {
		href?: string;
		onclick?: (e: MouseEvent) => void;
		class?: string;
		[key: string]: unknown;
	} = $props();

	const consent = getOptionalRawConsentContext();
	const surface = getSessionSurface();
	const notice = $derived(surface?.state.persistent.noticeAtCollection ?? null);
	const resolvedHref = $derived(
		resolveSafeNoticeHref(
			href,
			surface?.state.noticeHref,
			consent?.state.legalLinks?.privacyPolicy?.href
		)
	);
	const label = $derived(
		surface && notice ? surface.state.text.persistentLinkLabelOf(notice) : null
	);

	const handleClick = (event: MouseEvent) => {
		onclick?.(event);
		if (event.defaultPrevented || !(surface && notice)) {
			return;
		}
		void surface.actions('persistent').press(notice.id);
	};
</script>

{#if surface && notice}
	<a
		use:sessionControl={{
			carrier: 'noticeAtCollection',
			control: notice.id,
			surface,
		}}
		data-inth-carrier="noticeAtCollection"
		data-inth-control={notice.id}
		data-testid={`consent-control-${notice.id}`}
		href={resolvedHref}
		{...restProps}
		onclick={handleClick}
	>
		{#if label && label.lang !== surface.state.text.language}<span
				lang={label.lang}
				dir={getTextDirection(label.lang)}>{label.text}</span
			>{:else}{label?.text ?? ''}{/if}
	</a>
{/if}
