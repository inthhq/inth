/**
 * Shared policies-session helpers for the Vue, Svelte, Angular and Astro
 * Storybooks. Each Storybook passes its own `policyPacks` and
 * `createSessionTestingTransport` (imported from `@inth/sdk/session` and
 * `@inth/sdk/testing`) so every package shares one module graph and one
 * `session-kernel-bridge` WeakMap.
 */
import { createMockV2Transport } from '../internals/conformance/src/fixtures/v2-envelopes';
import type {
	V2Language,
	V2Place,
	V2Presentation,
} from '../internals/conformance/src/fixtures/v2-envelopes';
import type { ConsentKernel } from '../packages/sdk/core/src/consent-kernel.model';
import type { RuntimeContract } from '../packages/sdk/core/src/runtime/consent-runtime.model';
import type {
	PolicyPacksOptions,
	V2Transport,
} from '../packages/sdk/core/src/session';
import type { SessionTestingTransportOptions } from '../packages/sdk/core/src/session-testing';
import type { V3InitOutput, V3State } from '../packages/sdk/schema/src/api/v3';
import {
	STORYBOOK_OPT_OUT_RECORDED_AT,
	STORYBOOK_OPT_OUT_REFERENCE,
} from './storybook-consent-policy';

export type StorybookOptOutSeedKind =
	| 'none'
	| 'request'
	| 'confirmed'
	| 'account-covered'
	| 'signal'
	| 'account-adopted'
	| 'gpc'
	| 'account';

export interface StorybookSessionOptions {
	/** Prebuilt v2 place (`'DE'`, `'US-CA'`, `'GB'`, etc.). */
	place?: V2Place;
	/** Territory for `createSessionTestingTransport`. Defaults to `'DE'`. */
	territory?: string;
	/** Enable IAB TCF adapter. */
	iab?: boolean;
	/** Use `createMockV2Transport` (includes nested `posthog`/`google-ads`/`crm` services). */
	withServices?: boolean;
	/** Override the envelope's layout (`container`, `edgeStyle`, `block`, `close`). */
	presentation?: V2Presentation;
	/** Simulate active Global Privacy Control signal. */
	gpc?: boolean;
	/** Seed explicit category choices via `kernel.commands.save(...)` once init settles. */
	consents?: Record<string, boolean>;
	/** Seed an exercised US-CA opt-out state. */
	optOut?: StorybookOptOutSeedKind;
	/** Language for mock init wording. */
	language?: V2Language;
	/** Limit purposes for `createSessionTestingTransport`. */
	purposes?: SessionTestingTransportOptions['purposes'];
	/** Clock override (defaults to `Date.now`). */
	now?: () => number;
	/** The session's subject, for stories that show it (DevTools' Policy tab). */
	subjectId?: string;
}

export interface StorybookSessionDeps {
	createSessionTestingTransport: (
		options?: SessionTestingTransportOptions
	) => V2Transport;
	policyPacks: (
		options?: PolicyPacksOptions
	) => RuntimeContract & { readonly hasOwnBackend: true };
}

export const STORYBOOK_ACCOUNT_USER = {
	externalId: 'storybook-user',
	identityToken: `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ iss: 'c15t', jti: 1, sub: 'storybook-user' }))}.sig`,
} as const;

export const isAccountOptOutSeed = (
	kind: StorybookOptOutSeedKind | undefined
): boolean =>
	kind === 'account' ||
	kind === 'account-covered' ||
	kind === 'account-adopted';

const OPT_OUT_AT_ISO = new Date(STORYBOOK_OPT_OUT_RECORDED_AT).toISOString();

const applyAccountOptOutSeed = (state: V3State, rightId: string): V3State => {
	if (
		state.rights.some((r) => r.right === rightId && r.scope === 'known-person')
	) {
		return state;
	}
	return {
		...state,
		revision: state.revision === 'root' ? 'r1' : state.revision,
		revisions: {
			...state.revisions,
			'known-person':
				state.revisions['known-person'] === 'root'
					? 'r1'
					: state.revisions['known-person'],
		},
		rights: [
			...state.rights,
			{
				eventId: 'sb-opt-out-1',
				exercisedAt: OPT_OUT_AT_ISO,
				requestId: STORYBOOK_OPT_OUT_REFERENCE,
				right: rightId,
				scope: 'known-person',
				seq: state.rights.length + 1,
			},
		],
	};
};

/**
 * Apply initial client-side session commands (`consents` and device-scoped
 * `optOut`) once a policies-session kernel has finished its initial `init()`.
 */
