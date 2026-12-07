/**
 * Automatically bridge `nitro-ui-renderer`'s live safe-area insets into
 * `ConsentSafeAreaContext` whenever `<InthProvider>` renders inside a NitroUI
 * screen, without throwing when rendered outside a native `ViewController`
 * (such as unit tests or headless harnesses).
 */

import {
	useSafeAreaInsets as useNitroSafeAreaInsets,
	ViewControllerContext,
} from 'nitro-ui-renderer';
import type { ReactNode } from 'react';
import { useContext, useMemo } from 'react';

import {
	ConsentSafeAreaContext,
	useConsentSafeAreaInsets,
} from './consent-safe-area-context';
import type { ConsentSafeAreaInsets } from './consent-safe-area-context';

interface SafeAreaBridgeProps {
	readonly children?: ReactNode;
	readonly explicitInsets?: ConsentSafeAreaInsets;
}

const NitroMeasuredSafeAreaProvider = ({
	children,
}: {
	readonly children?: ReactNode;
}): ReactNode => {
	const measured = useNitroSafeAreaInsets();
	const { bottom, left, right, top } = measured;
	const insets = useMemo(
		() => ({ bottom, left, right, top }),
		[bottom, left, right, top]
	);

	return (
		<ConsentSafeAreaContext.Provider value={insets}>
			{children}
		</ConsentSafeAreaContext.Provider>
	);
};

/**
 * Resolve safe-area insets in priority order:
 * 1. Explicit `safeAreaInsets` prop passed to `<InthProvider>`
 * 2. Inherited insets from an outer `<InthProvider>`
 * 3. Live insets from NitroUI's `ViewControllerContext` via `useSafeAreaInsets()`
 * 4. `null` (surfaces fall back to `RESERVED_BOTTOM_INSET`)
 */
export const SafeAreaBridge = ({
	children,
	explicitInsets,
}: SafeAreaBridgeProps): ReactNode => {
	const inheritedInsets = useConsentSafeAreaInsets();
	const viewController = useContext(ViewControllerContext);

	const source = explicitInsets ?? inheritedInsets;
	const { bottom, left, right, top } = source ?? {};

	const stableExplicit = useMemo(
		() =>
			bottom === undefined ||
			left === undefined ||
			right === undefined ||
			top === undefined
				? null
				: { bottom, left, right, top },
		[bottom, left, right, top]
	);

	if (stableExplicit === null && viewController !== undefined) {
		return (
			<NitroMeasuredSafeAreaProvider>{children}</NitroMeasuredSafeAreaProvider>
		);
	}

	return (
		<ConsentSafeAreaContext.Provider value={stableExplicit}>
			{children}
		</ConsentSafeAreaContext.Provider>
	);
};
