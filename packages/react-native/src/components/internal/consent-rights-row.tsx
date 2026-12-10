/**
 * One right: its title and status, the two options (Opt out / Allow) side
 * by side, and the two-step lift's confirmation under them while it waits.
 *
 * It is the web dialog's rights row on the category card React Native
 * draws: the same bordered card, the title in the category label's style
 * and the options in the two button styles, the selected one carrying the
 * accent. Opt out exercises the right at once; Allow on an exercised right
 * asks first, and the row shows the question with its Cancel and Allow.
 * Every word is the pack's.
 */

import type { ReactNode } from 'react';
import { Image, PixelRatio, Pressable, Text, View } from 'react-native';
import type { TextStyle, ViewStyle } from 'react-native';

import type { ConsentResolvedParts } from '../theme/consent-theme-parts';
import { CONSENT_BUTTON_ROW_ITEM, ConsentButton } from './consent-button';
import { OPT_OUT_ICON_SIZE, selectOptOutIcon } from './opt-out-icon';
import type { PanelCopy, PanelRight } from './session-panel';

const CARD: ViewStyle = { gap: 8, padding: 8 };

const TITLE_ROW: ViewStyle = {
	alignItems: 'center',
	flexDirection: 'row',
	gap: 6,
};

/** The title gives way to the opt-out icon on a narrow row rather than pushing it off. */
const TITLE_SHRINKS: TextStyle = { flexShrink: 1 };

/** The segmented pair: two options of equal width. */
const OPTIONS: ViewStyle = { flexDirection: 'row', gap: 8 };

const CONFIRM: ViewStyle = { gap: 8, paddingTop: 4 };

/** Props for {@link ConsentRightsRow}. */
export interface ConsentRightsRowProps {
	readonly copy: PanelCopy;
	readonly disabled?: boolean;
	readonly onCancel: () => void;
	readonly onConfirm: () => void;
	readonly onPress: (option: 'protect' | 'allow') => void;
	readonly parts: ConsentResolvedParts;
	readonly right: PanelRight;
	/** Prefix of every test id: `inth.prefs` in settings. */
	readonly testIDPrefix: string;
}

/**
 * Render one right.
 *
 * @param props - Row props.
 * @returns The row.
 */
export const ConsentRightsRow = ({
	copy,
	disabled = false,
	onCancel,
	onConfirm,
	onPress,
	parts,
	right,
	testIDPrefix,
}: ConsentRightsRowProps): ReactNode => {
	const option = (value: 'protect' | 'allow', label: string): ReactNode => {
		const selected = right.selected === value;
		// The selected option stays pressable: with the question open it closes it.
		const off = disabled || (right.locked && !selected);
		return (
			<Pressable
				accessibilityLabel={label}
				accessibilityRole="radio"
				accessibilityState={{ checked: selected, disabled: off }}
				disabled={off}
				hitSlop={{ bottom: 4, left: 0, right: 0, top: 4 }}
				onPress={() => {
					onPress(value);
				}}
				style={[
					selected ? parts.primaryButton : parts.secondaryButton,
					CONSENT_BUTTON_ROW_ITEM,
				]}
				testID={`${testIDPrefix}.right-option.${right.key}.${value}`}
			>
				<Text style={selected ? parts.primaryLabel : parts.secondaryLabel}>
					{label}
				</Text>
			</Pressable>
		);
	};
	return (
		<View
			style={[parts.categoryRow, CARD]}
			testID={`${testIDPrefix}.rights-row.${right.key}`}
		>
			<View style={TITLE_ROW}>
				<Text style={[parts.categoryTitle, TITLE_SHRINKS]}>{right.title}</Text>
				{right.icon === undefined ? null : (
					<Image
						accessible={false}
						importantForAccessibility="no"
						source={{ uri: selectOptOutIcon(PixelRatio.get()) }}
						style={OPT_OUT_ICON_SIZE}
						testID="inth.opt-out-icon"
					/>
				)}
			</View>
			{right.description === '' ? null : (
				<Text style={parts.categoryDescription}>{right.description}</Text>
			)}
			<View
				accessibilityLabel={right.title}
				accessibilityRole="radiogroup"
				style={OPTIONS}
			>
				{option('protect', copy.protect)}
				{option('allow', copy.allow)}
			</View>
			{right.confirming === undefined ? null : (
				<View
					style={CONFIRM}
					testID={`${testIDPrefix}.confirm`}
				>
					<Text
						accessibilityRole="alert"
						style={parts.categoryTitle}
					>
						{copy.confirmTitle}
					</Text>
					{copy.confirmDescription === '' ? null : (
						<Text style={parts.categoryDescription}>
							{copy.confirmDescription}
						</Text>
					)}
					<View style={parts.row}>
						<ConsentButton
							disabled={disabled}
							kind="secondary"
							label={copy.confirmCancel}
							onPress={onCancel}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
							testID={`${testIDPrefix}.confirm-cancel`}
						/>
						<ConsentButton
							disabled={disabled}
							label={copy.confirmAllow}
							onPress={onConfirm}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
							testID={`${testIDPrefix}.confirm-allow`}
						/>
					</View>
				</View>
			)}
		</View>
	);
};
