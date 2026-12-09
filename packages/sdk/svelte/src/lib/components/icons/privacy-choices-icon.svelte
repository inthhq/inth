<script lang="ts">
	/**
	 * The choicemark (https://choicemark.org), filled with `currentColor`:
	 * beside "Privacy Choices" links outside California, and on the dialog
	 * trigger. Decorative next to visible text.
	 */
	import { PRIVACY_CHOICES_ICON } from '@inth/sdk/ui/utils/privacy-choices-icon';

	/** The glyph is 18px square when it carries its size. */
	const SIZE = 18;

	let {
		class: className = '',
		sized = false,
		'data-testid': testId,
	}: {
		class?: string;
		/**
		 * Give the SVG its own `width` and `height`, for pages that never load
		 * the sheet whose legal-link rules size it. A stylesheet still wins.
		 */
		sized?: boolean;
		'data-testid'?: string;
	} = $props();
</script>

<svg
	aria-hidden="true"
	class={className || undefined}
	data-testid={testId}
	fill="currentColor"
	focusable="false"
	width={sized ? SIZE : undefined}
	height={sized ? SIZE : undefined}
	viewBox={PRIVACY_CHOICES_ICON.viewBox}
	xmlns="http://www.w3.org/2000/svg"
>
	<path d={PRIVACY_CHOICES_ICON.d} />
</svg>
