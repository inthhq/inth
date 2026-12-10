/**
 * The "Consent by" tag on the consent banner, crediting Inth.
 *
 * The Inth backend's `branding` decides whether it shows, as the React Native
 * components and the native screens do: `none` hides it, and every other
 * value, `c15t` included, or none yet, shows the INTH monogram. The mobile
 * SDKs draw no c15t mark. Nothing the app sets changes it.
 *
 * It is a bordered pill of its own, floating 8 above the card or the page's
 * footer. NitroUI draws no SVG, so the INTH monogram (pure rectilinear paths
 * on an `88×90` grid in `BRAND_MARKS.inth`) is laid out from Views into a
 * `15×15` box tinted with `colors.text` and knocked out with `colors.surface`,
 * matching the React Native pill and mark geometry.
 */

import { Text, View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import type { ConsentSnapshot } from '../../protocol';
import type {
	ConsentTheme,
	ConsentThemeColors,
} from '../theme/create-consent-theme';
import { NitroPressable } from './nitro-pressable';

/** Where the tab credits, and where a press goes. */
export const resolveBrandingTag = (
	branding: ConsentSnapshot['branding']
): { readonly brand: string; readonly href: string } | null => {
	if (branding === 'none') {
		return null;
	}
	// No `?ref=` as on the web: an app has no hostname to attribute the visit to.
	return { brand: 'Inth', href: 'https://inth.com' };
};

/** Mark edge matching React Native's `MARK_SIZE = 15` (`height: 0.9375rem`). */
export const BRANDING_MARK_SIZE = 15;

/**
 * The INTH monogram's `88×90` paths scaled by `15 / 90` into a `15×15` box
 * (centred horizontally with a `0.17` inset). Every contour of the mark is
 * straight-edged, so it composes from Views without SVG or image assets.
 */
const MARK_OFFSET_X = (BRANDING_MARK_SIZE - (88 * BRANDING_MARK_SIZE) / 90) / 2;

const round2 = (value: number): number => Math.round(value * 100) / 100;

interface MarkRect {
	readonly height: number;
	readonly id: string;
	readonly left: number;
	readonly rotate?: number;
	readonly top: number;
	readonly width: number;
}

const scaleRect = (
	id: string,
	x: number,
	y: number,
	w: number,
	h: number,
	rotate?: number
): MarkRect => ({
	height: round2((h * BRANDING_MARK_SIZE) / 90),
	id,
	left: round2(MARK_OFFSET_X + (x * BRANDING_MARK_SIZE) / 90),
	...(rotate === undefined ? undefined : { rotate }),
	top: round2((y * BRANDING_MARK_SIZE) / 90),
	width: round2((w * BRANDING_MARK_SIZE) / 90),
});

/** Foreground strokes: I (3 bars), N (2 stems + diagonal), bottom badge. */
const INTH_MARK_FILLS: readonly MarkRect[] = [
	// Letter I
	scaleRect('i-top', 6.16, 0, 34.76, 8.26),
	scaleRect('i-stem', 19.38, 0, 8.31, 35.06),
	scaleRect('i-bottom', 6.16, 26.8, 34.76, 8.26),
	// Letter N
	scaleRect('n-left', 47.06, 0, 7.92, 35.06),
	scaleRect('n-right', 72.11, 0, 7.92, 35.06),
	scaleRect('n-diag', 46.65, 12.91, 33.6, 7.68, 46.42),
	// Bottom solid block
	scaleRect('badge', 0, 41.6, 88, 48),
];

/** Clipped right-triangle speech notch `(61.12, 31.04) -> (71.36, 41.6) -> (61.12, 41.6)`. */
const NOTCH_BOX = {
	height: round2((10.56 * BRANDING_MARK_SIZE) / 90),
	left: round2(MARK_OFFSET_X + (61.12 * BRANDING_MARK_SIZE) / 90),
	top: round2((31.04 * BRANDING_MARK_SIZE) / 90),
	width: round2((10.56 * BRANDING_MARK_SIZE) / 90),
} as const;
const NOTCH_SQUARE = round2(NOTCH_BOX.width * Math.SQRT2);

/** Counter-filled cutouts inside the bottom badge: T (2 bars) and H (3 bars). */
const INTH_MARK_CUTOUTS: readonly MarkRect[] = [
	// Letter T cutout
	scaleRect('t-top', 6.16, 48.09, 34.41, 8.31),
	scaleRect('t-stem', 19.18, 48.09, 8.26, 35.11),
	// Letter H cutout
	scaleRect('h-left', 47.06, 48.14, 8.26, 35.06),
	scaleRect('h-right', 71.75, 48.14, 8.31, 35.06),
	scaleRect('h-bar', 47.06, 61.98, 33.01, 8.26),
];

/**
 * The INTH monogram rendered purely with `nitro-ui-renderer` Views.
 *
 * @internal
 */
export const InthMark = ({
	color,
	surfaceColor,
}: {
	readonly color: string;
	readonly surfaceColor: string;
}): ReactNode => (
	<View layout={{ height: BRANDING_MARK_SIZE, width: BRANDING_MARK_SIZE }}>
		{INTH_MARK_FILLS.map(({ id, rotate, ...frame }) => (
			<View
				key={id}
				layout={{ position: 'absolute', ...frame }}
				style={{
					background: color,
					...(rotate === undefined ? undefined : { rotate }),
				}}
			/>
		))}
		<View
			layout={{
				overflow: 'hidden',
				position: 'absolute',
				...NOTCH_BOX,
			}}
		>
			<View
				layout={{
					height: NOTCH_SQUARE,
					left: round2(-NOTCH_SQUARE / 2),
					position: 'absolute',
					top: round2(NOTCH_BOX.height - NOTCH_SQUARE / 2),
					width: NOTCH_SQUARE,
				}}
				style={{ background: color, rotate: 45 }}
			/>
		</View>
		{INTH_MARK_CUTOUTS.map(({ id, ...frame }) => (
			<View
				key={id}
				layout={{ position: 'absolute', ...frame }}
				style={{ background: surfaceColor }}
			/>
		))}
	</View>
);

export interface ConsentBrandingTagProps {
	readonly branding: ConsentSnapshot['branding'];
	readonly colors: ConsentThemeColors;
	/** "Consent by", already in the subject's language. */
	readonly label: string;
	readonly onOpenUrl: ((url: string) => void) | undefined;
	readonly theme: ConsentTheme;
}

export const ConsentBrandingTag = ({
	branding,
	colors,
	label,
	onOpenUrl,
	theme,
}: ConsentBrandingTagProps): ReactNode => {
	const tag = resolveBrandingTag(branding);
	if (tag === null) {
		return null;
	}
	return (
		<NitroPressable
			layout={{
				alignItems: 'center',
				alignSelf: 'flex-end',
				borderWidth: 1,
				flexDirection: 'row',
				gap: 6,
				// Floats 8 above the card or the page's footer at its end side,
				// flush with the card's edge, as the native screens place it.
				marginBottom: theme.spacing.sm,
				minHeight: 28,
				paddingHorizontal: 10,
				paddingVertical: 5,
			}}
			onPress={() => {
				onOpenUrl?.(tag.href);
			}}
			style={{
				background: colors.surface,
				borderColor: colors.border,
				boxShadow: [
					{
						blurRadius: 2,
						color: 'rgba(15, 23, 42, 0.12)',
						offsetX: 0,
						offsetY: 1,
					},
				],
				// `--inth-radius-nested`: the tag's own corner, whatever the card's.
				cornerRadius: 8,
			}}
		>
			<Text
				color={colors.textMuted}
				fontSize={11}
				lineHeight={11}
			>
				{label}
			</Text>
			<InthMark
				color={colors.text}
				surfaceColor={colors.surface}
			/>
		</NitroPressable>
	);
};
