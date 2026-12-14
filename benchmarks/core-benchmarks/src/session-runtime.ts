/**
 * Build @inth/sdk, then run `pnpm exec vpx benchmarks/core-benchmarks/src/session-runtime.ts`.
 * Sessions save through the fixture backend before timing a return visit. The
 * timer excludes policy compilation, network, storage and browser rendering.
 */
import assert from 'node:assert/strict';

import {
	benchmarkCount,
	measureAsyncLoop,
	measureLoop,
	summarizeMetric,
} from '@inth/benchmarking/utils';
import {
	createConsentSession,
	createSessionClock,
	readCookie,
	readVerifiedState,
	RECORD_V4_KEY,
	resolveFirstPaint,
	serverState,
	SUPPORTED_SEMANTICS,
	toClientPolicy,
} from '@inth/sdk/session';
import type { FirstPaintOptions } from '@inth/sdk/session';
import { firstLayer, gate } from '@inth/sdk/session-policy';

import {
	accessesDevice,
	act,
	artifactFor,
	AT,
	pack,
	rule,
	T0,
} from '../../../packages/policies/src/testing';
import type { Scenario } from '../../../packages/policies/src/testing';
import {
	createFixtureBackend,
	memoryStore,
	sequentialUuid,
} from '../../../packages/sdk/core/src/session/__tests__/fixture-backend';

const iterations = benchmarkCount(process.env.BENCH_ITERATIONS, 100);
const warmup = benchmarkCount(process.env.BENCH_WARMUP_ITERATIONS, 20);
const samples = warmup + iterations;
const now = Date.parse(AT);
const property = 'shop.example';
type Vendors = 'none' | 'choice';

const fixture = async function fixture(count: number, vendors: Vendors) {
	const services: Scenario['services'] = Array.from(
		{ length: count },
		(_, i) => ({
			facts: { accessesDevice: true },
			id: `svc-${i}`,
			purpose: i % 2 ? 'analytics' : 'marketing',
			vendor: `vendor-${i}`,
		})
	);
	const artifact = artifactFor({
		coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
		packs: [
			pack({
				activities: {
					'device-access': rule('device-access', { default: 'consent' }),
				},
				appliesTo: ['XT'],
				id: 'xt',
				interpretations: [accessesDevice()],
				settings: [
					{ id: 'vendor-controls', sources: ['law'], value: { vendors } },
				],
			}),
		],
		services,
	});
	const backend = createFixtureBackend({
		artifact,
		now: () => now,
		place: 'XT',
		services,
	});
	const init = await backend.init({ age: 'unknown' });
	const transport = { ...backend, init: () => Promise.resolve(init) };
	const policy = toClientPolicy(init);
	const uuid = sequentialUuid();

	const save = async (control: 'accept-all' | 'reject-all') => {
		const cookies = new Map<string, string>();
		const session = createConsentSession({
			autoFlush: false,
			clock: createSessionClock({ monotonic: () => now, wallClock: () => now }),
			contract: 2,
			cookie: {
				read: (key) => cookies.get(key) ?? null,
				remove: (key) => cookies.delete(key),
				write: (key, value) => cookies.set(key, value),
			},
			indexedDB: null,
			locks: null,
			property,
			readGpc: () => false,
			setTimer: null,
			storage: memoryStore(),
			storageEvents: null,
			transport,
			uuid,
		});
		await session.start();
		const result = await session.press(control, { source: 'banner' });
		assert.ok(result.ok);
		await session.flush();
		const { subjectId } = session;
		const value = cookies.get(RECORD_V4_KEY);
		assert.ok(value);
		assert.equal(session.outbox.open().length, 0);
		session.dispose();
		const state = await readVerifiedState({ property, subjectId, transport });
		const decisions = control === 'accept-all' ? state.grants : state.refusals;
		assert.equal(decisions.length, vendors === 'choice' ? count + 2 : 2);
		const { state: decoded } = serverState(
			readCookie(value),
			policy,
			init.policy.hash,
			AT
		);
		assert.equal(
			decoded.grants.length + decoded.refusals.length,
			decisions.length
		);
		return { cookie: `${RECORD_V4_KEY}=${value}`, decoded, state, subjectId };
	};

	// These larger per-service envelopes exceed the wire limit. Exercise
	// reads with seeded grants and keep them separate from successful saves.
	const seed = async () => {
		const subjectId = 'preloaded';
		backend.seed(subjectId, [
			act({
				action: 'grant',
				expectedRevision: 'root',
				occurredAt: AT,
				target: { kind: 'purposes', purposes: ['analytics', 'marketing'] },
			}),
			act({
				action: 'grant',
				expectedRevision: 'r1',
				occurredAt: AT,
				target: { kind: 'operations', operations: services.map((s) => s.id) },
			}),
		]);
		const state = await readVerifiedState({ property, subjectId, transport });
		assert.equal(state.grants.length, count + 2);
		return { cookie: undefined, state, subjectId };
	};
	return { backend, init, policy, save, seed, transport };
};

