/**
 * One category, its switch, and the description hidden behind a disclosure.
 *
 * The card is collapsed until the subject opens it, which is what the web
 * accordion does and what keeps five categories on one screen. The expand
 * button spans the label, glyph, and row padding as a sibling of the switch so
 * iOS VoiceOver can reach both controls while preserving the full tap target.
 *
 * The row is deliberately not `accessible`: folding it into one stop in the
 * reader tree would hide the switch inside it, and the switch is the one thing on
 * the row a subject can act on rather than only read.
 *
 * The row draws at the height the web card does and reaches the platform's
 * fingertip floor through `hitSlop`, exactly as `ConsentButton` does. Putting the
 * 44 on the drawn box instead is what made every closed card 60 tall on a device.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { TextStyle, ViewStyle } from 'react-native';

import { MIN_TAP_TARGET } from '../theme/consent-theme-parts';
import type { ConsentResolvedParts } from '../theme/consent-theme-parts';
import type { ConsentTheme } from '../theme/create-consent-theme';
import { CONSENT_DISCLOSURE_GEOMETRY } from '../theme/use-consent-styles';
import type { ConsentCategoryRow as CategoryRow } from './consent-category-rows.model';
import { ConsentDisclosureGlyph } from './consent-disclosure-glyph';
import { ConsentSwitch } from './consent-switch';

/** The text column takes the width the disclosure and the switch do not need. */
const TEXT_COLUMN: ViewStyle = { flex: 1, minWidth: 0 };

/** The "Always on" label keeps its own width beside the title, matching web's `.categoryState`. */
const ALWAYS_ON_LABEL: TextStyle = { flexShrink: 0, fontWeight: '500' };

/** The expand trigger shares the row's gap and takes every point beside the switch. */
const TRIGGER_BUTTON: ViewStyle = {
	alignItems: 'center',
	alignSelf: 'stretch',
	flex: 1,
	flexDirection: 'row',
	minWidth: 0,
};

/** A style length that can be added to, or nothing when the host wrote a percentage. */
const points = function points(candidate: unknown, fallback = 0): number {
	return typeof candidate === 'number' && Number.isFinite(candidate)
		? candidate
		: fallback;
};

/**
 * Extends the expand button across the parent row's top, bottom, and leading
 * padding via matching negative margins + inner padding so taps in the row's
 * padding stay interactive without shifting layout or overlapping the switch.
 */
const triggerBleedStyle = function triggerBleedStyle(
	box: ViewStyle
): ViewStyle {
	const padTop = points(
		box.paddingTop,
		points(box.paddingVertical, points(box.padding))
	);
	const padBottom = points(
		box.paddingBottom,
		points(box.paddingVertical, points(box.padding))
	);
	const padStart = points(
		box.paddingStart,
		points(box.paddingLeft, points(box.paddingHorizontal, points(box.padding)))
	);
	return {
		gap: box.gap,
		marginBottom: -padBottom,
		marginStart: -padStart,
		marginTop: -padTop,
		paddingBottom: padBottom,
		paddingStart: padStart,
		paddingTop: padTop,
	};
};

/**
 * How far a touch area may reach past the box it belongs to, one edge at a time.
 *
 * Spelled here for the reason `consent-button.tsx` spells it: `Pressable`'s
 * `hitSlop` type is a structural shape React Native has renamed between releases,
 * and this component only ever passes plain points.
 */
interface TouchInset {
	bottom?: number;
	left?: number;
	right?: number;
	top?: number;
}

/**
 * The touch area the row asks for, derived from the box it was drawn with.
 *
 * A collapsed card is 42 tall and a finger still needs 44, so the shortfall goes on
 * the hit area and not on `minHeight`: the design keeps its height and the thumb
 * still gets its room. Deriving the inset from the parts in force rather than
 * hardcoding it means a host theme that pushes the row past 44 asks for no slop at
 * all, and one between 42 and 44 asks for less.
 *
 * @param parts - Parts in force for this surface.
 * @returns An inset for `hitSlop`, or `undefined` when the box clears the floor.
 */
