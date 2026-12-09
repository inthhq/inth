/**
 * The choicemark (https://choicemark.org), the neutral Privacy Choices icon,
 * as white, transparent PNGs, one per device-pixel scale. The Privacy Choices
 * link draws it everywhere California's opt-out icon is not required.
 *
 * Rasterised from the path the web surfaces draw (`PRIVACY_CHOICES_ICON`) on
 * its 24 by 24 viewBox, for an 18 by 18 box. React Native ships no SVG
 * renderer, so the rasters are committed, as the branding mark is. The link
 * tints them with `tintColor`, as the web fills the path with `currentColor`.
 */

/** The icon's drawn size, in points. */
export const PRIVACY_CHOICES_ICON_SIZE = { height: 18, width: 18 } as const;

/** The icon at each scale, as a `data:image/png;base64,` URI. */
const PRIVACY_CHOICES_ICON_DATA_URI: Readonly<Record<1 | 2 | 3, string>> = {
	1: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAAAkElEQVQ4y+XTMQrCQBCF4SBiLqGI4HFstvM4khukynFSBaw8iRCwN59NwAVXI7g2+mCbNzM/zMxOUfyXUCIk/IDyXcgaRwwxDLvRO2E7BQno3dVjgxXOkX/B/hmk8qgOy/F1iXiVArVRwoAaiyg+xwHXKK+dAjUv2m9SoNk3Vp6ttTzDzrb+rB8yKvr8RH5HN91Ui5RdXvCHAAAAAElFTkSuQmCC',
	2: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAAByklEQVRYw+2XPWsVQRSGn3O9V9EmoAg2KWwtLOzS2FgJkTSSv6GENDEBtU9h/kawCSgKKjaKYGEhaC+ksDBiGsVczWPhCsu9+zETs3CLfbqdec+cd+cwe2ahp6dnxlBH6iBBN1BHueu3LjyRZB54CawlyO8Ar9WLXe3MovrFv/xWrzVor6rjQvtNvXmcRobqvcJEmc/qhQr9eXV3Qnuobqkn/9fMvPrKel6oJ0r6gfq0Qf/2yCVUb6h7trNeitlI0DeWcFBhZKRuAjvA2RbfY+BH6fl7MdbEHLCtbiadQnUt4S1VP6kLFfELxVwKU6e16tifSqjoI+BKRLyZnCjGLgMPE9aZypX1HQJ+AfeBpYjYqxNFxD6wDNwGDnISDDMNXY+I5ynCiBDYUj8Az1IT5O7Qx0x9dkyuoc7JNXTpCDmyYnINPSnaSEq3D/UW8LhLQ0PgLrCjnmswMwdsAw+ArP5VZehnQtwi8K7uwwi8B1I6fHuuf62j6NBtHKgrpdiVYqyNw7rWMbVDETGOiFVgCfja4n8EnC49nynGmtgHliNiNSLa+t7Ubs3O9aOUZHYuaBOJZuMKW1PC9QTtxrGUKCFRp79BPT09XfMHts3r9rzzd+oAAAAASUVORK5CYII=',
	3: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADYAAAA2CAYAAACMRWrdAAACGklEQVRo3u2Zv08UQRiG3zkaRRKLiwQpr/EaKQwJlGelf4R0WAiJLaGlotWWxEJiY29hYoIlRGKhFmcirQUtyYUCeCzchGWzy87OzrHc5nu6+zHv976bb+ZuZiTDMAzDMIyJA5gDNmuM3wTmms6RNTUA/vKfVwHj15Kxx8CzpvMIcMAGcMYlp8CTChoLwCg1/gLYBqaaCjULfCafP8B9D40ZYFigsQfM33Sop6nWK+Kjh86HEo2baU2gk9N617F2jda6p8Z4W7Ok9YrInW8588qHr9Fb07P1irgy30rmVRnHwHMfz52SQFPAlqQvkh4GPpdTSd3U61lJZ4FaDyR9AraCWxPoJitTHd4B0zna08lnddgDuiHBBjWKjoCXHjVWgJMadQZF2p2y4gEMJS0553bKvuic25W0KOlHbBOxg+1KWnTO/fQd4Jz7LWlJ0tvY4XKp2IojYDVCzRcVW3MQUsQ32BHQj/hA+4lm43Ns3zk3jBUs0dqvqzOOxeNWYMEmjRjBlmMvHpKWb0OwnqTvsZZ7Sd8SzcaDSdJdSTvAe+BeQKA7wJvkB34mhqHYc2xF0iHwuEKoR5IOJL2OaWQci0df0oHvn2BJh5IWxuCjsGg7ty1KbTSB8xoGfgG9lGYveS+U81obzUzAiTsaqBKufYc5KUPtO37LmGrXgWnGVPuOuFPG2ncpkTHXrmukjLn2XfwZhmEYhmF48Q/CldgcWnwZJwAAAABJRU5ErkJggg==',
};

/**
 * Pick the raster for a screen: the nearest scale, clamped to 1 to 3.
 *
 * @param pixelRatio - Value from `PixelRatio.get()`.
 * @returns A data URI for the nearest raster.
 */
export const selectPrivacyChoicesIcon = function selectPrivacyChoicesIcon(
	pixelRatio: number
): string {
	const rounded = Math.round(pixelRatio);
	const scale = Math.min(
		3,
		Math.max(1, Number.isFinite(rounded) ? rounded : 1)
	) as 1 | 2 | 3;
	return PRIVACY_CHOICES_ICON_DATA_URI[scale];
};