const run = async function run(count: number, vendors: Vendors) {
	const { backend, init, policy, save, seed, transport } = await fixture(
		count,
		vendors
	);
	const body = JSON.stringify(init);
	const metric = (name: string, times: number[]) => {
		const { median, p95 } = summarizeMetric(name, 'us', times.slice(warmup));
		return { median, name, p95, services: count, vendors };
	};
	const server = async (
		name: string,
		expected: 'new' | 'accepted' | 'refused',
		visit: {
			cookie?: string;
			mockFetch?: boolean;
			state?: FirstPaintOptions['state'];
		} = {}
	) => {
		const { cookie, mockFetch, state } = visit;
		const headers = cookie ? { cookie, host: property } : { host: property };
		const options: FirstPaintOptions = { headers, now, state };
		let requests = 0;
		if (mockFetch) {
			options.backendURL = 'https://bench.example.com';
			options.fetch = (url) => {
				assert.ok(url.includes('/init'));
				requests += 1;
				return Promise.resolve(
					new Response(body, {
						headers: { 'content-type': 'application/json' },
					})
				);
			};
		} else {
			options.transport = transport;
		}
		const times = await measureAsyncLoop(
			samples,
			() => resolveFirstPaint(options),
			(paint) => {
				assert.equal(requests, mockFetch ? 1 : 0);
				requests = 0;
				assert.equal(paint.firstLayer, expected === 'new' ? 'choice' : 'none');
				assert.equal(paint.gates.size, policy.operations.length);
				assert.equal(paint.has('marketing'), expected === 'accepted');
				assert.equal(paint.has('analytics'), expected === 'accepted');
			}
		);
		return metric(name, times);
	};

	const results = [await server('freshServer', 'new')];
	const accepted =
		vendors === 'choice' && count > 40
			? await seed()
			: await save('accept-all');
	const mirror = backend.subjects.get(accepted.subjectId)?.state;
	assert.ok(mirror);
	const input = {
		at: AT,
		delivered: { notices: {}, objectionRoutes: [] },
		policy,
		semantics: SUPPORTED_SEMANTICS,
		state: mirror,
	};
	results.push(
		metric(
			'returningFirstLayer',
			measureLoop(
				samples,
				() => firstLayer(input),
				(value) => assert.equal(value, 'none')
			)
		),
		await server('preloadedServer', 'accepted', { state: accepted.state })
	);
	if (accepted.cookie !== undefined) {
		const refused = await save('reject-all');
		const directGate = async (
			name: string,
			{ cookie, decoded }: Awaited<ReturnType<typeof save>>
		) => {
			const paint = await resolveFirstPaint({
				headers: { cookie, host: property },
				now,
				transport,
			});
			const key = 'purpose:marketing';
			const args = { ...input, scope: 'device' as const, state: decoded };
			const expected = paint.gates.get(key);
			assert.ok(expected);
			assert.deepEqual(gate(key, args), expected);
			// Time unindexed calls in batches to reduce timer overhead.
			const batch = 32;
			const times = measureLoop(
				samples,
				() => {
					let open = 0;
					for (let i = 0; i < batch; i += 1) {
						open += Number(gate(key, args).open);
					}
					return open;
				},
				(open) => assert.equal(open, expected.open ? batch : 0)
			);
			return metric(
				name,
				times.map((time) => time / batch)
			);
		};
		results.push(
			await directGate('directGateAfterAccept', accepted),
			await directGate('directGateAfterReject', refused),
			await server('cookieAfterAccept', 'accepted', {
				cookie: accepted.cookie,
			}),
			await server('cookieAfterReject', 'refused', { cookie: refused.cookie }),
			await server('mockFetchAfterAccept', 'accepted', {
				cookie: accepted.cookie,
				mockFetch: true,
			}),
			await server('mockFetchAfterReject', 'refused', {
				cookie: refused.cookie,
				mockFetch: true,
			})
		);
	}
	return results;
};

console.log(
	`${process.version}, ${iterations} samples after ${warmup} warmups, microseconds`
);
for (const count of [2, 10, 40, 50, 200, 800]) {
	for (const vendors of ['none', 'choice'] as const) {
		// oxlint-disable-next-line no-await-in-loop -- Do not time fixtures concurrently.
		console.table(await run(count, vendors), [
			'services',
			'vendors',
			'name',
			'median',
			'p95',
		]);
	}
}
