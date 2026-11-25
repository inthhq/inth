/**
 * The shared surface controller's first-paint state for an envelope the
 * server already has, so `prompt.astro` renders a contract-2 first paint
 * from the same pure projection the browser later renders from the live
 * session.
 */

import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { wordingSource } from '@inth/sdk/ui/utils/envelope-surface';

/**
 * A contract-2 envelope and the `/init` view it was built from: the
 * session's `envelope` and `view`, or their server-side first paint.
 */
export type AstroFirstPaint = Pick<ControllerSession, 'envelope' | 'view'> &
	Partial<Pick<ControllerSession, 'subjectId'>>;

const refused = () => Promise.resolve({ ok: false });

const inert = () => () => undefined;

/**
 * The surface state for `paint`, as a browser controller computes it before
 * its first subscribe: at `FIRST_PAINT_WIDTH`, with the pack's wording. The
 * server cannot act on it, so every command fails.
 *
 * @param paint - The envelope and its view.
 */
export const resolveFirstPaintSurface = function resolveFirstPaintSurface(
	paint: AstroFirstPaint
): SurfaceState {
	const { slotText } = wordingSource(paint.view?.wording);
	const controller = createSurfaceController(
		{
			acknowledge: refused,
			cancel: () => undefined,
			capture: () => null,
			confirm: refused,
			dismiss: refused,
			envelope: paint.envelope,
			markDelivered: () => undefined,
			pendingLifts: [],
			press: refused,
			save: refused,
			slotText,
			subjectId: paint.subjectId,
			subscribe: inert,
			view: paint.view,
		},
		{
			adapter: {
				observeVisible: inert,
				schedule: inert,
				viewportWidth: () => undefined,
				watchViewport: inert,
			},
		}
	);
	const state = controller.getState();
	controller.dispose();
	return state;
};
