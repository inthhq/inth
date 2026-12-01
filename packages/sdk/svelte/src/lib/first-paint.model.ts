/**
 * Serializable first-paint state resolved on the server via
 * `resolveFirstPaint` / `firstPaintForRequest`, carried from SvelteKit's
 * `loadConsent` into `<InthProvider state={data.consent}>` so server HTML and
 * initial hydration match with no banner flash.
 *
 * @packageDocumentation
 */
import type {
	ExperimentArmTheme,
	ExperimentAssignment,
	KernelOverrides,
} from '@inth/sdk/engine';
import type { V3InitOutput } from '@inth/sdk/schema/v3';
import type { FirstPaintPayload } from '@inth/sdk/server';
import type { FirstPaint, ServerInit } from '@inth/sdk/session';
import type { SurfaceEnvelope } from '@inth/sdk/ui/utils/envelope-surface';

/**
 * Plain JSON representation of a server-resolved policies first paint.
 *
 * Carries the relayed schema-3 `/init` output, the resolved envelope, the
 * returning-visitor-aware `firstLayer`, and the compact `FirstPaintPayload`
 * that `serverScriptStart` gates on.
 */
export interface SerializedFirstPaint {
	readonly contract: 2;
	/** The relayed schema-3 `/v1/consent/init` response. */
	readonly init: V3InitOutput;
	/**
	 * The `/init` query the render asked. With it, the browser session
	 * answers its first matching `/init` from `init`, with no request.
	 */
	readonly query?: ServerInit['query'];
	/** The first-paint envelope, with `firstLayer` reflecting the visitor's cookie. */
	readonly envelope: SurfaceEnvelope;
	/** `'none'`, `'notice'`, or `'choice'` (accounting for the returning visitor's cookie). */
	readonly firstLayer: FirstPaint['firstLayer'];
	/** Compact first-paint payload for `serverScriptStart` and gate checks. */
	readonly payload: FirstPaintPayload;
	/** Server clock instant (epoch ms) when first paint was resolved. */
	readonly now: number;
	/** Request-derived overrides (country, region, language, GPC). */
	readonly overrides?: KernelOverrides;
	/** Assigned server experiment arm, when running an experiment. */
	readonly experiment?: ExperimentAssignment | null;
	/** Theme overrides of the assigned experiment arm, when present. */
	readonly experimentTheme?: ExperimentArmTheme;
}

/**
 * Converts a {@link FirstPaint} result from `resolveFirstPaint()` into the
 * JSON-serializable {@link SerializedFirstPaint} carried across SSR boundaries.
 */
export const serializeFirstPaint = function serializeFirstPaint(
	paint: FirstPaint,
	payload: FirstPaintPayload,
	extra: { now: number; overrides?: KernelOverrides }
): SerializedFirstPaint {
	const envelope: SurfaceEnvelope = {
		...(paint.envelope as unknown as SurfaceEnvelope),
		firstLayer: paint.firstLayer,
	};
	const result: {
		-readonly [K in keyof SerializedFirstPaint]: SerializedFirstPaint[K];
	} = {
		contract: 2,
		envelope,
		firstLayer: paint.firstLayer,
		init: paint.init,
		now: extra.now,
		payload,
	};
	if (paint.initQuery) {
		result.query = paint.initQuery;
	}
	if (paint.experiment !== undefined) {
		result.experiment = paint.experiment;
	}
	if (paint.experimentTheme !== undefined) {
		result.experimentTheme = paint.experimentTheme;
	}
	if (extra.overrides !== undefined) {
		result.overrides = extra.overrides;
	}
	return result;
};

const payloads = new WeakMap<SerializedFirstPaint, FirstPaintPayload>();

/**
 * The compact payload the core runtime takes, with the render's `/init`
 * answer as `init` when the state carries the query it asked. One payload
 * per first paint, so the answer serves one `/init` however often the
 * runtime is rebuilt.
 *
 * @internal
 */
export const firstPaintPayloadOf = function firstPaintPayloadOf(
	firstPaint: SerializedFirstPaint | undefined
): FirstPaintPayload | undefined {
	if (!firstPaint?.query) {
		return firstPaint?.payload;
	}
	let payload = payloads.get(firstPaint);
	if (!payload) {
		payload = {
			...firstPaint.payload,
			init: {
				query: firstPaint.query,
				view: firstPaint.init as unknown as ServerInit['view'],
			},
		};
		payloads.set(firstPaint, payload);
	}
	return payload;
};
