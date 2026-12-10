/**
 * The "Consent by" tag beside a consent surface, crediting Inth.
 *
 * Only the Inth backend decides whether it shows, through the `branding` its
 * `/init` sends: `none` hides it, and every other value, `c15t` included, or
 * nothing, shows the INTH monogram. The mobile SDKs draw no c15t mark, as the
 * SwiftUI and Compose screens do not.
 *
 * On web this is an anchor rendered from an SVG path. React Native ships no SVG
 * renderer, so the glyph is the same path rasterised at build time by
 * `scripts/generate-branding-mark.ts` and picked at the screen's density.
 *
 * It is a bordered pill of its own, never joined to the card, floating 8 off
 * it at the end side: above the first layer's full-page footer, above its
 * bottom card's top edge, above a sheet and a centred card (in the wrapper's
 * flow, so it can be tapped), and near the bottom of a full-page drawer. That
 * is also why it cannot live inside the sheet: the cards clip.
 */

import type { ReactNode } from 'react';
import { Image, Linking, PixelRatio, Pressable, Text } from 'react-native';
import type { ViewStyle } from 'react-native';

import { useConsentBranding } from '../../hooks/use-consent-session';
import { MIN_TAP_TARGET } from '../theme/consent-theme-parts';
import type { ConsentResolvedParts } from '../theme/consent-theme-parts';
import { selectBrandingMark } from './branding-mark';
import type { BrandingMark } from './branding-mark';
import type { ConsentSurfacePresentation } from './consent-surface';

/**
 * Where the tag links.
 *
 * Web appends `?ref=<hostname>` so the visit is attributable. There is no
 * hostname to attribute from inside an app, and guessing one from a bundle
 * identifier would be a different claim, so the mobile link stays bare.
 */
const HREF = 'https://inth.com';

/** The brand's name, as the tag announces it. */
const BRAND_NAME = 'Inth';

/**
 * The mark a backend `branding` shows, or `null` when it hides the tag:
 * `none` hides it, and every other value, `c15t` and `consent` (an older name
 * for `inth`) included, or a backend that sent nothing, shows the INTH
 * monogram.
 *
 * @param branding - The backend's `branding`, if any.
 * @returns The mark, or `null` for `none`.
 */
export const brandingMarkFor = function brandingMarkFor(
	branding: string | null | undefined
): BrandingMark | null {
	return branding === 'none' ? null : 'inth';
};

/**
 * The mark's edge: `height: 0.9375rem`, as the web tag draws its mark.
 *
 * Square, though the glyph's viewBox is 446 by 445. The raster is drawn into a
 * square viewport, and 0.2% is nothing at this size.
 */
const MARK_SIZE = 15;

const MARK_STYLE = { height: MARK_SIZE, width: MARK_SIZE };

/** `--inth-space-sm`: the web tag's distance from the surface. */
export const BRANDING_TAG_GAP = 8;

/**
 * How far a touch area may reach past the tag's box, one edge at a time.
 *
 * Spelled here for the reason `consent-button.tsx` spells it: `Pressable`'s
 * `hitSlop` type is a structural shape React Native has renamed between releases.
 */
interface TouchInset {
	bottom?: number;
	left?: number;
	right?: number;
	top?: number;
}

/** A style length that can be added to, or nothing when the host wrote a percentage. */
const points = function points(candidate: unknown, fallback = 0): number {
	return typeof candidate === 'number' && Number.isFinite(candidate)
		? candidate
		: fallback;
};

/**
 * The touch area the tag asks for, derived from the box it was drawn with.
 *
 * The pill is 28pt tall and a finger still needs 44pt, so the shortfall goes on
 * `hitSlop` rather than `minHeight`. A host override that already pushes the
 * pill to 44pt asks for no slop.
 *
 * @param parts - Parts in force for this surface.
 * @returns An inset for `hitSlop`, or `undefined` when the box clears the floor.
 */
const hitSlopFor = function hitSlopFor(
	parts: ConsentResolvedParts
): TouchInset | undefined {
	const box = parts.branding;
	const paddingTop = points(
		box.paddingTop,
		points(box.paddingVertical, points(box.padding))
	);
	const paddingBottom = points(
		box.paddingBottom,
		points(box.paddingVertical, points(box.padding))
	);
	const border = points(box.borderWidth) * 2;
	const contentHeight = Math.max(
		points(parts.brandingLabel.lineHeight),
		MARK_SIZE
	);
	const drawn = Math.max(
		points(box.minHeight),
		points(box.height),
		paddingTop + paddingBottom + contentHeight + border
	);
	const inset = Math.ceil((MIN_TAP_TARGET - drawn) / 2);

	if (inset <= 0) {
		return undefined;
	}

	return { bottom: inset, left: inset, right: inset, top: inset };
};

