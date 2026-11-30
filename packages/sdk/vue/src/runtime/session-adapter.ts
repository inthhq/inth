import { createDomAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import type { SurfaceAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import type { SurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { onBeforeUnmount } from 'vue';

import { useSessionSurface } from './session-surface';
import type { SessionRef } from './session-surface';

/**
 * The controller's host adapter under Vue (impl/sdk.md §4.6). Vue renders
 * real elements, so visibility, timers and the viewport are the DOM
 * adapter's. The provider subscribes only once mounted, which is when the
 * controller first reads the viewport, so server and client first paints
 * match.
 */
export const createVueSurfaceAdapter = (): SurfaceAdapter => createDomAdapter();

const elementOf = (value: unknown): Element | null => {
	if (typeof Element === 'undefined') {
		return null;
	}
	if (value instanceof Element) {
		return value;
	}
	const root = (value as { $el?: unknown } | null)?.$el;
	return root instanceof Element ? root : null;
};

/**
 * A function ref that runs `attach` for the element it gets and undoes it
 * when the element goes. Vue calls a function ref on every patch; the same
 * element again is a no-op.
 */
const elementRef = function elementRef(
	attach: (element: Element) => () => void
): SessionRef {
	let bound: Element | null = null;
	let release: (() => void) | undefined;
	return (value) => {
		const element = elementOf(value);
		if (element === bound) {
			return;
		}
		release?.();
		bound = element;
		release = element ? attach(element) : undefined;
	};
};

/**
 * Stable template refs over one controller: binding for the render check
 * and delivery for a notice carrier. Each key is one element; two
 * elements bound to the same control take two keys, so neither releases
 * the other.
 */
export const createSessionRefs = function createSessionRefs(
	controller: SurfaceController
) {
	const cache = new Map<string, SessionRef>();
	const refFor = (key: string, attach: (element: Element) => () => void) => {
		let ref = cache.get(key);
		if (!ref) {
			ref = elementRef(attach);
			cache.set(key, ref);
		}
		return ref;
	};
	return {
		bind: (control: string, key: string = control) =>
			refFor(`bind:${key}`, (element) => controller.bind(control, element)),
		/** Delivers `carrier`'s notices once the element is visible, and binds `control` when given. */
		carrier: (carrier: CarrierId, control?: string) =>
			refFor(`carrier:${carrier}:${control ?? ''}`, (element) => {
				const unbind = control ? controller.bind(control, element) : undefined;
				const stop = controller.observe(carrier, element);
				return () => {
					unbind?.();
					stop();
				};
			}),
		release() {
			for (const ref of cache.values()) {
				ref(null);
			}
			cache.clear();
		},
	};
};

export type SessionRefs = ReturnType<typeof createSessionRefs>;

/**
 * {@link createSessionRefs} for the calling component, renewed with the
 * session's controller and released on unmount. `undefined` without a
 * session.
 */
export const useSessionRefs = function useSessionRefs() {
	const surface = useSessionSurface();
	const held: {
		current?: { controller: SurfaceController; refs: SessionRefs };
	} = {};
	const refs = (): SessionRefs | undefined => {
		const controller = surface.value?.controller;
		if (!controller) {
			return undefined;
		}
		if (held.current?.controller !== controller) {
			held.current?.refs.release();
			held.current = { controller, refs: createSessionRefs(controller) };
		}
		return held.current.refs;
	};
	onBeforeUnmount(() => held.current?.refs.release());
	return {
		bind: (control: string, key?: string) => refs()?.bind(control, key),
		carrier: (carrier: CarrierId, control?: string) =>
			refs()?.carrier(carrier, control),
	};
};
