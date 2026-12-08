import type { RightOption } from '@inth/sdk/engine';
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import {
	revealInScrollBody,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import { createEffect, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { ariaBoolean } from '../../primitives/dom-props';
import { useSessionRefs } from '../../session/element-refs';
import type { RightsRowTestIds, RowText } from './category-group.model';
import { ChoiceButton } from './choice-button';
import { useSurfaceSession } from './use-surface-session';

const OPTIONS: readonly RightOption[] = ['protect', 'allow'];

/** The confirmation that opting back in needs, as the rights row shows it. */
export interface RightsRowConfirm {
	open: boolean;
	nudges: number;
	title: string;
	description?: string | undefined;
	cancel: string;
	allow: string;
	onCancel: () => void;
	onAllow: () => void | Promise<void>;
}

/** Props for {@link RightsRowView}. */
export interface RightsRowViewProps {
	/** Prefix for the row's element ids, one per layer. */
	idPrefix: string;
	/** The right's key in element ids. */
	idKey: string;
	testIds: RightsRowTestIds;
	title: RowText;
	/** Under the title, or in the note box while locked. */
	description?: RowText | null;
	/** Only the selected option can be chosen, as under a privacy signal. */
	locked: boolean;
	selected: RightOption;
	/** The options group's accessible name. */
	groupLabel: string;
	protectLabel: string;
	allowLabel: string;
	confirm: RightsRowConfirm;
	onPress: (option: RightOption) => void | Promise<void>;
	/**
	 * The right's envelope control. The row carries it as
	 * `data-inth-control` and binds to it for the render check.
	 */
	control?: string | undefined;
	/** The `components` part that styles the row. */
	slotKey?: ConsentComponentSlotKey | undefined;
	/** Drop the stock classes. */
	noStyle?: boolean | undefined;
}

/**
 * The rights row's markup: the title, a segmented control of Opt out and
 * Allow, and the confirmation that opting back in needs, in place. The
 * session's rights rows feed it from the envelope (`envelopePanel`).
 *
 * It needs an `InthProvider` above it.
 *
 * @internal
 */
export const RightsRowView: Component<RightsRowViewProps> = (props) => {
	const { session } = useSurfaceSession();
	const refs = useSessionRefs();
	const bindRow = refs.bind(() => props.control);
	let confirmElement: HTMLDivElement | undefined;
	let cancelButton: HTMLButtonElement | undefined;
	let allowButton: HTMLButtonElement | undefined;
	let wasOpen: boolean | undefined;

	const focusCancel = () => cancelButton?.focus({ preventScroll: true });

	// Focus follows the confirmation: Cancel when it opens, the invoking
	// Allow when it closes from inside it.
	createEffect(
		() => props.confirm.open,
		(open) => {
			const was = wasOpen ?? open;
			wasOpen = open;
			const panel = confirmElement;
			if (open && !was) {
				focusCancel();
				// Bring the question into view in the scroll body only, once
				// it has started to open, unless the surface moved on.
				const { token } = session.getState();
				return scheduleReveal(
					() => {
						if (panel) {
							revealInScrollBody(panel);
						}
					},
					{ isCurrent: () => session.isCurrent(token) }
				);
			}
			if (
				!open &&
				was &&
				panel &&
				(panel.contains(document.activeElement) ||
					document.activeElement === document.body)
			) {
				allowButton?.focus({ preventScroll: true });
			}
			return undefined;
		}
	);

	// Replay the shake on every nudge; the red ring stays until it closes.
	createEffect(
		() => props.confirm.nudges,
		(nudges) => {
			const panel = confirmElement;
			if (!panel || nudges === 0) {
				return;
			}
			panel.dataset.nudged = 'false';
			void panel.offsetWidth;
			panel.dataset.nudged = 'true';
			focusCancel();
		}
	);

	const id = (part: string) => `${props.idPrefix}-${props.idKey}-${part}`;
	const row = useSlotProps(
		() => props.slotKey,
		() => ({ baseClass: styles.right, noStyle: props.noStyle })
	);
	const hasConfirmDescription = () =>
		props.confirm.description !== undefined && props.confirm.description !== '';
	const cx = (...names: (string | undefined)[]) =>
		props.noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

	return (
		<section
			ref={bindRow}
			{...row()}
			data-inth-control={props.control}
			aria-labelledby={id('title')}
			data-testid={props.testIds.row}
		>
			<div>
				<h3
					class={cx(styles.rightTitle)}
					id={id('title')}
					lang={props.title.lang}
					dir={props.title.dir}
				>
					{props.title.text}
				</h3>
				<Show when={props.locked ? null : props.description}>
					{(description) => (
						<p
							class={cx(styles.rightDescription)}
							id={id('description')}
							lang={description().lang}
							dir={description().dir}
						>
							{description().text}
						</p>
					)}
				</Show>
			</div>
			<Show when={props.locked ? props.description : null}>
				{(description) => (
					<div
						class={cx(styles.note)}
						id={id('description')}
						lang={description().lang}
						dir={description().dir}
					>
						<span>{description().text}</span>
					</div>
				)}
			</Show>
			{/* Pressed buttons in a group, never radios; a fieldset would bring its own border and legend. */}
			<div
				class={cx(styles.segmented)}
				// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- See above.
				role="group"
				aria-label={props.groupLabel}
				aria-describedby={props.description ? id('description') : undefined}
				data-selected={props.selected === 'protect' ? '0' : '1'}
			>
				<span
					class={cx(styles.segmentedThumb)}
					aria-hidden="true"
				/>
				<For each={OPTIONS}>
					{(option) => (
						<button
							ref={(node) => {
								if (option === 'allow') {
									allowButton = node;
								}
							}}
							type="button"
							class={cx(styles.segmentedOption)}
							aria-pressed={ariaBoolean(props.selected === option)}
							// Under a privacy signal only the unselected option is disabled.
							aria-disabled={
								props.locked && props.selected !== option ? 'true' : undefined
							}
							data-right-option={option}
							data-testid={props.testIds[option]}
							onClick={() => {
								void props.onPress(option);
							}}
						>
							<span
								class={cx(styles.segmentedCheck)}
								aria-hidden="true"
							>
								<svg
									width="13"
									height="13"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.5"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="M20 6 9 17l-5-5" />
								</svg>
							</span>
							{option === 'protect' ? props.protectLabel : props.allowLabel}
						</button>
					)}
				</For>
			</div>
			<div
				class={cx(expandStyles.panel, styles.bleed)}
				id={id('confirm')}
				data-open={String(props.confirm.open)}
				inert={!props.confirm.open}
			>
				<div class={cx(expandStyles.inner)}>
					{/* A labelled group, as the dialog's confirmation is; a fieldset would bring its own border and legend. */}
					<div
						ref={(node) => {
							confirmElement = node;
						}}
						class={cx(styles.confirm)}
						// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- See above.
						role="group"
						aria-labelledby={id('confirm-title')}
						aria-describedby={
							hasConfirmDescription() ? id('confirm-description') : undefined
						}
						data-nudged={String(props.confirm.nudges > 0)}
						data-testid={props.testIds.confirm}
					>
						<p
							class={cx(styles.confirmTitle)}
							id={id('confirm-title')}
						>
							{props.confirm.title}
						</p>
						<Show when={hasConfirmDescription()}>
							<p
								class={cx(styles.confirmDescription)}
								id={id('confirm-description')}
							>
								{props.confirm.description}
							</p>
						</Show>
						<div class={cx(styles.confirmActions)}>
							<ChoiceButton
								ref={(node) => {
									cancelButton = node;
								}}
								action="custom-consent"
								performDefaultAction={false}
								variant="neutral"
								mode="stroke"
								noStyle={props.noStyle}
								id={id('confirm-cancel')}
								data-testid={props.testIds.confirmCancel}
								onClick={() => props.confirm.onCancel()}
							>
								{props.confirm.cancel}
							</ChoiceButton>
							<ChoiceButton
								action="custom-consent"
								performDefaultAction={false}
								variant="neutral"
								mode="stroke"
								noStyle={props.noStyle}
								data-testid={props.testIds.confirmAllow}
								onClick={() => {
									void props.confirm.onAllow();
								}}
							>
								{props.confirm.allow}
							</ChoiceButton>
						</div>
					</div>
				</div>
			</div>
		</section>
	);
};