/**
 * Where the tag sits, per presentation, as the web places `.tag`.
 *
 * - First layer's bottom card (`banner`): `align-self: flex-end`, 8 above the
 *   card's top edge at its end side, flush with the card's edge, as the native
 *   cards place it.
 * - Bottom sheet: the same, at the sheet's 16 inset.
 * - Centred dialog: on the card's trailing edge, 8px above it, as the web's
 *   `bottom: 100%` draws it, but in the wrapper's flow, so the tag and card
 *   are centred together. React Native delivers no touch outside a parent's
 *   bounds, so a tag pushed above the wrapper would draw but not open.
 * - Drawer: the surface puts it in a slot near the page's bottom edge, as the
 *   web's `.tagSlot` on side drawers, so it needs no offset of its own.
 * - Full page: the footer floats it 8 above its top edge at the end side, so it
 *   needs no offset of its own either.
 */
const PLACEMENT: Record<ConsentSurfacePresentation, ViewStyle> = {
	banner: {
		alignSelf: 'flex-end',
		marginBottom: BRANDING_TAG_GAP,
	},
	dialog: {
		alignSelf: 'flex-end',
		marginBottom: BRANDING_TAG_GAP,
	},
	drawer: {},
	page: {},
	sheet: {
		alignSelf: 'flex-end',
		marginBottom: BRANDING_TAG_GAP,
		marginRight: 16,
	},
};

/** Props for {@link ConsentBrandingTag}. */
export interface ConsentBrandingTagProps {
	/** Which brand the backend credits. */
	readonly brand: BrandingMark;
	/** "Consent by", already resolved to the subject's language. */
	readonly label: string;
	/** The mark's colour: the web fills it with `--inth-text`. */
	readonly markColor: string;
	/** Parts in force for this surface. */
	readonly parts: ConsentResolvedParts;
	/** Which surface the tag sits beside. */
	readonly presentation: ConsentSurfacePresentation;
}

/**
 * Render the "Consent by" tag.
 *
 * @example
 * ```tsx
 * <ConsentBrandingTag
 *     brand="inth"
 *     label="Consent by"
 *     markColor={colors.text}
 *     parts={parts}
 *     presentation="banner"
 * />
 * ```
 *
 * @param props - Copy, parts, and which surface it sits beside.
 * @returns The pressable tag.
 */
export const ConsentBrandingTag = ({
	brand,
	label,
	markColor,
	parts,
	presentation,
}: ConsentBrandingTagProps): ReactNode => {
	const open = async (): Promise<void> => {
		try {
			await Linking.openURL(HREF);
		} catch {
			// `openURL` rejects when nothing on the device claims https. Worth
			// swallowing: a branding link that cannot open is not a consent failure,
			// and there is no second choice to offer for it.
		}
	};

	return (
		<Pressable
			accessibilityLabel={`${label} ${BRAND_NAME}`}
			accessibilityRole="link"
			hitSlop={hitSlopFor(parts)}
			onPress={() => {
				void open();
			}}
			style={[parts.branding, PLACEMENT[presentation]]}
			testID={`inth.branding.${brand}`}
		>
			<Text style={parts.brandingLabel}>{label}</Text>
			{/* The INTH monogram is its own wordmark. */}
			<Image
				resizeMode="contain"
				source={{ uri: selectBrandingMark(brand, PixelRatio.get()) }}
				style={[MARK_STYLE, { tintColor: markColor }]}
			/>
		</Pressable>
	);
};

/**
 * The tag a stock surface draws, from the backend's `branding`: `undefined`
 * when the backend hides it with `none`. Nothing an app passes changes it.
 *
 * @param label - "Consent by", in the subject's language.
 * @param presentation - Which surface it sits beside.
 * @param surface - The surface's resolved styles and theme.
 * @returns The tag, or `undefined`.
 */
export const useConsentBrandingTag = function useConsentBrandingTag(
	label: string,
	presentation: ConsentSurfacePresentation,
	surface: {
		readonly parts: ConsentResolvedParts;
		readonly theme: {
			readonly colors: { readonly text: string };
		};
	}
): ReactNode {
	const brand = brandingMarkFor(useConsentBranding());
	return brand === null ? undefined : (
		<ConsentBrandingTag
			brand={brand}
			label={label}
			markColor={surface.theme.colors.text}
			parts={surface.parts}
			presentation={presentation}
		/>
	);
};
