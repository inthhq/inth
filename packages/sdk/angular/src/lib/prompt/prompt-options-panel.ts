/**
 * Loads the stylesheets for the prompt's in-place options panel (categories
 * and rights rows) and signals when they are ready.
 *
 * @packageDocumentation
 */

import {
	afterRenderEffect,
	DestroyRef,
	Directive,
	effect,
	inject,
	input,
	output,
	PendingTasks,
	signal,
	untracked,
} from '@angular/core';
import * as dialog from '@inth/sdk/ui/styles/sheets/dialog-deferred';
import * as expand from '@inth/sdk/ui/styles/sheets/expand-deferred';

import { ConsentStyles } from '../core/consent-styles';
import type { SurfaceStyleSheet } from '../core/consent-styles';
import { resolveNoStyle } from '../core/no-style-scope';

/**
 * The options' rules: the in-place panel, then the dialog's rows over it.
 */
export const PANEL_SHEETS: readonly SurfaceStyleSheet[] = [expand, dialog];

/**
 * Loads the options panel's stylesheets and emits `ready` once they are in the
 * page so the prompt opens smoothly from its folded state.
 *
 * @internal
 */
@Directive({
	exportAs: 'inthPromptOptions',
	selector: '[inthPromptOptions]',
})
export class PromptOptionsPanel {
	readonly #styles = inject(ConsentStyles);
	readonly #pendingTasks = inject(PendingTasks);

	readonly noStyle = input<boolean | undefined>(undefined);
	/** Emits once the options render with their rules. */
	readonly ready = output();

	readonly #noStyle = resolveNoStyle(this.noStyle);

	/** The options' rules are in the page. */
	readonly sheetsReady = signal(false);

	constructor() {
		let waiting = 0;
		let finishPending: (() => void) | undefined;
		const clearPending = () => {
			finishPending?.();
			finishPending = undefined;
		};
		inject(DestroyRef).onDestroy(clearPending);
		const load = (noStyle: boolean) => {
			waiting += 1;
			const mine = waiting;
			const wait = this.#styles.whenReady(PANEL_SHEETS, noStyle);
			clearPending();
			if (!wait) {
				this.sheetsReady.set(true);
				return;
			}
			const done = this.#pendingTasks.add();
			finishPending = done;
			const settle = async () => {
				try {
					await wait;
					if (mine === waiting) {
						this.sheetsReady.set(true);
					}
				} finally {
					done();
					if (finishPending === done) {
						finishPending = undefined;
					}
				}
			};
			void settle();
		};
		load(untracked(this.#noStyle));
		let first = true;
		effect(() => {
			const noStyle = this.#noStyle();
			if (first) {
				first = false;
				return;
			}
			untracked(() => load(noStyle));
		});
		let told = false;
		afterRenderEffect(() => {
			if (this.sheetsReady() && !told) {
				told = true;
				untracked(() => this.ready.emit());
			}
		});
	}
}
