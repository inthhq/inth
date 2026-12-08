import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import { Dynamic } from '@solidjs/web';
import type { ValidComponent } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSessionSurface } from '../hooks';
import { PreferenceItemControl } from '../primitives/preference-item/preference-item-control';
import { PreferenceItemHeader } from '../primitives/preference-item/preference-item-header';
import { PreferenceItemRoot } from '../primitives/preference-item/preference-item-root';
import { PreferenceItemTitle } from '../primitives/preference-item/preference-item-title';
import { useSessionRefs } from './element-refs';

/** Props for {@link SessionRow}. */
export interface SessionRowProps {
	/** The envelope row to draw. */
	row: SurfaceRowView;
	/** Drop the stock classes. */
	noStyle: boolean | undefined;
	/** The accordion's trigger row; it receives `slotKey` and the children. */
	Trigger: ValidComponent;
	/** The accordion's switch; it receives the switch's props and `ref`. */
	Switch: ValidComponent;
}

/**
 * An envelope row in the widget's category row markup. Its note and nested
 * operation, separate and step rows sit under the switch row, always
 * visible, so the render check finds every control. A press stages the
 * switch in the draft that Save commits.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <For each={surface()?.rowViews} keyed={(row) => row.id}>
 *   {(row) => (
 *     <SessionRow row={row()} noStyle={false} Trigger={TriggerRow} Switch={SwitchRoot} />
 *   )}
 * </For>
 * ```
 */
export const SessionRow: Component<SessionRowProps> = (props) => {
	const surface = useSessionSurface();
	const refs = useSessionRefs();
	const bindSwitch = refs.bind(() => props.row.id);
	const cx = (name: string | undefined) => (props.noStyle ? undefined : name);
	/** `lang` for text in another language than the surface, else nothing. */
	const langOf = (lang: string | undefined) =>
		lang === undefined || lang === surface()?.text.language ? undefined : lang;

	return (
		<Show when={surface()}>
			{(current) => (
				<PreferenceItemRoot
					class={cx(accordionStyles.item)}
					data-testid={`consent-widget-accordion-item-${props.row.id}`}
					disabled={props.row.disabled}
					noStyle
					slotKey="accordion-item.root"
				>
					<Dynamic
						component={props.Trigger}
						slotKey="accordion.triggerRow"
					>
						<PreferenceItemHeader
							noStyle
							slotKey="accordion.header"
						>
							<PreferenceItemTitle
								class={cx(accordionStyles.title)}
								lang={langOf(props.row.lang)}
								noStyle
								slotKey="accordion.title"
							>
								{props.row.title}
							</PreferenceItemTitle>
						</PreferenceItemHeader>
						<PreferenceItemControl
							class={cx(accordionStyles.control)}
							noStyle
							slotKey="accordion.control"
						>
							<Dynamic
								component={props.Switch}
								ref={bindSwitch}
								aria-label={props.row.title}
								checked={props.row.checked}
								data-inth-control={props.row.id}
								data-testid={`consent-widget-switch-${props.row.id}`}
								disabled={props.row.disabled}
								onCheckedChange={(value: boolean) =>
									current().actions.toggle(props.row.id, value)
								}
								size="small"
							/>
						</PreferenceItemControl>
					</Dynamic>
					<Show
						when={
							props.row.description ||
							props.row.note ||
							props.row.children.length > 0
						}
					>
						<div
							class={cx(accordionStyles.list)}
							data-testid={`consent-widget-nested-${props.row.id}`}
						>
							<Show when={props.row.description}>
								<p
									lang={langOf(props.row.descriptionLang)}
									data-testid={`consent-widget-description-${props.row.id}`}
								>
									{props.row.description}
								</p>
							</Show>
							<Show when={props.row.note}>
								<p
									lang={langOf(props.row.noteLang)}
									data-testid={`consent-widget-note-${props.row.id}`}
								>
									{props.row.note}
								</p>
							</Show>
							<For
								each={props.row.children}
								keyed={(child) => child.id}
							>
								{(child) => (
									<SessionRow
										row={child()}
										noStyle={props.noStyle}
										Trigger={props.Trigger}
										Switch={props.Switch}
									/>
								)}
							</For>
						</div>
					</Show>
				</PreferenceItemRoot>
			)}
		</Show>
	);
};
