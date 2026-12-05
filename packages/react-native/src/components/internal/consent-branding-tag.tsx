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
 * It is placed where the web's surface `.tag` is
 * (`consent-surface.module.css`): a bordered pill of its own, never joined to
 * the card, floating 8px off it. It sits above a bottom surface and above a
 * centred card, in the wrapper's flow so it can be tapped, and inside the page
 * near its bottom edge on a full-page drawer, as on the web's side drawers.
 * That is also why it cannot live inside the sheet: both cards clip.
 */

import type { ReactNode } from 'react';
import { Image, Linking, PixelRatio, Pressable, Text } from 'react-native';
import type { ViewStyle } from 'react-native';

import { useConsentBranding } from '../../hooks/use-consent-session';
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
 * Where the tag sits, per presentation, as the web places `.tag`.
 *
 * - Banner and bottom sheet: `align-self: flex-end`, 8px above the card, at
 *   the card's own inset (12 on the banner, 16 on the sheet), as the web's
 *   bottom banner and drawer do.
 * - Centred dialog: on the card's trailing edge, 8px above it, as the web's
 *   `bottom: 100%` draws it, but in the wrapper's flow, so the tag and card
 *   are centred together. React Native delivers no touch outside a parent's
 *   bounds, so a tag pushed above the wrapper would draw but not open.
 * - Drawer: the surface puts it in a slot near the page's bottom edge, as the
 *   web's `.tagSlot` on side drawers, so it needs no offset of its own.
 */
const PLACEMENT: Record<ConsentSurfacePresentation, ViewStyle> = {
	banner: {
		alignSelf: 'flex-end',
		marginBottom: BRANDING_TAG_GAP,
		marginRight: 12,
	},
	dialog: {
		alignSelf: 'flex-end',
		marginBottom: BRANDING_TAG_GAP,
	},
	drawer: {},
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
