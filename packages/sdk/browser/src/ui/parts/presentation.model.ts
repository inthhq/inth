import type { PartSheet } from '../dialog/options-sheets';

/** Class names and stylesheets for a prompt container or dialog surface. */
export interface PresentationEntry {
	readonly classes: Readonly<Record<string, string>>;
	readonly sheets: readonly PartSheet[];
}
