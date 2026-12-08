import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
import { Dynamic } from '@solidjs/web';
import type { JSX } from '@solidjs/web';
import { children, createEffect, createMemo, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useControl, useSessionSurface } from '../hooks';
import type { SessionSource } from '../runtime/session-surface';
import {
	ControlLabel,
	OptOutIcon,
	refuseOverride,
} from './control-locked-content';
import { applyRef, ariaBoolean, callHandler } from './dom-props';

/** Props for {@link Control}. */
export interface ControlProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'aria-checked' | 'aria-pressed' | 'disabled' | 'role'
> {
	/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
	control: string;
	/** The tag to render. Defaults to `button`. */
	as?: string;
	/** Recorded as the act's source. Defaults to `custom-ui`. */
	source?: SessionSource;
	/** Disables the element. A control the envelope disables is always disabled. */
	disabled?: boolean;
}

const SWITCH_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
	'consent-step',
	'objection-switch',
]);

/**
 * Binds an element to an envelope control. It carries `data-inth-control`,
 * joins the render check and presses the control through the session on
 * click, so a custom part cannot bypass confirmations, signal locks or
 * locked labels. Its role and state come from the control's kind: a switch
 * is a `switch` whose `aria-checked` follows the session and the stock
 * draft. A locked control renders the pack's text; `children` and
 * `aria-label` cannot replace it. A control the envelope does not offer
 * renders nothing.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <Control control="reject-all" class="my-button">Reject</Control>
 * ```
 */
export const Control: Component<ControlProps> = (props) => {
	const surface = useSessionSurface();
	const bound = useControl(() => props.control);
	const entry = createMemo(() => bound()?.control);
	const controller = createMemo(() => surface()?.controller);
	const isSwitch = () => {
		const current = entry();
		return current !== undefined && SWITCH_KINDS.has(current.kind);
	};
	const locked = createMemo(() => {
		const current = surface();
		const control = entry();
		return Boolean(current && control && isLocked(control, current.text));
	});
	const own = children(() => props.children);
	let element: HTMLElement | undefined;

	// Joins the render check. The envelope can arrive after the element, so
	// the binding follows the controller instead of running once in `ref`.
	createEffect(
		() => (entry() ? { controller: controller(), id: props.control } : null),
		(binding) => {
			if (!(binding?.controller && element)) {
				return;
			}
			return binding.controller.bind(binding.id, element);
		}
	);

	createEffect(
		() => {
			const control = entry();
			if (!(locked() && control)) {
				return null;
			}
			return {
				control,
				named:
					props['aria-label'] !== undefined ||
					props['aria-labelledby'] !== undefined,
				text: own() !== undefined && own() !== null,
			};
		},
		(override) => {
			if (override?.named) {
				refuseOverride(override.control, 'accessible name');
			}
			if (override?.text) {
				refuseOverride(override.control, 'text');
			}
		}
	);

	const rest = omit(
		props,
		'aria-label',
		'aria-labelledby',
		'as',
		'children',
		'control',
		'disabled',
		'onClick',
		'ref',
		'source'
	);
	const tag = () => props.as ?? 'button';

	return (
		<Show when={!(surface() && !entry())}>
			<Dynamic
				component={tag()}
				type={tag() === 'button' ? 'button' : undefined}
				aria-label={locked() ? undefined : props['aria-label']}
				aria-labelledby={locked() ? undefined : props['aria-labelledby']}
				{...rest}
				role={isSwitch() ? 'switch' : undefined}
				aria-checked={
					isSwitch() ? ariaBoolean(bound()?.checked === true) : undefined
				}
				disabled={entry()?.disabled === true || props.disabled}
				ref={(node: HTMLButtonElement) => {
					element = node;
					applyRef(props.ref, node);
				}}
				data-inth-control={props.control}
				onClick={(
					event: MouseEvent & {
						currentTarget: HTMLButtonElement;
						target: Element;
					}
				) => {
					callHandler(props.onClick, event);
					if (!event.defaultPrevented) {
						bound()?.press({ source: props.source ?? 'custom-ui' });
					}
				}}
			>
				<Show
					when={locked() ? { control: entry(), surface: surface() } : null}
					fallback={own()}
				>
					{(lockedParts) => (
						<Show when={lockedParts().control}>
							{(control) => (
								<Show when={lockedParts().surface}>
									{(current) => (
										<>
											<ControlLabel
												surface={current()}
												control={control()}
											/>
											<OptOutIcon control={control()} />
										</>
									)}
								</Show>
							)}
						</Show>
					)}
				</Show>
			</Dynamic>
		</Show>
	);
};
