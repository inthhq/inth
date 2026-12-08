import type { SaveUISource } from '@inth/sdk/engine';
import { createContext, useContext } from 'solid-js';

import type { SessionSource } from '../runtime/session-surface';

/**
 * Which UI collects consent in a subtree. A surface root provides it with a
 * getter, `{ get uiSource() { return props.uiSource; } }`, so a button
 * reads the current value when it is pressed.
 */
export interface ConsentTrackingValue {
	/** The UI that collected the consent, such as `banner` or `dialog`. */
	readonly uiSource?: string;
}

const NO_TRACKING: ConsentTrackingValue = Object.freeze({});

/**
 * The `uiSource` of the nearest surface root (banner, dialog, widget). A
 * consent button records it with the choice.
 */
export const ConsentTrackingContext =
	createContext<ConsentTrackingValue>(NO_TRACKING);

/** The nearest surface root's tracking value; empty outside one. */
export const useConsentTracking =
	function useConsentTracking(): ConsentTrackingValue {
		return useContext(ConsentTrackingContext);
	};

/**
 * Narrows a tracking `uiSource` to a value the kernel records. A custom
 * label keeps the kernel's own `activeUI` attribution.
 *
 * @param value - The `uiSource` from props or context.
 * @returns A kernel save source, or `undefined` to keep the default.
 */
export const toSaveUISource = function toSaveUISource(
	value: string | undefined
): SaveUISource | undefined {
	return value === 'banner' ||
		value === 'dialog' ||
		value === 'widget' ||
		value === 'none'
		? value
		: undefined;
};

/**
 * Normalizes a tracking `uiSource` to the source a session act records
 * (`banner`, `dialog`, `widget` or `custom-ui`).
 *
 * @param uiSource - The `uiSource` from props or context.
 * @param fallback - The source when `uiSource` is unset.
 */
export const toSessionSource = function toSessionSource(
	uiSource: string | undefined,
	fallback: SessionSource
): SessionSource {
	if (
		uiSource === 'banner' ||
		uiSource === 'dialog' ||
		uiSource === 'widget' ||
		uiSource === 'custom-ui'
	) {
		return uiSource;
	}
	return uiSource ? 'custom-ui' : fallback;
};
