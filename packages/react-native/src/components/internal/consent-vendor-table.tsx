/**
 * The vendors of one category: a trigger that says how many there are and
 * how many are on, opening the list of them, each with its switch.
 *
 * It sits inside the category row's disclosure, under the category's
 * description, which is where the web dialog's vendor accordion opens. Every
 * word is the pack's (`vendors.*`); a vendor's purpose column is its row's
 * note (a guardian's step, why it is locked), shown under its name.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import type { ConsentResolvedParts } from '../theme/consent-theme-parts';
import type { ConsentTheme } from '../theme/create-consent-theme';
import { ConsentSwitch } from './consent-switch';
import type { PanelCopy, PanelVendor } from './session-panel';

/** The trigger: its words, then how many are on, on one line. */
const TRIGGER: ViewStyle = {
	alignItems: 'center',
	flexDirection: 'row',
	gap: 8,
	justifyContent: 'space-between',
	minHeight: 28,
	paddingVertical: 4,
};

/** The list under the trigger, one line per vendor. */
const LIST: ViewStyle = { gap: 8, paddingTop: 4 };

/** One vendor: its name and purpose, then its switch. */
const LINE: ViewStyle = {
	alignItems: 'center',
	flexDirection: 'row',
	gap: 12,
};

const TEXT_COLUMN: ViewStyle = { flex: 1, gap: 2, minWidth: 0 };

/** Props for {@link ConsentVendorTable}. */
export interface ConsentVendorTableProps {
	/** The category's key in test ids. */
	readonly category: string;
	/** The category's title, for the trigger's and the list's names. */
	readonly categoryTitle: string;
	readonly copy: PanelCopy;
	readonly disabled?: boolean;
	readonly onToggle: (vendor: PanelVendor, value: boolean) => void;
	readonly parts: ConsentResolvedParts;
	/** Prefix of every test id: `inth.prefs` in settings. */
	readonly testIDPrefix: string;
	readonly theme: ConsentTheme;
	readonly vendors: readonly PanelVendor[];
}

/**
 * Render a category's vendors.
 *
 * @param props - Table props.
 * @returns The trigger and, once opened, the list.
 */
export const ConsentVendorTable = ({
	category,
	categoryTitle,
	copy,
	disabled = false,
	onToggle,
	parts,
	testIDPrefix,
	theme,
	vendors,
}: ConsentVendorTableProps): ReactNode => {
	const [open, setOpen] = useState(false);
	if (vendors.length === 0) {
		return null;
	}
	const words = copy.vendors({
		category: categoryTitle,
		count: vendors.length,
		onCount: vendors.filter((vendor) => vendor.checked).length,
		open,
	});
	return (
		<View testID={`${testIDPrefix}.vendor-table.${category}`}>
			<Pressable
				accessibilityLabel={`${words.trigger} ${words.triggerSuffix}`}
				accessibilityRole="button"
				accessibilityState={{ expanded: open }}
				hitSlop={{ bottom: 8, left: 0, right: 0, top: 8 }}
				onPress={() => {
					setOpen((current) => !current);
				}}
				style={TRIGGER}
				testID={`${testIDPrefix}.vendor-trigger.${category}`}
			>
				<Text style={parts.captionLink}>{words.trigger}</Text>
				<Text style={parts.rowMeta}>{words.onCount}</Text>
			</Pressable>
			{open ? (
				<View
					accessibilityLabel={words.table}
					style={LIST}
				>
					{vendors.map((vendor) => (
						<View
							key={vendor.key}
							style={LINE}
						>
							<View style={TEXT_COLUMN}>
								<Text style={parts.rowTitle}>{vendor.name}</Text>
								{vendor.purpose === '' ? null : (
									<Text style={parts.rowDescription}>{vendor.purpose}</Text>
								)}
							</View>
							<ConsentSwitch
								disabled={disabled || vendor.disabled}
								label={vendor.name}
								onValueChange={(value) => {
									onToggle(vendor, value);
								}}
								parts={parts}
								testID={`${testIDPrefix}.vendor-switch.${category}.${vendor.key}`}
								theme={theme}
								value={vendor.checked}
							/>
						</View>
					))}
				</View>
			) : null}
		</View>
	);
};