const hitSlopFor = function hitSlopFor(
	parts: ConsentResolvedParts
): TouchInset | undefined {
	const box = parts.categoryTrigger;
	// The row is padded with the shorthand, so both spellings have to read.
	const padding = points(box.paddingVertical, points(box.padding));
	// `minHeight` already carries the padding and the disclosure floor, so where the
	// host left it in it *is* the drawn height; a host that removed it is back to a
	// row of padding around the label's own line box.
	const drawn = Math.max(
		points(box.minHeight),
		padding * 2 + points(parts.categoryTitle.lineHeight)
	);
	const inset = Math.ceil((MIN_TAP_TARGET - drawn) / 2);

	if (inset <= 0) {
		return undefined;
	}

	return { bottom: inset, left: inset, right: inset, top: inset };
};

/** Props for {@link ConsentCategoryRow}. */
export interface ConsentCategoryRowProps {
	/** Localized "Always on" label shown in place of a switch on `alwaysOn` rows. */
	readonly alwaysOnLabel?: string;
	/** Row to render: a category, or a contract-2 control keyed by its id. */
	readonly row: Pick<
		CategoryRow,
		'description' | 'disabled' | 'label' | 'value'
	> & {
		readonly alwaysOn?: boolean;
		readonly key: string;
	};
	/** Rows nested under this one, shown with the description when it opens. */
	readonly children?: ReactNode;
	/** Parts in force for this surface. */
	readonly parts: ConsentResolvedParts;
	/** Theme, for the switch track and thumb. */
	readonly theme: ConsentTheme;
	/**
	 * Record the position the subject moved the switch to.
	 *
	 * @param value - New position.
	 */
	readonly onToggle: (value: boolean) => void;
}

/**
 * A category card: a collapsed row with a switch, which opens to say what the
 * category covers.
 *
 * @param props - Row props.
 * @param props.onToggle - Called with the new position.
 * @param props.parts - Parts in force.
 * @param props.row - Row to render.
 * @param props.theme - Theme in force.
 * @returns The row.
 */
export const ConsentCategoryRow = ({
	alwaysOnLabel = '',
	children,
	onToggle,
	parts,
	row,
	theme,
}: ConsentCategoryRowProps): ReactNode => {
	const [open, setOpen] = useState(false);
	const alwaysOn = row.alwaysOn === true;
	const triggerLabel =
		alwaysOn && alwaysOnLabel !== ''
			? `${row.label}, ${alwaysOnLabel}`
			: row.label;

	return (
		<View style={parts.categoryRow}>
			<View style={parts.categoryTrigger}>
				<Pressable
					accessibilityLabel={triggerLabel}
					accessibilityRole="button"
					accessibilityState={{ expanded: open }}
					hitSlop={hitSlopFor(parts)}
					onPress={() => {
						setOpen((current) => !current);
					}}
					style={[TRIGGER_BUTTON, triggerBleedStyle(parts.categoryTrigger)]}
				>
					<ConsentDisclosureGlyph
						geometry={CONSENT_DISCLOSURE_GEOMETRY}
						open={open}
						parts={parts}
						theme={theme}
					/>
					<Text style={[parts.categoryTitle, TEXT_COLUMN]}>{row.label}</Text>
				</Pressable>
				{alwaysOn ? (
					<Text
						style={[parts.caption, ALWAYS_ON_LABEL]}
						testID={`inth.prefs.category.${row.key}.always-on`}
					>
						{alwaysOnLabel}
					</Text>
				) : (
					<ConsentSwitch
						disabled={row.disabled}
						label={row.label}
						onValueChange={onToggle}
						parts={parts}
						theme={theme}
						value={row.value}
						testID={`inth.prefs.category.${row.key}.switch`}
					/>
				)}
			</View>
			{open ? (
				<View style={parts.categoryContent}>
					{row.description === '' ? null : (
						<Text style={parts.categoryDescription}>{row.description}</Text>
					)}
					{children}
				</View>
			) : null}
		</View>
	);
};