export const seedStorybookSessionKernel =
	async function seedStorybookSessionKernel(
		kernel: ConsentKernel,
		options: Pick<
			StorybookSessionOptions,
			'consents' | 'optOut' | 'withServices'
		>
	): Promise<void> {
		if (options.consents && Object.keys(options.consents).length > 0) {
			if (options.withServices) {
				await kernel.commands.save('all');
			} else {
				const offered = new Set<string>(
					kernel.getSnapshot().policy?.operations.flatMap((op) => op.purposes)
				);
				const filtered = Object.fromEntries(
					Object.entries(options.consents).filter(
						([category]) =>
							category !== 'necessary' &&
							(offered.size === 0 || offered.has(category as never))
					)
				);
				if (Object.keys(filtered).length > 0) {
					await kernel.commands.save(
						filtered as Parameters<ConsentKernel['commands']['save']>[0]
					);
				}
			}
		}
		if (options.optOut === 'request' || options.optOut === 'confirmed') {
			await kernel.commands.optOut({
				actionAt: STORYBOOK_OPT_OUT_RECORDED_AT,
			});
		}
	};

/**
 * Create a Storybook-scoped session factory bound to that Storybook's
 * `@inth/sdk/session` and `@inth/sdk/testing` module instances.
 */
export const createStorybookSessionFactory =
	function createStorybookSessionFactory(deps: StorybookSessionDeps) {
		const createTransport = (
			options: StorybookSessionOptions = {}
		): V2Transport => {
			const now = options.now ?? Date.now;
			const useMockV2 =
				!options.iab &&
				(options.withServices === true ||
					options.place === 'US-CA' ||
					options.place === 'GB' ||
					options.place === 'GB-objection' ||
					options.place === 'GB-first-layer' ||
					options.place === 'joint');
			const territory = options.territory ?? options.place ?? 'DE';
			const base: V2Transport = useMockV2
				? createMockV2Transport(options.place ?? 'DE', now, {
						presentation: options.presentation,
					})
				: deps.createSessionTestingTransport({
						iab: options.iab,
						now,
						purposes: options.purposes,
						territory,
					});

			const isAccountSeed = isAccountOptOutSeed(options.optOut);
			const needsBlockingDuty = options.presentation?.block === true;
			if (
				!isAccountSeed &&
				!needsBlockingDuty &&
				(useMockV2 || !options.presentation) &&
				!options.language
			) {
				return base;
			}

			let rightId = 'us-ca:sale-share';

			return {
				async commands(batch) {
					const result = await base.commands(batch);
					if (isAccountSeed) {
						return {
							...result,
							state: applyAccountOptOutSeed(result.state, rightId),
						};
					}
					return result;
				},
				async init(query) {
					const raw = await base.init({
						...query,
						lang: query.lang ?? options.language,
					});
					if (raw.policy.rights[0]?.id) {
						rightId = raw.policy.rights[0].id;
					}
					const needsPresentationOverride =
						!useMockV2 && options.presentation !== undefined;
					if (!needsPresentationOverride && !needsBlockingDuty) {
						return raw;
					}
					const policy: V3InitOutput['policy'] = { ...raw.policy };
					if (needsBlockingDuty) {
						policy.duties = {
							...raw.policy.duties,
							pageBlocking: 'allowed',
						};
					}
					if (needsPresentationOverride) {
						policy.presentation = {
							...raw.policy.presentation,
							...options.presentation,
						};
					}
					return {
						...raw,
						policy,
					};
				},
				async state(query) {
					const out = await base.state(query);
					return isAccountSeed ? applyAccountOptOutSeed(out, rightId) : out;
				},
			};
		};

		const createContract = (
			options: StorybookSessionOptions = {},
			extra: Partial<PolicyPacksOptions> = {}
		): RuntimeContract & { readonly hasOwnBackend: true } => {
			const gpc =
				options.gpc ??
				(options.optOut === 'gpc' || options.optOut === 'signal');
			return deps.policyPacks({
				cookie: null,
				indexedDB: null,
				locks: null,
				readGpc: () => gpc,
				setTimer: null,
				storage: null,
				subjectId: options.subjectId,
				transport: createTransport(options),
				...extra,
			});
		};

		return { createContract, createTransport };
	};

export const storybookPlaceForRegion = (
	region: 'eu' | 'us-opt-in' | 'us-notice' | 'us-opt-out'
): V2Place => (region === 'eu' ? 'DE' : 'US-CA');
