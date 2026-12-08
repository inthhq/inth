import type { Component } from 'solid-js';

/**
 * The × of a close button, decorative and drawn in `currentColor`: on the
 * Privacy Choices dialog and its sheets, and on the consent prompt when
 * its envelope offers Close.
 */
export const CloseIcon: Component = () => (
	<svg
		width="16"
		height="16"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<path d="M18 6 6 18M6 6l12 12" />
	</svg>
);
