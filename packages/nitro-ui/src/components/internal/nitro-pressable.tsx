/**
 * Tap-enabled NitroUI container backed by `TapGestureRecognizer`.
 *
 * Keeps a single stable `TapGestureRecognizer` instance across renders per
 * NitroUI's gestures guide, routing taps through a ref so callbacks are never
 * stale.
 */

import { TapGestureRecognizer, View } from 'nitro-ui-renderer';
import type { ViewProps } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';
import { useLayoutEffect, useMemo, useRef } from 'react';

export interface NitroPressableProps {
	readonly children?: ReactNode;
	readonly disabled?: boolean;
	readonly layout?: ViewProps['layout'];
	readonly onPress?: () => void;
	readonly style?: ViewProps['style'];
}

export const NitroPressable = ({
	children,
	disabled = false,
	layout,
	onPress,
	style,
}: NitroPressableProps): ReactNode => {
	const handlerRef = useRef(onPress);
	const disabledRef = useRef(disabled);

	useLayoutEffect(() => {
		handlerRef.current = onPress;
		disabledRef.current = disabled;
	}, [disabled, onPress]);

	const tap = useMemo(() => {
		const recognizer = new TapGestureRecognizer();
		recognizer.onTap = () => {
			if (!disabledRef.current) {
				handlerRef.current?.();
			}
		};
		return recognizer;
	}, []);

	const recognizers = useMemo(() => [tap], [tap]);

	return (
		<View
			gestureRecognizers={recognizers}
			isUserInteractionEnabled={!disabled}
			layout={layout}
			style={disabled ? { ...style, opacity: 0.5 } : style}
		>
			{children}
		</View>
	);
};
